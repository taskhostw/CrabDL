import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { defaultSettings } from "@/store/settingsStore";
import { estimateLocalNamingPreview } from "@/lib/naming";
import type {
  AppSettings,
  DiagnosticsInfo,
  EngineHealthStatus,
  HistoryEntry,
  NamingPreviewRequest,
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
  app_version: "0.3.6",
  settings_schema_version: 8,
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
  let autostart = settings.launch_at_startup;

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
            current_version: "0.3.5",
            latest_version: null,
            release_notes: null,
            download_url: null,
            pub_date: null,
            sha256: null,
            mandatory: false,
          };
        case "update_yt_dlp":
          return {
            updated: false,
            status: "up_to_date",
            previous_version: "2026.03.13",
            current_version: "2026.03.13",
            message: "yt-dlp zaten en güncel sürümde (v2026.03.13).",
          };
        case "preview_filename":
          return estimateLocalNamingPreview(args.request as NamingPreviewRequest);
        case "get_cookie_status":
          return { enabled: false, present: false, count: 0, signed_in: false, updated_at: 0 };
        case "get_extension_install_info":
        case "prepare_and_open_extension_folder":
          return {
            ready: true,
            folder_path: "C:\\Users\\demo\\AppData\\Local\\com.crabdl.app\\extension",
            version: "0.3.5",
            source: "bundled",
          };
        case "bridge_pair_pending":
          return [];
        case "collect_anonymous_diagnostics":
          return {
            report_schema_version: 1,
            generated_at_ms: Date.now(),
            app_version: "0.3.5",
            settings_schema_version: 7,
            os: "windows",
            arch: "x86_64",
            cpu_cores: 8,
            language: settings.language,
            theme: settings.theme,
            concurrent_downloads: settings.concurrent_downloads,
            sponsorblock_enabled: settings.sponsorblock_default,
            subtitles_enabled: settings.download_subtitles,
            proxy_configured: false,
            rate_limit_configured: false,
            bridge_enabled: settings.bridge_enabled,
            ytdlp_source: "managed",
            ytdlp_version: "2026.03.13",
            ffmpeg_source: "bundled",
            ffmpeg_version: "ffmpeg version 7.1",
            active_downloads: 0,
            active_trims: 0,
            history_count: HISTORY.length,
            recent_logs: [],
          };
        case "get_submitted_bug_reports":
        case "refresh_bug_report_statuses":
          return {
            reports: [
              {
                report_id: "CRABDL-DEMO-1001",
                category: "download",
                severity: "high",
                title: "4K indirirken altyazı uyarısı görünüyor",
                description: "Bazı videolarda otomatik altyazı alınamayınca uyarı çıkıyor.",
                steps_to_reproduce: "1. 4K seç\n2. Altyazı açık indir",
                delivery: "remote_api",
                status: "triaging",
                resolution_note: "İncelemeye alındı, sonraki yama için test ediliyor.",
                saved_path: null,
                github_issue_url: null,
                markdown: "# [DOWNLOAD] 4K indirirken altyazı uyarısı görünüyor",
                app_version: "0.3.2",
                created_at_ms: Date.now() - 3_600_000,
                updated_at_ms: Date.now() - 900_000,
                last_synced_at_ms: Date.now(),
                trackable: true,
              },
            ],
            quota: {
              cooldown_remaining_sec: 0,
              cooldown_total_sec: 600,
              daily_used: 1,
              daily_limit: 5,
              daily_remaining: 4,
            },
          };
        case "delete_submitted_bug_report":
          return {
            reports: [],
            quota: {
              cooldown_remaining_sec: 0,
              cooldown_total_sec: 600,
              daily_used: 1,
              daily_limit: 5,
              daily_remaining: 4,
            },
          };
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
