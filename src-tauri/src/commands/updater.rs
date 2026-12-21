use crate::commands::engine::download_and_install_component;
use crate::core::binaries::{
    ensure_writable_copy, hidden_command, probe_binary_version, resolve_binary,
};
use crate::core::sanitizer::sanitize_filename;
use crate::state::AppState;
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::process::Stdio;
use tauri::{command, AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;

/// GitHub Releases / CDN üzerindeki `version.json` veya Tauri `latest.json` şeması.
#[derive(Debug, Clone, Deserialize)]
pub struct RemoteUpdateManifest {
    pub version: String,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub release_notes: Option<String>,
    #[serde(default)]
    pub download_url: Option<String>,
    #[serde(default)]
    pub pub_date: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub mandatory: bool,
    /// Tauri Updater `latest.json` uyumluluğu için platform bazlı linkler
    #[serde(default)]
    pub platforms: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct UpdateInfo {
    pub available: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_notes: Option<String>,
    pub download_url: Option<String>,
    pub pub_date: Option<String>,
    pub sha256: Option<String>,
    pub mandatory: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateDownloadProgress {
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f64,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct VerifiedUpdateResult {
    pub file_path: String,
    pub sha256: String,
    pub verified: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct EngineUpdateResult {
    pub updated: bool,
    /// Yapılandırılmış durum kodu: `"updated"` | `"up_to_date"` | `"installed"`
    pub status: String,
    pub previous_version: Option<String>,
    pub current_version: Option<String>,
    pub message: String,
}

/// `yt-dlp -U` çıktısını sızdırmadan yapılandırılmış güncelleme sonucunu belirler.
pub fn classify_engine_update(
    previous_version: Option<&str>,
    current_version: Option<&str>,
    stdout: &str,
) -> (bool, String, String) {
    let updated = match (previous_version, current_version) {
        (Some(prev), Some(curr)) => prev.trim() != curr.trim(),
        (None, Some(_)) => true,
        _ => stdout.to_lowercase().contains("updated yt-dlp to"),
    };
    let status = if updated { "updated" } else { "up_to_date" }.to_string();
    let message = format_engine_update_message(&status, previous_version, current_version);
    (updated, status, message)
}

/// Ham İngilizce `yt-dlp` çıktısı yerine temiz ve tutarlı Türkçe özet üretir.
pub fn format_engine_update_message(
    status: &str,
    previous_version: Option<&str>,
    current_version: Option<&str>,
) -> String {
    match status {
        "installed" => match current_version {
            Some(curr) => format!(
                "Eksik yt-dlp motoru resmi kaynaktan indirildi ve doğrulandı (v{}).",
                curr
            ),
            None => "Eksik yt-dlp motoru resmi kaynaktan indirildi ve doğrulandı.".to_string(),
        },
        "updated" => match (previous_version, current_version) {
            (Some(prev), Some(curr)) if prev != curr => {
                format!("yt-dlp güncellendi: v{} -> v{}.", prev, curr)
            }
            (_, Some(curr)) => format!("yt-dlp en güncel sürüme yükseltildi (v{}).", curr),
            _ => "yt-dlp motoru başarıyla güncellendi.".to_string(),
        },
        _ => match current_version {
            Some(curr) => format!("yt-dlp zaten en güncel sürümde (v{}).", curr),
            None => "yt-dlp motoru güncel.".to_string(),
        },
    }
}

/// SHA-256 doğrulama yardımcı fonksiyonu (saf, birim test edilebilir).
pub fn verify_sha256_hex(actual_hex: &str, expected_hex: Option<&str>) -> Result<bool, String> {
    let Some(expected) = expected_hex.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(false);
    };
    if actual_hex.eq_ignore_ascii_case(expected) {
        Ok(true)
    } else {
        Err(format!(
            "SHA-256 bütünlük doğrulaması başarısız! Beklenen: {}, Hesaplanan: {}",
            expected, actual_hex
        ))
    }
}

/// İndirme öncesi istek doğrulaması: yalnızca `https://` adresi ve 64 haneli SHA-256 kabul edilir.
/// Hash olmadan indirilen kurulum paketi doğrulanamayacağı için istek reddedilir.
pub fn validate_update_request(url: &str, expected_sha256: Option<&str>) -> Result<String, String> {
    let parsed = url::Url::parse(url.trim())
        .map_err(|e| format!("Güncelleme adresi geçersiz: {}", e))?;
    if parsed.scheme() != "https" {
        return Err("Güncelleme yalnızca https adresinden indirilebilir.".to_string());
    }
    let expected = expected_sha256
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            "Güncelleme bildiriminde SHA-256 değeri yok. Güvenlik için indirme durduruldu.".to_string()
        })?;
    if expected.len() != 64 || !expected.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Güncelleme bildirimindeki SHA-256 değeri geçersiz. İndirme durduruldu.".to_string());
    }
    Ok(expected.to_ascii_lowercase())
}

/// Semver karşılaştırması ve platform URL/SHA-256 çözümlemesi (saf fonksiyon — unit test edilebilir).
pub fn evaluate_update_manifest(
    current_ver_str: &str,
    manifest: &RemoteUpdateManifest,
    platform_key: &str,
) -> Result<UpdateInfo, String> {
    let current = Version::parse(current_ver_str.trim_start_matches('v'))
        .map_err(|e| format!("Geçersiz yerel sürüm ({}): {}", current_ver_str, e))?;
    let latest = Version::parse(manifest.version.trim_start_matches('v'))
        .map_err(|e| format!("Geçersiz uzak sürüm ({}): {}", manifest.version, e))?;

    let platform_entry = manifest
        .platforms
        .as_ref()
        .and_then(|p| p.get(platform_key));

    let platform_url = platform_entry
        .and_then(|entry| entry.get("url"))
        .and_then(|u| u.as_str())
        .map(|s| s.to_string());

    let platform_sha256 = platform_entry
        .and_then(|entry| entry.get("sha256"))
        .and_then(|s| s.as_str())
        .map(|s| s.to_string());

    let download_url = platform_url.or_else(|| manifest.download_url.clone());
    let sha256 = platform_sha256.or_else(|| manifest.sha256.clone());
    let release_notes = manifest
        .release_notes
        .clone()
        .or_else(|| manifest.notes.clone());

    let available = latest > current;

    Ok(UpdateInfo {
        available,
        current_version: current.to_string(),
        latest_version: Some(latest.to_string()),
        release_notes,
        download_url,
        pub_date: manifest.pub_date.clone(),
        sha256,
        mandatory: manifest.mandatory && available,
    })
}

fn current_platform_key() -> &'static str {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "windows-x86_64"
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "darwin-aarch64"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "darwin-x86_64"
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "linux-x86_64"
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64"),
    )))]
    {
        "unknown"
    }
}

