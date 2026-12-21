import { create } from "zustand";
import type {
  ClipboardDetectedPayload,
  EngineHealthStatus,
  EngineInstallProgress,
  PlaylistInfo,
  UpdateInfo,
} from "@/types";

export type ViewType = "download" | "history" | "trimmer" | "settings" | "faq" | "bugreport";
export type SettingsTab = "general" | "downloads" | "naming" | "bridge" | "system";

interface AppState {
  currentView: ViewType;
  setView: (view: ViewType) => void;
  settingsTab: SettingsTab;
  setSettingsTab: (tab: SettingsTab) => void;
  openSettingsTab: (tab: SettingsTab) => void;

  urlInput: string;
  setUrlInput: (url: string) => void;

  pendingAnalyzeUrl: string | null;
  triggerAnalyzeUrl: (url: string) => void;
  clearPendingAnalyzeUrl: () => void;

  currentPlaylist: PlaylistInfo | null;
  setPlaylist: (playlist: PlaylistInfo | null) => void;

  selectedVideoIds: Set<string>;
  toggleVideoSelection: (videoId: string) => void;
  selectAllVideos: () => void;
  deselectAllVideos: () => void;

  trimmerFilePath: string | null;
  openInTrimmer: (filePath: string) => void;
  clearTrimmerFilePath: () => void;

  clipboardPrompt: ClipboardDetectedPayload | null;
  setClipboardPrompt: (payload: ClipboardDetectedPayload | null) => void;

  updateInfo: UpdateInfo | null;
  setUpdateInfo: (info: UpdateInfo | null) => void;
  dismissedUpdateVersion: string | null;
  dismissUpdate: (version: string) => void;

  sidebarOpen: boolean;
  toggleSidebar: () => void;

  engineHealth: EngineHealthStatus | null;
  setEngineHealth: (health: EngineHealthStatus | null) => void;
  engineInstallProgress: EngineInstallProgress | null;
  setEngineInstallProgress: (progress: EngineInstallProgress | null) => void;
  isInstallingEngines: boolean;
  setIsInstallingEngines: (installing: boolean) => void;
}

export const useAppStore = create<AppState>((set) => ({
  currentView: "download",
  setView: (view) => set({ currentView: view }),
  settingsTab: "general",
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  openSettingsTab: (tab) => set({ currentView: "settings", settingsTab: tab }),

  urlInput: "",
  setUrlInput: (url) => set({ urlInput: url }),

  pendingAnalyzeUrl: null,
  triggerAnalyzeUrl: (url) =>
    set({
      currentView: "download",
      urlInput: url,
      pendingAnalyzeUrl: url,
      clipboardPrompt: null,
    }),
  clearPendingAnalyzeUrl: () => set({ pendingAnalyzeUrl: null }),

  currentPlaylist: null,
  setPlaylist: (playlist) =>
    set({
      currentPlaylist: playlist,
      selectedVideoIds: playlist
        ? new Set(playlist.videos.map((v) => v.id))
        : new Set(),
    }),

  selectedVideoIds: new Set(),
  toggleVideoSelection: (videoId) =>
    set((state) => {
      const newSet = new Set(state.selectedVideoIds);
      if (newSet.has(videoId)) {
        newSet.delete(videoId);
      } else {
        newSet.add(videoId);
      }
      return { selectedVideoIds: newSet };
    }),
  selectAllVideos: () =>
    set((state) => {
      if (!state.currentPlaylist) return state;
      return {
        selectedVideoIds: new Set(state.currentPlaylist.videos.map((v) => v.id)),
      };
    }),
  deselectAllVideos: () => set({ selectedVideoIds: new Set() }),

  trimmerFilePath: null,
  openInTrimmer: (filePath) =>
    set({
      trimmerFilePath: filePath,
      currentView: "trimmer",
    }),
  clearTrimmerFilePath: () => set({ trimmerFilePath: null }),

  clipboardPrompt: null,
  setClipboardPrompt: (payload) => set({ clipboardPrompt: payload }),

  updateInfo: null,
  setUpdateInfo: (info) => set({ updateInfo: info }),
  dismissedUpdateVersion: null,
  dismissUpdate: (version) => set({ dismissedUpdateVersion: version }),

  sidebarOpen: true,
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),

  engineHealth: null,
  setEngineHealth: (health) => set({ engineHealth: health }),
  engineInstallProgress: null,
  setEngineInstallProgress: (progress) => set({ engineInstallProgress: progress }),
  isInstallingEngines: false,
  setIsInstallingEngines: (installing) => set({ isInstallingEngines: installing }),
}));
