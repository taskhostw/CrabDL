//! Gömülü tarayıcı eklentisini yazılabilir kullanıcı dizinine (`%LOCALAPPDATA%/.../extension`)
//! eşitleyen ve tek tıkla dosya yöneticisinde açan komutlar.
//!
//! Kullanıcı Chrome / Edge / Brave / Opera'da bu sabit klasörü bir kez "Paketlenmemiş öğe yükle"
//! ile seçtiğinde, sonraki CrabDL güncellemelerinde klasör arka planda otomatik yenilenir.

use crate::commands::settings::open_in_explorer;
use crate::state::AppState;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{command, AppHandle, Manager, State};

const EXTENSION_RUNTIME_DIRS: &[&str] = &["background", "content", "icons", "popup", "shared"];

#[derive(Debug, Clone, Serialize)]
pub struct ExtensionInstallInfo {
    pub ready: bool,
    pub folder_path: String,
    pub version: Option<String>,
    /// `"bundled"` | `"workspace"` | `"managed"` | `"missing"`
    pub source: String,
}

fn read_manifest_version(dir: &Path) -> Option<String> {
    let raw = fs::read_to_string(dir.join("manifest.json")).ok()?;
    let val: serde_json::Value = serde_json::from_str(&raw).ok()?;
    val.get("version")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn is_valid_extension_dir(dir: &Path) -> bool {
    dir.join("manifest.json").is_file()
        && EXTENSION_RUNTIME_DIRS
            .iter()
            .all(|sub| dir.join(sub).is_dir())
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("Klasör oluşturulamadı ({}): {}", dst.display(), e))?;
    let entries = fs::read_dir(src)
        .map_err(|e| format!("Kaynak klasör okunamadı ({}): {}", src.display(), e))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Klasör öğesi okunamadı: {}", e))?;
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Dosya türü okunamadı: {}", e))?;
        let name = entry.file_name();
        let src_path = entry.path();
        let dst_path = dst.join(&name);
        if file_type.is_dir() {
            copy_dir_recursive(&src_path, &dst_path)?;
        } else if file_type.is_file() {
            fs::copy(&src_path, &dst_path).map_err(|e| {
                format!(
                    "Eklenti dosyası kopyalanamadı ({} -> {}): {}",
                    src_path.display(),
                    dst_path.display(),
                    e
                )
            })?;
        }
    }
    Ok(())
}

/// Gömülü veya geliştirme eklenti kaynaklarını yalnızca çalışma dosyalarıyla hedef klasöre eşitler.
/// Aynı sürüm ve temel dosyalar zaten varsa gereksiz disk yazımı yapmaz.
pub fn sync_extension_dir(src_root: &Path, dest_root: &Path) -> Result<Option<String>, String> {
    if !is_valid_extension_dir(src_root) {
        return Err("Kaynak tarayıcı eklentisi dosyaları eksik.".to_string());
    }
    let src_version = read_manifest_version(src_root);
    let dest_version = read_manifest_version(dest_root);

    if is_valid_extension_dir(dest_root) && src_version.is_some() && src_version == dest_version {
        return Ok(dest_version);
    }

    fs::create_dir_all(dest_root)
        .map_err(|e| format!("Eklenti klasörü oluşturulamadı: {}", e))?;

    fs::copy(src_root.join("manifest.json"), dest_root.join("manifest.json"))
        .map_err(|e| format!("manifest.json kopyalanamadı: {}", e))?;

    for sub in EXTENSION_RUNTIME_DIRS {
        let sub_src = src_root.join(sub);
        let sub_dst = dest_root.join(sub);
        if sub_dst.exists() {
            let _ = fs::remove_dir_all(&sub_dst);
        }
        copy_dir_recursive(&sub_src, &sub_dst)?;
    }

    Ok(src_version)
}

fn find_source_extension_dir(app: &AppHandle) -> Option<(PathBuf, &'static str)> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("extension");
        if is_valid_extension_dir(&bundled) {
            return Some((bundled, "bundled"));
        }
    }

    // Geliştirme modu (`npm run tauri dev`): repo kökündeki `browser-extension` klasörü
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(workspace_root) = manifest_dir.parent() {
        let dev_ext = workspace_root.join("browser-extension");
        if is_valid_extension_dir(&dev_ext) {
            return Some((dev_ext, "workspace"));
        }
    }

    None
}

fn managed_extension_dir(app: &AppHandle, state: &AppState) -> PathBuf {
    if let Some(app_data) = state.app_data_dir() {
        return app_data.join("extension");
    }
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("CrabDL"))
        .join("extension")
}

