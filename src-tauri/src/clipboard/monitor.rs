use crate::state::AppState;
use serde::Serialize;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ClipboardDetectedPayload {
    pub url: String,
    pub source: String,
}

/// URL'nin desteklenen bir YouTube veya Spotify bağlantısı olup olmadığını kontrol eder.
pub fn detect_url_type(raw: &str) -> Option<&'static str> {
    let text = raw.trim();
    if text.is_empty() || text.contains('\n') || text.len() > 2048 {
        return None;
    }

    let lower = text.to_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return None;
    }

    if lower.contains("youtube.com/watch")
        || lower.contains("youtube.com/playlist")
        || lower.contains("youtube.com/shorts/")
        || lower.contains("music.youtube.com/watch")
        || lower.contains("music.youtube.com/playlist")
        || lower.contains("music.youtube.com/browse/mpreb_")
        || lower.contains("music.youtube.com/browse/vl")
        || lower.contains("youtu.be/")
    {
        Some("youtube")
    } else if lower.contains("open.spotify.com/")
        && (lower.contains("/playlist/")
            || lower.contains("/album/")
            || lower.contains("/track/")
            || lower.contains("/search/"))
    {
        Some("spotify")
    } else {
        None
    }
}

/// Arka plan pano izleyicisini başlatır.
/// - Uygulama başlarken panoda halihazırda bulunan linki tekrar tetiklemez.
/// - `settings.clipboard_monitor` kapalıysa panoyu okumaz.
/// - Aynı URL'yi arka arkaya birden fazla kez emit etmez.
pub fn spawn_monitor(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut last_seen: Option<String> = app
            .clipboard()
            .read_text()
            .ok()
            .map(|s| s.trim().to_string());

        let mut interval = tokio::time::interval(Duration::from_millis(1500));

        loop {
            interval.tick().await;

            let enabled = {
                let state = app.state::<AppState>();
                state
                    .settings
                    .lock()
                    .map(|s| s.clipboard_monitor)
                    .unwrap_or(false)
            };

            if !enabled {
                continue;
            }

            let Ok(text) = app.clipboard().read_text() else {
                continue;
            };
            let trimmed = text.trim().to_string();

            if trimmed.is_empty() || last_seen.as_deref() == Some(trimmed.as_str()) {
                continue;
            }

            last_seen = Some(trimmed.clone());

            if let Some(source) = detect_url_type(&trimmed) {
                let payload = ClipboardDetectedPayload {
                    url: trimmed,
                    source: source.to_string(),
                };
                let _ = app.emit("clipboard-detected", &payload);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_youtube_and_spotify_variants() {
        assert_eq!(
            detect_url_type("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
            Some("youtube")
        );
        assert_eq!(
            detect_url_type("https://youtu.be/dQw4w9WgXcQ"),
            Some("youtube")
        );
        assert_eq!(
            detect_url_type("https://www.youtube.com/shorts/abc123"),
            Some("youtube")
        );
        assert_eq!(
            detect_url_type("https://music.youtube.com/playlist?list=PL123"),
            Some("youtube")
        );
        assert_eq!(
            detect_url_type("https://music.youtube.com/browse/MPREb_VceAEe91Du9"),
            Some("youtube")
        );
        assert_eq!(
            detect_url_type("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M"),
            Some("spotify")
        );
        assert_eq!(
            detect_url_type("https://open.spotify.com/intl-tr/track/4cOdK2wGLETKBW3PvgPWqT"),
            Some("spotify")
        );
        assert_eq!(
            detect_url_type("https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3"),
            Some("spotify")
        );
        assert_eq!(
            detect_url_type("https://open.spotify.com/search/3%20H%C3%BCrel%20-%20Sana%20De%C4%9Fmez"),
            Some("spotify")
        );
    }

    #[test]
    fn rejects_non_media_or_multiline_text() {
        assert_eq!(detect_url_type("merhaba dünya"), None);
        assert_eq!(detect_url_type("https://example.com/watch"), None);
        assert_eq!(
            detect_url_type("https://youtu.be/abc\nhttps://youtu.be/def"),
            None
        );
    }
}
