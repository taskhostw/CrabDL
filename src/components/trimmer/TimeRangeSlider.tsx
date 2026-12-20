import { formatTimestamp } from "@/lib/utils";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";

interface TimeRangeSliderProps {
  duration: number;
  startTime: number;
  endTime: number;
  onStartChange: (val: number) => void;
  onEndChange: (val: number) => void;
  disabled?: boolean;
}

/**
 * Görsel başlangıç ve bitiş zaman çizelgesi seçicisi.
 */
export function TimeRangeSlider({
  duration,
  startTime,
  endTime,
  onStartChange,
  onEndChange,
  disabled = false,
}: TimeRangeSliderProps) {
  const language = useSettingsStore((s) => s.settings.language);
  const t = useTranslation(language);

  const safeDuration = Math.max(duration, 0.1);
  const startPct = Math.min(100, Math.max(0, (startTime / safeDuration) * 100));
  const endPct = Math.min(100, Math.max(0, (endTime / safeDuration) * 100));

  return (
    <div className="space-y-3">
      <div className="relative h-2.5 w-full rounded-full bg-secondary overflow-hidden">
        <div
          className="absolute top-0 bottom-0 rounded-full bg-primary transition-all duration-100"
          style={{
            left: `${startPct}%`,
            width: `${Math.max(0, endPct - startPct)}%`,
          }}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">{t("trimmer.start")}</span>
            <span className="num font-mono text-foreground">
              {formatTimestamp(startTime)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={0.5}
            value={startTime}
            disabled={disabled}
            onChange={(e) => {
              const v = Number(e.target.value);
              onStartChange(Math.min(v, Math.max(0, endTime - 0.5)));
            }}
            className="w-full accent-primary cursor-pointer"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">{t("trimmer.end")}</span>
            <span className="num font-mono text-foreground">
              {formatTimestamp(endTime)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={0.5}
            value={endTime}
            disabled={disabled}
            onChange={(e) => {
              const v = Number(e.target.value);
              onEndChange(Math.max(v, Math.min(safeDuration, startTime + 0.5)));
            }}
            className="w-full accent-primary cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}
