use crate::bridge::BridgeStatus;
use crate::core::binaries::{probe_binary_version, resolve_binary, ResolvedBinary};
use crate::state::{generate_bridge_token, AppState, Settings};
use serde::Serialize;
use std::fs;
use std::path::Path;
use tauri::{command, AppHandle, State};

#[derive(Debug, Clone, Serialize)]
pub struct DiagnosticsInfo {
    pub app_version: String,
    pub settings_schema_version: u32,
    pub os: String,
    pub arch: String,
    pub ytdlp: ResolvedBinary,
    pub ytdlp_version: Option<String>,
    pub ffmpeg: ResolvedBinary,
    pub ffmpeg_version: Option<String>,
    pub active_downloads: usize,
    pub active_trims: usize,
    pub history_count: usize,
    pub bridge_enabled: bool,
    pub bridge_port: u16,
}

/// Ayarları okur.
#[command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<Settings, String> {
    let settings = state
        .settings
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;
    Ok(settings.clone())
}

/// Ayarları normalize ederek kaydeder (memory + atomik disk yazımı).
#[command]
pub async fn save_settings(
    app: AppHandle,
    settings: Settings,
    state: State<'_, AppState>,
) -> Result<Settings, String> {
    let saved = persist_settings(&state, settings)?;
    // Windows ile başlatma kaydı ayarla eşit tutulur
    crate::system::sync_autostart(&app, saved.launch_at_startup);
    Ok(saved)
}

/// Ayarları normalize edip belleğe ve diske yazar. Köprü gibi komut dışı yerlerden de kullanılır.
pub fn persist_settings(state: &AppState, settings: Settings) -> Result<Settings, String> {
    let normalized = settings.migrate();

    {
        let mut current = state
            .settings
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?;
        *current = normalized.clone();
    }

    let path = state
        .settings_path
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?
        .clone();

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Dizin oluşturulamadı: {}", e))?;
    }

    let json = serde_json::to_string_pretty(&normalized)
        .map_err(|e| format!("JSON serialize hatası: {}", e))?;

    // Atomik yazım: önce geçici dosyaya yaz, sonra hedefe taşı
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, &json).map_err(|e| format!("Geçici ayar dosyası yazılamadı: {}", e))?;
    if fs::rename(&tmp_path, &path).is_err() {
        fs::write(&path, &json).map_err(|e| format!("Ayar dosyası yazılamadı: {}", e))?;
        let _ = fs::remove_file(&tmp_path);
    }

    state.notify_settings_changed();
    Ok(normalized)
}

/// Native klasör seçici dialog ile indirme dizini seç (Tokio blocking pool'da).
#[command]
pub async fn select_output_directory(app: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        app_clone
            .dialog()
            .file()
            .blocking_pick_folder()
            .map(|p| p.to_string())
    })
    .await
    .map_err(|e| format!("Klasör seçici hatası: {}", e))
}

/// Kırpıcı için native medya dosyası seçici dialog.
#[command]
pub async fn select_media_file(app: AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || {
        app_clone
            .dialog()
            .file()
            .add_filter(
                "Medya Dosyaları",
                &["mp4", "mkv", "webm", "mov", "avi", "mp3", "m4a", "wav", "flac", "ogg"],
            )
            .blocking_pick_file()
            .map(|p| p.to_string())
    })
    .await
    .map_err(|e| format!("Dosya seçici hatası: {}", e))
}

