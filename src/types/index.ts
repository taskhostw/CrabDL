// ========================
// Video ve Playlist Modelleri
// ========================

export interface VideoInfo {
  id: string;
  title: string;
  thumbnail: string;
  duration: number;
  channel: string;
  url: string;
  max_resolution?: number;
  /** Gerçek format boyutları (yalnızca tek video analizinde veya boyut yoklamasında dolu). */
  size_hints?: SizeHints | null;
}

export interface SizeHints {
  video: Array<{ height: number; bytes: number }>;
  audio_bytes: number;
}

export interface PlaylistInfo {
  id: string;
  title: string;
  thumbnail: string;
  channel: string;
  url: string;
  video_count: number;
  videos: VideoInfo[];
  source: string;
  /** Gizli, silinmiş veya hesabı kapatılmış olduğu için listelenmeyen video sayısı. */
  skipped_count?: number;
}

// ========================
// Dosya Adlandırma
// ========================

export interface NamingContext {
  index: number;
  total: number;
  playlist_title: string;
  channel: string;
  media_id: string;
  source: string;
  duration: number;
  date: string;
  use_playlist_folder: boolean;
}

export interface NamingIssue {
  code:
    | "unknown_token"
    | "unknown_modifier"
    | "unclosed_brace"
    | "stray_brace"
    | "empty_token"
    | "empty"
    | "too_long"
    | string;
  detail: string;
}

export interface NamingPreviewRequest {
  template: string;
  title: string;
  format_type: "video" | "audio";
  quality: string;
  ext: string;
  output_dir?: string;
  naming: NamingContext;
}

export interface NamingPreview {
  path: string;
  issues: NamingIssue[];
}

// ========================
// İndirme Görev Modeli
// ========================

export interface FormatInfo {
  format_id: string;
  ext: string;
  type: "video" | "audio";
  resolution: string;
}

export type DownloadStatus =
  | "queued"
  | "downloading"
  | "paused"
  | "completed"
  | "error"
  | "cancelled";

export interface DownloadTask {
  id: string;
  video: VideoInfo;
  source?: string;
  format: FormatInfo;
  status: DownloadStatus;
  progress: number;
  speed: string;
  eta: string;
  output_path: string;
  output_dir: string;
  sponsorblock_enabled: boolean;
  sponsorblock_categories: string[];
  embed_metadata: boolean;
  embed_thumbnail: boolean;
  rate_limit: string;
  proxy_url: string;
  download_subtitles: boolean;
  subtitle_langs: string;
  filename_template: string;
  naming_template: string;
  naming: NamingContext;
  error_message?: string;
  /** Hata kodu (`private`, `unavailable`, `network` ...). Bkz. `core/errors.rs`. */
  error_code?: string;
  /** Aynı isteği tekrar denemek anlamlı mı? `false` ise "Hataları dene" atlar. */
  error_retryable?: boolean;
  /** Tarayıcı çerezleriyle çözülebilir mi (gizli, yaşa kısıtlı, üyelere özel). */
  error_needs_cookies?: boolean;
  /** Görev tamamlandı ama bir bölümü atlandı (ör. `subtitles_skipped`). */
  warning_message?: string;
}

export interface DownloadRequest {
  video_url: string;
  video_id: string;
  video_title: string;
  output_dir: string;
  format_type: "video" | "audio";
  quality: string;
  ext: string;
  filename_template: string;
  sponsorblock_enabled: boolean;
  sponsorblock_categories: string[];
  embed_metadata: boolean;
  embed_thumbnail: boolean;
  rate_limit: string;
  proxy_url: string;
  download_subtitles: boolean;
  subtitle_langs: string;
  naming_template: string;
  naming: NamingContext;
}

// ========================
// Kalıcı İndirme Geçmişi
// ========================

export interface HistoryEntry {
  id: string;
  video_id: string;
  title: string;
  channel: string;
  thumbnail: string;
  url: string;
  source: string;
  format_type: "video" | "audio" | string;
  quality: string;
  ext: string;
  output_path: string;
  duration: number;
  completed_at: number;
}

// ========================
// Event Payload Modelleri
// ========================

export interface ProgressPayload {
  video_id: string;
  percent: number;
  speed: string;
  eta: string;
  status: string;
}

export interface ClipboardDetectedPayload {
  url: string;
  source: "youtube" | "spotify" | string;
}

export interface BridgeUrlPayload {
  url: string;
  source: "youtube" | "spotify" | string;
}

