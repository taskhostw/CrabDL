import { useCallback, useState } from "react";
import { analyzePlaylist } from "@/services/tauriApi";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { describeError, type ErrorDescription } from "@/lib/errors";
import type { PlaylistInfo } from "@/types";

/**
 * Playlist / tekil video analiz hook'u.
 */
export function usePlaylist() {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<ErrorDescription | null>(null);
  const setPlaylist = useAppStore((s) => s.setPlaylist);

  const analyze = useCallback(
    async (url: string) => {
      const trimmed = url.trim();
      if (!trimmed) return;

      setIsAnalyzing(true);
      setError(null);

      try {
        const playlist: PlaylistInfo = await analyzePlaylist(trimmed);
        setPlaylist(playlist);
      } catch (err) {
        setError(describeError(err, useSettingsStore.getState().settings.language));
        setPlaylist(null);
      } finally {
        setIsAnalyzing(false);
      }
    },
    [setPlaylist]
  );

  const clear = useCallback(() => {
    setPlaylist(null);
    setError(null);
  }, [setPlaylist]);

  return { analyze, clear, isAnalyzing, error };
}
