import { useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  Scissors,
  FolderOpen,
  Loader2,
  CheckCircle2,
  Film,
  Music,
  X,
  ArrowDownToLine,
  ArrowUpFromLine,
} from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useTrimmer } from "@/hooks/useTrimmer";
import { openInExplorer, selectMediaFile } from "@/services/tauriApi";
import {
  formatDuration,
  formatFileSize,
  formatTimestamp,
  parseTimestamp,
} from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import { reportError } from "@/lib/reportError";
import { TimeRangeSlider } from "./TimeRangeSlider";
import type { TrimRequest } from "@/types";

const OUTPUT_FORMATS: {
  value: TrimRequest["output_format"];
  label: string;
  requiresVideo?: boolean;
}[] = [
  { value: "copy", label: "copy" },
  { value: "mp4", label: "MP4", requiresVideo: true },
  { value: "mkv", label: "MKV", requiresVideo: true },
  { value: "webm", label: "WebM", requiresVideo: true },
  { value: "gif", label: "GIF (640px, 15 fps)", requiresVideo: true },
  { value: "mp3", label: "MP3 (320 kbps)" },
  { value: "m4a", label: "M4A (256 kbps)" },
  { value: "wav", label: "WAV" },
];

/**
 * Medya kırpıcı ekranı: canlı önizleme oynatıcısı, zaman aralığı seçimi ve FFmpeg dışa aktarımı.
 */
