use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_LOG_ENTRIES: usize = 60;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AppLogEntry {
    pub timestamp_ms: u64,
    pub level: String, // "error" | "warn" | "info"
    pub module: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AnonymousDiagnostics {
    pub report_schema_version: u32,
    pub generated_at_ms: u64,
    pub app_version: String,
    pub settings_schema_version: u32,
    pub os: String,
    pub arch: String,
    pub cpu_cores: usize,
    pub language: String,
    pub theme: String,
    pub concurrent_downloads: u32,
    pub sponsorblock_enabled: bool,
    pub subtitles_enabled: bool,
    pub proxy_configured: bool,
    pub rate_limit_configured: bool,
    pub bridge_enabled: bool,
    pub ytdlp_source: String,
    pub ytdlp_version: Option<String>,
    pub ffmpeg_source: String,
    pub ffmpeg_version: Option<String>,
    pub active_downloads: usize,
    pub active_trims: usize,
    pub history_count: usize,
    pub recent_logs: Vec<AppLogEntry>,
}

pub fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Kişisel bilgileri (kullanıcı adı içeren dosya yolları, proxy şifreleri, uzun tokenlar)
/// otomatik olarak maskeler. Anonim sistem tanılaması öncesi zorunlu filtredir.
pub fn scrub_pii(input: &str) -> String {
    let mut out = input.to_string();

    // Windows kullanıcı yolları: C:\Users\Ahmet\... veya C:/Users/Ahmet/...
    if let Ok(re) = Regex::new(r"(?i)([A-Z]:[\\/]+Users[\\/]+)([^\\/\s]+)") {
        out = re.replace_all(&out, "${1}<USER>").to_string();
    }

    // macOS / Linux kullanıcı yolları: /Users/name/... veya /home/name/...
    if let Ok(re) = Regex::new(r"(/(?:Users|home)/)([^/\s]+)") {
        out = re.replace_all(&out, "${1}<USER>").to_string();
    }

    // Proxy kimlik bilgileri: http://user:pass@host -> http://<REDACTED>@host
    if let Ok(re) = Regex::new(r"(?i)((?:https?|socks5h?)://)([^@\s/]+)@") {
        out = re.replace_all(&out, "${1}<REDACTED>@").to_string();
    }

    // Uzun hex anahtarlar / tokenlar (32+ karakter)
    if let Ok(re) = Regex::new(r"\b[0-9a-fA-F]{32,}\b") {
        out = re.replace_all(&out, "<TOKEN>").to_string();
    }

    // Uzunluk sınırı
    if out.chars().count() > 400 {
        out = out.chars().take(400).collect::<String>() + "...";
    }

    out
}

/// Bellek içi halka tampona (ring buffer) anonimleştirilmiş olay kaydı ekler.
pub fn push_log(buffer: &mut VecDeque<AppLogEntry>, level: &str, module: &str, message: &str) {
    let entry = AppLogEntry {
        timestamp_ms: now_epoch_ms(),
        level: level.to_string(),
        module: module.to_string(),
        message: scrub_pii(message),
    };
    buffer.push_front(entry);
    while buffer.len() > MAX_LOG_ENTRIES {
        buffer.pop_back();
    }
}

const CRASH_LOG: &str = "crash.log";
const CRASH_LOG_MAX_BYTES: u64 = 64 * 1024;

/// Panikleri `crash.log` dosyasına (PII maskeli) yazar. Pencere altsistemi olmayan `windows`
/// uygulamasında konsol görünmediği için aksi halde panik izi kaybolurdu.
pub fn install_panic_hook(app_data: std::path::PathBuf) {
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info
            .location()
            .map(|l| format!("{}:{}", l.file(), l.line()))
            .unwrap_or_else(|| "?".to_string());
        let payload = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "bilinmeyen panik".to_string());
        let line = format!(
            "[{}] panic at {}: {}\n",
            now_epoch_ms(),
            location,
            scrub_pii(&payload)
        );
        let path = app_data.join(CRASH_LOG);
        let too_big = std::fs::metadata(&path)
            .map(|m| m.len() > CRASH_LOG_MAX_BYTES)
            .unwrap_or(false);
        if too_big {
            let _ = std::fs::remove_file(&path);
        }
        let _ = std::fs::create_dir_all(&app_data);
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
            use std::io::Write;
            let _ = f.write_all(line.as_bytes());
        }
        default_hook(info);
    }));
}

/// Önceki oturumdan kalan panik kayıtlarını döndürür ve dosyayı `crash.prev.log` yapar.
pub fn take_previous_crash(app_data: &std::path::Path) -> Option<String> {
    let path = app_data.join(CRASH_LOG);
    let text = std::fs::read_to_string(&path).ok()?;
    let _ = std::fs::rename(&path, app_data.join("crash.prev.log"));
    let trimmed = text.trim();
    if trimmed.is_empty() {
        None
    } else {
        // Hata raporunda yer kaplamasın diye yalnızca son satırlar
        let tail: Vec<&str> = trimmed.lines().rev().take(5).collect();
        Some(tail.into_iter().rev().collect::<Vec<_>>().join(" | "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrubs_windows_unix_paths_proxy_creds_and_hex_tokens() {
        let raw = r"Hata: C:\Users\Mehmet\Downloads\video.mp4 okunamadı, proxy http://admin:s3cr3t@127.0.0.1:8080, token 0123456789abcdef0123456789abcdef0123456789abcdef";
        let scrubbed = scrub_pii(raw);

        assert!(!scrubbed.contains("Mehmet"));
        assert!(scrubbed.contains(r"C:\Users\<USER>\Downloads\video.mp4"));
        assert!(!scrubbed.contains("admin:s3cr3t"));
        assert!(scrubbed.contains("http://<REDACTED>@127.0.0.1:8080"));
        assert!(!scrubbed.contains("0123456789abcdef"));
        assert!(scrubbed.contains("<TOKEN>"));

        let unix = scrub_pii("/home/ayse/Music/track.mp3 and /Users/ali/Movies/a.mp4");
        assert!(!unix.contains("ayse"));
        assert!(!unix.contains("ali"));
        assert!(unix.contains("/home/<USER>/Music/track.mp3"));
        assert!(unix.contains("/Users/<USER>/Movies/a.mp4"));
    }

    #[test]
    fn enforces_ring_buffer_limit() {
        let mut buf = VecDeque::new();
        for i in 0..(MAX_LOG_ENTRIES + 12) {
            push_log(&mut buf, "error", "download", &format!("err {}", i));
        }
        assert_eq!(buf.len(), MAX_LOG_ENTRIES);
        assert_eq!(buf.front().unwrap().message, format!("err {}", MAX_LOG_ENTRIES + 11));
    }
}
