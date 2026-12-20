import { normalizeError } from "@/lib/errors";
import { create } from "zustand";
import type { DownloadRequest, DownloadTask, ProgressPayload } from "@/types";
import { useSettingsStore } from "@/store/settingsStore";
import { startDownload } from "@/services/tauriApi";

interface DownloadState {
  tasks: Map<string, DownloadTask>;
  addTask: (task: DownloadTask) => void;
  addTasks: (tasks: DownloadTask[]) => void;
  updateProgress: (payload: ProgressPayload) => void;
  markCompleted: (videoId: string, filePath: string, warning?: string | null) => void;
  markError: (
    videoId: string,
    error: string,
    meta?: { code?: string; retryable?: boolean; needsCookies?: boolean }
  ) => void;
  markCancelled: (videoId: string) => void;
  markPaused: (videoId: string) => void;
  requeueTask: (videoId: string) => void;
  retryAllFailed: () => void;
  removeTask: (videoId: string) => void;
  clearCompleted: () => void;
  getActiveCount: () => number;
  processQueue: () => void;
}

export const useDownloadStore = create<DownloadState>((set, get) => ({
  tasks: new Map(),

  addTask: (task) =>
    set((state) => {
      const newTasks = new Map(state.tasks);
      newTasks.set(task.id, task);
      return { tasks: newTasks };
    }),

  addTasks: (tasksToAdd) =>
    set((state) => {
      const newTasks = new Map(state.tasks);
      for (const task of tasksToAdd) {
        newTasks.set(task.id, task);
      }
      return { tasks: newTasks };
    }),

  // Yalnızca aktif "downloading" görevlerin ilerlemesini günceller;
  // duraklatılmış veya iptal edilmiş bir göreve gecikmeli event gelirse durumu bozmaz.
  updateProgress: (payload) =>
    set((state) => {
      const task = state.tasks.get(payload.video_id);
      if (!task || task.status !== "downloading") {
        return state;
      }
      const newTasks = new Map(state.tasks);
      newTasks.set(payload.video_id, {
        ...task,
        progress: Math.max(0, Math.min(100, payload.percent)),
        speed: payload.speed,
        eta: payload.eta,
      });
      return { tasks: newTasks };
    }),

  markCompleted: (videoId, filePath, warning) =>
    set((state) => {
      const task = state.tasks.get(videoId);
      if (!task) return state;
      const newTasks = new Map(state.tasks);
      newTasks.set(videoId, {
        ...task,
        status: "completed",
        progress: 100,
        output_path: filePath || task.output_dir,
        speed: "",
        eta: "",
        error_message: undefined,
        warning_message: warning || undefined,
      });
      return { tasks: newTasks };
    }),

  markError: (videoId, error, meta) =>
    set((state) => {
      const task = state.tasks.get(videoId);
      if (!task || task.status === "paused" || task.status === "cancelled") {
        return state;
      }
      const newTasks = new Map(state.tasks);
      newTasks.set(videoId, {
        ...task,
        status: "error",
        error_message: error,
        error_code: meta?.code,
        error_retryable: meta?.retryable,
        error_needs_cookies: meta?.needsCookies,
        speed: "",
        eta: "",
      });
      return { tasks: newTasks };
    }),

  markCancelled: (videoId) =>
    set((state) => {
      const task = state.tasks.get(videoId);
      if (!task) return state;
      const newTasks = new Map(state.tasks);
      newTasks.set(videoId, {
        ...task,
        status: "cancelled",
        speed: "",
        eta: "",
      });
      return { tasks: newTasks };
    }),

  markPaused: (videoId) =>
    set((state) => {
      const task = state.tasks.get(videoId);
      if (!task || (task.status !== "downloading" && task.status !== "queued")) {
        return state;
      }
      const newTasks = new Map(state.tasks);
      newTasks.set(videoId, {
        ...task,
        status: "paused",
        speed: "",
        eta: "",
      });
      return { tasks: newTasks };
    }),

  requeueTask: (videoId) =>
    set((state) => {
      const task = state.tasks.get(videoId);
      if (
        !task ||
        (task.status !== "paused" &&
          task.status !== "error" &&
          task.status !== "cancelled")
      ) {
        return state;
      }
      const newTasks = new Map(state.tasks);
      newTasks.set(videoId, {
        ...task,
        status: "queued",
        progress: task.status === "paused" ? task.progress : 0,
        speed: "",
        eta: "",
        error_message: undefined,
        error_code: undefined,
        error_retryable: undefined,
        error_needs_cookies: undefined,
      });
      return { tasks: newTasks };
    }),

  retryAllFailed: () => {
    set((state) => {
      const newTasks = new Map(state.tasks);
      for (const [id, task] of newTasks) {
        // Kalıcı hatalar (silinmiş, hesabı kapatılmış, telif...) aynı sonuçla biter, atla.
        if (task.status === "error" && task.error_retryable !== false) {
          newTasks.set(id, {
            ...task,
            status: "queued",
            progress: 0,
            speed: "",
            eta: "",
            error_message: undefined,
            error_code: undefined,
            error_retryable: undefined,
            error_needs_cookies: undefined,
          });
        }
      }
      return { tasks: newTasks };
    });
    get().processQueue();
  },

  removeTask: (videoId) =>
    set((state) => {
      const task = state.tasks.get(videoId);
      if (!task || task.status === "downloading") return state;
      const newTasks = new Map(state.tasks);
      newTasks.delete(videoId);
      return { tasks: newTasks };
    }),

  clearCompleted: () =>
    set((state) => {
      const newTasks = new Map(state.tasks);
      for (const [key, task] of newTasks) {
        if (
          task.status === "completed" ||
          task.status === "cancelled" ||
          task.status === "error"
        ) {
          newTasks.delete(key);
        }
      }
      return { tasks: newTasks };
    }),

  getActiveCount: () => {
    let count = 0;
    for (const task of get().tasks.values()) {
      if (task.status === "downloading") {
        count++;
      }
    }
    return count;
  },

  processQueue: () => {
    const { tasks, markError } = get();
    let activeCount = 0;
    const queuedTasks: DownloadTask[] = [];

    for (const task of tasks.values()) {
      if (task.status === "downloading") {
        activeCount++;
      } else if (task.status === "queued") {
        queuedTasks.push(task);
      }
    }

    const settings = useSettingsStore.getState().settings;
    const limit = Math.max(1, Math.min(10, settings.concurrent_downloads || 3));

    const toStart: DownloadTask[] = [];
    while (activeCount < limit && queuedTasks.length > 0) {
      toStart.push(queuedTasks.shift()!);
      activeCount++;
    }

    if (toStart.length === 0) return;

    set((state) => {
      const newTasks = new Map(state.tasks);
      for (const t of toStart) {
        newTasks.set(t.id, { ...t, status: "downloading" });
      }
      return { tasks: newTasks };
    });

    for (const nextTask of toStart) {
      const request: DownloadRequest = {
        video_url: nextTask.video.url,
        video_id: nextTask.id,
        video_title: nextTask.video.title,
        output_dir: nextTask.output_dir,
        format_type: nextTask.format.type,
        quality: nextTask.format.resolution,
        ext: nextTask.format.ext,
        filename_template: nextTask.filename_template,
        sponsorblock_enabled: nextTask.sponsorblock_enabled,
        sponsorblock_categories: nextTask.sponsorblock_categories,
        embed_metadata: nextTask.embed_metadata,
        embed_thumbnail: nextTask.embed_thumbnail,
        rate_limit: nextTask.rate_limit,
        proxy_url: nextTask.proxy_url,
        download_subtitles: nextTask.download_subtitles,
        subtitle_langs: nextTask.subtitle_langs,
        naming_template: nextTask.naming_template ?? "",
        naming: nextTask.naming,
      };

      startDownload(request).catch((err: unknown) => {
        const n = normalizeError(err);
        markError(nextTask.id, n.detail, { code: n.code, needsCookies: n.needsCookies });
        get().processQueue();
      });
    }
  },
}));
