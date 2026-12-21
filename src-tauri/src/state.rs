use crate::core::diagnostics::{push_log, AppLogEntry};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio::sync::{oneshot, Notify};

pub const CURRENT_SETTINGS_SCHEMA_VERSION: u32 = 8;
pub const DEFAULT_BRIDGE_PORT: u16 = 47821;
pub const DEFAULT_UPDATE_MANIFEST_URL: &str =
    "https://github.com/taskhostw/CrabDL/releases/latest/download/version.json";
pub const DEFAULT_BUG_REPORT_REPO: &str = "taskhostw/CrabDL";

/// İndirme geçmişi kaydı.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct HistoryEntry {
    pub id: String,
    pub video_id: String,
    pub title: String,
    pub channel: String,
    pub thumbnail: String,
    pub url: String,
    pub source: String,
    pub format_type: String,
    pub quality: String,
    pub ext: String,
    pub output_path: String,
    pub duration: f64,
    pub completed_at: u64,
}

/// Tarayıcı eklentisi köprüsü için canlı görev özeti.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BridgeTaskSnapshot {
    pub id: String,
    pub title: String,
    pub status: String,
    pub percent: f64,
    pub speed: String,
    pub eta: String,
    pub format_type: String,
    pub quality: String,
    pub ext: String,
    pub output_path: String,
    pub error_message: Option<String>,
}

/// Global uygulama durumu.
pub struct AppState {
    /// Uygulama ayarları
    pub settings: Mutex<Settings>,
    /// Settings dosya yolu
    pub settings_path: Mutex<PathBuf>,
    /// Kalıcı indirme geçmişi
    pub history: Mutex<Vec<HistoryEntry>>,
    /// History dosya yolu
    pub history_path: Mutex<PathBuf>,
    /// Aktif indirme process'leri (task_id -> iptal/duraklat sinyali. true: iptal, false: duraklat)
    pub active_downloads: Mutex<HashMap<String, oneshot::Sender<bool>>>,
    /// Aktif kırpma process'leri (job_id -> iptal sinyali)
    pub active_trims: Mutex<HashMap<String, oneshot::Sender<()>>>,
    /// Tarayıcı eklentisi köprüsünün canlı okuduğu kuyruk özeti
    pub task_snapshots: Mutex<Vec<BridgeTaskSnapshot>>,
    /// Anonim hata bildirimi için bellek içi son olay/hata kayıtları
    pub recent_logs: Mutex<VecDeque<AppLogEntry>>,
    /// Tarayıcı eklentisi eşleştirme istekleri (anahtarsız bağlantı)
    pub pairing: Mutex<crate::bridge::pairing::PairingRegistry>,
    /// Arayüz olay dinleyicilerini kurdu mu? (pencere yeniden oluşturulunca sıfırlanır)
    pub frontend_ready: AtomicBool,
    /// Arayüz hazır olmadan gelen köprü olayları; hazır olunca sırayla iletilir
    pub pending_ui_events: Mutex<Vec<(String, serde_json::Value)>>,
    /// Pencere gizlendiği an (RAM tasarrufu için boşta bekleme süresi)
    pub hidden_since: Mutex<Option<Instant>>,
    /// RAM tasarrufu döngüsü için olay tabanlı uyandırma sinyali (boşta sıfır CPU)
    pub ram_saver_notify: Arc<Notify>,
    /// Köprü sunucusu ayar değişikliği uyandırma sinyali
    pub bridge_notify: Arc<Notify>,
    /// Pano izleyicisi ayar değişikliği uyandırma sinyali
    pub clipboard_notify: Arc<Notify>,
}

impl AppState {
    /// Uygulama veri klasörü (ayar dosyasının bulunduğu yer). Çerez ve motor dosyaları buradadır.
    pub fn app_data_dir(&self) -> Option<PathBuf> {
        let path = self.settings_path.lock().ok()?.clone();
        path.parent()
            .filter(|p| !p.as_os_str().is_empty())
            .map(|p| p.to_path_buf())
    }

