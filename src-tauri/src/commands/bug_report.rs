use crate::core::binaries::{probe_binary_version, resolve_binary};
use crate::core::diagnostics::{now_epoch_ms, scrub_pii, AnonymousDiagnostics};
use crate::core::report_crypto::encrypt_report_payload;
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{command, AppHandle, State};

fn builtin_report_endpoint() -> String {
    const SEGMENTS: [&str; 4] = [
        "https://",
        "crabdl-reports",
        ".crabdl-edge.workers.dev",
        "/v1/reports",
    ];
    SEGMENTS.concat()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BugReportSubmission {
    pub category: String,    // "bug" | "download" | "improvement" | "performance"
    pub severity: String,    // "low" | "medium" | "high" | "critical"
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
    let ffmpeg_short = ffmpeg_version.map(|v| v.split_whitespace().take(3).collect::<Vec<_>>().join(" "));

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
    md.push_str(&format!("# [{}] {}\n\n", sub.category.to_uppercase(), scrub_pii(sub.title.trim())));
    md.push_str(&format!("- **Rapor Kimliği:** `{}`\n", report_id));
    md.push_str(&format!("- **Kategori:** `{}`\n", sub.category));
    md.push_str(&format!("- **Önem Derecesi:** `{}`\n\n", sub.severity));

    md.push_str("## Açıklama\n\n");
    md.push_str(&scrub_pii(sub.description.trim()));
    md.push_str("\n\n");

    if !sub.steps_to_reproduce.trim().is_empty() {
        md.push_str("## Yeniden Oluşturma Adımları\n\n");
        md.push_str(&scrub_pii(sub.steps_to_reproduce.trim()));
        md.push_str("\n\n");
    }

    if let Some(d) = diag {
        md.push_str("## Anonim Sistem Tanılaması\n\n");
        md.push_str("| Alan | Değer |\n|---|---|\n");
        md.push_str(&format!("| Uygulama Sürümü | v{} (ayar şeması v{}) |\n", d.app_version, d.settings_schema_version));
        md.push_str(&format!("| İşletim Sistemi / Mimari | {} / {} ({} çekirdek) |\n", d.os, d.arch, d.cpu_cores));
        md.push_str(&format!("| Dil / Tema | {} / {} |\n", d.language, d.theme));
        md.push_str(&format!("| yt-dlp | {} ({}) |\n", d.ytdlp_version.as_deref().unwrap_or("yok"), d.ytdlp_source));
        md.push_str(&format!("| FFmpeg | {} ({}) |\n", d.ffmpeg_version.as_deref().unwrap_or("yok"), d.ffmpeg_source));
        md.push_str(&format!("| Eşzamanlı / SponsorBlock / Altyazı | {} / {} / {} |\n", d.concurrent_downloads, d.sponsorblock_enabled, d.subtitles_enabled));
        md.push_str(&format!("| Proxy / Hız Limiti / Köprü | {} / {} / {} |\n", d.proxy_configured, d.rate_limit_configured, d.bridge_enabled));
        md.push_str(&format!("| Aktif İndirme / Kırpma / Geçmiş | {} / {} / {} |\n\n", d.active_downloads, d.active_trims, d.history_count));

        if !d.recent_logs.is_empty() {
            md.push_str("### Son Hata ve Olay Kayıtları (Anonimleştirilmiş)\n\n```text\n");
            for entry in d.recent_logs.iter().take(15) {
                md.push_str(&format!("[{}] [{}] {}\n", entry.level.to_uppercase(), entry.module, entry.message));
            }
            md.push_str("```\n");
        }
    }

    md
}

pub fn build_github_issue_url(repo: &str, title: &str, body_md: &str, category: &str) -> Option<String> {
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

    // URL uzunluk sınırını aşmamak için gövdeyi güvenli boyutta tut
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

    let report_id = format!("CRABDL-{}", now_epoch_ms());
    let diagnostics = if report.include_diagnostics {
        Some(build_anonymous_diagnostics(&state).await?)
    } else {
        None
    };

    let markdown = format_bug_report_markdown(&report_id, &report, diagnostics.as_ref());

    let (remote_enabled, custom_endpoint, repo, proxy_url, settings_dir) = {
        let s = state
            .settings
            .lock()
            .map_err(|e| format!("Lock hatası: {}", e))?;
        let p = state
            .settings_path
            .lock()
            .map_err(|e| format!("Lock hatası: {}", e))?
            .parent()
            .map(|d| d.to_path_buf())
            .unwrap_or_else(std::env::temp_dir);
        (
            s.bug_report_remote_enabled,
            s.bug_report_endpoint.trim().to_string(),
            s.bug_report_repo.trim().to_string(),
            s.proxy_url.trim().to_string(),
            p,
        )
    };

    let github_issue_url = build_github_issue_url(&repo, &report.title, &markdown, &report.category);

    // 1. Uzak iletim: yerleşik uç nokta (uçtan uca şifreli + sistem proxy kapalı + gömülü WebPKI kökleri)
    //    veya kullanıcının özel olarak yapılandırdığı HTTPS uç noktası.
    let use_builtin = custom_endpoint.is_empty() && remote_enabled;
    let target_endpoint = if use_builtin {
        Some(builtin_report_endpoint())
    } else if !custom_endpoint.is_empty() {
        Some(custom_endpoint.clone())
    } else {
        None
    };

    if let Some(endpoint) = target_endpoint {
        if !endpoint.starts_with("https://") {
            return Err("Rapor uç noktası yalnızca HTTPS olmalıdır.".to_string());
        }

        let raw_payload = serde_json::json!({
            "report_id": report_id,
            "category": report.category,
            "severity": report.severity,
            "title": scrub_pii(report.title.trim()),
            "description": scrub_pii(report.description.trim()),
            "steps_to_reproduce": scrub_pii(report.steps_to_reproduce.trim()),
            "diagnostics": diagnostics,
            "markdown": markdown
        });

        let client = if use_builtin {
            // Yerleşik rapor iletimi: sistem proxy'sini ve işletim sistemi kök sertifika deposunu atlar
            // (Charles/Fiddler benzeri yerel MITM araçlarına karşı yalnızca gömülü WebPKI köklerini kabul eder).
            reqwest::Client::builder()
                .user_agent("Mozilla/5.0")
                .no_proxy()
                .https_only(true)
                .redirect(reqwest::redirect::Policy::none())
                .timeout(std::time::Duration::from_secs(15))
                .build()
                .map_err(|e| format!("HTTP istemcisi başlatılamadı: {}", e))?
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
            // Discord Webhook uyumlu gövde (2000 karakter sınırı)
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

        if !resp.status().is_success() {
            return Err(format!(
                "Rapor sunucusu hata döndü (HTTP {}). Dosya olarak dışa aktarabilirsiniz.",
                resp.status()
            ));
        }

        return Ok(BugReportReceipt {
            report_id,
            delivery: "remote_api".to_string(),
            saved_path: None,
            github_issue_url: if use_builtin { None } else { github_issue_url },
            markdown,
        });
    }

    // 2. Uzak sunucu yapılandırılmamışsa yerel rapor klasörüne güvenli JSON paketi kaydet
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
    fs::write(&file_path, serialized)
        .map_err(|e| format!("Rapor dosyası yazılamadı: {}", e))?;

    Ok(BugReportReceipt {
        report_id,
        delivery: "local_saved".to_string(),
        saved_path: Some(file_path.to_string_lossy().to_string()),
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
}
