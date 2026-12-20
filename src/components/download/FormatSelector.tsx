import { useState, useEffect } from "react";
import { cn } from "@/lib/utils";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import { Film, Music } from "lucide-react";

interface FormatSelectorProps {
  maxResolution?: number;
  defaultType?: "video" | "audio";
  onFormatChange: (
    formatType: "video" | "audio",
    quality: string,
    ext: string
  ) => void;
}

const VIDEO_QUALITIES = [
  { value: "best", labelKey: "format.bestVideo", short: "MAX" },
  { value: "2160", label: "4K", short: "2160p" },
  { value: "1080", label: "1080p", short: "1080p" },
  { value: "720", label: "720p", short: "720p" },
  { value: "480", label: "480p", short: "480p" },
  { value: "360", label: "360p", short: "360p" },
];

const AUDIO_QUALITIES = [
  { value: "0", label: "VBR" },
  { value: "320K", label: "320 kbps" },
  { value: "256K", label: "256 kbps" },
  { value: "192K", label: "192 kbps" },
  { value: "128K", label: "128 kbps" },
];

const VIDEO_FORMATS = [
  { value: "mp4", label: "MP4" },
  { value: "mkv", label: "MKV" },
  { value: "webm", label: "WebM" },
];

const AUDIO_FORMATS = [
  { value: "mp3", label: "MP3" },
  { value: "m4a", label: "M4A" },
  { value: "wav", label: "WAV" },
];

/**
 * Modern tıklanabilir kalite ve biçim seçici (yerel dropdown yerine kapsül düğmeler).
 */
export function FormatSelector({
  maxResolution,
  defaultType = "video",
  onFormatChange,
}: FormatSelectorProps) {
  const settings = useSettingsStore((s) => s.settings);
  const t = useTranslation(settings.language);

  const [type, setType] = useState<"video" | "audio">(defaultType);
  const [quality, setQuality] = useState<string>(
    defaultType === "audio"
      ? settings.default_audio_quality || "320K"
      : settings.default_resolution || "1080"
  );
  const [ext, setExt] = useState<string>(
    defaultType === "audio"
      ? settings.default_audio_format || "mp3"
      : settings.default_video_format || "mp4"
  );

  useEffect(() => {
    if (defaultType === "audio" && type !== "audio") {
      const q = settings.default_audio_quality || "320K";
      const e = settings.default_audio_format || "mp3";
      setType("audio");
      setQuality(q);
      setExt(e);
      onFormatChange("audio", q, e);
    }
  }, [defaultType]); // eslint-disable-line react-hooks/exhaustive-deps

  const availableVideoQualities = VIDEO_QUALITIES.filter((q) => {
    if (q.value === "best") return true;
    if (!maxResolution || maxResolution === 0) return true;
    return parseInt(q.value, 10) <= maxResolution;
  });

  useEffect(() => {
    if (
      type === "video" &&
      maxResolution &&
      maxResolution > 0 &&
      quality !== "best"
    ) {
      const parsedQuality = parseInt(quality, 10);
      if (parsedQuality > maxResolution) {
        let fallback = "best";
        for (const q of VIDEO_QUALITIES) {
          if (q.value !== "best" && parseInt(q.value, 10) <= maxResolution) {
            fallback = q.value;
            break;
          }
        }
        setQuality(fallback);
        onFormatChange(type, fallback, ext);
      }
    }
  }, [maxResolution, type]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchType = (next: "video" | "audio") => {
    const nextQ =
      next === "video"
        ? settings.default_resolution || "1080"
        : settings.default_audio_quality || "320K";
    const nextE =
      next === "video"
        ? settings.default_video_format || "mp4"
        : settings.default_audio_format || "mp3";
    setType(next);
    setQuality(nextQ);
    setExt(nextE);
    onFormatChange(next, nextQ, nextE);
  };

  const handleQualityChange = (q: string) => {
    setQuality(q);
    onFormatChange(type, q, ext);
  };

  const handleExtChange = (e: string) => {
    setExt(e);
    onFormatChange(type, quality, e);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* Video / Ses anahtarı */}
      <div className="inline-flex rounded-xl border border-border bg-secondary/75 p-1">
        <button
          type="button"
          onClick={() => switchType("video")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
            type === "video"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Film size={13} />
          {t("format.video")}
        </button>
        <button
          type="button"
          onClick={() => switchType("audio")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
            type === "audio"
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Music size={13} />
          {t("format.audio")}
        </button>
      </div>

      {/* Kalite Kapsülleri */}
      <div className="flex flex-wrap items-center gap-1">
        {(type === "video" ? availableVideoQualities : AUDIO_QUALITIES).map(
          (q) => (
            <button
              key={q.value}
              type="button"
              onClick={() => handleQualityChange(q.value)}
              className={cn(
                "pill-chip num py-1 px-2.5",
                quality === q.value && "pill-chip-active"
              )}
            >
              {"short" in q && q.value === "best"
                ? t("format.bestVideo")
                : q.label}
            </button>
          )
        )}
      </div>

      <span className="hidden sm:inline h-5 w-px bg-border" />

      {/* Biçim Kapsülleri */}
      <div className="flex items-center gap-1">
        {(type === "video" ? VIDEO_FORMATS : AUDIO_FORMATS).map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => handleExtChange(f.value)}
            className={cn(
              "pill-chip py-1 px-2.5",
              ext === f.value && "pill-chip-active"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}