    pub fn record_log(&self, level: &str, module: &str, message: &str) {
        if let Ok(mut logs) = self.recent_logs.lock() {
            push_log(&mut logs, level, module, message);
        }
    }

    /// Ayar değiştiğinde arka plan görevlerini anında uyandırır (periyodik yoklama olmadan).
    pub fn notify_settings_changed(&self) {
        self.ram_saver_notify.notify_one();
        self.bridge_notify.notify_one();
        self.clipboard_notify.notify_one();
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            settings: Mutex::new(Settings::default()),
            settings_path: Mutex::new(PathBuf::new()),
            history: Mutex::new(Vec::new()),
            history_path: Mutex::new(PathBuf::new()),
            active_downloads: Mutex::new(HashMap::new()),
            active_trims: Mutex::new(HashMap::new()),
            task_snapshots: Mutex::new(Vec::new()),
            recent_logs: Mutex::new(VecDeque::new()),
            pairing: Mutex::new(crate::bridge::pairing::PairingRegistry::default()),
            frontend_ready: AtomicBool::new(false),
            pending_ui_events: Mutex::new(Vec::new()),
            hidden_since: Mutex::new(None),
            ram_saver_notify: Arc::new(Notify::new()),
            bridge_notify: Arc::new(Notify::new()),
            clipboard_notify: Arc::new(Notify::new()),
        }
    }
}

