import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useDownloadStore } from "@/store/downloadStore";
import { useHistoryStore } from "@/store/historyStore";
import { cn } from "@/lib/utils";
import { UrlInput } from "@/components/download/UrlInput";
import { PlaylistView } from "@/components/download/PlaylistView";
import { QueuePanel } from "@/components/download/QueuePanel";
import { ClipboardToast } from "@/components/common/ClipboardToast";
import { BridgePairDialog } from "@/components/common/BridgePairDialog";
import { Toaster } from "@/components/common/Toaster";
import { EngineHealthBanner } from "@/components/common/EngineHealthBanner";
import { SplashScreen, type SplashStage } from "@/components/common/SplashScreen";
import { UpdateBanner } from "@/components/common/UpdateBanner";

// İkincil görünümler yalnızca kullanıcı ilgili sekmeye geçtiğinde yüklenir (daha düşük başlangıç RAM'i).
const HistoryView = lazy(() =>
  import("@/components/history/HistoryView").then((m) => ({ default: m.HistoryView }))
);
const TrimmerView = lazy(() =>
  import("@/components/trimmer/TrimmerView").then((m) => ({ default: m.TrimmerView }))
);
const SettingsPanel = lazy(() =>
  import("@/components/settings/SettingsPanel").then((m) => ({ default: m.SettingsPanel }))
);
const FaqView = lazy(() =>
  import("@/components/faq/FaqView").then((m) => ({ default: m.FaqView }))
);
const BugReportView = lazy(() =>
  import("@/components/bugreport/BugReportView").then((m) => ({ default: m.BugReportView }))
);
import {
  analyzePlaylist,
  cancelDownload,
  checkEngineHealth,
  checkForUpdates,
  frontendReady,
  getSettings,
  pauseDownload,
  syncBridgeTasks,
} from "@/services/tauriApi";
import {
  onBridgeBatchRequest,
  onBridgeDownloadRequest,
  onBridgeTaskAction,
  onBridgeUrlReceived,
  onDownloadComplete,
  onDownloadError,
  onDownloadProgress,
  onEngineInstallProgress,
} from "@/services/eventBus";
import { sanitizeFilename, sanitizeFolderName } from "@/lib/utils";
import { reportError } from "@/lib/reportError";
import {
  buildBatchNaming,
  buildNamingContext,
  pickTemplate,
  type BatchNaming,
} from "@/lib/naming";
import type { DownloadTask, VideoInfo } from "@/types";

