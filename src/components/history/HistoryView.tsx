import { useEffect, useMemo, useState } from "react";
import { useHistoryStore } from "@/store/historyStore";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useDownload } from "@/hooks/useDownload";
import { checkFileExists, openInExplorer } from "@/services/tauriApi";
import { formatCompletedDate, formatDuration } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import {
  Clock,
  Film,
  FolderOpen,
  History as HistoryIcon,
  Music,
  RotateCcw,
  Scissors,
  Search,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { SpotifyIcon, YouTubeIcon } from "@/components/common/BrandIcons";
import type { HistoryEntry } from "@/types";

/**
 * Kalıcı indirme geçmişi ekranı.
 */
export function HistoryView() {
  const entries = useHistoryStore((s) => s.entries);
  const removeEntry = useHistoryStore((s) => s.removeEntry);
  const clearAll = useHistoryStore((s) => s.clearAll);
  const openInTrimmer = useAppStore((s) => s.openInTrimmer);
  const setView = useAppStore((s) => s.setView);
  const language = useSettingsStore((s) => s.settings.language);
  const t = useTranslation(language);
  const { enqueueDownload } = useDownload();

  const [query, setQuery] = useState("");
  const [filterType, setFilterType] = useState<"all" | "video" | "audio">("all");
  const [missingMap, setMissingMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    const checkAll = async () => {
      const checks = await Promise.all(
        entries.slice(0, 60).map(async (e) => {
          const exists = await checkFileExists(e.output_path).catch(() => true);
          return [e.id, !exists] as const;
        })
      );
      if (active) {
        setMissingMap(Object.fromEntries(checks));
      }
    };
    if (entries.length > 0) {
      checkAll();
    }
    return () => {
      active = false;
    };
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((item) => {
      if (filterType !== "all" && item.format_type !== filterType) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.channel.toLowerCase().includes(q) ||
        item.ext.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q)
      );
    });
  }, [entries, query, filterType]);

  const handleClearAll = async () => {
    if (!window.confirm(t("history.clearConfirm"))) return;
    await clearAll();
  };

  const handleRedownload = async (entry: HistoryEntry) => {
    await enqueueDownload(
      {
        id: entry.video_id,
        title: entry.title,
        thumbnail: entry.thumbnail,
        duration: entry.duration,
        channel: entry.channel,
        url: entry.url,
      },
      entry.format_type === "audio" ? "audio" : "video",
      entry.quality,
      entry.ext,
      undefined,
      entry.source
    );
    setView("download");
  };

  if (entries.length === 0) {
    return (
      <div className="mx-auto w-full max-w-5xl pb-6">
        <div className="panel px-6 py-12 text-center">
          <div className="mx-auto flex max-w-sm flex-col items-center gap-2.5">
            <div className="icon-tile h-12 w-12">
              <HistoryIcon size={20} />
            </div>
            <p className="text-sm font-semibold text-foreground">
              {t("history.empty.title")}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("history.empty.desc")}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl pb-6">
      <section className="panel overflow-hidden">
        {/* Arama ve Filtre Araç Çubuğu */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 border-b border-border bg-secondary/25 px-4 py-3">
          <div className="relative flex-1">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("history.search")}
              className="field-input py-1.5 pl-9 pr-3 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-border bg-secondary/70 p-0.5">
              {(["all", "video", "audio"] as const).map((kind) => (
                <button
                  key={kind}
                  onClick={() => setFilterType(kind)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    filterType === kind
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t(`history.filter.${kind}`)}
                </button>
              ))}
            </div>

            <button
              onClick={handleClearAll}
              className="btn-secondary py-1.5 text-muted-foreground hover:border-destructive/40 hover:text-destructive"
            >
              <Trash2 size={13} />
              {t("history.clearAll")}
            </button>
          </div>
        </div>

        {/* Kayıt Satırları */}
        <div className="divide-y divide-border/60">
          {filtered.map((entry) => {
            const isMissing = missingMap[entry.id] === true;
            const sourceLabel =
              entry.source === "youtube"
                ? "YouTube"
                : entry.source === "spotify"
                ? "Spotify"
                : entry.source;
            const qualityLabel =
              entry.format_type === "video"
                ? entry.quality === "best"
                  ? "En iyi"
                  : `${entry.quality}p`
                : entry.quality === "0"
                ? "VBR"
                : entry.quality;

            return (
              <div
                key={entry.id}
                className="flex items-center gap-3 px-4 py-3 hover:bg-accent/40 transition-colors"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-secondary/60 text-muted-foreground overflow-hidden">
                  {entry.thumbnail ? (
                    <img
                      src={entry.thumbnail}
                      alt=""
                      className="h-full w-full object-cover"
                      onError={(e) => (e.currentTarget.style.display = "none")}
                    />
                  ) : entry.format_type === "audio" ? (
                    <Music size={15} />
                  ) : (
                    <Film size={15} />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-[13px] font-medium text-foreground"
                    title={entry.title}
                  >
                    {entry.title}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                      {entry.source === "youtube" ? (
                        <YouTubeIcon className="h-3 w-3" />
                      ) : entry.source === "spotify" ? (
                        <SpotifyIcon className="h-3 w-3" />
                      ) : null}
                      {sourceLabel}
                    </span>
                    <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-secondary-foreground">
                      {entry.ext.toUpperCase()} {qualityLabel}
                    </span>
                    {entry.duration > 0 && (
                      <span className="num flex items-center gap-1">
                        <Clock size={11} />
                        {formatDuration(entry.duration)}
                      </span>
                    )}
                    <span className="num">
                      {formatCompletedDate(entry.completed_at, language)}
                    </span>
                    {isMissing && (
                      <span className="flex items-center gap-1 text-amber-500 font-medium">
                        <AlertTriangle size={11} />
                        {t("history.missingFile")}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!isMissing && entry.output_path && (
                    <>
                      <button
                        onClick={() =>
                          openInExplorer(entry.output_path).catch(() => undefined)
                        }
                        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                        title={t("queue.action.openFolder")}
                      >
                        <FolderOpen size={14} />
                      </button>
                      <button
                        onClick={() => openInTrimmer(entry.output_path)}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                        title={t("queue.action.trim")}
                      >
                        <Scissors size={14} />
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => handleRedownload(entry)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-emerald-500/15 hover:text-emerald-500 transition-colors"
                    title={t("history.redownload")}
                  >
                    <RotateCcw size={14} />
                  </button>
                  <button
                    onClick={() => removeEntry(entry.id)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/15 hover:text-destructive transition-colors"
                    title={t("queue.action.remove")}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
