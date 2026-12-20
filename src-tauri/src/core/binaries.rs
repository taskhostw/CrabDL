use serde::Serialize;
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

static MANAGED_BIN_DIR: OnceLock<PathBuf> = OnceLock::new();

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BinarySource {
    Managed,
    Bundled,
    DevBinaries,
    SystemPath,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResolvedBinary {
    pub name: String,
    pub path: PathBuf,
    pub source: BinarySource,
}

/// Uygulama başlangıcında Tauri `app_data_dir/bin` dizinini yönetilen yazılabilir motor dizini olarak kaydeder.
pub fn init_managed_bin_dir(dir: PathBuf) {
    let _ = MANAGED_BIN_DIR.set(dir);
}

/// Yönetilen yazılabilir motor dizinini döndürür (`%LOCALAPPDATA%/com.crabdl.app/bin`).
pub fn managed_bin_dir() -> PathBuf {
    if let Some(dir) = MANAGED_BIN_DIR.get() {
        return dir.clone();
    }
    dirs::data_local_dir()
        .or_else(dirs::data_dir)
        .unwrap_or_else(std::env::temp_dir)
        .join("com.crabdl.app")
        .join("bin")
}

/// Yönetilen dizin içinde ikili dosyanın tam yolunu döndürür.
pub fn managed_binary_path(name: &str) -> PathBuf {
    managed_bin_dir().join(format!("{}{}", name, exe_ext()))
}

/// Platform hedef üçlüsü (Tauri externalBin isimlendirme standardı).
pub fn target_triple() -> &'static str {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "x86_64-pc-windows-msvc"
    }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    {
        "aarch64-pc-windows-msvc"
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "aarch64-apple-darwin"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "x86_64-apple-darwin"
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "x86_64-unknown-linux-gnu"
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "x86_64"),
    )))]
    {
        "unknown"
    }
}

pub fn exe_ext() -> &'static str {
    if cfg!(windows) {
        ".exe"
    } else {
        ""
    }
}

/// Verilen arama dizinleriyle `yt-dlp` veya `ffmpeg` ikilisini öncelik sırasıyla çözer (saf ve test edilebilir):
/// 1. Yönetilen yazılabilir kullanıcı dizini (`%LOCALAPPDATA%/.../bin/<name>.exe`)
/// 2. Tauri release bundle dizini (`<exe_dir>/<name>.exe` veya `<exe_dir>/<name>-<triple>.exe`)
/// 3. Geliştirme ortamı (`src-tauri/binaries/<name>-<triple>.exe`)
/// 4. Sistem `PATH` fallback
pub fn resolve_binary_with_dirs(
    name: &str,
    managed_dir: Option<&Path>,
    exe_dir: Option<&Path>,
    dev_binaries_dir: Option<&Path>,
) -> ResolvedBinary {
    let ext = exe_ext();
    let triple = target_triple();
    let plain_file = format!("{}{}", name, ext);
    let tripled_file = format!("{}-{}{}", name, triple, ext);

    // 1. Yönetilen yazılabilir dizin (Program Files izin sorununu çözer, güncel/onarılmış motor her zaman öndedir)
    if let Some(dir) = managed_dir {
        let managed_candidates = [dir.join(&plain_file), dir.join(&tripled_file)];
        for candidate in managed_candidates {
            if candidate.is_file() {
                return ResolvedBinary {
                    name: name.to_string(),
                    path: candidate,
                    source: BinarySource::Managed,
                };
            }
        }
    }

    // 2. Çalışan uygulamanın yanındaki gömülü binary'ler (Tauri externalBin üretim düzeni)
    if let Some(dir) = exe_dir {
        let candidates = [
            dir.join(&plain_file),
            dir.join(&tripled_file),
            dir.join("binaries").join(&tripled_file),
            dir.join("binaries").join(&plain_file),
        ];
        for candidate in candidates {
            if candidate.is_file() {
                return ResolvedBinary {
                    name: name.to_string(),
                    path: candidate,
                    source: BinarySource::Bundled,
                };
            }
        }
    }

    // 3. Geliştirme modu: `src-tauri/binaries/` dizini
    if let Some(dir) = dev_binaries_dir {
        let dev_candidates = [dir.join(&tripled_file), dir.join(&plain_file)];
        for candidate in dev_candidates {
            if candidate.is_file() {
                return ResolvedBinary {
                    name: name.to_string(),
                    path: candidate,
                    source: BinarySource::DevBinaries,
                };
            }
        }
    }

    // 4. Sistem PATH fallback
    ResolvedBinary {
        name: name.to_string(),
        path: PathBuf::from(name),
        source: BinarySource::SystemPath,
    }
}

/// `yt-dlp` veya `ffmpeg` ikilisini öncelik sırasıyla çözer.
pub fn resolve_binary(name: &str) -> ResolvedBinary {
    let managed = managed_bin_dir();
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let dev_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries");

    resolve_binary_with_dirs(
        name,
        Some(managed.as_path()),
        exe_dir.as_deref(),
        Some(dev_dir.as_path()),
    )
}

/// Gömülü veya yönetilen `ffmpeg` ikilisinin yolunu (yt-dlp `--ffmpeg-location` için) döndürür.
pub fn resolve_ffmpeg_location() -> Option<PathBuf> {
    let resolved = resolve_binary("ffmpeg");
    if resolved.source != BinarySource::SystemPath {
        return Some(resolved.path);
    }
    None
}

