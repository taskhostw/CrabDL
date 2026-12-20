import { useSettingsStore } from "@/store/settingsStore";
import { useDownloadStore } from "@/store/downloadStore";
import { cancelDownload, pauseDownload } from "@/services/tauriApi";
import { reportError } from "@/lib/reportError";
import { sanitizeFilename } from "@/lib/utils";
import { translate } from "@/lib/i18n";
import {
  buildBatchNaming,
  buildNamingContext,
  pickTemplate,
  type BatchNaming,
} from "@/lib/naming";
import type { VideoInfo, DownloadTask } from "@/types";

/** Playlist bağlamı: sıra numarası ve klasör adı için listenin tamamı gerekir. */
export interface PlaylistContext {
  title: string;
  allVideos: VideoInfo[];
  useFolder: boolean;
}

function joinOutputDir(baseDir: string, subDir?: string): string {
  const cleanBase = baseDir.replace(/[\\/]+$/, "");
  if (!subDir) return cleanBase;
  const sep = cleanBase.includes("\\") ? "\\" : "/";
  return cleanBase ? `${cleanBase}${sep}${subDir}` : subDir;
}

/**
 * Tekli ve toplu indirme işlemlerini yöneten hook.
 */
export function useDownload() {
  const settings = useSettingsStore((s) => s.settings);

  const buildTask = (
    video: VideoInfo,
    formatType: "video" | "audio",
    quality: string,
    ext: string,
    customTargetDir?: string,
    source?: string,
    batch?: BatchNaming
  ): DownloadTask => {
    const taskId = `${video.id}_${formatType}_${quality}_${ext}`;
    // Eski sürümlerle uyum için yedek şablon. Asıl ad `naming_template` ile Rust'ta çözülür
    // ve aynı medyanın farklı formatları orada otomatik ayrıştırılır.
    const filename_template = `${sanitizeFilename(video.title, 100)}.%(ext)s`;
    const resolvedSource =
      source || (video.url.startsWith("ytsearch1:") ? "spotify" : "youtube");
    const naming = buildNamingContext(video, resolvedSource, batch);

    const finalOutputDir = joinOutputDir(settings.download_dir || "", customTargetDir);

    return {
      id: taskId,
      video,
      source: resolvedSource,
      format: { format_id: "", ext, type: formatType, resolution: quality },
      status: "queued",
      progress: 0,
      speed: "",
      eta: "",
      output_path: "",
      output_dir: finalOutputDir,
      sponsorblock_enabled: settings.sponsorblock_default,
      sponsorblock_categories: settings.sponsorblock_categories,
      embed_metadata: settings.embed_metadata,
      embed_thumbnail: settings.embed_thumbnail,
      rate_limit: settings.download_rate_limit,
      proxy_url: settings.proxy_url,
      download_subtitles: settings.download_subtitles,
      subtitle_langs: settings.subtitle_langs,
      filename_template,
      naming_template: pickTemplate(settings, naming.total > 1),
      naming,
    };
  };

  const enqueueDownload = async (
    video: VideoInfo,
    formatType: "video" | "audio",
    quality: string,
    ext: string,
    customTargetDir?: string,
    source?: string,
    batch?: BatchNaming
  ) => {
    const taskId = `${video.id}_${formatType}_${quality}_${ext}`;
    const existing = useDownloadStore.getState().tasks.get(taskId);
    if (existing) {
      const proceed = window.confirm(translate(settings.language, "msg.duplicate"));
      if (!proceed) return;
      if (existing.status === "downloading") {
        await cancelDownload(taskId).catch(() => undefined);
      }
    }

    const task = buildTask(video, formatType, quality, ext, customTargetDir, source, batch);
    useDownloadStore.getState().addTask(task);
    useDownloadStore.getState().processQueue();
  };

  /**
   * Toplu (playlist) indirmelerde tek tek onay sormak yerine akıllı duplicate kontrolü uygular.
   */
  const enqueueBatch = async (
    videos: VideoInfo[],
    formatType: "video" | "audio",
    quality: string,
    ext: string,
    customTargetDir?: string,
    source?: string,
    playlist?: PlaylistContext
  ) => {
    if (videos.length === 0) return;

    const batch = playlist
      ? buildBatchNaming(playlist.allVideos, playlist.title, playlist.useFolder)
      : undefined;

    if (videos.length === 1) {
      await enqueueDownload(videos[0], formatType, quality, ext, customTargetDir, source, batch);
      return;
    }

    const existingMap = useDownloadStore.getState().tasks;
    const duplicates: VideoInfo[] = [];
    const fresh: VideoInfo[] = [];

    for (const v of videos) {
      const taskId = `${v.id}_${formatType}_${quality}_${ext}`;
      if (existingMap.has(taskId)) {
        duplicates.push(v);
      } else {
        fresh.push(v);
      }
    }

    let targets = videos;
    if (duplicates.length > 0) {
      const skipDuplicates = window.confirm(
        translate(settings.language, "msg.duplicateBatch", { n: duplicates.length })
      );
      if (skipDuplicates) {
        targets = fresh;
      }
    }

    if (targets.length === 0) return;

    const batchTasks = targets.map((v) =>
      buildTask(v, formatType, quality, ext, customTargetDir, source, batch)
    );
    useDownloadStore.getState().addTasks(batchTasks);
    useDownloadStore.getState().processQueue();
  };

  const cancel = async (taskId: string) => {
    try {
      const store = useDownloadStore.getState();
      const task = store.tasks.get(taskId);
      store.markCancelled(taskId);
      if (task?.status === "downloading") {
        await cancelDownload(taskId);
      }
      useDownloadStore.getState().processQueue();
    } catch (error) {
      reportError("download.cancel", error);
    }
  };

  const pause = async (taskId: string) => {
    try {
      const store = useDownloadStore.getState();
      const task = store.tasks.get(taskId);
      // Önce store'u paused yap ki gecikmeli progress event'i durumu bozmasın
      store.markPaused(taskId);
      if (task?.status === "downloading") {
        await pauseDownload(taskId);
      }
      useDownloadStore.getState().processQueue();
    } catch (error) {
      reportError("download.pause", error);
    }
  };

  const resume = async (taskId: string) => {
    const store = useDownloadStore.getState();
    store.requeueTask(taskId);
    store.processQueue();
  };

  const retry = async (taskId: string) => {
    const store = useDownloadStore.getState();
    store.requeueTask(taskId);
    store.processQueue();
  };

  return { enqueueDownload, enqueueBatch, cancel, pause, resume, retry };
}