export function TrimmerView() {
  const trimmerFilePath = useAppStore((s) => s.trimmerFilePath);
  const clearTrimmerFilePath = useAppStore((s) => s.clearTrimmerFilePath);
  const language = useSettingsStore((s) => s.settings.language);
  const t = useTranslation(language);

  const {
    mediaInfo,
    isProbing,
    isTrimming,
    progress,
    outputPath,
    error,
    loadFile,
    startTrim,
    cancel,
  } = useTrimmer();

  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(0);
  const [startText, setStartText] = useState("00:00");
  const [endText, setEndText] = useState("00:00");
  const [outputFormat, setOutputFormat] =
    useState<TrimRequest["output_format"]>("copy");

  const previewSrc = useMemo(() => {
    if (!mediaInfo?.path) return null;
    try {
      return convertFileSrc(mediaInfo.path);
    } catch {
      return null;
    }
  }, [mediaInfo?.path]);

  useEffect(() => {
    if (trimmerFilePath) {
      const target = trimmerFilePath;
      clearTrimmerFilePath();
      loadFile(target).then((info) => {
        if (info) {
          setStartTime(0);
          setEndTime(info.duration);
          setStartText(formatTimestamp(0));
          setEndText(formatTimestamp(info.duration));
          setOutputFormat("copy");
        }
      });
    }
  }, [trimmerFilePath, clearTrimmerFilePath, loadFile]);

  const handleSelectFile = async () => {
    try {
      const picked = await selectMediaFile();
      if (!picked) return;
      const info = await loadFile(picked);
      if (info) {
        setStartTime(0);
        setEndTime(info.duration);
        setStartText(formatTimestamp(0));
        setEndText(formatTimestamp(info.duration));
        setOutputFormat("copy");
      }
    } catch (err) {
      reportError("trimmer.pick", err);
    }
  };

  const syncStart = (val: number) => {
    setStartTime(val);
    setStartText(formatTimestamp(val));
  };

  const syncEnd = (val: number) => {
    setEndTime(val);
    setEndText(formatTimestamp(val));
  };

  const handleSetInFromPlayer = () => {
    if (!mediaRef.current || !mediaInfo) return;
    const now = Math.floor(mediaRef.current.currentTime * 10) / 10;
    if (now < endTime - 0.5) {
      syncStart(Math.max(0, now));
    }
  };

  const handleSetOutFromPlayer = () => {
    if (!mediaRef.current || !mediaInfo) return;
    const now = Math.floor(mediaRef.current.currentTime * 10) / 10;
    if (now > startTime + 0.5) {
      syncEnd(Math.min(mediaInfo.duration, now));
    }
  };

  const handleStartBlur = () => {
    if (!mediaInfo) return;
    const parsed = parseTimestamp(startText);
    if (parsed !== null && parsed < endTime) {
      syncStart(Math.max(0, parsed));
    } else {
      setStartText(formatTimestamp(startTime));
    }
  };

  const handleEndBlur = () => {
    if (!mediaInfo) return;
    const parsed = parseTimestamp(endText);
    if (parsed !== null && parsed > startTime) {
      syncEnd(Math.min(mediaInfo.duration, parsed));
    } else {
      setEndText(formatTimestamp(endTime));
    }
  };

  const handleTrim = () => {
    if (!mediaInfo || endTime <= startTime) return;
    startTrim({
      input_path: mediaInfo.path,
      start_time: startTime,
      end_time: endTime,
      output_format: outputFormat,
    });
  };

  const clipDuration = Math.max(0, endTime - startTime);
  const availableFormats = OUTPUT_FORMATS.filter(
    (f) => !f.requiresVideo || (mediaInfo?.has_video ?? true)
  );

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-6">
      {/* Dosya Seçimi */}
      <section className="panel p-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/60 text-primary">
              {isProbing ? (
                <Loader2 size={20} className="animate-spin" />
              ) : mediaInfo?.has_video ? (
                <Film size={20} />
              ) : mediaInfo?.has_audio ? (
                <Music size={20} />
              ) : (
                <Scissors size={20} />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold text-foreground">
                {mediaInfo ? mediaInfo.filename : t("trimmer.title")}
              </h2>
              {mediaInfo ? (
                <div className="num mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{formatDuration(mediaInfo.duration)}</span>
                  <span className="h-3 w-px bg-border" />
                  <span>{formatFileSize(mediaInfo.size_bytes)}</span>
                  <span className="h-3 w-px bg-border" />
                  <span>{mediaInfo.extension.toUpperCase()}</span>
                </div>
              ) : (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t("trimmer.desc")}
                </p>
              )}
            </div>
          </div>

          <button
            onClick={handleSelectFile}
            disabled={isTrimming || isProbing}
            className="btn-primary px-4 py-2 text-xs shrink-0"
          >
            <FolderOpen size={14} />
            {mediaInfo ? t("trimmer.changeFile") : t("trimmer.selectFile")}
          </button>
        </div>
      </section>

      {/* Canlı Önizleme */}
      {mediaInfo && previewSrc && (
        <section className="panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-border bg-secondary/25 px-4 py-2.5">
            <span className="text-xs font-semibold text-foreground">
              {t("trimmer.preview")}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSetInFromPlayer}
                disabled={isTrimming}
                className="btn-secondary py-1"
              >
                <ArrowDownToLine size={12} className="text-primary" />
                {t("trimmer.setIn")}
              </button>
              <button
                type="button"
                onClick={handleSetOutFromPlayer}
                disabled={isTrimming}
                className="btn-secondary py-1"
              >
                <ArrowUpFromLine size={12} className="text-primary" />
                {t("trimmer.setOut")}
              </button>
            </div>
          </div>

          <div className="p-4">
            {mediaInfo.has_video ? (
              <video
                ref={(el) => {
                  mediaRef.current = el;
                }}
                src={previewSrc}
                controls
                className="w-full max-h-72 rounded-lg bg-black"
              />
            ) : (
              <audio
                ref={(el) => {
                  mediaRef.current = el;
                }}
                src={previewSrc}
                controls
                className="w-full"
              />
            )}
          </div>
        </section>
      )}

      {/* Kırpma Ayarları */}
      {mediaInfo && (
        <section className="panel p-5 space-y-5">
          <TimeRangeSlider
            duration={mediaInfo.duration}
            startTime={startTime}
            endTime={endTime}
            onStartChange={syncStart}
            onEndChange={syncEnd}
            disabled={isTrimming}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                {t("trimmer.start")} (MM:SS)
              </label>
              <input
                type="text"
                value={startText}
                disabled={isTrimming}
                onChange={(e) => setStartText(e.target.value)}
                onBlur={handleStartBlur}
                className="field-input num font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                {t("trimmer.end")} (MM:SS)
              </label>
              <input
                type="text"
                value={endText}
                disabled={isTrimming}
                onChange={(e) => setEndText(e.target.value)}
                onBlur={handleEndBlur}
                className="field-input num font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">
                {t("trimmer.duration")}
              </label>
              <div className="panel-inset num flex h-[38px] items-center px-3 font-mono text-sm text-foreground">
                {formatDuration(clipDuration)}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4 border-t border-border pt-4">
            <div className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground">
                {t("trimmer.outputFormat")}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {availableFormats.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    disabled={isTrimming}
                    onClick={() => setOutputFormat(f.value)}
                    className={`pill-chip ${
                      outputFormat === f.value ? "pill-chip-active" : ""
                    }`}
                  >
                    {f.value === "copy" ? t("trimmer.format.copy") : f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              {isTrimming && (
                <button
                  onClick={cancel}
                  className="btn-secondary border-destructive/40 bg-destructive/10 text-destructive py-2.5 px-4"
                >
                  <X size={14} />
                  {t("trimmer.cancel")}
                </button>
              )}

              <button
                onClick={handleTrim}
                disabled={isTrimming || clipDuration <= 0}
                className="btn-primary px-6 py-2.5"
              >
                {isTrimming ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Scissors size={14} />
                )}
                <span className="num">
                  {isTrimming
                    ? `${t("trimmer.trimming")} %${progress.toFixed(0)}`
                    : t("trimmer.startTrim")}
                </span>
              </button>
            </div>
          </div>

          {isTrimming && (
            <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all duration-150"
                style={{ width: `${Math.min(100, progress)}%` }}
              />
            </div>
          )}

          {outputPath && !isTrimming && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 size={17} className="text-emerald-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">
                    {t("trimmer.success")}
                  </p>
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    {outputPath}
                  </p>
                </div>
              </div>
              <button
                onClick={() => openInExplorer(outputPath).catch(() => undefined)}
                className="btn-secondary shrink-0 border-emerald-500/30 text-emerald-500"
              >
                <FolderOpen size={13} />
                {t("trimmer.openResult")}
              </button>
            </div>
          )}
        </section>
      )}

      {error && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive break-words">
          {error}
        </p>
      )}
    </div>
  );
}
