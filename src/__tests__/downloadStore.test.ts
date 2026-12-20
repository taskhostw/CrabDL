import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DownloadTask } from "@/types";

const startDownloadMock = vi.fn().mockResolvedValue(undefined);

vi.mock("@/services/tauriApi", () => ({
  startDownload: (...args: unknown[]) => startDownloadMock(...args),
  cancelDownload: vi.fn().mockResolvedValue(undefined),
  pauseDownload: vi.fn().mockResolvedValue(undefined),
}));

import { useDownloadStore } from "@/store/downloadStore";
import { useSettingsStore, defaultSettings } from "@/store/settingsStore";

function createTask(id: string, overrides: Partial<DownloadTask> = {}): DownloadTask {
  return {
    id,
    video: {
      id: `vid_${id}`,
      title: `Video ${id}`,
      thumbnail: "",
      duration: 120,
      channel: "Test Channel",
      url: `https://www.youtube.com/watch?v=${id}`,
    },
    format: {
      format_id: "",
      ext: "mp4",
      type: "video",
      resolution: "1080",
    },
    status: "queued",
    progress: 0,
    speed: "",
    eta: "",
    output_path: "",
    output_dir: "C:\\Downloads",
    sponsorblock_enabled: true,
    sponsorblock_categories: ["sponsor", "intro"],
    embed_metadata: true,
    embed_thumbnail: true,
    rate_limit: "5M",
    proxy_url: "http://127.0.0.1:7890",
    download_subtitles: true,
    subtitle_langs: "tr,en",
    filename_template: `Video ${id}.%(ext)s`,
    naming_template: "{title}",
    naming: {
      index: 0,
      total: 0,
      playlist_title: "",
      channel: "",
      media_id: id,
      source: "youtube",
      duration: 0,
      date: "2026-12-14",
      use_playlist_folder: false,
    },
    ...overrides,
  };
}

