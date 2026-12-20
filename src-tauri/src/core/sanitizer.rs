/// Windows, macOS ve Linux dosya sistemleri için güvenli dosya/klasör adı sanitizasyonu.
///
/// - Yasaklı karakterleri (`< > : " / \ | ? *`) tire/alt çizgi ile değiştirir.
/// - Kontrol karakterlerini (`0x00..=0x1F`, `0x7F`) siler.
/// - Windows ayrılmış cihaz adlarını (`CON`, `PRN`, `AUX`, `NUL`, `COM1`-`COM9`, `LPT1`-`LPT9`) korur.
/// - UTF-8 karakter sınırlarını bozmadan `max_len` karakterde güvenli keser.
/// - Sondaki nokta ve boşlukları temizler (Windows NTFS kuralı).

const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

pub fn sanitize_filename(raw: &str, max_len: usize) -> String {
    let mut cleaned = String::with_capacity(raw.len().min(max_len));
    let mut prev_space = false;

    for ch in raw.chars() {
        if ch.is_control() {
            continue;
        }
        let mapped = match ch {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_whitespace() => ' ',
            c => c,
        };

        if mapped == ' ' {
            if !prev_space && !cleaned.is_empty() {
                cleaned.push(' ');
                prev_space = true;
            }
        } else {
            cleaned.push(mapped);
            prev_space = false;
        }

        if cleaned.chars().count() >= max_len {
            break;
        }
    }

    let trimmed = cleaned.trim().trim_end_matches('.').trim().to_string();
    if trimmed.is_empty() {
        return "untitled".to_string();
    }

    // Windows ayrılmış isim kontrolü (uzantı öncesi stem'i kontrol et)
    let stem = trimmed.split('.').next().unwrap_or(&trimmed);
    if WINDOWS_RESERVED_NAMES
        .iter()
        .any(|reserved| stem.eq_ignore_ascii_case(reserved))
    {
        return format!("_{}", trimmed);
    }

    trimmed
}

#[allow(dead_code)]
pub fn sanitize_folder_name(raw: &str, max_len: usize) -> String {
    let result = sanitize_filename(raw, max_len);
    if result == "untitled" {
        "Playlist".to_string()
    } else {
        result
    }
}

/// Frontend'den gelen `filename_template` değerini path traversal (`..`, `/`, `\`)
/// ve Windows yasaklı dosya adlarına karşı backend katmanında da korur.
pub fn sanitize_output_template(template: &str, fallback_title: &str) -> String {
    let trimmed = template.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
    {
        return format!(
            "{}.%(ext)s",
            sanitize_filename(fallback_title, 100).replace('%', "%%")
        );
    }

    // `%` yt-dlp çıktı şablonunda özel karakterdir: başlıktaki "%100" gibi metinler `%%` olmalı.
    if let Some(stem) = trimmed.strip_suffix(".%(ext)s") {
        format!("{}.%(ext)s", sanitize_filename(stem, 100).replace('%', "%%"))
    } else {
        sanitize_filename(trimmed, 100).replace('%', "%%")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_windows_forbidden_chars_and_trailing_dots() {
        let s = sanitize_filename("Test: Video/Name? *Bad*...", 100);
        assert_eq!(s, "Test- Video-Name- -Bad-");
    }

    #[test]
    fn preserves_utf8_turkish_characters_and_truncates_safely() {
        let title = "Çok Güzel Şarkılar Öğrenci Playlisti 🎵🔥";
        let s = sanitize_filename(title, 12);
        assert!(s.chars().count() <= 12);
        assert!(s.starts_with("Çok Güzel"));
    }

    #[test]
    fn prefixes_windows_reserved_device_names() {
        assert_eq!(sanitize_filename("CON", 100), "_CON");
        assert_eq!(sanitize_filename("nul.mp4", 100), "_nul.mp4");
        assert_eq!(sanitize_filename("com1", 100), "_com1");
    }

    #[test]
    fn handles_empty_or_dots_only_input() {
        assert_eq!(sanitize_filename("   ...  ", 100), "untitled");
        assert_eq!(sanitize_folder_name("...", 50), "Playlist");
    }

    #[test]
    fn prevents_path_traversal_in_output_template() {
        assert_eq!(
            sanitize_output_template("../../evil.%(ext)s", "Safe Title"),
            "Safe Title.%(ext)s"
        );
        assert_eq!(
            sanitize_output_template("My: Video.%(ext)s", "Fallback"),
            "My- Video.%(ext)s"
        );
        assert_eq!(
            sanitize_output_template("100% Real.%(ext)s", "Fallback"),
            "100%% Real.%(ext)s"
        );
    }
}