fn build_http_client(proxy_url: &str, timeout_secs: u64) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .user_agent(format!(
            "CrabDL/{}",
            env!("CARGO_PKG_VERSION")
        ))
        .timeout(std::time::Duration::from_secs(timeout_secs));

    if !proxy_url.trim().is_empty() {
        let proxy = reqwest::Proxy::all(proxy_url.trim())
            .map_err(|e| format!("Geçersiz proxy adresi: {}", e))?;
        builder = builder.proxy(proxy);
    }

    builder
        .build()
        .map_err(|e| format!("HTTP istemcisi hatası: {}", e))
}

/// Yapılandırılmış manifest URL'sinden güncelleme kontrolü yapar.
#[command]
pub async fn check_for_updates(state: State<'_, AppState>) -> Result<UpdateInfo, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();

    let (manifest_url, proxy_url) = {
        let s = state
            .settings
            .lock()
            .map_err(|e| format!("State lock hatası: {}", e))?;
        (
            s.update_manifest_url.trim().to_string(),
            s.proxy_url.trim().to_string(),
        )
    };

    if manifest_url.is_empty() {
        return Ok(UpdateInfo {
            available: false,
            current_version,
            latest_version: None,
            release_notes: None,
            download_url: None,
            pub_date: None,
            sha256: None,
            mandatory: false,
        });
    }

    let client = build_http_client(&proxy_url, 15)?;

    let resp = client
        .get(&manifest_url)
        .send()
        .await
        .map_err(|e| format!("Güncelleme sunucusuna ulaşılamadı: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Güncelleme manifesti alınamadı (HTTP {})",
            resp.status()
        ));
    }

    let manifest: RemoteUpdateManifest = resp
        .json()
        .await
        .map_err(|e| format!("Manifest JSON formatı geçersiz: {}", e))?;

    evaluate_update_manifest(&current_version, &manifest, current_platform_key())
}