/// Uygulama açılışında kullanıcı daha önce yerel eklenti klasörünü oluşturmuşsa, yeni CrabDL
/// sürümündeki eklenti dosyalarını sessizce o klasöre eşitler.
pub fn refresh_managed_extension_if_installed(app: &AppHandle, app_data: &Path) {
    if app_data.as_os_str().is_empty() {
        return;
    }
    let managed = app_data.join("extension");
    if !managed.join("manifest.json").is_file() {
        return;
    }
    if let Some((src, _)) = find_source_extension_dir(app) {
        let _ = sync_extension_dir(&src, &managed);
    }
}

/// Yerel tarayıcı eklentisi kurulum klasörünün durumunu ve yolunu döndürür.
#[command]
pub async fn get_extension_install_info(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ExtensionInstallInfo, String> {
    let managed = managed_extension_dir(&app, &state);
    if let Some((src, source_kind)) = find_source_extension_dir(&app) {
        let version = read_manifest_version(&src);
        let ready = is_valid_extension_dir(&managed);
        return Ok(ExtensionInstallInfo {
            ready,
            folder_path: managed.to_string_lossy().to_string(),
            version,
            source: source_kind.to_string(),
        });
    }

    if is_valid_extension_dir(&managed) {
        return Ok(ExtensionInstallInfo {
            ready: true,
            folder_path: managed.to_string_lossy().to_string(),
            version: read_manifest_version(&managed),
            source: "managed".to_string(),
        });
    }

    Ok(ExtensionInstallInfo {
        ready: false,
        folder_path: managed.to_string_lossy().to_string(),
        version: None,
        source: "missing".to_string(),
    })
}

/// Gömülü tarayıcı eklentisini sabit kullanıcı klasörüne hazırlar ve dosya yöneticisinde açar.
#[command]
pub async fn prepare_and_open_extension_folder(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ExtensionInstallInfo, String> {
    let managed = managed_extension_dir(&app, &state);
    let (source_kind, version) = if let Some((src, kind)) = find_source_extension_dir(&app) {
        let ver = sync_extension_dir(&src, &managed)?;
        (kind.to_string(), ver)
    } else if is_valid_extension_dir(&managed) {
        ("managed".to_string(), read_manifest_version(&managed))
    } else {
        return Err(
            "Gömülü tarayıcı eklentisi bulunamadı. Sürüm sayfasından eklenti ZIP paketini indirebilirsiniz."
                .to_string(),
        );
    };

    let folder_str = managed.to_string_lossy().to_string();
    open_in_explorer(folder_str.clone()).await?;

    Ok(ExtensionInstallInfo {
        ready: true,
        folder_path: folder_str,
        version,
        source: source_kind,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_mock_extension(root: &Path, version: &str) {
        fs::create_dir_all(root).unwrap();
        fs::write(
            root.join("manifest.json"),
            format!(r#"{{"manifest_version":3,"name":"CrabDL","version":"{}"}}"#, version),
        )
        .unwrap();
        for sub in EXTENSION_RUNTIME_DIRS {
            let sub_dir = root.join(sub);
            fs::create_dir_all(&sub_dir).unwrap();
            fs::write(sub_dir.join("sample.js"), format!("// v{}", version)).unwrap();
        }
        // Kopyalanmaması gereken geliştirici betiği
        let scripts = root.join("scripts");
        fs::create_dir_all(&scripts).unwrap();
        fs::write(scripts.join("generate-icons.mjs"), "// dev only").unwrap();
    }

    #[test]
    fn syncs_extension_files_and_skips_scripts_dir() {
        let base = std::env::temp_dir().join(format!("crabdl_ext_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let src = base.join("src_ext");
        let dst = base.join("managed_ext");

        create_mock_extension(&src, "0.3.4");
        let ver = sync_extension_dir(&src, &dst).unwrap();
        assert_eq!(ver.as_deref(), Some("0.3.4"));
        assert!(is_valid_extension_dir(&dst));
        assert!(!dst.join("scripts").exists());

        // Sürüm yükselince otomatik güncellenmeli
        create_mock_extension(&src, "0.3.5");
        let ver2 = sync_extension_dir(&src, &dst).unwrap();
        assert_eq!(ver2.as_deref(), Some("0.3.5"));
        let copied = fs::read_to_string(dst.join("background").join("sample.js")).unwrap();
        assert!(copied.contains("0.3.5"));

        let _ = fs::remove_dir_all(&base);
    }
}