pub fn generate_bridge_token() -> String {
    let mut bytes = [0u8; 24];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

fn default_schema_version() -> u32 {
    CURRENT_SETTINGS_SCHEMA_VERSION
}
fn default_download_dir() -> String {
    dirs::download_dir()
        .unwrap_or_else(|| dirs::home_dir().unwrap_or_default().join("Downloads"))
        .to_string_lossy()
        .to_string()
}
fn default_theme() -> String {
    "dark".into()
}
fn default_concurrent_downloads() -> u32 {
    3
}
fn default_true() -> bool {
    true
}
fn default_false() -> bool {
    false
}
fn default_video_format() -> String {
    "mp4".into()
}
fn default_audio_format() -> String {
    "mp3".into()
}
fn default_resolution() -> String {
    "1080".into()
}
fn default_audio_quality() -> String {
    "320K".into()
}
fn default_language() -> String {
    "tr".into()
}
fn default_sponsorblock_categories() -> Vec<String> {
    vec![
        "sponsor".into(),
        "selfpromo".into(),
        "interaction".into(),
    ]
}
fn default_empty_string() -> String {
    String::new()
}
fn default_update_manifest_url() -> String {
    DEFAULT_UPDATE_MANIFEST_URL.into()
}
fn default_bug_report_endpoint() -> String {
    String::new()
}
fn default_bug_report_repo() -> String {
    DEFAULT_BUG_REPORT_REPO.into()
}
fn default_subtitle_langs() -> String {
    "tr,en".into()
}
fn default_filename_template() -> String {
    crate::core::naming::DEFAULT_TEMPLATE.into()
}
fn default_bridge_port() -> u16 {
    DEFAULT_BRIDGE_PORT
}

/// Geriye dönük uyumlu (schema-versioned v3) ayar yapısı.
/// Eski v1/v2 `settings.json` dosyaları kayıpsız yükseltilir.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Settings {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default = "default_download_dir")]
    pub download_dir: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_concurrent_downloads")]
    pub concurrent_downloads: u32,
    #[serde(default = "default_true")]
    pub clipboard_monitor: bool,
    #[serde(default = "default_false")]
    pub sponsorblock_default: bool,
    #[serde(default = "default_sponsorblock_categories")]
    pub sponsorblock_categories: Vec<String>,
    #[serde(default = "default_true")]
    pub embed_metadata: bool,
    #[serde(default = "default_true")]
    pub embed_thumbnail: bool,
    #[serde(default = "default_true")]
    pub playlist_subfolder: bool,
    #[serde(default = "default_true")]
    pub auto_update_ytdlp: bool,
    #[serde(default = "default_update_manifest_url")]
    pub update_manifest_url: String,
    #[serde(default = "default_video_format")]
    pub default_video_format: String,
    #[serde(default = "default_audio_format")]
    pub default_audio_format: String,
    #[serde(default = "default_resolution")]
    pub default_resolution: String,
    #[serde(default = "default_audio_quality")]
    pub default_audio_quality: String,
    #[serde(default = "default_language")]
    pub language: String,
    // v3 Gelişmiş İndirme & Tarayıcı Köprüsü Alanları
    #[serde(default = "default_empty_string")]
    pub download_rate_limit: String,
    #[serde(default = "default_empty_string")]
    pub proxy_url: String,
    #[serde(default = "default_false")]
    pub download_subtitles: bool,
    #[serde(default = "default_subtitle_langs")]
    pub subtitle_langs: String,
    #[serde(default = "default_false")]
    pub bridge_enabled: bool,
    #[serde(default = "default_bridge_port")]
    pub bridge_port: u16,
    #[serde(default = "generate_bridge_token")]
    pub bridge_token: String,
    /// Tarayıcı eklentisinin paylaştığı YouTube çerezlerini indirmelerde kullan (gizli, yaşa
    /// kısıtlı, üyelere özel videolar). Çerezler yalnızca bu bilgisayarda kalır.
    #[serde(default = "default_false")]
    pub use_browser_cookies: bool,
    /// Windows oturumu açılınca uygulamayı otomatik başlat.
    #[serde(default = "default_false")]
    pub launch_at_startup: bool,
    /// Windows ile başlarken pencere açmadan sistem tepsisinde başla.
    #[serde(default = "default_true")]
    pub start_minimized: bool,
    /// Pencereyi kapatınca uygulama çıkmasın, tepside çalışmaya devam etsin (köprü, pano, indirmeler).
    #[serde(default = "default_false")]
    pub close_to_tray: bool,
    /// Pencereyi simge durumuna küçültünce görev çubuğu yerine sistem tepsisine gizle.
    #[serde(default = "default_false")]
    pub minimize_to_tray: bool,
    /// RAM tasarrufu: tepsideyken ve boştayken pencere bileşenini bellekten kaldır (~150-300 MB).
    #[serde(default = "default_false")]
    pub ram_saver: bool,
    // v4/v7 Hata Bildirimi & Geri Bildirim Alanları
    #[serde(default = "default_true")]
    pub bug_report_remote_enabled: bool,
    #[serde(default = "default_bug_report_endpoint")]
    pub bug_report_endpoint: String,
    #[serde(default = "default_bug_report_repo")]
    pub bug_report_repo: String,
    // v5 Dosya Adlandırma Şablonları (tekil indirme / playlist öğesi)
    #[serde(default = "default_filename_template")]
    pub filename_template: String,
    #[serde(default = "default_filename_template")]
    pub playlist_filename_template: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: CURRENT_SETTINGS_SCHEMA_VERSION,
            download_dir: default_download_dir(),
            theme: default_theme(),
            concurrent_downloads: default_concurrent_downloads(),
            clipboard_monitor: true,
            sponsorblock_default: false,
            sponsorblock_categories: default_sponsorblock_categories(),
            embed_metadata: true,
            embed_thumbnail: true,
            playlist_subfolder: true,
            auto_update_ytdlp: true,
            update_manifest_url: default_update_manifest_url(),
            default_video_format: default_video_format(),
            default_audio_format: default_audio_format(),
            default_resolution: default_resolution(),
            default_audio_quality: default_audio_quality(),
            language: default_language(),
            download_rate_limit: String::new(),
            proxy_url: String::new(),
            download_subtitles: false,
            subtitle_langs: default_subtitle_langs(),
            // Yeni kurulumda köprü açık gelir: eklenti kullanıcı onayıyla (kodla) eşleşir.
            // Eski settings.json dosyalarında alan yoksa serde varsayılanı (kapalı) korunur.
            bridge_enabled: true,
            bridge_port: DEFAULT_BRIDGE_PORT,
            bridge_token: generate_bridge_token(),
            use_browser_cookies: false,
            // Yeni kurulumda Windows ile tepside başlama, tepsiye küçültme ve RAM tasarrufu açık gelir;
            // eski settings.json dosyalarında alan yoksa serde varsayılanları korunur.
            launch_at_startup: true,
            start_minimized: true,
            close_to_tray: true,
            minimize_to_tray: true,
            ram_saver: true,
            bug_report_remote_enabled: true,
            bug_report_endpoint: default_bug_report_endpoint(),
            bug_report_repo: default_bug_report_repo(),
            filename_template: default_filename_template(),
            playlist_filename_template: default_filename_template(),
        }
    }
}

