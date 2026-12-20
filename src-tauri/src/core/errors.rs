//! yt-dlp hata metinlerini ekranda anlamlı bir koda çevirir.
//!
//! Arayüz, ham İngilizce yt-dlp çıktısı yerine bu kodlara göre yerelleştirilmiş bir açıklama ve
//! yönlendirme gösterir. Ham metin yine de ipucu olarak saklanır.

use serde::Serialize;

/// Arayüze yapılandırılmış hata taşır. `code` yerelleştirme anahtarıdır (`queue.err.<code>`),
/// `message` ham ve temizlenmiş teknik ayrıntıdır (ipucu olarak gösterilir).
#[derive(Debug, Clone, Serialize)]
pub struct ApiError {
    pub code: String,
    pub message: String,
    pub needs_cookies: bool,
}

impl ApiError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
            needs_cookies: false,
        }
    }

    /// yt-dlp hata çıktısından sınıflandırılmış hata üretir.
    pub fn from_ytdlp(raw: &str) -> Self {
        let class = classify_error(raw);
        Self {
            code: class.code.to_string(),
            message: clean_ytdlp_message(raw),
            needs_cookies: class.needs_cookies,
        }
    }
}

/// `ERROR: [youtube] abc123: ` gibi önekleri atar, kullanıcıya okunur ayrıntı bırakır.
pub fn clean_ytdlp_message(raw: &str) -> String {
    let line = raw
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .rev()
        .find(|l| l.to_ascii_uppercase().starts_with("ERROR"))
        .or_else(|| raw.lines().map(str::trim).filter(|l| !l.is_empty()).last())
        .unwrap_or("");
    let mut s = line.trim_start_matches("ERROR:").trim().to_string();
    // "[youtube] dQw4w9WgXcQ: Mesaj" -> "Mesaj"
    if s.starts_with('[') {
        if let Some(end) = s.find("]") {
            let rest = s[end + 1..].trim_start();
            if let Some((_, after)) = rest.split_once(": ") {
                s = after.trim().to_string();
            } else {
                s = rest.to_string();
            }
        }
    }
    // Çok uzun yönlendirme metinlerini kısalt
    if s.chars().count() > 240 {
        s = s.chars().take(240).collect::<String>() + "...";
    }
    s
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ErrorClass {
    /// Kararlı kod: `private`, `unavailable`, `terminated`, `age_restricted`, `members_only`,
    /// `bot_check`, `geo_blocked`, `copyright`, `live_pending`, `rate_limited`, `network`,
    /// `disk_full`, `postprocess`, `unknown`.
    pub code: &'static str,
    /// Aynı isteği olduğu gibi tekrar denemek anlamlı mı? "Hataları dene" yalnızca bunları alır.
    pub retryable: bool,
    /// Tarayıcı çerezleriyle (oturum açmış hesap) çözülebilir mi?
    pub needs_cookies: bool,
}

const fn class(code: &'static str, retryable: bool, needs_cookies: bool) -> ErrorClass {
    ErrorClass {
        code,
        retryable,
        needs_cookies,
    }
}

/// Ham yt-dlp/ffmpeg hata metnini sınıflandırır. Karşılaştırma büyük/küçük harfe duyarsızdır.
pub fn classify_error(raw: &str) -> ErrorClass {
    let t = raw.to_lowercase().replace('\u{2019}', "'");

    // Hesap kapatılmış: kalıcı. "unavailable" genel kalıbından önce bakılmalı.
    if t.contains("account associated with this video has been terminated")
        || t.contains("account has been terminated")
    {
        return class("terminated", false, false);
    }
    if t.contains("private video") || t.contains("this video is private") {
        return class("private", false, true);
    }
    if t.contains("confirm your age")
        || t.contains("age-restricted")
        || t.contains("age restricted")
        || t.contains("inappropriate for some users")
    {
        return class("age_restricted", false, true);
    }
    if t.contains("members-only")
        || t.contains("members only")
        || t.contains("join this channel")
    {
        return class("members_only", false, true);
    }
    if t.contains("not a bot") || t.contains("confirm you're not a bot") {
        return class("bot_check", true, true);
    }
    if t.contains("copyright") {
        return class("copyright", false, false);
    }
    if t.contains("not available in your country")
        || t.contains("blocked it in your country")
        || t.contains("geo restrict")
        || t.contains("geo-restrict")
    {
        return class("geo_blocked", false, false);
    }
    if t.contains("live event will begin")
        || t.contains("premieres in")
        || t.contains("this live event")
    {
        return class("live_pending", true, false);
    }
    if t.contains("429") || t.contains("too many requests") {
        return class("rate_limited", true, false);
    }
    if t.contains("no space left")
        || t.contains("errno 28")
        || t.contains("not enough space")
        || t.contains("disk full")
    {
        return class("disk_full", true, false);
    }
    if t.contains("video unavailable")
        || t.contains("this video is not available")
        || t.contains("this video is unavailable")
        || t.contains("no longer available")
        || t.contains("has been removed")
        || t.contains("does not exist")
    {
        return class("unavailable", false, false);
    }
    if t.contains("timed out")
        || t.contains("connection reset")
        || t.contains("connection aborted")
        || t.contains("network is unreachable")
        || t.contains("getaddrinfo")
        || t.contains("name or service not known")
        || t.contains("temporary failure")
        || t.contains("remote end closed")
        || t.contains("ssl")
        || t.contains("winerror 100")
        || t.contains("unable to download webpage")
    {
        return class("network", true, false);
    }
    if t.contains("postprocess") || t.contains("ffmpeg") || t.contains("merger") {
        return class("postprocess", true, false);
    }
    class("unknown", true, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_error_cleans_ytdlp_prefixes() {
        let e = ApiError::from_ytdlp(
            "WARNING: x\nERROR: [youtube] MfJdwY9R4SA: Private video. Sign in if you've been granted access",
        );
        assert_eq!(e.code, "private");
        assert!(e.needs_cookies);
        assert_eq!(e.message, "Private video. Sign in if you've been granted access");

        let plain = ApiError::from_ytdlp("Unable to connect to proxy");
        assert_eq!(plain.message, "Unable to connect to proxy");
        let long = ApiError::from_ytdlp(&"x".repeat(500));
        assert!(long.message.chars().count() <= 243);
    }

    #[test]
    fn classifies_the_errors_seen_in_real_playlists() {
        let private = classify_error(
            "ERROR: [youtube] MfJdwY9R4SA: Private video. If the owner of this video has granted you access, please sign in. Use --cookies-from-browser or --cookies",
        );
        assert_eq!(private.code, "private");
        assert!(private.needs_cookies && !private.retryable);

        let gone = classify_error(
            "ERROR: [youtube] e_KtYquBHLM: Video unavailable. This video is no longer available because the YouTube account associated with this video has been terminated.",
        );
        assert_eq!(gone.code, "terminated");
        assert!(!gone.retryable && !gone.needs_cookies);

        let na = classify_error("ERROR: [youtube] 1dkD34q07aw: Video unavailable. This video is not available");
        assert_eq!(na.code, "unavailable");
        assert!(!na.retryable);
    }

    #[test]
    fn transient_failures_stay_retryable() {
        assert_eq!(classify_error("HTTP Error 429: Too Many Requests").code, "rate_limited");
        assert!(classify_error("HTTP Error 429: Too Many Requests").retryable);
        assert_eq!(classify_error("<urlopen error [WinError 10054]>").code, "network");
        assert_eq!(classify_error("Read timed out.").code, "network");
        assert_eq!(classify_error("something odd").code, "unknown");
        assert!(classify_error("something odd").retryable);
    }

    #[test]
    fn cookie_solvable_cases_are_flagged() {
        for raw in [
            "Sign in to confirm your age. This video may be inappropriate for some users.",
            "Sign in to confirm you\u{2019}re not a bot",
            "This video is available to this channel's members only",
        ] {
            assert!(classify_error(raw).needs_cookies, "{raw}");
        }
    }
}