/// Bir dizinin yazılabilir olup olmadığını güvenli biçimde test eder (iz bırakmaz).
pub fn is_dir_writable(dir: &Path) -> bool {
    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(format!(".write-probe-{}", std::process::id()));
    match fs::write(&probe, b"ok") {
        Ok(()) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// Çözülen ikilinin bulunduğu klasörün yazılabilir olup olmadığını kontrol eder.
pub fn is_binary_writable(binary: &ResolvedBinary) -> bool {
    match binary.source {
        BinarySource::Managed => is_dir_writable(&managed_bin_dir()),
        BinarySource::Bundled | BinarySource::DevBinaries => binary
            .path
            .parent()
            .map(is_dir_writable)
            .unwrap_or(false),
        BinarySource::SystemPath => false,
    }
}

/// `yt-dlp` kendini güncelleyebilsin diye yazılabilir bir kopya hazırlar:
/// - Zaten `Managed` ise doğrudan kendi yolunu döndürür.
/// - `Program Files` gibi salt okunur bir `Bundled` konumdaysa `%LOCALAPPDATA%/.../bin/yt-dlp.exe`
///   içine atomik olarak kopyalar, böylece `yt-dlp -U` yönetici izni istemeden çalışır.
pub fn ensure_writable_copy(binary: &ResolvedBinary) -> Result<PathBuf, String> {
    if binary.source == BinarySource::Managed {
        return Ok(binary.path.clone());
    }

    if binary.source == BinarySource::DevBinaries && is_binary_writable(binary) {
        return Ok(binary.path.clone());
    }

    if !binary.path.is_file() {
        return Err(format!(
            "Kopyalanacak {} ikilisi bulunamadı.",
            binary.name
        ));
    }

    let target_dir = managed_bin_dir();
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Yönetilen motor dizini oluşturulamadı: {}", e))?;

    let target_path = managed_binary_path(&binary.name);
    let tmp_path = target_path.with_extension("copy.tmp");

    fs::copy(&binary.path, &tmp_path)
        .map_err(|e| format!("Motor yönetilen dizine kopyalanamadı: {}", e))?;

    if fs::rename(&tmp_path, &target_path).is_err() {
        fs::copy(&tmp_path, &target_path)
            .map_err(|e| format!("Motor hedef konuma taşınamadı: {}", e))?;
        let _ = fs::remove_file(&tmp_path);
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(&target_path) {
            let mut perms = meta.permissions();
            perms.set_mode(0o755);
            let _ = fs::set_permissions(&target_path, perms);
        }
    }

    Ok(target_path)
}

/// Windows'ta siyah konsol penceresi açmadan asenkron komut oluşturur.
pub fn hidden_command<S: AsRef<OsStr>>(program: S) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Windows'ta siyah konsol penceresi açmadan senkron `std::process::Command` oluşturur.
pub fn hidden_std_command<S: AsRef<OsStr>>(program: S) -> std::process::Command {
    let mut cmd = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Bir ikilinin sürüm bilgisini güvenli biçimde okur.
pub async fn probe_binary_version(binary: &ResolvedBinary, args: &[&str]) -> Option<String> {
    let output = hidden_command(&binary.path)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .await
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout
        .lines()
        .next()
        .map(|l| l.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_non_existent_binary_to_system_path() {
        let res = resolve_binary("definitely-not-a-bundled-tool-xyz");
        assert_eq!(res.source, BinarySource::SystemPath);
        assert_eq!(res.path, PathBuf::from("definitely-not-a-bundled-tool-xyz"));
    }

    #[test]
    fn resolves_dev_bundled_ytdlp_if_present() {
        let res = resolve_binary("yt-dlp");
        assert_eq!(res.name, "yt-dlp");
        let manifest_bin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(format!("yt-dlp-{}{}", target_triple(), exe_ext()));
        if manifest_bin.is_file() {
            assert!(
                res.source == BinarySource::Managed
                    || res.source == BinarySource::DevBinaries
                    || res.source == BinarySource::Bundled
            );
        }
    }

    #[test]
    fn managed_dir_takes_priority_over_bundled_and_dev() {
        let base = std::env::temp_dir().join(format!(
            "upd_bin_priority_test_{}",
            std::process::id()
        ));
        let managed = base.join("managed");
        let bundled = base.join("bundled");
        let dev = base.join("dev");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&managed).unwrap();
        fs::create_dir_all(&bundled).unwrap();
        fs::create_dir_all(&dev).unwrap();

        let file_name = format!("yt-dlp{}", exe_ext());
        let bundled_file = bundled.join(&file_name);
        let dev_file = dev.join(&file_name);
        fs::write(&bundled_file, b"bundled").unwrap();
        fs::write(&dev_file, b"dev").unwrap();

        // Managed boşken Bundled öncelikli olmalı
        let r1 = resolve_binary_with_dirs("yt-dlp", Some(&managed), Some(&bundled), Some(&dev));
        assert_eq!(r1.source, BinarySource::Bundled);
        assert_eq!(r1.path, bundled_file);

        // Managed içine güncel motor konduğunda Managed öncelikli olmalı
        let managed_file = managed.join(&file_name);
        fs::write(&managed_file, b"managed-new").unwrap();
        let r2 = resolve_binary_with_dirs("yt-dlp", Some(&managed), Some(&bundled), Some(&dev));
        assert_eq!(r2.source, BinarySource::Managed);
        assert_eq!(r2.path, managed_file);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn writable_probe_succeeds_in_temp_dir() {
        let dir = std::env::temp_dir().join(format!("upd_writable_test_{}", std::process::id()));
        assert!(is_dir_writable(&dir));
        let _ = fs::remove_dir_all(&dir);
    }
}