impl Settings {
    /// Eski sürüm (v1/v2) `settings.json` dosyalarını güvenli biçimde normalize eder ve v3'e yükseltir.
    pub fn migrate(mut self) -> Self {
        if self.concurrent_downloads == 0 {
            self.concurrent_downloads = 1;
        } else if self.concurrent_downloads > 10 {
            self.concurrent_downloads = 10;
        }

        if self.default_resolution.ends_with('p') {
            self.default_resolution = self.default_resolution.trim_end_matches('p').to_string();
        }
        if self.default_audio_quality.eq_ignore_ascii_case("320kbps") {
            self.default_audio_quality = "320K".to_string();
        }

        if self.sponsorblock_categories.is_empty() {
            self.sponsorblock_categories = default_sponsorblock_categories();
        }

        if self.download_dir.trim().is_empty() {
            self.download_dir = default_download_dir();
        }

        self.download_rate_limit = self.download_rate_limit.trim().to_string();
        self.proxy_url = self.proxy_url.trim().to_string();
        self.bug_report_endpoint = self.bug_report_endpoint.trim().to_string();
        self.bug_report_repo = self.bug_report_repo.trim().to_string();
        if self.bug_report_endpoint.contains(".workers.dev/v1/reports")
            && self.bug_report_endpoint.contains("crabdl-reports.")
        {
            self.bug_report_endpoint.clear();
            self.bug_report_remote_enabled = true;
        }

        if self.subtitle_langs.trim().is_empty() {
            self.subtitle_langs = default_subtitle_langs();
        }

        self.filename_template = normalize_template(&self.filename_template);
        self.playlist_filename_template = normalize_template(&self.playlist_filename_template);

        if self.bridge_port < 1024 {
            self.bridge_port = DEFAULT_BRIDGE_PORT;
        }

        if self.bridge_token.trim().len() < 16 {
            self.bridge_token = generate_bridge_token();
        }

        self.schema_version = CURRENT_SETTINGS_SCHEMA_VERSION;
        self
    }
}

