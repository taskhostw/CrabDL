use crate::core::binaries::{
    exe_ext, is_binary_writable, managed_bin_dir, managed_binary_path, probe_binary_version,
    resolve_binary, BinarySource,
};
use crate::core::diagnostics::push_log;
use crate::state::AppState;
use serde::Serialize;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::{command, AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;

#[derive(Debug, Clone, Serialize)]
pub struct EngineComponentStatus {
    pub name: String,
    pub available: bool,
    pub version: Option<String>,
    pub source: BinarySource,
    pub path: String,
    pub writable: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct EngineHealthStatus {
    pub ready: bool,
    pub managed_dir: String,
    pub ytdlp: EngineComponentStatus,
    pub ffmpeg: EngineComponentStatus,
}

#[derive(Debug, Clone, Serialize)]
pub struct EngineInstallProgress {
    pub component: String,
    pub stage: String,
    pub percent: f64,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ArchiveKind {
    DirectExecutable,
    ZipExtract { target_filename: &'static str },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OfficialBinarySpec {
    pub component: &'static str,
    pub url: &'static str,
    pub archive: ArchiveKind,
}

/// Platforma göre resmi `yt-dlp` veya `ffmpeg` indirme kaynağını döndürür (saf ve test edilebilir).
pub fn official_download_spec(
    component: &str,
    os: &str,
    arch: &str,
) -> Result<OfficialBinarySpec, String> {
    match (component, os, arch) {
        ("yt-dlp", "windows", _) => Ok(OfficialBinarySpec {
            component: "yt-dlp",
            url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe",
            archive: ArchiveKind::DirectExecutable,
        }),
        ("yt-dlp", "macos", _) => Ok(OfficialBinarySpec {
            component: "yt-dlp",
            url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos",
            archive: ArchiveKind::DirectExecutable,
        }),
        ("yt-dlp", "linux", "aarch64") => Ok(OfficialBinarySpec {
            component: "yt-dlp",
            url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux_aarch64",
            archive: ArchiveKind::DirectExecutable,
        }),
        ("yt-dlp", "linux", _) => Ok(OfficialBinarySpec {
            component: "yt-dlp",
            url: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux",
            archive: ArchiveKind::DirectExecutable,
        }),
        ("ffmpeg", "windows", _) => Ok(OfficialBinarySpec {
            component: "ffmpeg",
            url: "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
            archive: ArchiveKind::ZipExtract {
                target_filename: "ffmpeg.exe",
            },
        }),
        ("ffmpeg", "macos", _) => Ok(OfficialBinarySpec {
            component: "ffmpeg",
            url: "https://evermeet.cx/ffmpeg/getrelease/zip",
            archive: ArchiveKind::ZipExtract {
                target_filename: "ffmpeg",
            },
        }),
        ("ffmpeg", os_name, _) => Err(format!(
            "Otomatik FFmpeg indirici bu işletim sistemi ({}) için henüz desteklenmiyor. Lütfen sistem paket yöneticisinden ffmpeg kurun.",
            os_name
        )),
        (other, _, _) => Err(format!("Bilinmeyen motor bileşeni: {}", other)),
    }
}

/// İndirilen ikilinin geçerli çalıştırılabilir dosya başlığına sahip olduğunu doğrular.
/// HTML hata sayfası veya boş dosya ile çalışan ikilinin ezilmesini önler.
pub fn validate_executable_magic(bytes: &[u8], os: &str) -> Result<(), String> {
    if bytes.len() < 4 {
        return Err("İndirilen motor dosyası boş veya bozuk görünüyor.".to_string());
    }
    match os {
        "windows" => {
            if &bytes[..2] == b"MZ" {
                Ok(())
            } else {
                Err("İndirilen dosya geçerli bir Windows çalıştırılabilir (.exe) dosyası değil.".to_string())
            }
        }
        "linux" => {
            if &bytes[..4] == b"\x7FELF" || &bytes[..2] == b"#!" {
                Ok(())
            } else {
                Err("İndirilen dosya geçerli bir Linux çalıştırılabilir ikilisi değil.".to_string())
            }
        }
        "macos" => {
            let magic = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
            let is_macho = matches!(
                magic,
                0xFEED_FACE | 0xFEED_FACF | 0xCEFA_EDFE | 0xCFFA_EDFE | 0xCAFE_BABE | 0xBEBA_FECA
            );
            if is_macho || &bytes[..2] == b"#!" {
                Ok(())
            } else {
                Err("İndirilen dosya geçerli bir macOS çalıştırılabilir ikilisi değil.".to_string())
            }
        }
        _ => Ok(()),
    }
}

/// ZIP arşivi içinden yalnızca hedef ikiliyi (`ffmpeg.exe` veya `ffmpeg`) güvenli biçimde çıkarır.
pub fn extract_binary_from_zip(
    zip_path: &Path,
    target_filename: &str,
    dest_path: &Path,
) -> Result<u64, String> {
    let file =
        fs::File::open(zip_path).map_err(|e| format!("Arşiv açılamadı: {}", e))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("Geçersiz ZIP arşivi: {}", e))?;

    let mut matched_index: Option<usize> = None;
    for idx in 0..archive.len() {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("Arşiv girdisi okunamadı: {}", e))?;
        if entry.is_dir() {
            continue;
        }
        let Some(safe_name) = entry.enclosed_name() else {
            continue;
        };
        if let Some(fname) = safe_name.file_name().and_then(|n| n.to_str()) {
            if fname.eq_ignore_ascii_case(target_filename) {
                matched_index = Some(idx);
                break;
            }
        }
    }

    let idx = matched_index.ok_or_else(|| {
        format!(
            "Arşiv içinde beklenen motor dosyası ({}) bulunamadı.",
            target_filename
        )
    })?;

    let mut entry = archive
        .by_index(idx)
        .map_err(|e| format!("Hedef arşiv girdisi açılamadı: {}", e))?;

    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Hedef dizin oluşturulamadı: {}", e))?;
    }

    let mut out =
        fs::File::create(dest_path).map_err(|e| format!("Hedef dosya oluşturulamadı: {}", e))?;
    let copied = io::copy(&mut entry, &mut out)
        .map_err(|e| format!("Arşiv çıkarma yazım hatası: {}", e))?;

    Ok(copied)
}

fn validate_file_magic(path: &Path, os: &str) -> Result<(), String> {
    let mut file =
        fs::File::open(path).map_err(|e| format!("Motor dosyası doğrulama için açılamadı: {}", e))?;
    let mut header = [0u8; 4];
    let n = file
        .read(&mut header)
        .map_err(|e| format!("Motor başlığı okunamadı: {}", e))?;
    validate_executable_magic(&header[..n], os)
}

fn set_executable_if_unix(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            let _ = fs::set_permissions(path, perms);
        }
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}

