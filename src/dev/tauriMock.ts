import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { defaultSettings } from "@/store/settingsStore";
import type {
  AppSettings,
  DiagnosticsInfo,
  EngineHealthStatus,
  HistoryEntry,
  PlaylistInfo,
  VideoInfo,
} from "@/types";

/**
 * Yalnızca geliştirme: Tauri olmadan arayüzü tarayıcıda (`/?mock`) görmek ve ekran görüntüsü
 * almak için IPC katmanını taklit eder. Üretim derlemesine girmez (`import.meta.env.DEV` koşulu).
 *
 * Özel bağlantılar: URL içinde "private" geçerse gizli video hatası, "bad" geçerse Windows erişim
 * hatası, "list=" geçerse oynatma listesi döner.
 */

const THUMB = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

function video(id: string, title: string, channel: string, duration: number): VideoInfo {
  return {
    id,
    title,
    channel,
    duration,
    thumbnail: THUMB(id),
    url: `https://www.youtube.com/watch?v=${id}`,
    max_resolution: 1080,
  };
}

const VIDEOS: VideoInfo[] = [
  video("dQw4w9WgXcQ", "Rick Astley - Never Gonna Give You Up", "Rick Astley", 213),
  video("9bZkp7q19f0", "PSY - GANGNAM STYLE", "officialpsy", 253),
  video("kJQP7kiw5Fk", "Luis Fonsi - Despacito ft. Daddy Yankee", "Luis Fonsi", 282),
  video("JGwWNGJdvx8", "Ed Sheeran - Shape of You", "Ed Sheeran", 263),
];

const HISTORY: HistoryEntry[] = VIDEOS.slice(0, 3).map((v, i) => ({
  id: `h${i}`,
  video_id: v.id,
  title: v.title,
  channel: v.channel,
  thumbnail: v.thumbnail,
  url: v.url,
  source: "youtube",
  format_type: i === 1 ? "audio" : "video",
  quality: i === 1 ? "320K" : "1080",
  ext: i === 1 ? "mp3" : "mp4",
  output_path: `C:\\Users\\demo\\Downloads\\${v.title}.${i === 1 ? "mp3" : "mp4"}`,
  duration: v.duration,
  completed_at: Date.now() - i * 3_600_000,
}));

const HEALTH: EngineHealthStatus = {
  ready: true,
  managed_dir: "C:\\Users\\demo\\AppData\\Local\\app\\bin",
  ytdlp: {
    name: "yt-dlp",
    available: true,
    version: "2026.03.13",
    source: "managed",
    path: "C:\\app\\yt-dlp.exe",
    writable: true,
  },
  ffmpeg: {
    name: "ffmpeg",
    available: true,
    version: "7.1",
    source: "bundled",
    path: "C:\\app\\ffmpeg.exe",
    writable: false,
  },
};

const DIAGNOSTICS: DiagnosticsInfo = {
  app_version: "0.3.1",
  settings_schema_version: 5,
  os: "windows",
  arch: "x86_64",
  ytdlp: { name: "yt-dlp", path: "C:\\app\\yt-dlp.exe", source: "managed" },
  ytdlp_version: "2026.03.13",
  ffmpeg: { name: "ffmpeg", path: "C:\\app\\ffmpeg.exe", source: "bundled" },
  ffmpeg_version: "7.1",
  active_downloads: 0,
  active_trims: 0,
  history_count: HISTORY.length,
  bridge_enabled: true,
  bridge_port: 47821,
};

export function installTauriMock(): void {
  let settings: AppSettings = {
    ...defaultSettings,
    download_dir: "C:\\Users\\demo\\Downloads",
    bridge_token: "0123456789abcdef0123456789abcdef0123456789abcdef",
  };
  let autostart = false;

  mockWindows("main");
  mockIPC(
    (cmd, payload) => {
      const args = (payload ?? {}) as Record<string, unknown>;
      switch (cmd) {
        case "get_settings":
          return settings;
        case "save_settings": {
          settings = args.settings as AppSettings;
          autostart = settings.launch_at_startup;
          return settings;
        }
        case "get_autostart_enabled":
          return autostart;
        case "get_history":
          return HISTORY;
        case "check_engine_health":
        case "install_missing_engines":
          return HEALTH;
        case "get_diagnostics":
          return DIAGNOSTICS;
        case "check_for_updates":
          return {
            available: false,
            current_version: "0.3.1",
            latest_version: null,
            release_notes: null,
            download_url: null,
            pub_date: null,
            sha256: null,
            mandatory: false,
          };
        case "get_cookie_status":
          return { enabled: false, present: false, count: 0, signed_in: false, updated_at: 0 };
        case "bridge_pair_pending":
          return [];
        case "analyze_playlist": {
          const url = String(args.url ?? "");
          if (url.includes("private")) {
            return Promise.reject({
              code: "private",
              message: "Private video. Sign in if you've been granted access",
              needs_cookies: true,
            });
          }
          if (url.includes("bad")) {
            return Promise.reject("Access is denied. (os error 5)");
          }
          if (url.includes("list=")) {
            const info: PlaylistInfo = {
              id: "PLmock",
              title: "Pop Hits Karışık",
              thumbnail: THUMB(VIDEOS[0].id),
              channel: "Çeşitli Sanatçılar",
              url,
              video_count: VIDEOS.length,
              videos: VIDEOS,
              source: "youtube",
              skipped_count: 2,
            };
            return info;
          }
          const single: PlaylistInfo = {
            id: VIDEOS[0].id,
            title: VIDEOS[0].title,
            thumbnail: VIDEOS[0].thumbnail,
            channel: VIDEOS[0].channel,
            url,
            video_count: 1,
            videos: [VIDEOS[0]],
            source: "youtube",
          };
          return single;
        }
        case "start_download":
          return null;
        case "frontend_ready":
        case "sync_bridge_tasks":
          return null;
        case "log_client_error":
          console.info("[mock] log_client_error", args);
          return null;
        default:
          if (cmd.startsWith("plugin:")) return null;
          console.info("[mock] bilinmeyen komut:", cmd, args);
          return null;
      }
    },
    { shouldMockEvents: true }
  );

  // Konsoldan köprü olayı denemek için: window.__mockEmit("download-error", {...})
  (window as unknown as { __mockEmit: typeof emit }).__mockEmit = emit;
}