/// Güncelleme kurulum paketini uygulama içinden indirir, canlı ilerleme yayınlar ve SHA-256 doğrulaması yapar.
#[command]
pub async fn download_and_verify_update(
    app: AppHandle,
    url: String,
    expected_sha256: Option<String>,
    version: String,
    state: State<'_, AppState>,
) -> Result<VerifiedUpdateResult, String> {
    let expected_sha256 = validate_update_request(&url, expected_sha256.as_deref())?;

    let proxy_url = {
        let s = state
            .settings
            .lock()
            .map_err(|e| format!("State lock hatası: {}", e))?;
        s.proxy_url.clone()
    };

    let client = build_http_client(&proxy_url, 300)?;
    let mut resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Güncelleme indirilemedi: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("İndirme sunucusu hata döndü (HTTP {})", resp.status()));
    }

    let total_bytes = resp.content_length().unwrap_or(0);

    // Hedef dosya adını URL'den çıkar ve güvenli hale getir
    let raw_name = url
        .split('?')
        .next()
        .and_then(|u| u.rsplit('/').next())
        .filter(|n| !n.is_empty())
        .unwrap_or("update_installer.msi");
    let safe_name = sanitize_filename(&format!("v{}_{}", version, raw_name), 120);

    let target_dir = dirs::download_dir().unwrap_or_else(std::env::temp_dir);
    let _ = std::fs::create_dir_all(&target_dir);
    let final_path: PathBuf = target_dir.join(safe_name);
    let part_path = final_path.with_extension("part");

    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| format!("Geçici güncelleme dosyası oluşturulamadı: {}", e))?;

    let mut hasher = Sha256::new();
    let mut downloaded_bytes: u64 = 0;

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Güncelleme akışı kesildi: {}", e))?
    {
        hasher.update(&chunk);
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Disk yazım hatası: {}", e))?;
        downloaded_bytes += chunk.len() as u64;

        let percent = if total_bytes > 0 {
            (downloaded_bytes as f64 / total_bytes as f64 * 100.0).clamp(0.0, 99.5)
        } else {
            0.0
        };

        let _ = app.emit(
            "update-download-progress",
            UpdateDownloadProgress {
                downloaded_bytes,
                total_bytes,
                percent,
                status: "downloading".to_string(),
            },
        );
    }

    file.flush()
        .await
        .map_err(|e| format!("Dosya kapatılamadı: {}", e))?;
    drop(file);

    let actual_sha256 = hex::encode(hasher.finalize());

    let verified = match verify_sha256_hex(&actual_sha256, Some(expected_sha256.as_str())) {
        Ok(v) => v,
        Err(err) => {
            // Doğrulanmayan / bozulmuş dosyayı derhal sil
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(err);
        }
    };

    if tokio::fs::rename(&part_path, &final_path).await.is_err() {
        tokio::fs::copy(&part_path, &final_path)
            .await
            .map_err(|e| format!("Güncelleme dosyası taşınamadı: {}", e))?;
        let _ = tokio::fs::remove_file(&part_path).await;
    }

    let _ = app.emit(
        "update-download-progress",
        UpdateDownloadProgress {
            downloaded_bytes,
            total_bytes: total_bytes.max(downloaded_bytes),
            percent: 100.0,
            status: "completed".to_string(),
        },
    );

    Ok(VerifiedUpdateResult {
        file_path: final_path.to_string_lossy().to_string(),
        sha256: actual_sha256,
        verified,
    })
}

/// `yt-dlp` motorunu yazılabilir yönetilen dizinde güvenli biçimde günceller.
/// - `Program Files` gibi salt okunur kurulumlarda önce `%LOCALAPPDATA%/.../bin/yt-dlp.exe`
///   içine kopyalar, ardından `-U` çalıştırır (yönetici izni gerektirmez).
/// - `yt-dlp` tamamen eksikse veya `-U` başarısız olursa resmi kaynaktan temiz sürüm indirir.
pub async fn update_yt_dlp_inner(proxy_url: &str) -> Result<EngineUpdateResult, String> {
    let ytdlp = resolve_binary("yt-dlp");
    let previous_version = probe_binary_version(&ytdlp, &["--version"]).await;

    // Motor hiç yoksa veya çalışmıyorsa doğrudan resmi kaynaktan yönetilen dizine kur
    if previous_version.is_none() {
        download_and_install_component(None, "yt-dlp", proxy_url)
            .await
            .map_err(|e| format!("yt-dlp indirilemedi veya doğrulanamadı: {}", e))?;
        let fresh = resolve_binary("yt-dlp");
        let current_version = probe_binary_version(&fresh, &["--version"]).await;
        let status = "installed".to_string();
        let message = format_engine_update_message(&status, None, current_version.as_deref());
        return Ok(EngineUpdateResult {
            updated: current_version.is_some(),
            status,
            previous_version: None,
            current_version,
            message,
        });
    }

    // Salt okunur Program Files konumundaysa yönetilen yazılabilir kopyaya taşı
    let writable_path = ensure_writable_copy(&ytdlp).unwrap_or_else(|_| ytdlp.path.clone());

    let output = hidden_command(&writable_path)
        .arg("-U")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await;

    match output {
        Ok(out) if out.status.success() => {
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let refreshed = resolve_binary("yt-dlp");
            let current_version = probe_binary_version(&refreshed, &["--version"])
                .await
                .or_else(|| previous_version.clone());

            let (updated, status, message) = classify_engine_update(
                previous_version.as_deref(),
                current_version.as_deref(),
                &stdout,
            );

            Ok(EngineUpdateResult {
                updated,
                status,
                previous_version,
                current_version,
                message,
            })
        }
        _ => {
            // `-U` başarısız olursa (ör. dosya kilidi veya izin hatası) resmi kaynaktan atomik güncelle
            download_and_install_component(None, "yt-dlp", proxy_url)
                .await
                .map_err(|e| format!("yt-dlp güncellenemedi: {}", e))?;
            let refreshed = resolve_binary("yt-dlp");
            let current_version = probe_binary_version(&refreshed, &["--version"])
                .await
                .or_else(|| previous_version.clone());
            let (updated, status, message) = classify_engine_update(
                previous_version.as_deref(),
                current_version.as_deref(),
                "",
            );
            Ok(EngineUpdateResult {
                updated,
                status,
                previous_version,
                current_version,
                message,
            })
        }
    }
}

