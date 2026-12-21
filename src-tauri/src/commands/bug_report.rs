use crate::core::binaries::{probe_binary_version, resolve_binary};
use crate::core::diagnostics::{now_epoch_ms, scrub_pii, AnonymousDiagnostics};
use crate::core::report_crypto::encrypt_report_payload;
use crate::state::AppState;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{command, AppHandle, State};

pub const CLIENT_COOLDOWN_SEC: u64 = 600;
pub const CLIENT_DAILY_LIMIT: u32 = 5;
const DAY_MS: u64 = 86_400_000;
const MAX_STORED_REPORTS: usize = 50;
const SUBMITTED_REPORTS_FILE: &str = "submitted_reports.json";

fn builtin_report_origin() -> String {
    const SEGMENTS: [&str; 3] = ["https://", "crabdl-reports", ".crabdl-edge.workers.dev"];
    SEGMENTS.concat()
}

fn builtin_report_endpoint() -> String {
    format!("{}/v1/reports", builtin_report_origin())
}

fn builtin_report_status_endpoint() -> String {
    format!("{}/v1/reports/status", builtin_report_origin())
}

fn generate_random_hex(byte_len: usize) -> String {
    let mut buf = vec![0u8; byte_len];
    rand::thread_rng().fill_bytes(&mut buf);
    hex::encode(buf)
}

fn default_client_id() -> String {
    generate_random_hex(24)
}