export interface BridgeDownloadPayload {
  url: string;
  title?: string | null;
  channel?: string | null;
  thumbnail?: string | null;
  duration?: number | null;
  format_type: "video" | "audio";
  quality: string;
  ext: string;
  sponsorblock_enabled?: boolean | null;
  download_subtitles?: boolean | null;
  focus?: boolean;
  source: string;
}

export interface BridgeBatchItem {
  url: string;
  title?: string | null;
  channel?: string | null;
  thumbnail?: string | null;
  duration?: number | null;
  source: string;
}

export interface BridgeBatchPayload {
  items: BridgeBatchItem[];
  format_type: "video" | "audio";
  quality: string;
  ext: string;
  subfolder?: string | null;
  sponsorblock_enabled?: boolean | null;
  download_subtitles?: boolean | null;
}

export interface BridgeTaskActionPayload {
  action: "pause" | "resume" | "cancel" | "retry" | "remove";
  task_id: string;
}

export interface BridgeTaskSnapshot {
  id: string;
  title: string;
  status: string;
  percent: number;
  speed: string;
  eta: string;
  format_type: string;
  quality: string;
  ext: string;
  output_path: string;
  error_message: string | null;
}

export interface BridgeStatus {
  enabled: boolean;
  port: number;
  endpoint: string;
  token: string;
}

export interface ExtensionInstallInfo {
  ready: boolean;
  folder_path: string;
  version: string | null;
  source: "bundled" | "workspace" | "managed" | "missing" | string;
}

// ========================
// Kırpma İşlemleri (Trimmer)
// ========================

export interface MediaProbeInfo {
  path: string;
  filename: string;
  duration: number;
  size_bytes: number;
  has_video: boolean;
  has_audio: boolean;
  extension: string;
}

export interface TrimRequest {
  job_id: string;
  input_path: string;
  output_path: string;
  start_time: number;
  end_time: number;
  output_format: "copy" | "mp4" | "mkv" | "webm" | "mp3" | "m4a" | "wav" | "gif";
}

export interface TrimProgressPayload {
  job_id: string;
  percent: number;
  current_time: number;
  status: string;
}

// ========================
// Güncelleme & Teşhis Modelleri
// ========================

export interface UpdateInfo {
  available: boolean;
  current_version: string;
  latest_version: string | null;
  release_notes: string | null;
  download_url: string | null;
  pub_date: string | null;
  sha256: string | null;
  mandatory: boolean;
}

export interface UpdateDownloadProgress {
  downloaded_bytes: number;
  total_bytes: number;
  percent: number;
  status: string;
}

export interface VerifiedUpdateResult {
  file_path: string;
  sha256: string;
  verified: boolean;
}

export interface EngineUpdateResult {
  updated: boolean;
  status?: "updated" | "up_to_date" | "installed" | string;
  previous_version: string | null;
  current_version: string | null;
  message: string;
}

export interface ResolvedBinary {
  name: string;
  path: string;
  source: "managed" | "bundled" | "dev_binaries" | "system_path";
}

export interface EngineComponentStatus {
  name: string;
  available: boolean;
  version: string | null;
  source: ResolvedBinary["source"];
  path: string;
  writable: boolean;
}

export interface EngineHealthStatus {
  ready: boolean;
  managed_dir: string;
  ytdlp: EngineComponentStatus;
  ffmpeg: EngineComponentStatus;
}

export interface EngineInstallProgress {
  component: string;
  stage: "downloading" | "extracting" | "verifying" | "completed" | "error" | string;
  percent: number;
  downloaded_bytes: number;
  total_bytes: number;
  message: string;
}

export interface DiagnosticsInfo {
  app_version: string;
  settings_schema_version: number;
  os: string;
  arch: string;
  ytdlp: ResolvedBinary;
  ytdlp_version: string | null;
  ffmpeg: ResolvedBinary;
  ffmpeg_version: string | null;
  active_downloads: number;
  active_trims: number;
  history_count: number;
  bridge_enabled: boolean;
  bridge_port: number;
}

// ========================
// Hata Bildirimi & Anonim Tanılama
// ========================

export interface AppLogEntry {
  timestamp_ms: number;
  level: string;
  module: string;
  message: string;
}