/// `yt-dlp` güncelleme Tauri komutu.
#[command]
pub async fn update_yt_dlp(state: State<'_, AppState>) -> Result<EngineUpdateResult, String> {
    let proxy_url = {
        let s = state
            .settings
            .lock()
            .map_err(|e| format!("State lock hatası: {}", e))?;
        s.proxy_url.clone()
    };
    update_yt_dlp_inner(&proxy_url).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_newer_semver_platform_url_and_sha256() {
        let json = r#"{
            "version": "v0.4.0",
            "notes": "Hız ve Spotify düzeltmeleri",
            "mandatory": true,
            "platforms": {
                "windows-x86_64": {
                    "url": "https://example.com/app-0.4.0-x64.msi",
                    "sha256": "abcd1234"
                }
            }
        }"#;
        let manifest: RemoteUpdateManifest = serde_json::from_str(json).unwrap();
        let info = evaluate_update_manifest("0.3.0", &manifest, "windows-x86_64").unwrap();

        assert!(info.available);
        assert_eq!(info.latest_version.as_deref(), Some("0.4.0"));
        assert_eq!(
            info.download_url.as_deref(),
            Some("https://example.com/app-0.4.0-x64.msi")
        );
        assert_eq!(info.sha256.as_deref(), Some("abcd1234"));
        assert!(info.mandatory);
    }

    #[test]
    fn reports_no_update_when_same_or_older() {
        let manifest = RemoteUpdateManifest {
            version: "0.3.0".into(),
            notes: None,
            release_notes: None,
            download_url: Some("https://example.com/dl".into()),
            pub_date: None,
            sha256: None,
            mandatory: true,
            platforms: None,
        };
        let info = evaluate_update_manifest("0.3.0", &manifest, "windows-x86_64").unwrap();
        assert!(!info.available);
        assert!(!info.mandatory);
    }

    #[test]
    fn verifies_sha256_integrity_strictly() {
        assert_eq!(verify_sha256_hex("deadbeef", Some("DEADBEEF")).unwrap(), true);
        assert_eq!(verify_sha256_hex("deadbeef", None).unwrap(), false);
        assert!(verify_sha256_hex("deadbeef", Some("00000000")).is_err());
    }

    #[test]
    fn rejects_unverifiable_or_insecure_update_requests() {
        let good = "A".repeat(64);
        assert_eq!(
            validate_update_request("https://example.com/a.msi", Some(&good)).unwrap(),
            "a".repeat(64)
        );
        assert!(validate_update_request("http://example.com/a.msi", Some(&good)).is_err());
        assert!(validate_update_request("file:///C:/a.msi", Some(&good)).is_err());
        assert!(validate_update_request("https://example.com/a.msi", None).is_err());
        assert!(validate_update_request("https://example.com/a.msi", Some("  ")).is_err());
        assert!(
            validate_update_request("https://example.com/a.msi", Some("REPLACE_WITH_SHA256_OF_INSTALLER"))
                .is_err()
        );
    }

    #[test]
    fn classifies_ytdlp_update_without_leaking_raw_english_stdout() {
        let raw_stdout = "Latest version: stable@2026.03.17 from yt-dlp/yt-dlp\nyt-dlp is up to date (stable@2026.03.17)";
        let (updated, status, msg) =
            classify_engine_update(Some("2026.03.17"), Some("2026.03.17"), raw_stdout);
        assert!(!updated);
        assert_eq!(status, "up_to_date");
        assert!(msg.contains("2026.03.17"));
        assert!(!msg.contains("Latest version"));

        let (updated2, status2, msg2) =
            classify_engine_update(Some("2026.03.13"), Some("2026.03.17"), "Updated yt-dlp to 2026.03.17");
        assert!(updated2);
        assert_eq!(status2, "updated");
        assert!(msg2.contains("2026.03.13"));
        assert!(msg2.contains("2026.03.17"));
        assert!(!msg2.contains("Updated yt-dlp"));
    }
}
