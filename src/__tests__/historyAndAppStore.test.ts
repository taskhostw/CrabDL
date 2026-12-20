import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryEntry } from "@/types";

const mockHistory: HistoryEntry[] = [];

vi.mock("@/services/tauriApi", () => ({
  getHistory: vi.fn(async () => [...mockHistory]),
  addHistoryEntry: vi.fn(async (entry: HistoryEntry) => {
    const idx = mockHistory.findIndex((e) => e.id === entry.id);
    if (idx >= 0) mockHistory.splice(idx, 1);
    mockHistory.unshift(entry);
    return [...mockHistory];
  }),
  deleteHistoryEntry: vi.fn(async (id: string) => {
    const idx = mockHistory.findIndex((e) => e.id === id);
    if (idx >= 0) mockHistory.splice(idx, 1);
    return [...mockHistory];
  }),
  clearHistory: vi.fn(async () => {
    mockHistory.length = 0;
  }),
}));

import { useHistoryStore } from "@/store/historyStore";
import { useAppStore } from "@/store/appStore";

function sampleEntry(id: string): HistoryEntry {
  return {
    id,
    video_id: `v_${id}`,
    title: `Song ${id}`,
    channel: "Artist",
    thumbnail: "",
    url: `https://youtu.be/${id}`,
    source: "youtube",
    format_type: "audio",
    quality: "320K",
    ext: "mp3",
    output_path: `C:\\Downloads\\Song ${id}.mp3`,
    duration: 210,
    completed_at: Date.now(),
  };
}

describe("useHistoryStore & useAppStore — Geçmiş, Köprü ve Kırpıcı Geçişleri", () => {
  beforeEach(() => {
    mockHistory.length = 0;
    useHistoryStore.setState({ entries: [], isLoading: false });
    useAppStore.setState({
      currentView: "download",
      urlInput: "",
      pendingAnalyzeUrl: null,
      trimmerFilePath: null,
      clipboardPrompt: null,
    });
  });

  it("kalıcı geçmişe ekleme, tekil silme ve toplu temizleme işlemlerini doğru yürütür", async () => {
    await useHistoryStore.getState().recordCompletion(sampleEntry("h1"));
    await useHistoryStore.getState().recordCompletion(sampleEntry("h2"));
    expect(useHistoryStore.getState().entries.map((e) => e.id)).toEqual([
      "h2",
      "h1",
    ]);

    await useHistoryStore.getState().removeEntry("h1");
    expect(useHistoryStore.getState().entries.map((e) => e.id)).toEqual(["h2"]);

    await useHistoryStore.getState().clearAll();
    expect(useHistoryStore.getState().entries).toEqual([]);
  });

  it("Clipboard/Bridge üzerinden gelen URL'de İndirici sekmesine geçip analizi tetikler", () => {
    useAppStore.getState().setView("settings");
    useAppStore.getState().setClipboardPrompt({
      url: "https://youtu.be/abc",
      source: "youtube",
    });

    useAppStore.getState().triggerAnalyzeUrl("https://youtu.be/abc");

    const state = useAppStore.getState();
    expect(state.currentView).toBe("download");
    expect(state.urlInput).toBe("https://youtu.be/abc");
    expect(state.pendingAnalyzeUrl).toBe("https://youtu.be/abc");
    expect(state.clipboardPrompt).toBeNull();
  });

  it("openInTrimmer hedef dosyayı Kırpıcı sekmesine taşır", () => {
    useAppStore.getState().openInTrimmer("C:\\Downloads\\clip.mp4");
    const state = useAppStore.getState();
    expect(state.currentView).toBe("trimmer");
    expect(state.trimmerFilePath).toBe("C:\\Downloads\\clip.mp4");
  });
});