export interface AnonymousDiagnostics {
  report_schema_version: number;
  generated_at_ms: number;
  app_version: string;
  settings_schema_version: number;
  os: string;
  arch: string;
  cpu_cores: number;
  language: string;
  theme: string;
  concurrent_downloads: number;
  sponsorblock_enabled: boolean;
  subtitles_enabled: boolean;
  proxy_configured: boolean;
  rate_limit_configured: boolean;
  bridge_enabled: boolean;
  ytdlp_source: string;
  ytdlp_version: string | null;
  ffmpeg_source: string;
  ffmpeg_version: string | null;
  active_downloads: number;
  active_trims: number;
  history_count: number;
  recent_logs: AppLogEntry[];
}

export type BugReportCategory = "bug" | "download" | "improvement" | "performance";
export type BugReportSeverity = "low" | "medium" | "high" | "critical";

export interface BugReportSubmission {
  category: BugReportCategory;
  severity: BugReportSeverity;
  title: string;
  description: string;
  steps_to_reproduce: string;
  include_diagnostics: boolean;
}

export interface BugReportReceipt {
  report_id: string;
  delivery: "remote_api" | "local_saved" | string;
  saved_path: string | null;
  github_issue_url: string | null;
  markdown: string;
}

export type BugReportStatus =
  | "new"
  | "triaging"
  | "resolved"
  | "wontfix"
  | "local_saved";

export interface SubmittedBugReport {
  report_id: string;
  category: BugReportCategory | string;
  severity: BugReportSeverity | string;
  title: string;
  description: string;
  steps_to_reproduce: string;
  delivery: "remote_api" | "local_saved" | string;
  status: BugReportStatus | string;
  resolution_note: string;
  saved_path: string | null;
  github_issue_url: string | null;
  markdown: string;
  app_version: string;
  created_at_ms: number;
  updated_at_ms: number;
  last_synced_at_ms: number | null;
  trackable: boolean;
}

export interface BugReportQuotaStatus {
  cooldown_remaining_sec: number;
  cooldown_total_sec: number;
  daily_used: number;
  daily_limit: number;
  daily_remaining: number;
}

export interface SubmittedReportsOverview {
  reports: SubmittedBugReport[];
  quota: BugReportQuotaStatus;
}

// ========================
// Ayar Modeli (Schema v4)
// ========================

export interface AppSettings {
  schema_version: number;
  download_dir: string;
  theme: "dark" | "light" | "system";
  concurrent_downloads: number;
  clipboard_monitor: boolean;
  sponsorblock_default: boolean;
  sponsorblock_categories: string[];
  embed_metadata: boolean;
  embed_thumbnail: boolean;
  playlist_subfolder: boolean;
  auto_update_ytdlp: boolean;
  update_manifest_url: string;
  default_video_format: string;
  default_audio_format: string;
  default_resolution: string;
  default_audio_quality: string;
  language: "tr" | "en";
  download_rate_limit: string;
  proxy_url: string;
  download_subtitles: boolean;
  subtitle_langs: string;
  bridge_enabled: boolean;
  bridge_port: number;
  bridge_token: string;
  /** Eklentinin paylaştığı YouTube çerezlerini indirmelerde kullan. */
  use_browser_cookies: boolean;
  /** Windows oturumu açılınca uygulamayı başlat. */
  launch_at_startup: boolean;
  /** Windows ile başlarken pencere açmadan tepside bekle. */
  start_minimized: boolean;
  /** Kapat düğmesi pencereyi gizler, uygulama tepside çalışmaya devam eder. */
  close_to_tray: boolean;
  /** Küçült düğmesi pencereyi görev çubuğu yerine sistem tepsisine gizler. */
  minimize_to_tray: boolean;
  /** Gizliyken ve boştayken pencere bileşenini bellekten kaldır. */
  ram_saver: boolean;
  bug_report_remote_enabled: boolean;
  bug_report_endpoint: string;
  bug_report_repo: string;
  filename_template: string;
  playlist_filename_template: string;
}

// ========================
// Eklenti Eşleştirme & Çerez Paylaşımı
// ========================

/** `bridge-pair-request` olayı: eklenti anahtarsız eşleştirme istiyor. */
export interface BridgePairRequest {
  requestId: string;
  /** Eklentide gösterilen kodla karşılaştırılacak 6 haneli kod ("482 913"). */
  code: string;
  browser: string;
  origin: string;
}

export interface CookieInfo {
  enabled: boolean;
  present: boolean;
  count: number;
  signed_in: boolean;
  /** Son güncelleme (Unix ms), yoksa 0. */
  updated_at: number;
}

export interface DownloadErrorPayload {
  videoId: string;
  error: string;
  code?: string;
  retryable?: boolean;
  needsCookies?: boolean;
}