/// Geçersiz, boş veya aşırı uzun adlandırma şablonlarını varsayılana çevirir.
fn normalize_template(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.chars().count() > crate::core::naming::MAX_TEMPLATE_LEN
        || !crate::core::naming::validate_template(trimmed).is_empty()
    {
        default_filename_template()
    } else {
        trimmed.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_naming_templates_and_repairs_invalid_ones() {
        let parsed: Settings = serde_json::from_str("{}").expect("empty JSON should parse");
        let migrated = parsed.migrate();
        assert_eq!(migrated.filename_template, "{title}");
        assert_eq!(migrated.playlist_filename_template, "{title}");

        let custom: Settings = serde_json::from_str(
            r#"{"filename_template": " {artist} - {track} ", "playlist_filename_template": "{index} - {nonsense}"}"#,
        )
        .expect("custom JSON should parse");
        let migrated = custom.migrate();
        assert_eq!(migrated.filename_template, "{artist} - {track}");
        assert_eq!(migrated.playlist_filename_template, "{title}");
    }

    #[test]
    fn migrates_legacy_v1_settings_json_to_v3() {
        let legacy_json = r#"{
            "download_dir": "C:\\Downloads",
            "theme": "light",
            "concurrent_downloads": 5,
            "clipboard_monitor": false,
            "sponsorblock_default": true,
            "default_video_format": "mkv",
            "default_audio_format": "mp3",
            "default_resolution": "1080p",
            "default_audio_quality": "320kbps",
            "language": "tr"
        }"#;

        let parsed: Settings = serde_json::from_str(legacy_json).expect("legacy JSON should parse");
        let migrated = parsed.migrate();

        assert_eq!(migrated.schema_version, CURRENT_SETTINGS_SCHEMA_VERSION);
        assert_eq!(migrated.theme, "light");
        assert_eq!(migrated.concurrent_downloads, 5);
        assert!(!migrated.clipboard_monitor);
        assert!(migrated.sponsorblock_default);
        assert_eq!(migrated.default_resolution, "1080");
        assert_eq!(migrated.default_audio_quality, "320K");
        assert!(migrated.embed_metadata);
        assert!(migrated.embed_thumbnail);
        assert!(!migrated.bridge_enabled);
        assert!(!migrated.use_browser_cookies);
        // Eski kullanıcıların davranışı değişmez: tepsi ve RAM tasarrufu kapalı, otomatik başlatma kapalı.
        assert!(
            !migrated.close_to_tray
                && !migrated.minimize_to_tray
                && !migrated.ram_saver
                && !migrated.launch_at_startup
        );
        assert!(migrated.start_minimized);
        assert_eq!(migrated.bridge_port, DEFAULT_BRIDGE_PORT);
        assert!(migrated.bridge_token.len() >= 32);
        assert_eq!(migrated.subtitle_langs, "tr,en");
    }

    #[test]
    fn migrates_v2_settings_and_clamps_bounds() {
        let mut s = Settings::default();
        s.schema_version = 2;
        s.concurrent_downloads = 99;
        s.bridge_port = 80;
        s.bridge_token = "short".into();
        let m = s.migrate();

        assert_eq!(m.schema_version, CURRENT_SETTINGS_SCHEMA_VERSION);
        assert_eq!(m.concurrent_downloads, 10);
        assert_eq!(m.bridge_port, DEFAULT_BRIDGE_PORT);
        assert!(m.bridge_token.len() >= 32);
    }

    #[test]
    fn migrates_and_scrubs_internal_bug_report_endpoint_urls() {
        let legacy_v6: Settings = serde_json::from_str(
            r#"{"schema_version": 6, "bug_report_endpoint": "https://crabdl-reports.example.workers.dev/v1/reports"}"#,
        )
        .expect("v6 JSON should parse");
        let upgraded = legacy_v6.migrate();
        assert_eq!(upgraded.schema_version, CURRENT_SETTINGS_SCHEMA_VERSION);
        assert_eq!(upgraded.bug_report_endpoint, "");
        assert!(upgraded.bug_report_remote_enabled);

        let custom: Settings = serde_json::from_str(
            r#"{"schema_version": 7, "bug_report_remote_enabled": false, "bug_report_endpoint": "https://custom.example/reports"}"#,
        )
        .expect("v7 custom JSON should parse");
        let kept = custom.migrate();
        assert!(!kept.bug_report_remote_enabled);
        assert_eq!(kept.bug_report_endpoint, "https://custom.example/reports");
    }

    #[test]
    fn fresh_defaults_enable_windows_startup_and_tray_options() {
        let fresh = Settings::default();
        assert_eq!(fresh.schema_version, CURRENT_SETTINGS_SCHEMA_VERSION);
        assert!(fresh.launch_at_startup);
        assert!(fresh.start_minimized);
        assert!(fresh.close_to_tray);
        assert!(fresh.minimize_to_tray);
        assert!(fresh.ram_saver);
    }
}
