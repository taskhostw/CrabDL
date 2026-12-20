//! Tarayıcı eklentisinden gelen YouTube çerezlerinin yerel, izole saklanması.
//!
//! Çerezler yalnızca `127.0.0.1` köprüsü üzerinden gelir, uygulama veri klasörüne Netscape
//! biçiminde yazılır ve yalnızca yt-dlp `--cookies` bağımsız değişkeniyle kullanılır. Hiçbir
//! zaman ağa gönderilmez, günlüğe veya hata raporuna yazılmaz.
//!
//! Neden eklenti? Chrome 127 ve sonrası çerez veritabanını uygulamaya bağlı şifreyle korur,
//! bu yüzden `yt-dlp --cookies-from-browser chrome` çoğu kurulumda artık çalışmaz. Eklenti
//! `chrome.cookies` API'siyle çerezleri doğrudan ve şifresiz okuyabilir.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub const COOKIE_FILE: &str = "youtube.txt";
const MAX_COOKIES: usize = 300;
const MAX_VALUE_LEN: usize = 4096;

/// Eklentinin `chrome.cookies.getAll` çıktısındaki alanlar.
#[derive(Debug, Clone, Deserialize)]
pub struct BrowserCookie {
    pub name: String,
    pub value: String,
    pub domain: String,
    #[serde(default = "default_path")]
    pub path: String,
    #[serde(default)]
    pub secure: bool,
    #[serde(default, rename = "httpOnly")]
    pub http_only: bool,
    /// Unix saniyesi. Oturum çerezlerinde yoktur.
    #[serde(default, rename = "expirationDate")]
    pub expiration_date: Option<f64>,
}

fn default_path() -> String {
    "/".to_string()
}

#[derive(Debug, Clone, Serialize, Default, PartialEq, Eq)]
pub struct CookieStatus {
    /// Çerez dosyası var mı?
    pub present: bool,
    /// Dosyadaki çerez sayısı.
    pub count: u32,
    /// Hesap oturumu (SID/SAPISID gibi) görünüyor mu?
    pub signed_in: bool,
    /// Son güncelleme (Unix milisaniye), yoksa 0.
    pub updated_at: u64,
}

/// Çerez klasörü: `<app_data>/cookies`.
pub fn cookie_dir(app_data: &Path) -> PathBuf {
    app_data.join("cookies")
}

pub fn cookie_file(app_data: &Path) -> PathBuf {
    cookie_dir(app_data).join(COOKIE_FILE)
}

fn domain_allowed(domain: &str) -> bool {
    let d = domain.trim().trim_start_matches('.').to_ascii_lowercase();
    d == "youtube.com" || d.ends_with(".youtube.com")
}

fn field_safe(s: &str) -> bool {
    !s.contains(['\t', '\r', '\n', '\0'])
}

/// Yalnızca YouTube alan adlı, güvenli biçimli çerezleri Netscape dosya metnine çevirir.
/// Dönüş: (dosya metni, yazılan çerez sayısı).
pub fn to_netscape(cookies: &[BrowserCookie]) -> (String, usize) {
    let mut out = String::from(
        "# Netscape HTTP Cookie File\n# Written locally by CrabDL. Do not share this file.\n\n",
    );
    let mut written = 0usize;
    for c in cookies.iter().take(MAX_COOKIES * 2) {
        if written >= MAX_COOKIES {
            break;
        }
        if !domain_allowed(&c.domain)
            || c.name.trim().is_empty()
            || c.value.len() > MAX_VALUE_LEN
            || !field_safe(&c.name)
            || !field_safe(&c.value)
            || !field_safe(&c.domain)
            || !c.path.starts_with('/')
            || !field_safe(&c.path)
        {
            continue;
        }
        let domain = c.domain.trim();
        let include_sub = domain.starts_with('.');
        let expiry = c
            .expiration_date
            .filter(|e| e.is_finite() && *e > 0.0)
            .map(|e| e as i64)
            .unwrap_or(0);
        out.push_str(&format!(
            "{}{}\t{}\t{}\t{}\t{}\t{}\t{}\n",
            if c.http_only { "#HttpOnly_" } else { "" },
            domain,
            if include_sub { "TRUE" } else { "FALSE" },
            c.path,
            if c.secure { "TRUE" } else { "FALSE" },
            expiry,
            c.name,
            c.value
        ));
        written += 1;
    }
    (out, written)
}

