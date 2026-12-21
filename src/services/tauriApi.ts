import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { toAppError } from "@/lib/errors";
import type {
  AnonymousDiagnostics,
  AppSettings,
  BridgeStatus,
  BridgePairRequest,
  CookieInfo,
  SizeHints,
  BridgeTaskSnapshot,
  BugReportReceipt,
  BugReportSubmission,
  DiagnosticsInfo,
  DownloadRequest,
  EngineHealthStatus,
  EngineUpdateResult,
  ExtensionInstallInfo,
  HistoryEntry,
  MediaProbeInfo,
  NamingPreview,
  NamingPreviewRequest,
  PlaylistInfo,
  SubmittedReportsOverview,
  TrimRequest,
  UpdateInfo,
  VerifiedUpdateResult,
} from "@/types";

/**
 * Tüm komut çağrıları buradan geçer. Rust'tan gelen düz metin veya `ApiError` reddi tek bir
 * `AppError` biçimine çevrilir, böylece arayüz her yerde aynı şekilde açıklama üretebilir.
 */
async function invoke<T = void>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await tauriInvoke<T>(cmd, args);
  } catch (err) {
    throw toAppError(err);
  }
}

/**
 * Tauri invoke komutlarının merkezi, tip-güvenli wrapper modülü.
 */

// ========================
// Playlist & Analiz
// ========================

export async function analyzePlaylist(url: string): Promise<PlaylistInfo> {
  return invoke<PlaylistInfo>("analyze_playlist", { url });
}

// ========================
// İndirme İşlemleri
// ========================

export async function startDownload(request: DownloadRequest): Promise<void> {
  return invoke("start_download", { request });
}

export async function previewFilename(
  request: NamingPreviewRequest
): Promise<NamingPreview> {
  return invoke<NamingPreview>("preview_filename", { request });
}

export async function cancelDownload(videoId: string): Promise<void> {
  return invoke("cancel_download", { videoId });
}

export async function pauseDownload(videoId: string): Promise<void> {
  return invoke("pause_download", { videoId });
}

// ========================
// Kalıcı İndirme Geçmişi
// ========================

export async function getHistory(): Promise<HistoryEntry[]> {
  return invoke<HistoryEntry[]>("get_history");
}

export async function addHistoryEntry(
  entry: HistoryEntry
): Promise<HistoryEntry[]> {
  return invoke<HistoryEntry[]>("add_history_entry", { entry });
}

export async function deleteHistoryEntry(id: string): Promise<HistoryEntry[]> {
  return invoke<HistoryEntry[]>("delete_history_entry", { id });
}

export async function clearHistory(): Promise<void> {
  return invoke("clear_history");
}

export async function checkFileExists(path: string): Promise<boolean> {
  return invoke<boolean>("check_file_exists", { path });
}

// ========================
// Medya Kırpıcı (Trimmer)
// ========================

export async function probeMedia(path: string): Promise<MediaProbeInfo> {
  return invoke<MediaProbeInfo>("probe_media", { path });
}

export async function trimMedia(request: TrimRequest): Promise<string> {
  return invoke<string>("trim_media", { request });
}

export async function cancelTrim(jobId: string): Promise<void> {
  return invoke("cancel_trim", { jobId });
}

// ========================
// Ayar, Köprü & Sistem İşlemleri
// ========================

export async function getSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("get_settings");
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  return invoke<AppSettings>("save_settings", { settings });
}

export async function selectOutputDirectory(): Promise<string | null> {
  return invoke<string | null>("select_output_directory");
}

export async function selectMediaFile(): Promise<string | null> {
  return invoke<string | null>("select_media_file");
}

export async function openInExplorer(path: string): Promise<void> {
  return invoke("open_in_explorer", { path });
}

export async function getDiagnostics(): Promise<DiagnosticsInfo> {
  return invoke<DiagnosticsInfo>("get_diagnostics");
}

export async function getBridgeStatus(): Promise<BridgeStatus> {
  return invoke<BridgeStatus>("get_bridge_status");
}

export async function regenerateBridgeToken(): Promise<AppSettings> {
  return invoke<AppSettings>("regenerate_bridge_token");
}