fn normalize_fingerprint_part(s: &str) -> String {
    s.replace(['İ', 'ı'], "i")
        .to_lowercase()
        .replace('\u{0307}', "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Worker tarafındaki `computeReportFingerprint` ile birebir aynı içerik parmak izi.
pub fn compute_content_hash(category: &str, title: &str, description: &str, steps: &str) -> String {
    let canonical = format!(
        "crabdl-dup:{}\n{}\n{}\n{}",
        normalize_fingerprint_part(category),
        normalize_fingerprint_part(title),
        normalize_fingerprint_part(description),
        normalize_fingerprint_part(steps),
    );
    let mut hasher = Sha256::new();
    hasher.update(canonical.as_bytes());
    hex::encode(hasher.finalize())
}

fn build_hardened_report_client() -> Result<reqwest::Client, String> {
    // Yerleşik rapor iletimi: sistem proxy'sini ve işletim sistemi kök sertifika deposunu atlar
    // (Charles/Fiddler benzeri yerel MITM araçlarına karşı yalnızca gömülü WebPKI köklerini kabul eder).
    reqwest::Client::builder()
        .user_agent("Mozilla/5.0")
        .no_proxy()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP istemcisi başlatılamadı: {}", e))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BugReportSubmission {
    pub category: String, // "bug" | "download" | "improvement" | "performance"
    pub severity: String, // "low" | "medium" | "high" | "critical"
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub steps_to_reproduce: String,
    #[serde(default = "default_true")]
    pub include_diagnostics: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize)]
pub struct BugReportReceipt {
    pub report_id: String,
    pub delivery: String, // "remote_api" | "local_saved"
    pub saved_path: Option<String>,
    pub github_issue_url: Option<String>,
    pub markdown: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredBugReport {
    report_id: String,
    #[serde(default)]
    tracking_token: String,
    #[serde(default)]
    content_hash: String,
    category: String,
    severity: String,
    title: String,
    description: String,
    #[serde(default)]
    steps_to_reproduce: String,
    delivery: String,
    #[serde(default = "default_status_new")]
    status: String,
    #[serde(default)]
    resolution_note: String,
    #[serde(default)]
    saved_path: Option<String>,
    #[serde(default)]
    github_issue_url: Option<String>,
    #[serde(default)]
    markdown: String,
    #[serde(default)]
    app_version: String,
    created_at_ms: u64,
    updated_at_ms: u64,
    #[serde(default)]
    last_synced_at_ms: Option<u64>,
}

fn default_status_new() -> String {
    "new".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct LocalReportStore {
    #[serde(default = "default_client_id")]
    client_id: String,
    #[serde(default)]
    last_submitted_at_ms: u64,
    #[serde(default)]
    recent_submit_timestamps_ms: Vec<u64>,
    #[serde(default)]
    reports: Vec<StoredBugReport>,
}

impl Default for LocalReportStore {
    fn default() -> Self {
        Self {
            client_id: default_client_id(),
            last_submitted_at_ms: 0,
            recent_submit_timestamps_ms: Vec::new(),
            reports: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct SubmittedBugReport {
    pub report_id: String,
    pub category: String,
    pub severity: String,
    pub title: String,
    pub description: String,
    pub steps_to_reproduce: String,
    pub delivery: String,
    pub status: String,
    pub resolution_note: String,
    pub saved_path: Option<String>,
    pub github_issue_url: Option<String>,
    pub markdown: String,
    pub app_version: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub last_synced_at_ms: Option<u64>,
    pub trackable: bool,
}

impl From<&StoredBugReport> for SubmittedBugReport {
    fn from(s: &StoredBugReport) -> Self {
        Self {
            report_id: s.report_id.clone(),
            category: s.category.clone(),
            severity: s.severity.clone(),
            title: s.title.clone(),
            description: s.description.clone(),
            steps_to_reproduce: s.steps_to_reproduce.clone(),
            delivery: s.delivery.clone(),
            status: s.status.clone(),
            resolution_note: s.resolution_note.clone(),
            saved_path: s.saved_path.clone(),
            github_issue_url: s.github_issue_url.clone(),
            markdown: s.markdown.clone(),
            app_version: s.app_version.clone(),
            created_at_ms: s.created_at_ms,
            updated_at_ms: s.updated_at_ms,
            last_synced_at_ms: s.last_synced_at_ms,
            trackable: s.delivery == "remote_api" && !s.tracking_token.is_empty(),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct BugReportQuotaStatus {
    pub cooldown_remaining_sec: u64,
    pub cooldown_total_sec: u64,
    pub daily_used: u32,
    pub daily_limit: u32,
    pub daily_remaining: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct SubmittedReportsOverview {
    pub reports: Vec<SubmittedBugReport>,
    pub quota: BugReportQuotaStatus,
}

fn report_store_path(settings_dir: &Path) -> PathBuf {
    settings_dir.join(SUBMITTED_REPORTS_FILE)
}

fn load_local_report_store(settings_dir: &Path) -> LocalReportStore {
    let path = report_store_path(settings_dir);
    let mut store: LocalReportStore = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();

    if store.client_id.trim().len() < 16 {
        store.client_id = default_client_id();
    }
    store
}

fn save_local_report_store(settings_dir: &Path, store: &LocalReportStore) -> Result<(), String> {
    fs::create_dir_all(settings_dir)
        .map_err(|e| format!("Rapor veri klasörü oluşturulamadı: {}", e))?;
    let path = report_store_path(settings_dir);
    let tmp = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(store)
        .map_err(|e| format!("Rapor deposu serileştirilemedi: {}", e))?;
    fs::write(&tmp, json).map_err(|e| format!("Rapor deposu yazılamadı: {}", e))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Rapor deposu güncellenemedi: {}", e))?;
    Ok(())
}

fn compute_quota_status(store: &LocalReportStore, now_ms: u64) -> BugReportQuotaStatus {
    let cooldown_ms = CLIENT_COOLDOWN_SEC * 1000;
    let cooldown_remaining_sec = if store.last_submitted_at_ms > 0
        && now_ms.saturating_sub(store.last_submitted_at_ms) < cooldown_ms
    {
        let remaining_ms = cooldown_ms - now_ms.saturating_sub(store.last_submitted_at_ms);
        remaining_ms.div_ceil(1000).max(1)
    } else {
        0
    };

    let cutoff = now_ms.saturating_sub(DAY_MS);
    let daily_used = store
        .recent_submit_timestamps_ms
        .iter()
        .filter(|&&ts| ts >= cutoff)
        .count() as u32;
    let daily_remaining = CLIENT_DAILY_LIMIT.saturating_sub(daily_used);

    BugReportQuotaStatus {
        cooldown_remaining_sec,
        cooldown_total_sec: CLIENT_COOLDOWN_SEC,
        daily_used,
        daily_limit: CLIENT_DAILY_LIMIT,
        daily_remaining,
    }
}

fn format_wait_duration_tr(total_secs: u64) -> String {
    let mins = total_secs / 60;
    let secs = total_secs % 60;
    if mins > 0 {
        if secs > 0 {
            format!("{} dk {} sn", mins, secs)
        } else {
            format!("{} dk", mins)
        }
    } else {
        format!("{} saniye", total_secs)
    }
}

fn check_local_submission_guards(
    store: &LocalReportStore,
    content_hash: &str,
    now_ms: u64,
) -> Result<(), String> {
    let cutoff = now_ms.saturating_sub(DAY_MS);
    if let Some(dup) = store.reports.iter().find(|r| {
        r.delivery == "remote_api" && r.content_hash == content_hash && r.created_at_ms >= cutoff
    }) {
        return Err(format!(
            "Bu rapor daha önce gönderildi ({}). Gönderilen Raporlarım sekmesinden durumunu takip edebilirsiniz.",
            dup.report_id
        ));
    }

    let quota = compute_quota_status(store, now_ms);
    if quota.cooldown_remaining_sec > 0 {
        return Err(format!(
            "Yeni bir rapor göndermeden önce {} bekleyin.",
            format_wait_duration_tr(quota.cooldown_remaining_sec)
        ));
    }

    if quota.daily_used >= CLIENT_DAILY_LIMIT {
        return Err(format!(
            "24 saatlik rapor gönderme limitine ({}) ulaştınız. Lütfen daha sonra tekrar deneyin.",
            CLIENT_DAILY_LIMIT
        ));
    }

    Ok(())
}

fn build_overview(store: &LocalReportStore, now_ms: u64) -> SubmittedReportsOverview {
    SubmittedReportsOverview {
        reports: store.reports.iter().map(SubmittedBugReport::from).collect(),
        quota: compute_quota_status(store, now_ms),
    }
}

fn get_settings_dir(state: &AppState) -> Result<PathBuf, String> {
    let p = state
        .settings_path
        .lock()
        .map_err(|e| format!("Lock hatası: {}", e))?
        .parent()
        .filter(|d| !d.as_os_str().is_empty())
        .map(|d| d.to_path_buf())
        .unwrap_or_else(std::env::temp_dir);
    Ok(p)
}

/// Anonim sistem ve cihaz tanılamasını toplar (kişisel veri içermez).
pub async fn build_anonymous_diagnostics(state: &AppState) -> Result<AnonymousDiagnostics, String> {
    let ytdlp = resolve_binary("yt-dlp");
    let ffmpeg = resolve_binary("ffmpeg");

    let (ytdlp_version, ffmpeg_version) = tokio::join!(
        probe_binary_version(&ytdlp, &["--version"]),
        probe_binary_version(&ffmpeg, &["-version"])
    );

    let ytdlp_source = format!("{:?}", ytdlp.source).to_lowercase();
    let ffmpeg_source = format!("{:?}", ffmpeg.source).to_lowercase();
    let ffmpeg_short =
        ffmpeg_version.map(|v| v.split_whitespace().take(3).collect::<Vec<_>>().join(" "));

    let (
        schema_version,
        language,
        theme,
        concurrent_downloads,
        sponsorblock_enabled,
        subtitles_enabled,
        proxy_configured,
        rate_limit_configured,
        bridge_enabled,
        active_downloads,
        active_trims,
        history_count,
        recent_logs,
    ) = {
        let s = state
            .settings
            .lock()
            .map_err(|e| format!("Lock hatası: {}", e))?;
        let dl = state
            .active_downloads
            .lock()
            .map_err(|e| format!("Lock hatası: {}", e))?
            .len();
        let tr = state
            .active_trims
            .lock()
            .map_err(|e| format!("Lock hatası: {}", e))?
            .len();
        let hist = state
            .history
            .lock()
            .map_err(|e| format!("Lock hatası: {}", e))?
            .len();
        let logs = state
            .recent_logs
            .lock()
            .map_err(|e| format!("Lock hatası: {}", e))?
            .iter()
            .cloned()
            .collect::<Vec<_>>();
        (
            s.schema_version,
            s.language.clone(),
            s.theme.clone(),
            s.concurrent_downloads,
            s.sponsorblock_default,
            s.download_subtitles,
            !s.proxy_url.trim().is_empty(),
            !s.download_rate_limit.trim().is_empty(),
            s.bridge_enabled,
            dl,
            tr,
            hist,
            logs,
        )
    };

    let cpu_cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1);

    Ok(AnonymousDiagnostics {
        report_schema_version: 1,
        generated_at_ms: now_epoch_ms(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        settings_schema_version: schema_version,
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        cpu_cores,
        language,
        theme,
        concurrent_downloads,
        sponsorblock_enabled,
        subtitles_enabled,
        proxy_configured,
        rate_limit_configured,
        bridge_enabled,
        ytdlp_source,
        ytdlp_version,
        ffmpeg_source,
        ffmpeg_version: ffmpeg_short,
        active_downloads,
        active_trims,
        history_count,
        recent_logs,
    })
}

/// Raporu temiz, okunaklı Markdown formatına dönüştürür (GitHub Issue, pano ve dosya dışa aktarım için).
pub fn format_bug_report_markdown(
    report_id: &str,
    sub: &BugReportSubmission,
    diag: Option<&AnonymousDiagnostics>,
) -> String {
    let mut md = String::new();
    md.push_str(&format!(
        "# [{}] {}\n\n",
        sub.category.to_uppercase(),
        scrub_pii(sub.title.trim())
    ));
    md.push_str(&format!("- **Rapor Kimliği:** `{}`\n", report_id));
    md.push_str(&format!("- **Kategori:** `{}`\n", sub.category));
    md.push_str(&format!("- **Önem Derecesi:** `{}`\n\n", sub.severity));

    md.push_str("## Açıklama\n\n");
    md.push_str(&scrub_pii(sub.description.trim()));
    md.push_str("\n\n");

    if !sub.steps_to_reproduce.trim().is_empty() {
        md.push_str("## Sorunun Oluşma Adımları\n\n");
        md.push_str(&scrub_pii(sub.steps_to_reproduce.trim()));
        md.push_str("\n\n");
    }

    if let Some(d) = diag {
        md.push_str("## Anonim Sistem Tanılaması\n\n");
        md.push_str("| Alan | Değer |\n|---|---|\n");
        md.push_str(&format!(
            "| Uygulama Sürümü | v{} (ayar şeması v{}) |\n",
            d.app_version, d.settings_schema_version
        ));
        md.push_str(&format!(
            "| İşletim Sistemi / Mimari | {} / {} ({} çekirdek) |\n",
            d.os, d.arch, d.cpu_cores
        ));
        md.push_str(&format!("| Dil / Tema | {} / {} |\n", d.language, d.theme));
        md.push_str(&format!(
            "| yt-dlp | {} ({}) |\n",
            d.ytdlp_version.as_deref().unwrap_or("yok"),
            d.ytdlp_source
        ));
        md.push_str(&format!(
            "| FFmpeg | {} ({}) |\n",
            d.ffmpeg_version.as_deref().unwrap_or("yok"),
            d.ffmpeg_source
        ));
        md.push_str(&format!(
            "| Eşzamanlı / SponsorBlock / Altyazı | {} / {} / {} |\n",
            d.concurrent_downloads, d.sponsorblock_enabled, d.subtitles_enabled
        ));
        md.push_str(&format!(
            "| Proxy / Hız Limiti / Köprü | {} / {} / {} |\n",
            d.proxy_configured, d.rate_limit_configured, d.bridge_enabled
        ));
        md.push_str(&format!(
            "| Aktif İndirme / Kırpma / Geçmiş | {} / {} / {} |\n\n",
            d.active_downloads, d.active_trims, d.history_count
        ));

        if !d.recent_logs.is_empty() {
            md.push_str("### Son Hata ve Olay Kayıtları (Anonimleştirilmiş)\n\n```text\n");
            for entry in d.recent_logs.iter().take(15) {
                md.push_str(&format!(
                    "[{}] [{}] {}\n",
                    entry.level.to_uppercase(),
                    entry.module,
                    entry.message
                ));
            }
            md.push_str("```\n");
        }
    }

    md
}

pub fn build_github_issue_url(
    repo: &str,
    title: &str,
    body_md: &str,
    category: &str,
) -> Option<String> {
    let clean_repo = repo
        .trim()
        .trim_start_matches("https://github.com/")
        .trim_end_matches('/');
    if !clean_repo.contains('/') || clean_repo.split('/').count() != 2 {
        return None;
    }

    let label = match category {
        "improvement" => "enhancement",
        _ => "bug",
    };

    let truncated_body: String = body_md.chars().take(3500).collect();

    let mut url = url::Url::parse(&format!("https://github.com/{}/issues/new", clean_repo)).ok()?;
    url.query_pairs_mut()
        .append_pair("title", title.trim())
        .append_pair("labels", label)
        .append_pair("body", &truncated_body);

    Some(url.to_string())
}

#[command]
pub async fn collect_anonymous_diagnostics(
    state: State<'_, AppState>,
) -> Result<AnonymousDiagnostics, String> {
    build_anonymous_diagnostics(&state).await
}

#[command]
pub async fn get_submitted_bug_reports(
    state: State<'_, AppState>,
) -> Result<SubmittedReportsOverview, String> {
    let settings_dir = get_settings_dir(&state)?;
    let store = load_local_report_store(&settings_dir);
    Ok(build_overview(&store, now_epoch_ms()))
}

#[derive(Debug, Deserialize)]
struct RemoteStatusResponse {
    #[serde(default)]
    ok: bool,
    #[serde(default)]
    reports: Vec<RemoteStatusEntry>,
}

#[derive(Debug, Deserialize)]
struct RemoteStatusEntry {
    report_id: String,
    status: String,
    #[serde(default)]
    resolution_note: String,
    #[serde(default)]
    updated_at: u64,
}

#[command]
pub async fn refresh_bug_report_statuses(
    state: State<'_, AppState>,
) -> Result<SubmittedReportsOverview, String> {
    let settings_dir = get_settings_dir(&state)?;
    let mut store = load_local_report_store(&settings_dir);
    let now_ms = now_epoch_ms();

    let track_items: Vec<serde_json::Value> = store
        .reports
        .iter()
        .filter(|r| r.delivery == "remote_api" && !r.tracking_token.is_empty())
        .take(25)
        .map(|r| {
            serde_json::json!({
                "report_id": r.report_id,
                "tracking_token": r.tracking_token
            })
        })
        .collect();

    if track_items.is_empty() {
        return Ok(build_overview(&store, now_ms));
    }

    let plain_bytes = serde_json::to_vec(&serde_json::json!({ "items": track_items }))
        .map_err(|e| format!("Durum sorgusu serileştirilemedi: {}", e))?;
    let envelope = encrypt_report_payload(&plain_bytes)?;
    let client = build_hardened_report_client()?;

    let resp = client
        .post(builtin_report_status_endpoint())
        .json(&envelope)
        .send()
        .await
        .map_err(|_| "Rapor durumları alınamadı. İnternet bağlantınızı kontrol edin.".to_string())?;

    if !resp.status().is_success() {
        return Err(format!(
            "Durum sorgusu sunucudan hata döndü (HTTP {}).",
            resp.status()
        ));
    }

    let parsed: RemoteStatusResponse = resp
        .json()
        .await
        .map_err(|_| "Sunucu durum yanıtı okunamadı.".to_string())?;

    if parsed.ok {
        let mut by_id = std::collections::HashMap::new();
        for entry in parsed.reports {
            by_id.insert(entry.report_id.clone(), entry);
        }

        for rec in store.reports.iter_mut() {
            if let Some(remote) = by_id.get(&rec.report_id) {
                rec.status = remote.status.clone();
                rec.resolution_note = remote.resolution_note.clone();
                if remote.updated_at > 0 {
                    rec.updated_at_ms = remote.updated_at;
                }
                rec.last_synced_at_ms = Some(now_ms);
            }
        }
        let _ = save_local_report_store(&settings_dir, &store);
    }

    Ok(build_overview(&store, now_ms))
}

#[command]
pub async fn delete_submitted_bug_report(
    report_id: String,
    state: State<'_, AppState>,
) -> Result<SubmittedReportsOverview, String> {
    let settings_dir = get_settings_dir(&state)?;
    let mut store = load_local_report_store(&settings_dir);
    store.reports.retain(|r| r.report_id != report_id);
    save_local_report_store(&settings_dir, &store)?;
    Ok(build_overview(&store, now_epoch_ms()))
}

#[command]
pub async fn submit_bug_report(
    report: BugReportSubmission,
    state: State<'_, AppState>,
) -> Result<BugReportReceipt, String> {
    if report.title.trim().len() < 3 {
        return Err("Lütfen en az 3 karakterlik bir konu başlığı girin.".to_string());
    }
    if report.description.trim().len() < 10 {
        return Err("Lütfen sorununuzu veya önerinizi en az 10 karakterle açıklayın.".to_string());
    }

    let now_ms = now_epoch_ms();
    let clean_title = scrub_pii(report.title.trim());
    let clean_desc = scrub_pii(report.description.trim());
    let clean_steps = scrub_pii(report.steps_to_reproduce.trim());
    let content_hash =
        compute_content_hash(&report.category, &clean_title, &clean_desc, &clean_steps);

    let (remote_enabled, custom_endpoint, repo, proxy_url, settings_dir) = {
        let s = state
            .settings
            .lock()
            .map_err(|e| format!("Lock hatası: {}", e))?;
        let p = get_settings_dir(&state)?;
        (
            s.bug_report_remote_enabled,
            s.bug_report_endpoint.trim().to_string(),
            s.bug_report_repo.trim().to_string(),
            s.proxy_url.trim().to_string(),
            p,
        )
    };

    let use_builtin = custom_endpoint.is_empty() && remote_enabled;
    let mut store = load_local_report_store(&settings_dir);

    if use_builtin {
        check_local_submission_guards(&store, &content_hash, now_ms)?;
    }

    let report_id = format!("CRABDL-{}", now_ms);
    let diagnostics = if report.include_diagnostics {
        Some(build_anonymous_diagnostics(&state).await?)
    } else {
        None
    };

    let markdown = format_bug_report_markdown(&report_id, &report, diagnostics.as_ref());
    let github_issue_url =
        build_github_issue_url(&repo, &report.title, &markdown, &report.category);

    let target_endpoint = if use_builtin {
        Some(builtin_report_endpoint())
    } else if !custom_endpoint.is_empty() {
        Some(custom_endpoint.clone())
    } else {
        None
    };

    // 1. Uzak iletim
    if let Some(endpoint) = target_endpoint {
        if !endpoint.starts_with("https://") {
            return Err("Rapor uç noktası yalnızca HTTPS olmalıdır.".to_string());
        }

        let tracking_token = if use_builtin {
            generate_random_hex(32)
        } else {
            String::new()
        };

        let mut raw_payload = serde_json::json!({
            "report_id": report_id,
            "category": report.category,
            "severity": report.severity,
            "title": clean_title,
            "description": clean_desc,
            "steps_to_reproduce": clean_steps,
            "diagnostics": diagnostics,
            "markdown": markdown
        });

        if use_builtin {
            if let Some(obj) = raw_payload.as_object_mut() {
                obj.insert(
                    "client_id".to_string(),
                    serde_json::Value::String(store.client_id.clone()),
                );
                obj.insert(
                    "tracking_token".to_string(),
                    serde_json::Value::String(tracking_token.clone()),
                );
            }
        }

        let client = if use_builtin {
            build_hardened_report_client()?
        } else {
            let mut builder = reqwest::Client::builder()
                .user_agent(format!("CrabDL/{}", env!("CARGO_PKG_VERSION")))
                .https_only(true)
                .timeout(std::time::Duration::from_secs(15));
            if !proxy_url.is_empty() {
                let proxy = reqwest::Proxy::all(&proxy_url)
                    .map_err(|e| format!("Geçersiz proxy adresi: {}", e))?;
                builder = builder.proxy(proxy);
            }
            builder
                .build()
                .map_err(|e| format!("HTTP istemcisi başlatılamadı: {}", e))?
        };

        let wire_body = if use_builtin {
            let plain_bytes = serde_json::to_vec(&raw_payload)
                .map_err(|e| format!("Rapor serileştirilemedi: {}", e))?;
            let envelope = encrypt_report_payload(&plain_bytes)?;
            serde_json::to_value(&envelope)
                .map_err(|e| format!("Şifreli paket oluşturulamadı: {}", e))?
        } else if endpoint.contains("discord.com/api/webhooks/") {
            let clipped: String = markdown.chars().take(1900).collect();
            serde_json::json!({
                "username": "CrabDL Hata Raporu",
                "content": clipped
            })
        } else {
            raw_payload
        };

        let resp = client
            .post(&endpoint)
            .json(&wire_body)
            .send()
            .await
            .map_err(|_| {
                "Rapor sunucusuna güvenli bağlantı kurulamadı. Dosya olarak dışa aktarabilirsiniz."
                    .to_string()
            })?;

        let status = resp.status();
        if !status.is_success() {
            let err_json = resp.json::<serde_json::Value>().await.ok();
            if use_builtin {
                if let Some(ref val) = err_json {
                    let code = val.get("code").and_then(|v| v.as_str()).unwrap_or("");
                    if code == "cooldown" {
                        if let Some(retry_sec) = val.get("retry_after_sec").and_then(|v| v.as_u64())
                        {
                            let cooldown_ms = CLIENT_COOLDOWN_SEC * 1000;
                            let remain_ms = retry_sec.saturating_mul(1000).min(cooldown_ms);
                            store.last_submitted_at_ms = now_ms.saturating_sub(cooldown_ms - remain_ms);
                            let _ = save_local_report_store(&settings_dir, &store);
                        }
                    }
                    if let Some(msg) = val.get("error").and_then(|v| v.as_str()) {
                        if !msg.trim().is_empty() {
                            return Err(msg.trim().to_string());
                        }
                    }
                }
            }
            return Err(format!(
                "Rapor sunucusu hata döndü (HTTP {}). Dosya olarak dışa aktarabilirsiniz.",
                status
            ));
        }

        // Yerel takip deposuna kaydet ve cooldown/kota sayaçlarını güncelle
        let cutoff = now_ms.saturating_sub(DAY_MS);
        store.recent_submit_timestamps_ms.retain(|&ts| ts >= cutoff);
        if use_builtin {
            store.last_submitted_at_ms = now_ms;
            store.recent_submit_timestamps_ms.push(now_ms);
        }
        store.reports.insert(
            0,
            StoredBugReport {
                report_id: report_id.clone(),
                tracking_token,
                content_hash,
                category: report.category.clone(),
                severity: report.severity.clone(),
                title: clean_title,
                description: clean_desc,
                steps_to_reproduce: clean_steps,
                delivery: "remote_api".to_string(),
                status: "new".to_string(),
                resolution_note: String::new(),
                saved_path: None,
                github_issue_url: if use_builtin {
                    None
                } else {
                    github_issue_url.clone()
                },
                markdown: markdown.clone(),
                app_version: env!("CARGO_PKG_VERSION").to_string(),
                created_at_ms: now_ms,
                updated_at_ms: now_ms,
                last_synced_at_ms: Some(now_ms),
            },
        );
        store.reports.truncate(MAX_STORED_REPORTS);
        let _ = save_local_report_store(&settings_dir, &store);

        return Ok(BugReportReceipt {
            report_id,
            delivery: "remote_api".to_string(),
            saved_path: None,
            github_issue_url: if use_builtin { None } else { github_issue_url },
            markdown,
        });
    }

    // 2. Uzak sunucu kapalıysa yerel rapor klasörüne güvenli JSON paketi kaydet
    let reports_dir: PathBuf = settings_dir.join("reports");
    fs::create_dir_all(&reports_dir)
        .map_err(|e| format!("Rapor klasörü oluşturulamadı: {}", e))?;

    let file_path = reports_dir.join(format!("{}.json", report_id));
    let bundle = serde_json::json!({
        "report_id": report_id,
        "submission": report,
        "diagnostics": diagnostics,
        "markdown": markdown
    });

    let serialized = serde_json::to_string_pretty(&bundle)
        .map_err(|e| format!("Rapor JSON hatası: {}", e))?;
    fs::write(&file_path, serialized).map_err(|e| format!("Rapor dosyası yazılamadı: {}", e))?;
    let saved_path_str = file_path.to_string_lossy().to_string();

    store.reports.insert(
        0,
        StoredBugReport {
            report_id: report_id.clone(),
            tracking_token: String::new(),
            content_hash,
            category: report.category.clone(),
            severity: report.severity.clone(),
            title: clean_title,
            description: clean_desc,
            steps_to_reproduce: clean_steps,
            delivery: "local_saved".to_string(),
            status: "local_saved".to_string(),
            resolution_note: String::new(),
            saved_path: Some(saved_path_str.clone()),
            github_issue_url: github_issue_url.clone(),
            markdown: markdown.clone(),
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
            last_synced_at_ms: None,
        },
    );
    store.reports.truncate(MAX_STORED_REPORTS);
    let _ = save_local_report_store(&settings_dir, &store);

    Ok(BugReportReceipt {
        report_id,
        delivery: "local_saved".to_string(),
        saved_path: Some(saved_path_str),
        github_issue_url,
        markdown,
    })
}

/// Raporu kullanıcının seçtiği konuma Markdown (.md) veya JSON (.json) olarak kaydeder.
#[command]
pub async fn export_bug_report(
    app: AppHandle,
    report: BugReportSubmission,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let report_id = format!("CRABDL-{}", now_epoch_ms());
    let diagnostics = if report.include_diagnostics {
        Some(build_anonymous_diagnostics(&state).await?)
    } else {
        None
    };
    let markdown = format_bug_report_markdown(&report_id, &report, diagnostics.as_ref());

    let default_name = format!("{}.md", report_id);
    let app_clone = app.clone();
    let picked = tokio::task::spawn_blocking(move || {
        app_clone
            .dialog()
            .file()
            .set_file_name(&default_name)
            .add_filter("Markdown Raporu", &["md"])
            .add_filter("JSON Raporu", &["json"])
            .blocking_save_file()
            .map(|p| p.to_string())
    })
    .await
    .map_err(|e| format!("Kaydetme penceresi hatası: {}", e))?;

    let Some(target) = picked else {
        return Ok(None);
    };

    if target.to_lowercase().ends_with(".json") {
        let bundle = serde_json::json!({
            "report_id": report_id,
            "submission": report,
            "diagnostics": diagnostics,
            "markdown": markdown
        });
        let json = serde_json::to_string_pretty(&bundle)
            .map_err(|e| format!("JSON hatası: {}", e))?;
        fs::write(&target, json).map_err(|e| format!("Dosya yazılamadı: {}", e))?;
    } else {
        fs::write(&target, markdown).map_err(|e| format!("Dosya yazılamadı: {}", e))?;
    }

    Ok(Some(target))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_markdown_report_and_scrubs_pii() {
        let sub = BugReportSubmission {
            category: "download".into(),
            severity: "high".into(),
            title: "4K indirme yarıda kesiliyor".into(),
            description: r"Dosya C:\Users\Zeynep\Downloads\test.mp4 konumunda takıldı.".into(),
            steps_to_reproduce: "1. Linki yapıştır\n2. 4K seç".into(),
            include_diagnostics: true,
        };
        let diag = AnonymousDiagnostics {
            report_schema_version: 1,
            generated_at_ms: 1700000000000,
            app_version: "0.3.0".into(),
            settings_schema_version: 4,
            os: "windows".into(),
            arch: "x86_64".into(),
            cpu_cores: 8,
            language: "tr".into(),
            theme: "dark".into(),
            concurrent_downloads: 3,
            sponsorblock_enabled: true,
            subtitles_enabled: false,
            proxy_configured: false,
            rate_limit_configured: false,
            bridge_enabled: true,
            ytdlp_source: "bundled".into(),
            ytdlp_version: Some("2026.03.13".into()),
            ffmpeg_source: "bundled".into(),
            ffmpeg_version: Some("ffmpeg version 8.1".into()),
            active_downloads: 1,
            active_trims: 0,
            history_count: 14,
            recent_logs: vec![],
        };

        let md = format_bug_report_markdown("UPD-123", &sub, Some(&diag));
        assert!(md.contains("UPD-123"));
        assert!(!md.contains("Zeynep"));
        assert!(md.contains("<USER>"));
        assert!(md.contains("v0.3.0"));
        assert!(!md.contains('—'));
    }

    #[test]
    fn builds_valid_github_issue_prefill_url() {
        let url = build_github_issue_url("myorg/myrepo", "Ses hatası", "Detay", "bug").unwrap();
        assert!(url.starts_with("https://github.com/myorg/myrepo/issues/new?"));
        assert!(url.contains("labels=bug"));
        assert!(build_github_issue_url("invalid-repo", "t", "b", "bug").is_none());
    }

    #[test]
    fn content_hash_normalizes_turkish_case_and_whitespace() {
        let h1 = compute_content_hash("bug", "4K video indirirken hata", "Açıklama metni", "1. Adım");
        let h2 = compute_content_hash(
            "BUG",
            "  4K VIDEO   İNDİRİRKEN HATA  ",
            "AÇIKLAMA   METNİ",
            "1.  Adım",
        );
        assert_eq!(h1, h2);
    }

    #[test]
    fn local_guards_block_duplicate_cooldown_and_daily_limit() {
        let now = 1_800_000_000_000_u64;
        let hash = compute_content_hash("bug", "Test başlığı", "Test açıklaması uzun", "");

        let mut store = LocalReportStore::default();
        store.last_submitted_at_ms = now - 15_000;
        store.recent_submit_timestamps_ms = vec![now - 15_000];
        store.reports.push(StoredBugReport {
            report_id: "CRABDL-1".into(),
            tracking_token: "deadbeef".into(),
            content_hash: hash.clone(),
            category: "bug".into(),
            severity: "high".into(),
            title: "Test başlığı".into(),
            description: "Test açıklaması uzun".into(),
            steps_to_reproduce: String::new(),
            delivery: "remote_api".into(),
            status: "new".into(),
            resolution_note: String::new(),
            saved_path: None,
            github_issue_url: None,
            markdown: String::new(),
            app_version: "0.3.2".into(),
            created_at_ms: now - 15_000,
            updated_at_ms: now - 15_000,
            last_synced_at_ms: Some(now - 15_000),
        });

        // 1. Aynı içerik engellenmeli
        let dup_err = check_local_submission_guards(&store, &hash, now).unwrap_err();
        assert!(dup_err.contains("CRABDL-1"));

        // 2. Farklı içerik 10 dk cooldown nedeniyle engellenmeli (600s - 15s = 585s = 9 dk 45 sn)
        let other_hash = compute_content_hash("bug", "Başka hata", "Farklı bir açıklama", "");
        let cd_err = check_local_submission_guards(&store, &other_hash, now).unwrap_err();
        assert!(cd_err.contains("9 dk 45 sn"));

        // 3. Cooldown geçince (11 dk sonra) ama günlük limit (5) dolduğunda engellenmeli
        store.last_submitted_at_ms = now - 660_000;
        store.recent_submit_timestamps_ms = (0..CLIENT_DAILY_LIMIT)
            .map(|i| now - 660_000 - (i as u64) * 660_000)
            .collect();
        let lim_err = check_local_submission_guards(&store, &other_hash, now).unwrap_err();
        assert!(lim_err.contains("24 saatlik"));
    }
}