/// Hesap oturumunu gösteren çerezlerden en az biri var mı?
pub fn looks_signed_in(netscape: &str) -> bool {
    const AUTH: [&str; 5] = ["SAPISID", "__Secure-3PSID", "__Secure-1PSID", "SID", "LOGIN_INFO"];
    netscape.lines().any(|line| {
        let line = line.trim_start_matches("#HttpOnly_");
        if line.starts_with('#') {
            return false;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        cols.len() >= 7 && AUTH.contains(&cols[5]) && !cols[6].is_empty()
    })
}

fn count_cookies(netscape: &str) -> u32 {
    netscape
        .lines()
        .filter(|l| {
            let l = l.trim_start_matches("#HttpOnly_");
            !l.trim().is_empty() && !l.starts_with('#') && l.split('\t').count() >= 7
        })
        .count() as u32
}

/// Dosyayı önce geçici adla yazıp yeniden adlandırır, yarım yazılmış dosya kalmaz.
pub fn store(app_data: &Path, netscape: &str) -> Result<(), String> {
    let dir = cookie_dir(app_data);
    fs::create_dir_all(&dir).map_err(|e| format!("Çerez klasörü oluşturulamadı: {}", e))?;
    let target = dir.join(COOKIE_FILE);
    let tmp = dir.join(format!("{}.tmp", COOKIE_FILE));
    fs::write(&tmp, netscape).map_err(|e| format!("Çerez dosyası yazılamadı: {}", e))?;
    fs::rename(&tmp, &target).map_err(|e| format!("Çerez dosyası yerleştirilemedi: {}", e))
}

pub fn status(app_data: &Path) -> CookieStatus {
    let path = cookie_file(app_data);
    let Ok(text) = fs::read_to_string(&path) else {
        return CookieStatus::default();
    };
    let updated_at = fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    CookieStatus {
        present: true,
        count: count_cookies(&text),
        signed_in: looks_signed_in(&text),
        updated_at,
    }
}

/// Paylaşılan dosyayı siler. Yoksa sorun değildir.
pub fn clear(app_data: &Path) -> Result<(), String> {
    let path = cookie_file(app_data);
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Çerez dosyası silinemedi: {}", e)),
    }
}

/// yt-dlp çıkışta çerez dosyasını geri yazar. Eşzamanlı indirmeler aynı dosyayı bozmasın diye
/// her çalıştırmaya özel bir kopya verilir. Dosya yoksa `None` döner.
pub fn prepare_run_copy(app_data: &Path, run_id: &str) -> Option<PathBuf> {
    let src = cookie_file(app_data);
    if !src.is_file() {
        return None;
    }
    let safe: String = run_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .take(40)
        .collect();
    let dst = cookie_dir(app_data).join(format!("run-{}-{}.txt", safe, std::process::id()));
    fs::copy(&src, &dst).ok()?;
    Some(dst)
}

pub fn remove_run_copy(path: &Path) {
    let _ = fs::remove_file(path);
}

/// Önceki oturumdan kalmış çalıştırma kopyalarını temizler (uygulama başlangıcında).
pub fn sweep_stale_copies(app_data: &Path) {
    let Ok(entries) = fs::read_dir(cookie_dir(app_data)) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with("run-") && name.ends_with(".txt") {
            let _ = fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cookie(name: &str, domain: &str) -> BrowserCookie {
        BrowserCookie {
            name: name.into(),
            value: "v".into(),
            domain: domain.into(),
            path: "/".into(),
            secure: true,
            http_only: false,
            expiration_date: Some(1_900_000_000.5),
        }
    }

    #[test]
    fn writes_netscape_lines_and_drops_foreign_domains() {
        let mut http_only = cookie("SAPISID", ".youtube.com");
        http_only.http_only = true;
        let list = vec![
            http_only,
            cookie("PREF", "www.youtube.com"),
            cookie("evil", ".example.com"),
            cookie("alsoevil", "notyoutube.com"),
        ];
        let (text, n) = to_netscape(&list);
        assert_eq!(n, 2);
        assert!(text.starts_with("# Netscape HTTP Cookie File"));
        assert!(text.contains("#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t1900000000\tSAPISID\tv\n"));
        assert!(text.contains("www.youtube.com\tFALSE\t/\tTRUE\t1900000000\tPREF\tv\n"));
        assert!(!text.contains("example.com") && !text.contains("notyoutube"));
    }

    #[test]
    fn rejects_values_that_could_break_the_file_format() {
        let mut bad = cookie("x", ".youtube.com");
        bad.value = "a\tb".into();
        let mut bad2 = cookie("y", ".youtube.com");
        bad2.value = "line\nbreak".into();
        let mut bad3 = cookie("z", ".youtube.com");
        bad3.path = "nopath".into();
        let (_, n) = to_netscape(&[bad, bad2, bad3]);
        assert_eq!(n, 0);
    }

    #[test]
    fn session_cookies_get_zero_expiry() {
        let mut c = cookie("YSC", ".youtube.com");
        c.expiration_date = None;
        let (text, _) = to_netscape(&[c]);
        assert!(text.contains("\tTRUE\t0\tYSC\tv"));
    }

    #[test]
    fn detects_signed_in_state() {
        let (anon, _) = to_netscape(&[cookie("PREF", ".youtube.com"), cookie("YSC", ".youtube.com")]);
        assert!(!looks_signed_in(&anon));
        let (auth, _) = to_netscape(&[cookie("__Secure-3PSID", ".youtube.com")]);
        assert!(looks_signed_in(&auth));
    }

    #[test]
    fn store_status_copy_and_clear_roundtrip() {
        let dir = std::env::temp_dir().join(format!("upd-cookie-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(status(&dir), CookieStatus::default());
        assert!(prepare_run_copy(&dir, "t1").is_none());

        let (text, _) = to_netscape(&[cookie("SAPISID", ".youtube.com"), cookie("PREF", ".youtube.com")]);
        store(&dir, &text).unwrap();
        let st = status(&dir);
        assert!(st.present && st.signed_in);
        assert_eq!(st.count, 2);

        let copy = prepare_run_copy(&dir, "task/1").unwrap();
        assert!(copy.is_file());
        assert_ne!(copy, cookie_file(&dir));
        sweep_stale_copies(&dir);
        assert!(!copy.exists());

        clear(&dir).unwrap();
        assert!(!status(&dir).present);
        clear(&dir).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }
}