export async function syncBridgeTasks(
  tasks: BridgeTaskSnapshot[]
): Promise<void> {
  return invoke("sync_bridge_tasks", { tasks });
}

// ========================
// Güncelleme İşlemleri
// ========================

export async function checkForUpdates(): Promise<UpdateInfo> {
  return invoke<UpdateInfo>("check_for_updates");
}

export async function downloadAndVerifyUpdate(
  url: string,
  expectedSha256: string | null,
  version: string
): Promise<VerifiedUpdateResult> {
  return invoke<VerifiedUpdateResult>("download_and_verify_update", {
    url,
    expectedSha256,
    version,
  });
}

export async function updateYtDlp(): Promise<EngineUpdateResult> {
  return invoke<EngineUpdateResult>("update_yt_dlp");
}

export async function checkEngineHealth(): Promise<EngineHealthStatus> {
  return invoke<EngineHealthStatus>("check_engine_health");
}

export async function installMissingEngines(
  components?: string[]
): Promise<EngineHealthStatus> {
  return invoke<EngineHealthStatus>("install_missing_engines", {
    components: components ?? null,
  });
}

// ========================
// Hata Bildirimi & Anonim Tanılama
// ========================

export async function collectAnonymousDiagnostics(): Promise<AnonymousDiagnostics> {
  return invoke<AnonymousDiagnostics>("collect_anonymous_diagnostics");
}

export async function submitBugReport(
  report: BugReportSubmission
): Promise<BugReportReceipt> {
  return invoke<BugReportReceipt>("submit_bug_report", { report });
}

export async function exportBugReport(
  report: BugReportSubmission
): Promise<string | null> {
  return invoke<string | null>("export_bug_report", { report });
}

export async function getSubmittedBugReports(): Promise<SubmittedReportsOverview> {
  return invoke<SubmittedReportsOverview>("get_submitted_bug_reports");
}

export async function refreshBugReportStatuses(): Promise<SubmittedReportsOverview> {
  return invoke<SubmittedReportsOverview>("refresh_bug_report_statuses");
}

export async function deleteSubmittedBugReport(
  reportId: string
): Promise<SubmittedReportsOverview> {
  return invoke<SubmittedReportsOverview>("delete_submitted_bug_report", {
    reportId,
  });
}

// ========================
// Boyut Yoklaması, Eklenti Eşleştirme & Çerez Paylaşımı
// ========================

/** Tek videonun gerçek format boyutlarını yoklar (tahmini kalibre etmek için). */
export async function probeSizeHints(url: string): Promise<SizeHints | null> {
  return invoke<SizeHints | null>("probe_size_hints", { url });
}

export async function bridgePairPending(): Promise<BridgePairRequest[]> {
  return invoke<BridgePairRequest[]>("bridge_pair_pending");
}

export async function bridgePairDecide(
  requestId: string,
  approve: boolean
): Promise<boolean> {
  return invoke<boolean>("bridge_pair_decide", { requestId, approve });
}

export async function getCookieStatus(): Promise<CookieInfo> {
  return invoke<CookieInfo>("get_cookie_status");
}

export async function clearBrowserCookies(): Promise<CookieInfo> {
  return invoke<CookieInfo>("clear_browser_cookies");
}

export async function getExtensionInstallInfo(): Promise<ExtensionInstallInfo> {
  return invoke<ExtensionInstallInfo>("get_extension_install_info");
}

export async function prepareAndOpenExtensionFolder(): Promise<ExtensionInstallInfo> {
  return invoke<ExtensionInstallInfo>("prepare_and_open_extension_folder");
}

// ========================
// Hata Günlüğü, Pencere Yaşam Döngüsü & Sistem
// ========================

/** Arayüzde yakalanan hatayı anonim tanılama günlüğüne yazar (PII Rust tarafında maskelenir). */
export async function logClientError(context: string, message: string): Promise<void> {
  return invoke("log_client_error", { context, message });
}

/** Tüm olay dinleyicileri kurulunca çağrılır, bekleyen köprü olaylarını teslim aldırır. */
export async function frontendReady(): Promise<void> {
  return invoke("frontend_ready");
}

/** Windows ile başlatma kaydının gerçek durumu. */
export async function getAutostartEnabled(): Promise<boolean> {
  return invoke<boolean>("get_autostart_enabled");
}