fn build_http_client(proxy_url: &str) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .user_agent(format!(
            "CrabDL/{}",
            env!("CARGO_PKG_VERSION")
        ))
        .timeout(Duration::from_secs(600));

    if !proxy_url.trim().is_empty() {
        let proxy = reqwest::Proxy::all(proxy_url.trim())
            .map_err(|e| format!("Geçersiz proxy adresi: {}", e))?;
        builder = builder.proxy(proxy);
    }

    builder
        .build()
        .map_err(|e| format!("HTTP istemcisi başlatılamadı: {}", e))
}

fn emit_progress(
    app: Option<&AppHandle>,
    component: &str,
    stage: &str,
    percent: f64,
    downloaded_bytes: u64,
    total_bytes: u64,
    message: &str,
) {
    if let Some(handle) = app {
        let _ = handle.emit(
            "engine-install-progress",
            EngineInstallProgress {
                component: component.to_string(),
                stage: stage.to_string(),
                percent,
                downloaded_bytes,
                total_bytes,
                message: message.to_string(),
            },
        );
    }
}

/// Tek bir motoru (`yt-dlp` veya `ffmpeg`) resmi kaynağından yönetilen yazılabilir dizine indirir, doğrular ve atomik olarak kurar.
pub async fn download_and_install_component(
    app: Option<&AppHandle>,
    component: &str,
    proxy_url: &str,
) -> Result<PathBuf, String> {
    let spec = official_download_spec(component, std::env::consts::OS, std::env::consts::ARCH)?;
    let bin_dir = managed_bin_dir();
    fs::create_dir_all(&bin_dir)
        .map_err(|e| format!("Yönetilen motor dizini oluşturulamadı: {}", e))?;

    let final_path = managed_binary_path(component);
    let client = build_http_client(proxy_url)?;

    emit_progress(app, component, "downloading", 0.0, 0, 0, "Bağlanılıyor...");

    let mut resp = client
        .get(spec.url)
        .send()
        .await
        .map_err(|e| format!("{} indirilemedi: {}", component, e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "{} indirme sunucusu hata döndü (HTTP {})",
            component,
            resp.status()
        ));
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    let download_tmp = match spec.archive {
        ArchiveKind::DirectExecutable => bin_dir.join(format!("{}{}.part", component, exe_ext())),
        ArchiveKind::ZipExtract { .. } => bin_dir.join(format!("{}-archive.zip.part", component)),
    };

    let mut file = tokio::fs::File::create(&download_tmp)
        .await
        .map_err(|e| format!("Geçici motor dosyası oluşturulamadı: {}", e))?;

    let mut downloaded_bytes: u64 = 0;
    let mut last_emit = Instant::now();

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("{} indirme akışı kesildi: {}", component, e))?
    {
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Disk yazım hatası: {}", e))?;
        downloaded_bytes += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(120) {
            let max_dl_pct = match spec.archive {
                ArchiveKind::DirectExecutable => 92.0,
                ArchiveKind::ZipExtract { .. } => 80.0,
            };
            let percent = if total_bytes > 0 {
                (downloaded_bytes as f64 / total_bytes as f64 * max_dl_pct).clamp(0.0, max_dl_pct)
            } else {
                0.0
            };
            emit_progress(
                app,
                component,
                "downloading",
                percent,
                downloaded_bytes,
                total_bytes,
                "İndiriliyor...",
            );
            last_emit = Instant::now();
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Geçici dosya kapatılamadı: {}", e))?;
    drop(file);

    // ZIP ise ikiliyi çıkar; doğrudan çalıştırılabilir ise olduğu gibi kullan
    let staged_binary = match spec.archive {
        ArchiveKind::DirectExecutable => download_tmp.clone(),
        ArchiveKind::ZipExtract { target_filename } => {
            emit_progress(
                app,
                component,
                "extracting",
                85.0,
                downloaded_bytes,
                total_bytes,
                "Arşivden çıkarılıyor...",
            );
            let extracted_tmp = bin_dir.join(format!("{}{}.part", component, exe_ext()));
            let zip_src = download_tmp.clone();
            let dst = extracted_tmp.clone();
            let fname = target_filename.to_string();

            let extract_res = tokio::task::spawn_blocking(move || {
                extract_binary_from_zip(&zip_src, &fname, &dst)
            })
            .await
            .map_err(|e| format!("Arşiv çıkarma görevi başarısız: {}", e))?;

            let _ = fs::remove_file(&download_tmp);
            extract_res?;
            extracted_tmp
        }
    };

    // Çalıştırılabilir dosya başlık doğrulaması
    emit_progress(
        app,
        component,
        "verifying",
        94.0,
        downloaded_bytes,
        total_bytes,
        "Doğrulanıyor...",
    );

    if let Err(err) = validate_file_magic(&staged_binary, std::env::consts::OS) {
        let _ = fs::remove_file(&staged_binary);
        return Err(err);
    }

    set_executable_if_unix(&staged_binary);

    // Atomik olarak hedefe yerleştir
    if fs::rename(&staged_binary, &final_path).is_err() {
        fs::copy(&staged_binary, &final_path)
            .map_err(|e| format!("{} hedef dizine kopyalanamadı: {}", component, e))?;
        let _ = fs::remove_file(&staged_binary);
        set_executable_if_unix(&final_path);
    }

    // Kurulan ikilinin gerçekten çalıştığını sürüm sorgusuyla teyit et
    let probe_args: &[&str] = if component == "ffmpeg" {
        &["-version"]
    } else {
        &["--version"]
    };
    let resolved = resolve_binary(component);
    let verified_ver = probe_binary_version(&resolved, probe_args).await;
    if verified_ver.is_none() {
        return Err(format!(
            "{} indirildi ancak çalıştırma doğrulaması başarısız oldu. Antivirüs engellemesini kontrol edin.",
            component
        ));
    }

    emit_progress(
        app,
        component,
        "completed",
        100.0,
        downloaded_bytes,
        total_bytes,
        "Hazır",
    );

    Ok(final_path)
}

/// `yt-dlp` ve `ffmpeg` motorlarının çalışabilirliğini ve yazılabilirliğini canlı olarak denetler.
pub async fn collect_engine_health() -> EngineHealthStatus {
    let ytdlp = resolve_binary("yt-dlp");
    let ffmpeg = resolve_binary("ffmpeg");

    let (ytdlp_version, ffmpeg_version) = tokio::join!(
        probe_binary_version(&ytdlp, &["--version"]),
        probe_binary_version(&ffmpeg, &["-version"])
    );

    let ytdlp_ok = ytdlp_version.is_some();
    let ffmpeg_ok = ffmpeg_version.is_some();

    let ytdlp_status = EngineComponentStatus {
        name: "yt-dlp".to_string(),
        available: ytdlp_ok,
        version: ytdlp_version,
        writable: is_binary_writable(&ytdlp),
        source: ytdlp.source,
        path: ytdlp.path.to_string_lossy().to_string(),
    };

    let ffmpeg_status = EngineComponentStatus {
        name: "ffmpeg".to_string(),
        available: ffmpeg_ok,
        version: ffmpeg_version,
        writable: is_binary_writable(&ffmpeg),
        source: ffmpeg.source,
        path: ffmpeg.path.to_string_lossy().to_string(),
    };

    EngineHealthStatus {
        ready: ytdlp_ok && ffmpeg_ok,
        managed_dir: managed_bin_dir().to_string_lossy().to_string(),
        ytdlp: ytdlp_status,
        ffmpeg: ffmpeg_status,
    }
}

/// Frontend başlangıcı ve Ayarlar ekranı için canlı motor sağlık kontrolü.
#[command]
pub async fn check_engine_health() -> Result<EngineHealthStatus, String> {
    Ok(collect_engine_health().await)
}

/// Eksik (veya seçili) motorları resmi kaynaktan yönetilen yazılabilir dizine indirir ve doğrular.
#[command]
pub async fn install_missing_engines(
    app: AppHandle,
    components: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<EngineHealthStatus, String> {
    let proxy_url = {
        let s = state
            .settings
            .lock()
            .map_err(|e| format!("State lock hatası: {}", e))?;
        s.proxy_url.clone()
    };

    let targets: Vec<String> = match components {
        Some(list) if !list.is_empty() => list
            .into_iter()
            .filter(|c| c == "yt-dlp" || c == "ffmpeg")
            .collect(),
        _ => {
            let current = collect_engine_health().await;
            let mut missing = Vec::new();
            if !current.ytdlp.available {
                missing.push("yt-dlp".to_string());
            }
            if !current.ffmpeg.available {
                missing.push("ffmpeg".to_string());
            }
            missing
        }
    };

    for comp in targets {
        if let Err(err) = download_and_install_component(Some(&app), &comp, &proxy_url).await {
            emit_progress(Some(&app), &comp, "error", 0.0, 0, 0, &err);
            if let Ok(mut logs) = state.recent_logs.lock() {
                push_log(
                    &mut logs,
                    "error",
                    "engine",
                    &format!("{} kurulumu başarısız: {}", comp, err),
                );
            };
            return Err(err);
        }
        if let Ok(mut logs) = state.recent_logs.lock() {
            push_log(
                &mut logs,
                "info",
                "engine",
                &format!("{} yönetilen dizine kuruldu ve doğrulandı.", comp),
            );
        };
    }

    Ok(collect_engine_health().await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn resolves_official_specs_across_platforms() {
        let win_yt = official_download_spec("yt-dlp", "windows", "x86_64").unwrap();
        assert!(win_yt.url.ends_with("yt-dlp.exe"));
        assert_eq!(win_yt.archive, ArchiveKind::DirectExecutable);

        let win_ff = official_download_spec("ffmpeg", "windows", "x86_64").unwrap();
        assert!(win_ff.url.ends_with(".zip"));
        assert_eq!(
            win_ff.archive,
            ArchiveKind::ZipExtract {
                target_filename: "ffmpeg.exe"
            }
        );

        let mac_yt = official_download_spec("yt-dlp", "macos", "aarch64").unwrap();
        assert!(mac_yt.url.ends_with("yt-dlp_macos"));

        assert!(official_download_spec("unknown-tool", "windows", "x86_64").is_err());
    }

    #[test]
    fn validates_executable_magic_and_rejects_html() {
        assert!(validate_executable_magic(b"MZ\x90\x00", "windows").is_ok());
        assert!(validate_executable_magic(b"<!DO", "windows").is_err());
        assert!(validate_executable_magic(b"", "windows").is_err());

        assert!(validate_executable_magic(b"\x7FELF", "linux").is_ok());
        assert!(validate_executable_magic(b"<html>", "linux").is_err());
    }

    #[test]
    fn extracts_only_nested_ffmpeg_exe_from_zip_safely() {
        let base = std::env::temp_dir().join(format!("upd_zip_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        let zip_path = base.join("ffmpeg-test.zip");
        let dest_path = base.join("out").join("ffmpeg.exe");

        {
            let file = fs::File::create(&zip_path).unwrap();
            let mut writer = zip::ZipWriter::new(file);
            let opts = zip::write::SimpleFileOptions::default();

            writer.start_file("ffmpeg-7.1-essentials/README.txt", opts).unwrap();
            writer.write_all(b"readme text").unwrap();

            writer.start_file("ffmpeg-7.1-essentials/bin/ffmpeg.exe", opts).unwrap();
            writer.write_all(b"MZ\x90\x00FAKE_FFMPEG_PAYLOAD").unwrap();

            writer.finish().unwrap();
        }

        let bytes = extract_binary_from_zip(&zip_path, "ffmpeg.exe", &dest_path).unwrap();
        assert!(bytes > 4);
        assert!(dest_path.is_file());
        let content = fs::read(&dest_path).unwrap();
        assert_eq!(&content[..2], b"MZ");
        assert!(validate_file_magic(&dest_path, "windows").is_ok());

        let _ = fs::remove_dir_all(&base);
    }
}
