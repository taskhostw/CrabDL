import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  BridgeBatchPayload,
  BridgePairRequest,
  CookieInfo,
  DownloadErrorPayload,
  BridgeDownloadPayload,
  BridgeTaskActionPayload,
  BridgeUrlPayload,
  ClipboardDetectedPayload,
  EngineInstallProgress,
  EngineUpdateResult,
  ProgressPayload,
  TrimProgressPayload,
  UpdateDownloadProgress,
} from "@/types";

/**
 * Backend'den gelen Tauri event'lerini dinlemek için merkezi event bus.
 */

export async function onDownloadProgress(
  callback: (payload: ProgressPayload) => void
): Promise<UnlistenFn> {
  return listen<ProgressPayload>("download-progress", (event) => {
    callback(event.payload);
  });
}

export interface DownloadCompletePayload {
  videoId: string;
  filePath: string;
  /** Altyazı gibi isteğe bağlı bir bölüm atlandıysa kod (`subtitles_skipped`, `subtitles_manual_only`). */
  warning?: string | null;
}

export async function onDownloadComplete(
  callback: (payload: DownloadCompletePayload) => void
): Promise<UnlistenFn> {
  return listen<DownloadCompletePayload>(
    "download-complete",
    (event) => callback(event.payload)
  );
}

export async function onDownloadError(
  callback: (payload: DownloadErrorPayload) => void
): Promise<UnlistenFn> {
  return listen<DownloadErrorPayload>("download-error", (event) =>
    callback(event.payload)
  );
}

/** Tarayıcı eklentisi anahtarsız eşleştirme istedi (uygulamada onay gerekir). */
export async function onBridgePairRequest(
  callback: (payload: BridgePairRequest) => void
): Promise<UnlistenFn> {
  return listen<BridgePairRequest>("bridge-pair-request", (event) =>
    callback(event.payload)
  );
}

/** Eşleştirme tamamlandı ve eklenti anahtarı aldı. */
export async function onBridgePaired(callback: () => void): Promise<UnlistenFn> {
  return listen("bridge-paired", () => callback());
}

/** Eklenti çerezleri paylaştı veya silindi. */
export async function onCookiesUpdated(
  callback: (payload: CookieInfo) => void
): Promise<UnlistenFn> {
  return listen<CookieInfo>("cookies-updated", (event) => callback(event.payload));
}

export async function onTrimProgress(
  callback: (payload: TrimProgressPayload) => void
): Promise<UnlistenFn> {
  return listen<TrimProgressPayload>("trim-progress", (event) => {
    callback(event.payload);
  });
}

export async function onTrimComplete(
  callback: (payload: { jobId: string; outputPath: string }) => void
): Promise<UnlistenFn> {
  return listen<{ jobId: string; outputPath: string }>(
    "trim-complete",
    (event) => callback(event.payload)
  );
}

export async function onTrimError(
  callback: (payload: { jobId: string; error: string }) => void
): Promise<UnlistenFn> {
  return listen<{ jobId: string; error: string }>(
    "trim-error",
    (event) => callback(event.payload)
  );
}

export async function onClipboardDetected(
  callback: (payload: ClipboardDetectedPayload) => void
): Promise<UnlistenFn> {
  return listen<ClipboardDetectedPayload>("clipboard-detected", (event) => {
    callback(event.payload);
  });
}

export async function onBridgeUrlReceived(
  callback: (payload: BridgeUrlPayload) => void
): Promise<UnlistenFn> {
  return listen<BridgeUrlPayload>("bridge-url-received", (event) => {
    callback(event.payload);
  });
}

export async function onBridgeDownloadRequest(
  callback: (payload: BridgeDownloadPayload) => void
): Promise<UnlistenFn> {
  return listen<BridgeDownloadPayload>("bridge-download-request", (event) => {
    callback(event.payload);
  });
}

export async function onBridgeBatchRequest(
  callback: (payload: BridgeBatchPayload) => void
): Promise<UnlistenFn> {
  return listen<BridgeBatchPayload>("bridge-batch-request", (event) => {
    callback(event.payload);
  });
}

export async function onBridgeTaskAction(
  callback: (payload: BridgeTaskActionPayload) => void
): Promise<UnlistenFn> {
  return listen<BridgeTaskActionPayload>("bridge-task-action", (event) => {
    callback(event.payload);
  });
}

export async function onUpdateDownloadProgress(
  callback: (payload: UpdateDownloadProgress) => void
): Promise<UnlistenFn> {
  return listen<UpdateDownloadProgress>("update-download-progress", (event) => {
    callback(event.payload);
  });
}

export async function onEngineUpdated(
  callback: (payload: EngineUpdateResult) => void
): Promise<UnlistenFn> {
  return listen<EngineUpdateResult>("engine-updated", (event) => {
    callback(event.payload);
  });
}

export async function onEngineInstallProgress(
  callback: (payload: EngineInstallProgress) => void
): Promise<UnlistenFn> {
  return listen<EngineInstallProgress>("engine-install-progress", (event) => {
    callback(event.payload);
  });
}