/// Dosyayı veya klasörü işletim sistemi dosya yöneticisinde açar/seçer.
#[command]
pub async fn open_in_explorer(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.exists() {
        return Err(format!("Yol bulunamadı: {}", path));
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("explorer.exe");
        if target.is_file() {
            cmd.arg(format!("/select,{}", path));
        } else {
            cmd.arg(&path);
        }
        cmd.spawn()
            .map_err(|e| format!("Explorer açılamadı: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if target.is_file() {
            cmd.arg("-R");
        }
        cmd.arg(&path);
        cmd.spawn()
            .map_err(|e| format!("Finder açılamadı: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        let dir = if target.is_file() {
            target.parent().unwrap_or(target)
        } else {
            target
        };
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("Dosya yöneticisi açılamadı: {}", e))?;
    }

    Ok(())
}

/// Sistem, binary çözümü ve sürüm teşhis bilgilerini döndürür (yama/destek kontrolü için).
#[command]
pub async fn get_diagnostics(state: State<'_, AppState>) -> Result<DiagnosticsInfo, String> {
    let ytdlp = resolve_binary("yt-dlp");
    let ffmpeg = resolve_binary("ffmpeg");

    let (ytdlp_version, ffmpeg_version) = tokio::join!(
        probe_binary_version(&ytdlp, &["--version"]),
        probe_binary_version(&ffmpeg, &["-version"])
    );

    let (schema_version, active_downloads, active_trims, history_count, bridge_enabled, bridge_port) = {
        let s = state
            .settings
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?;
        let dl = state
            .active_downloads
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?
            .len();
        let tr = state
            .active_trims
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?
            .len();
        let hist = state
            .history
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?
            .len();
        (s.schema_version, dl, tr, hist, s.bridge_enabled, s.bridge_port)
    };

    Ok(DiagnosticsInfo {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        settings_schema_version: schema_version,
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        ytdlp,
        ytdlp_version,
        ffmpeg,
        ffmpeg_version,
        active_downloads,
        active_trims,
        history_count,
        bridge_enabled,
        bridge_port,
    })
}

/// Tarayıcı eklentisi köprüsünün güncel durumunu ve bağlantı bilgilerini döndürür.
#[command]
pub async fn get_bridge_status(state: State<'_, AppState>) -> Result<BridgeStatus, String> {
    let s = state
        .settings
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;
    Ok(BridgeStatus {
        enabled: s.bridge_enabled,
        port: s.bridge_port,
        endpoint: format!("http://127.0.0.1:{}", s.bridge_port),
        token: s.bridge_token.clone(),
    })
}

/// Arayüzde yakalanan hatayı anonim tanılama günlüğüne ekler (PII maskelenir).
#[command]
pub async fn log_client_error(
    context: String,
    message: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let ctx: String = context.chars().take(40).collect();
    let msg: String = message.chars().take(600).collect();
    state.record_log("error", "ui", &format!("{}: {}", ctx, msg));
    Ok(())
}

/// Tarayıcı köprüsü güvenlik token'ını yeniler ve atomik olarak diske kaydeder.
#[command]
pub async fn regenerate_bridge_token(state: State<'_, AppState>) -> Result<Settings, String> {
    let updated = {
        let mut s = state
            .settings
            .lock()
            .map_err(|e| format!("Lock error: {}", e))?;
        s.bridge_token = generate_bridge_token();
        s.clone()
    };

    let path = state
        .settings_path
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?
        .clone();

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Dizin oluşturulamadı: {}", e))?;
    }
    let json = serde_json::to_string_pretty(&updated)
        .map_err(|e| format!("JSON serialize hatası: {}", e))?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, &json).map_err(|e| format!("Geçici ayar dosyası yazılamadı: {}", e))?;
    if fs::rename(&tmp_path, &path).is_err() {
        fs::write(&path, &json).map_err(|e| format!("Ayar dosyası yazılamadı: {}", e))?;
        let _ = fs::remove_file(&tmp_path);
    }

    Ok(updated)
}

/// Settings dosyasını diskten yükler ve eski şemaları otomatik migrate eder.
pub fn load_settings_from_disk(path: &Path) -> Settings {
    if path.exists() {
        match fs::read_to_string(path) {
            Ok(content) => match serde_json::from_str::<Settings>(&content) {
                Ok(settings) => return settings.migrate(),
                Err(e) => eprintln!("Settings parse hatası: {}, default kullanılıyor", e),
            },
            Err(e) => eprintln!("Settings okuma hatası: {}, default kullanılıyor", e),
        }
    }
    Settings::default()
}
