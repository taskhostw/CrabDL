import { useState, useEffect, useCallback, useRef } from "react";
import {
  onTrimComplete,
  onTrimError,
  onTrimProgress,
} from "@/services/eventBus";
import { cancelTrim, probeMedia, trimMedia } from "@/services/tauriApi";
import { useSettingsStore } from "@/store/settingsStore";
import { formatError } from "@/lib/errors";
import type { MediaProbeInfo, TrimRequest } from "@/types";

/**
 * Medya kırpma (trim) hook'u — tam tip-güvenli, FFmpeg event entegrasyonlu.
 */
export function useTrimmer() {
  const [mediaInfo, setMediaInfo] = useState<MediaProbeInfo | null>(null);
  const [isProbing, setIsProbing] = useState(false);
  const [isTrimming, setIsTrimming] = useState(false);
  const [progress, setProgress] = useState(0);
  const [outputPath, setOutputPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeJobIdRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    const unlisteners: (() => void)[] = [];

    const setup = async () => {
      try {
        const u1 = await onTrimProgress((payload) => {
          if (!active || payload.job_id !== activeJobIdRef.current) return;
          setProgress(payload.percent);
        });
        const u2 = await onTrimComplete(({ jobId, outputPath: out }) => {
          if (!active || jobId !== activeJobIdRef.current) return;
          setProgress(100);
          setOutputPath(out);
          setIsTrimming(false);
          activeJobIdRef.current = null;
        });
        const u3 = await onTrimError(({ jobId, error: errMsg }) => {
          if (!active || jobId !== activeJobIdRef.current) return;
          setError(errMsg);
          setIsTrimming(false);
          activeJobIdRef.current = null;
        });

        if (!active) {
          u1();
          u2();
          u3();
        } else {
          unlisteners.push(u1, u2, u3);
        }
      } catch {
        // Tarayıcı önizleme modunda Tauri event runtime olmayabilir
      }
    };

    setup();

    return () => {
      active = false;
      unlisteners.forEach((u) => u());
    };
  }, []);

  const loadFile = useCallback(async (path: string) => {
    setIsProbing(true);
    setError(null);
    setOutputPath(null);
    setProgress(0);
    try {
      const info = await probeMedia(path);
      setMediaInfo(info);
      return info;
    } catch (err) {
      setError(formatError(err, useSettingsStore.getState().settings.language));
      setMediaInfo(null);
      return null;
    } finally {
      setIsProbing(false);
    }
  }, []);

  const startTrim = useCallback(
    async (
      params: Omit<TrimRequest, "job_id" | "output_path"> & {
        output_path?: string;
      }
    ) => {
      const jobId = `trim_${Date.now()}`;
      activeJobIdRef.current = jobId;
      setIsTrimming(true);
      setProgress(0);
      setError(null);
      setOutputPath(null);

      try {
        await trimMedia({
          job_id: jobId,
          input_path: params.input_path,
          output_path: params.output_path ?? "",
          start_time: params.start_time,
          end_time: params.end_time,
          output_format: params.output_format,
        });
      } catch (err) {
        setError(formatError(err, useSettingsStore.getState().settings.language));
        setIsTrimming(false);
        activeJobIdRef.current = null;
      }
    },
    []
  );

  const cancel = useCallback(async () => {
    const jobId = activeJobIdRef.current;
    if (!jobId) return;
    await cancelTrim(jobId).catch(() => undefined);
  }, []);

  return {
    mediaInfo,
    isProbing,
    isTrimming,
    progress,
    outputPath,
    error,
    loadFile,
    startTrim,
    cancel,
  };
}
