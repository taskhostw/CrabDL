import { create } from "zustand";
import type { AppSettings } from "@/types";

interface SettingsState {
  settings: AppSettings;
  setSettings: (settings: AppSettings) => void;
  updateSetting: <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => void;
}

export const defaultSettings: AppSettings = {
  schema_version: 8,
  download_dir: "",
  theme: "dark",
  concurrent_downloads: 3,
  clipboard_monitor: true,
  sponsorblock_default: false,
  sponsorblock_categories: ["sponsor", "selfpromo", "interaction"],
  embed_metadata: true,
  embed_thumbnail: true,
  playlist_subfolder: true,
  auto_update_ytdlp: true,
  update_manifest_url:
    "https://github.com/taskhostw/CrabDL/releases/latest/download/version.json",
  default_video_format: "mp4",
  default_audio_format: "mp3",
  default_resolution: "1080",
  default_audio_quality: "320K",
  language: "tr",
  download_rate_limit: "",
  proxy_url: "",
  download_subtitles: false,
  subtitle_langs: "tr,en",
  bridge_enabled: true,
  bridge_port: 47821,
  bridge_token: "",
  use_browser_cookies: false,
  launch_at_startup: true,
  start_minimized: true,
  close_to_tray: true,
  minimize_to_tray: true,
  ram_saver: true,
  bug_report_remote_enabled: true,
  bug_report_endpoint: "",
  bug_report_repo: "taskhostw/CrabDL",
  filename_template: "{title}",
  playlist_filename_template: "{title}",
};

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: defaultSettings,

  setSettings: (settings) => set({ settings: { ...defaultSettings, ...settings } }),

  updateSetting: (key, value) =>
    set((state) => ({
      settings: { ...state.settings, [key]: value },
    })),
}));