function extractQuickYoutubeId(url: string): string | null {
  const m = url.match(
    /(?:[?&]v=|youtu\.be\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/i
  );
  return m ? m[1] : null;
}

function extractQuickSpotifyTrackId(url: string): string | null {
  const m = url.match(
    /open\.spotify\.com\/(?:intl-[a-zA-Z-]+\/)?(?:embed\/)?track\/([A-Za-z0-9]+)/i
  );
  if (m) return m[1];
  const searchMatch = url.match(
    /open\.spotify\.com\/(?:intl-[a-zA-Z-]+\/)?search\/([^/?#]+)/i
  );
  if (searchMatch && searchMatch[1]) {
    let decoded = searchMatch[1];
    try {
      decoded = decodeURIComponent(searchMatch[1]).trim().toLowerCase();
    } catch {
      decoded = searchMatch[1].trim().toLowerCase();
    }
    let h = 0x811c9dc5;
    for (let i = 0; i < decoded.length; i++) {
      h ^= decoded.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return `np_${(h >>> 0).toString(16).padStart(8, "0")}`;
  }
  return null;
}

function joinDir(baseDir: string, subDir?: string): string {
  const cleanBase = baseDir.replace(/[\\/]+$/, "");
  if (!subDir) return cleanBase;
  const sep = cleanBase.includes("\\") ? "\\" : "/";
  return cleanBase ? `${cleanBase}${sep}${subDir}` : subDir;
}

function createBridgeTask(
  video: VideoInfo,
  source: string,
  formatType: "video" | "audio",
  quality: string,
  ext: string,
  opts: {
    subfolder?: string;
    batch?: BatchNaming;
    sponsorblock_enabled?: boolean | null;
    download_subtitles?: boolean | null;
  }
): DownloadTask {
  const settings = useSettingsStore.getState().settings;
  const taskId = `${video.id}_${formatType}_${quality}_${ext}`;
  const safeTitle = sanitizeFilename(video.title || video.id, 100);
  const naming = buildNamingContext(video, source, opts.batch);

  return {
    id: taskId,
    video,
    source,
    format: { format_id: "", ext, type: formatType, resolution: quality },
    status: "queued",
    progress: 0,
    speed: "",
    eta: "",
    output_path: "",
    output_dir: joinDir(settings.download_dir || "", opts.subfolder),
    sponsorblock_enabled:
      opts.sponsorblock_enabled ?? settings.sponsorblock_default,
    sponsorblock_categories: settings.sponsorblock_categories,
    embed_metadata: settings.embed_metadata,
    embed_thumbnail: settings.embed_thumbnail,
    rate_limit: settings.download_rate_limit,
    proxy_url: settings.proxy_url,
    download_subtitles: opts.download_subtitles ?? settings.download_subtitles,
    subtitle_langs: settings.subtitle_langs,
    filename_template: `${safeTitle}.%(ext)s`,
    naming_template: pickTemplate(settings, naming.total > 1),
    naming,
  };
}

/**
 * Ana layout: Tema yöneticisi + Sidebar + Header + UpdateBanner + İçerik alanı + ClipboardToast.
 */
export function MainLayout() {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const currentView = useAppStore((s) => s.currentView);
  const currentPlaylist = useAppStore((s) => s.currentPlaylist);
  const setUpdateInfo = useAppStore((s) => s.setUpdateInfo);
  const setEngineHealth = useAppStore((s) => s.setEngineHealth);
  const setEngineInstallProgress = useAppStore((s) => s.setEngineInstallProgress);
  const triggerAnalyzeUrl = useAppStore((s) => s.triggerAnalyzeUrl);
  const theme = useSettingsStore((s) => s.settings.theme);
  const language = useSettingsStore((s) => s.settings.language);
  const setSettings = useSettingsStore((s) => s.setSettings);
  const { updateProgress, markCompleted, markError } = useDownloadStore();
  const loadHistory = useHistoryStore((s) => s.loadHistory);
  const [splashVisible, setSplashVisible] = useState(true);
  const [splashFading, setSplashFading] = useState(false);
  const [splashStage, setSplashStage] = useState<SplashStage>("settings");

  const themeClass =
    currentPlaylist?.source === "youtube"
      ? "theme-youtube"
      : currentPlaylist?.source === "spotify"
      ? "theme-spotify"
      : "theme-default";

  // HTML root dark/light/system tema senkronizasyonu
  useEffect(() => {
    const root = document.documentElement;
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

    const applyTheme = () => {
      const isDark =
        theme === "dark" || (theme === "system" && mediaQuery.matches);
      root.classList.toggle("dark", isDark);
    };

    applyTheme();
    mediaQuery.addEventListener("change", applyTheme);
    return () => mediaQuery.removeEventListener("change", applyTheme);
  }, [theme]);

  // HTML lang özniteliğini güncelle
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Başlangıçta ayarları, geçmişi ve motor sağlığını yükle, manifest tanımlıysa güncelleme kontrolü yap
  useEffect(() => {
    let cancelled = false;
    let fadeTimer: number | undefined;
    let hideTimer: number | undefined;
    const minDisplay = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 480);
    });

    const finishSplash = () => {
      if (cancelled) return;
      setSplashStage("ready");
      fadeTimer = window.setTimeout(() => {
        if (!cancelled) setSplashFading(true);
      }, 140);
      hideTimer = window.setTimeout(() => {
        if (!cancelled) setSplashVisible(false);
      }, 460);
    };

    const maxWaitTimer = window.setTimeout(finishSplash, 2400);

    loadHistory();
    const settingsTask = getSettings()
      .then((loaded) => {
        setSettings(loaded);
        if (!cancelled) setSplashStage("engine");
        if (loaded.update_manifest_url) {
          checkForUpdates()
            .then((info) => {
              if (info.available) {
                setUpdateInfo(info);
              }
            })
            .catch(() => undefined);
        }
      })
      .catch((err) => {
        if (!cancelled) setSplashStage("engine");
        reportError("settings.load", err);
      });

    const engineTask = checkEngineHealth()
      .then((health) => setEngineHealth(health))
      .catch(() => undefined);

    Promise.allSettled([settingsTask, engineTask, minDisplay]).then(() => {
      window.clearTimeout(maxWaitTimer);
      finishSplash();
    });

    return () => {
      cancelled = true;
      window.clearTimeout(maxWaitTimer);
      if (fadeTimer) window.clearTimeout(fadeTimer);
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, [setSettings, setUpdateInfo, setEngineHealth, loadHistory]);

  const tasksMap = useDownloadStore((s) => s.tasks);
  const lastBridgeStructureRef = useRef<string>("");
  const lastBridgeSyncAtRef = useRef<number>(0);
  const bridgeSyncTimerRef = useRef<number | undefined>(undefined);

  // Kuyruk görev özetini tarayıcı eklentisi köprüsüne senkronize et:
  // Görev sayısı veya durum değiştiğinde anında, yalnızca yüzde güncellemelerinde 250ms birleştirerek gönderir.
  useEffect(() => {
    const snapshots = Array.from(tasksMap.values()).map((t) => ({
      id: t.id,
      title: t.video.title,
      status: t.status,
      percent: t.progress,
      speed: t.speed,
      eta: t.eta,
      format_type: t.format.type,
      quality: t.format.resolution,
      ext: t.format.ext,
      output_path: t.output_path,
      error_message: t.error_message ?? null,
    }));

    const structureKey = snapshots.map((s) => `${s.id}:${s.status}`).join("|");
    const now = Date.now();
    const elapsed = now - lastBridgeSyncAtRef.current;

    const flush = () => {
      if (bridgeSyncTimerRef.current !== undefined) {
        window.clearTimeout(bridgeSyncTimerRef.current);
        bridgeSyncTimerRef.current = undefined;
      }
      lastBridgeStructureRef.current = structureKey;
      lastBridgeSyncAtRef.current = Date.now();
      syncBridgeTasks(snapshots).catch(() => undefined);
    };

    if (structureKey !== lastBridgeStructureRef.current || elapsed >= 250) {
      flush();
    } else {
      if (bridgeSyncTimerRef.current !== undefined) {
        window.clearTimeout(bridgeSyncTimerRef.current);
      }
      bridgeSyncTimerRef.current = window.setTimeout(flush, 250 - elapsed);
    }

    return () => {
      if (bridgeSyncTimerRef.current !== undefined) {
        window.clearTimeout(bridgeSyncTimerRef.current);
        bridgeSyncTimerRef.current = undefined;
      }
    };
  }, [tasksMap]);

  // Backend indirme ve tarayıcı köprüsü event listener'ları
  useEffect(() => {
    let active = true;
    const unlisteners: (() => void)[] = [];

    const setup = async () => {
      try {
        const u1 = await onDownloadProgress((payload) => {
          if (!active) return;
          updateProgress(payload);
        });
        const u2 = await onDownloadComplete(({ videoId, filePath, warning }) => {
          if (!active) return;
          const completedTask = useDownloadStore.getState().tasks.get(videoId);
          markCompleted(videoId, filePath, warning);
          if (completedTask) {
            useHistoryStore.getState().recordCompletion({
              id: `${completedTask.id}_${Date.now()}`,
              video_id: completedTask.video.id,
              title: completedTask.video.title,
              channel: completedTask.video.channel,
              thumbnail: completedTask.video.thumbnail,
              url: completedTask.video.url,
              source: completedTask.source || "youtube",
              format_type: completedTask.format.type,
              quality: completedTask.format.resolution,
              ext: completedTask.format.ext,
              output_path: filePath || completedTask.output_dir,
              duration: completedTask.video.duration,
              completed_at: Date.now(),
            });
          }
          useDownloadStore.getState().processQueue();
        });
        const u3 = await onDownloadError(
          ({ videoId, error, code, retryable, needsCookies }) => {
          if (!active) return;
          markError(videoId, error, { code, retryable, needsCookies });
          useDownloadStore.getState().processQueue();
          }
        );
        const u4 = await onBridgeUrlReceived((payload) => {
          if (!active) return;
          triggerAnalyzeUrl(payload.url);
        });
        const u5 = await onBridgeDownloadRequest(async (payload) => {
          if (!active) return;
          const isSingleYt =
            payload.source === "youtube" &&
            !payload.url.includes("/playlist") &&
            !payload.url.includes("/browse/") &&
            Boolean(extractQuickYoutubeId(payload.url)) &&
            Boolean(payload.title);

          if (isSingleYt) {
            const ytId = extractQuickYoutubeId(payload.url)!;
            const video: VideoInfo = {
              id: ytId,
              title: payload.title || ytId,
              channel: payload.channel || "YouTube",
              thumbnail:
                payload.thumbnail ||
                `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`,
              duration: payload.duration || 0,
              url: payload.url,
            };
            const task = createBridgeTask(
              video,
              "youtube",
              payload.format_type,
              payload.quality,
              payload.ext,
              {
                sponsorblock_enabled: payload.sponsorblock_enabled,
                download_subtitles: payload.download_subtitles,
              }
            );
            useDownloadStore.getState().addTask(task);
            useDownloadStore.getState().processQueue();
            return;
          }

          const spTrackId = extractQuickSpotifyTrackId(payload.url);
          if (payload.source === "spotify" && spTrackId && payload.title && payload.channel) {
            const video: VideoInfo = {
              id: `sp_${spTrackId}`,
              title: payload.title,
              channel: payload.channel,
              thumbnail: payload.thumbnail || "",
              duration: payload.duration || 0,
              url: payload.url,
            };
            const task = createBridgeTask(
              video,
              "spotify",
              payload.format_type,
              payload.quality,
              payload.ext,
              {
                sponsorblock_enabled: payload.sponsorblock_enabled,
                download_subtitles: payload.download_subtitles,
              }
            );
            useDownloadStore.getState().addTask(task);
            useDownloadStore.getState().processQueue();
            return;
          }

          try {
            const playlist = await analyzePlaylist(payload.url);
            const settings = useSettingsStore.getState().settings;
            const batch = buildBatchNaming(
              playlist.videos,
              playlist.title,
              playlist.video_count > 1 && settings.playlist_subfolder
            );
            const tasks = playlist.videos.map((v) =>
              createBridgeTask(
                v,
                playlist.source,
                payload.format_type,
                payload.quality,
                payload.ext,
                {
                  batch,
                  sponsorblock_enabled: payload.sponsorblock_enabled,
                  download_subtitles: payload.download_subtitles,
                }
              )
            );
            useDownloadStore.getState().addTasks(tasks);
            useDownloadStore.getState().processQueue();
          } catch (err) {
            reportError("bridge.download", err);
          }
        });
        const u6 = await onBridgeBatchRequest(async (payload) => {
          if (!active) return;
          const subfolder = payload.subfolder
            ? sanitizeFolderName(payload.subfolder, 50)
            : undefined;
          const entries: { video: VideoInfo; source: string }[] = [];

          for (const item of payload.items) {
            const ytId = extractQuickYoutubeId(item.url);
            const spId = extractQuickSpotifyTrackId(item.url);
            if (
              item.source === "youtube" &&
              ytId &&
              !item.url.includes("/playlist") &&
              !item.url.includes("/browse/")
            ) {
              entries.push({
                source: "youtube",
                video: {
                  id: ytId,
                  title: item.title || ytId,
                  channel: item.channel || "YouTube",
                  thumbnail:
                    item.thumbnail ||
                    `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`,
                  duration: item.duration || 0,
                  url: item.url,
                },
              });
            } else if (
              item.source === "spotify" &&
              spId &&
              item.title &&
              item.title !== spId &&
              item.channel
            ) {
              entries.push({
                source: "spotify",
                video: {
                  id: `sp_${spId}`,
                  title: item.title,
                  channel: item.channel,
                  thumbnail: item.thumbnail || "",
                  duration: item.duration || 0,
                  url: item.url,
                },
              });
            } else {
              try {
                const resolved = await analyzePlaylist(item.url);
                for (const v of resolved.videos) {
                  entries.push({ video: v, source: resolved.source });
                }
              } catch (err) {
                reportError("bridge.batch", err);
              }
            }
          }

          // Sepetteki sıra, eklenme sırasıdır. Klasörü eklenti `subfolder` ile belirler.
          const batch = buildBatchNaming(
            entries.map((e) => e.video),
            "",
            false
          );
          const tasks: DownloadTask[] = entries.map((e) =>
            createBridgeTask(
              e.video,
              e.source,
              payload.format_type,
              payload.quality,
              payload.ext,
              {
                subfolder,
                batch,
                sponsorblock_enabled: payload.sponsorblock_enabled,
                download_subtitles: payload.download_subtitles,
              }
            )
          );

          if (tasks.length > 0) {
            useDownloadStore.getState().addTasks(tasks);
            useDownloadStore.getState().processQueue();
          }
        });
        const u7 = await onBridgeTaskAction(async ({ action, task_id }) => {
          if (!active) return;
          const store = useDownloadStore.getState();
          const existing = store.tasks.get(task_id);
          if (action === "pause") {
            store.markPaused(task_id);
            if (existing?.status === "downloading") {
              await pauseDownload(task_id).catch(() => undefined);
            }
            useDownloadStore.getState().processQueue();
          } else if (action === "resume" || action === "retry") {
            store.requeueTask(task_id);
            store.processQueue();
          } else if (action === "cancel") {
            store.markCancelled(task_id);
            if (existing?.status === "downloading") {
              await cancelDownload(task_id).catch(() => undefined);
            }
            useDownloadStore.getState().processQueue();
          } else if (action === "remove") {
            store.removeTask(task_id);
          }
        });

        const u8 = await onEngineInstallProgress((payload) => {
          if (!active) return;
          setEngineInstallProgress(payload);
        });

        if (!active) {
          u1();
          u2();
          u3();
          u4();
          u5();
          u6();
          u7();
          u8();
        } else {
          unlisteners.push(u1, u2, u3, u4, u5, u6, u7, u8);
          // Tüm dinleyiciler hazır: pencere gizliyken biriken köprü olaylarını şimdi teslim al.
          await frontendReady();
        }
      } catch (err) {
        reportError("events.setup", err);
      }
    };

    setup();
    return () => {
      active = false;
      unlisteners.forEach((u) => u());
    };
  }, [
    updateProgress,
    markCompleted,
    markError,
    triggerAnalyzeUrl,
    setEngineInstallProgress,
  ]);

  return (
    <div
      className={cn(
        "flex h-screen w-screen overflow-hidden bg-background text-foreground transition-colors duration-300",
        themeClass
      )}
    >
      <Sidebar />
      <div
        className={cn(
          "flex flex-1 flex-col min-w-0 transition-all duration-200",
          sidebarOpen ? "ml-60" : "ml-[68px]"
        )}
      >
        <Header />
        <UpdateBanner />
        <EngineHealthBanner />
        <main className="workspace-canvas flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
          <div className="mx-auto w-full max-w-5xl">
            {currentView === "download" && <DownloadView />}
            {currentView !== "download" && (
              <Suspense fallback={null}>
                {currentView === "history" && <HistoryView />}
                {currentView === "trimmer" && <TrimmerView />}
                {currentView === "settings" && <SettingsPanel />}
                {currentView === "faq" && <FaqView />}
                {currentView === "bugreport" && <BugReportView />}
              </Suspense>
            )}
          </div>
        </main>
      </div>
      <ClipboardToast />
      <BridgePairDialog />
      <Toaster />
      <SplashScreen
        visible={splashVisible}
        fadingOut={splashFading}
        stage={splashStage}
        language={language}
      />
    </div>
  );
}

function DownloadView() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-6">
      <UrlInput />
      <PlaylistView />
      <QueuePanel />
    </div>
  );
}