describe("useDownloadStore — Tekli ve Toplu İndirme Kuyruğu", () => {
  beforeEach(() => {
    startDownloadMock.mockClear();
    useDownloadStore.setState({ tasks: new Map() });
    useSettingsStore.setState({
      settings: { ...defaultSettings, concurrent_downloads: 2 },
    });
  });

  it("eşzamanlı indirme limitine (concurrent_downloads) sıkı biçimde uyar", () => {
    const batch = ["1", "2", "3", "4", "5"].map((id) => createTask(id));
    useDownloadStore.getState().addTasks(batch);
    useDownloadStore.getState().processQueue();

    expect(startDownloadMock).toHaveBeenCalledTimes(2);
    expect(useDownloadStore.getState().getActiveCount()).toBe(2);
    expect(useDownloadStore.getState().tasks.get("1")?.status).toBe("downloading");
    expect(useDownloadStore.getState().tasks.get("2")?.status).toBe("downloading");
    expect(useDownloadStore.getState().tasks.get("3")?.status).toBe("queued");

    // 1. görev tamamlandığında 3. görev otomatik başlamalı
    useDownloadStore.getState().markCompleted("1", "C:\\Downloads\\Video 1.mp4");
    useDownloadStore.getState().processQueue();

    expect(startDownloadMock).toHaveBeenCalledTimes(3);
    expect(useDownloadStore.getState().tasks.get("1")?.output_path).toBe(
      "C:\\Downloads\\Video 1.mp4"
    );
    expect(useDownloadStore.getState().tasks.get("3")?.status).toBe("downloading");
  });

  it("SponsorBlock, metadata, hız limiti, proxy ve altyazı bayraklarını backend isteğine aktarır", () => {
    useDownloadStore.getState().addTask(createTask("sb1"));
    useDownloadStore.getState().processQueue();

    expect(startDownloadMock).toHaveBeenCalledWith(
      expect.objectContaining({
        video_id: "sb1",
        sponsorblock_enabled: true,
        sponsorblock_categories: ["sponsor", "intro"],
        embed_metadata: true,
        embed_thumbnail: true,
        rate_limit: "5M",
        proxy_url: "http://127.0.0.1:7890",
        download_subtitles: true,
        subtitle_langs: "tr,en",
      })
    );
  });

  it("REGRESYON: duraklatılan indirme devam ettirildiğinde (resume) startDownload tekrar tetiklenir", () => {
    useDownloadStore.getState().addTask(createTask("r1"));
    useDownloadStore.getState().processQueue();
    expect(startDownloadMock).toHaveBeenCalledTimes(1);

    useDownloadStore.getState().updateProgress({
      video_id: "r1",
      percent: 42.5,
      speed: "3.2MiB/s",
      eta: "00:20",
      status: "downloading",
    });
    expect(useDownloadStore.getState().tasks.get("r1")?.progress).toBe(42.5);

    // Duraklat
    useDownloadStore.getState().markPaused("r1");
    expect(useDownloadStore.getState().tasks.get("r1")?.status).toBe("paused");

    // Devam ettir: requeueTask -> processQueue
    useDownloadStore.getState().requeueTask("r1");
    expect(useDownloadStore.getState().tasks.get("r1")?.status).toBe("queued");
    expect(useDownloadStore.getState().tasks.get("r1")?.progress).toBe(42.5);

    useDownloadStore.getState().processQueue();
    expect(startDownloadMock).toHaveBeenCalledTimes(2);
    expect(useDownloadStore.getState().tasks.get("r1")?.status).toBe("downloading");
  });

  it("REGRESYON: pause veya cancel sonrası gecikmeli gelen progress/error event'leri durumu bozmaz", () => {
    useDownloadStore.getState().addTask(createTask("race1"));
    useDownloadStore.getState().processQueue();
    useDownloadStore.getState().markPaused("race1");

    // Gecikmeli progress event'i
    useDownloadStore.getState().updateProgress({
      video_id: "race1",
      percent: 55,
      speed: "1MiB/s",
      eta: "00:10",
      status: "downloading",
    });
    expect(useDownloadStore.getState().tasks.get("race1")?.status).toBe("paused");

    // Gecikmeli error event'i
    useDownloadStore.getState().markError("race1", "Process killed");
    expect(useDownloadStore.getState().tasks.get("race1")?.status).toBe("paused");

    // İptal senaryosu
    useDownloadStore.getState().markCancelled("race1");
    useDownloadStore.getState().markError("race1", "SIGKILL");
    expect(useDownloadStore.getState().tasks.get("race1")?.status).toBe("cancelled");
  });

  it("hatalı görevleri topluca tekrar kuyruğa alabilir (retryAllFailed)", () => {
    useDownloadStore
      .getState()
      .addTasks([
        createTask("e1", { status: "error", error_message: "Network timeout" }),
        createTask("e2", { status: "error", error_message: "HTTP 403" }),
        createTask("c1", { status: "completed", progress: 100 }),
      ]);

    useDownloadStore.getState().retryAllFailed();

    expect(startDownloadMock).toHaveBeenCalledTimes(2);
    expect(useDownloadStore.getState().tasks.get("e1")?.status).toBe("downloading");
    expect(useDownloadStore.getState().tasks.get("e1")?.error_message).toBeUndefined();
    expect(useDownloadStore.getState().tasks.get("c1")?.status).toBe("completed");
  });

  it("kalıcı hatalar (silinmiş, hesabı kapatılmış) topluca tekrar denemeye alınmaz", () => {
    useDownloadStore
      .getState()
      .addTasks([
        createTask("net", { status: "error", error_message: "timed out" }),
        createTask("gone", {
          status: "error",
          error_message: "Video unavailable",
          error_code: "unavailable",
          error_retryable: false,
        }),
        createTask("term", {
          status: "error",
          error_message: "account terminated",
          error_code: "terminated",
          error_retryable: false,
        }),
      ]);

    useDownloadStore.getState().retryAllFailed();

    expect(startDownloadMock).toHaveBeenCalledTimes(1);
    expect(useDownloadStore.getState().tasks.get("net")?.status).toBe("downloading");
    expect(useDownloadStore.getState().tasks.get("gone")?.status).toBe("error");
    expect(useDownloadStore.getState().tasks.get("term")?.error_code).toBe("terminated");
  });

  it("markError hata kodunu ve çerez ipucunu görevde saklar", () => {
    useDownloadStore.getState().addTask(createTask("p1", { status: "downloading" }));
    useDownloadStore
      .getState()
      .markError("p1", "Private video", { code: "private", retryable: false, needsCookies: true });
    const t = useDownloadStore.getState().tasks.get("p1");
    expect(t?.error_code).toBe("private");
    expect(t?.error_needs_cookies).toBe(true);
    // Elle tekrar deneyince hata alanları temizlenir.
    useDownloadStore.getState().requeueTask("p1");
    expect(useDownloadStore.getState().tasks.get("p1")?.error_code).toBeUndefined();
  });

  it("clearCompleted yalnızca bitmiş görevleri siler, aktif ve duraklatılmışları korur", () => {
    useDownloadStore
      .getState()
      .addTasks([
        createTask("a", { status: "downloading" }),
        createTask("b", { status: "paused" }),
        createTask("c", { status: "queued" }),
        createTask("d", { status: "completed" }),
        createTask("e", { status: "error" }),
        createTask("f", { status: "cancelled" }),
      ]);

    useDownloadStore.getState().clearCompleted();

    const remaining = Array.from(useDownloadStore.getState().tasks.keys());
    expect(remaining).toEqual(["a", "b", "c"]);
  });

  it("removeTask aktif indirilen görevi silmez, tamamlanmışı siler", () => {
    useDownloadStore
      .getState()
      .addTasks([
        createTask("dl", { status: "downloading" }),
        createTask("done", { status: "completed" }),
      ]);

    useDownloadStore.getState().removeTask("dl");
    useDownloadStore.getState().removeTask("done");

    expect(useDownloadStore.getState().tasks.has("dl")).toBe(true);
    expect(useDownloadStore.getState().tasks.has("done")).toBe(false);
  });
});
