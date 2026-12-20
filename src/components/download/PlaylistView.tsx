import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "@/store/appStore";
import { useDownload } from "@/hooks/useDownload";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import {
  CheckSquare,
  Clock,
  Download,
  Film,
  Loader2,
  Scissors,
  Search,
  ShieldCheck,
  Square,
} from "lucide-react";
import { formatDuration } from "@/lib/utils";
import {
  calibrationFactor,
  estimateTotalBytes,
  formatBytesApprox,
} from "@/lib/sizeEstimate";
import { probeSizeHints } from "@/services/tauriApi";
import type { SizeHints } from "@/types";
import { FormatSelector } from "./FormatSelector";
import { SpotifyIcon, YouTubeIcon } from "@/components/common/BrandIcons";

/**
 * Oynatma listesi ve tekil medya görünümü:
 * Boş durumda modern yetenek kartları, yüklendiğinde kapak görselli başlık ve seçim tablosu sunar.
 */
export function PlaylistView() {
  const playlist = useAppStore((s) => s.currentPlaylist);
  const selectedIds = useAppStore((s) => s.selectedVideoIds);
  const toggleVideo = useAppStore((s) => s.toggleVideoSelection);
  const selectAll = useAppStore((s) => s.selectAllVideos);
  const deselectAll = useAppStore((s) => s.deselectAllVideos);
  const setView = useAppStore((s) => s.setView);

  const { enqueueBatch } = useDownload();
  const settings = useSettingsStore((s) => s.settings);
  const t = useTranslation(settings.language);

  const [formatType, setFormatType] = useState<"video" | "audio">("video");
  const [quality, setQuality] = useState(settings.default_resolution || "1080");
  const [ext, setExt] = useState(settings.default_video_format || "mp4");
  const [filterText, setFilterText] = useState("");
  const [isStarting, setIsStarting] = useState(false);

  const filteredVideos = useMemo(() => {
    if (!playlist) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return playlist.videos;
    return playlist.videos.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.channel.toLowerCase().includes(q)
    );
  }, [playlist, filterText]);

  const maxResolution = useMemo(() => {
    if (!playlist) return undefined;
    let max = 0;
    for (const v of playlist.videos) {
      if (v.max_resolution && v.max_resolution > max) {
        max = v.max_resolution;
      }
    }
    return max > 0 ? max : undefined;
  }, [playlist]);

  // Playlist analizi hızlı olduğu için boyut içermez. İlk videonun gerçek format boyutunu
  // yoklayıp tabloyu kalibre ederiz (aynı kanalın videoları benzer bit hızındadır).
  const [probe, setProbe] = useState<{ id: string; hints: SizeHints } | null>(null);
  useEffect(() => {
    setProbe(null);
    if (!playlist || playlist.source === "spotify") return;
    const withHints = playlist.videos.find((v) => v.size_hints);
    if (withHints?.size_hints) {
      setProbe({ id: withHints.id, hints: withHints.size_hints });
      return;
    }
    const sample = playlist.videos.find((v) => v.duration > 0);
    if (!sample) return;
    let cancelled = false;
    void probeSizeHints(sample.url)
      .then((hints) => {
        if (!cancelled && hints) setProbe({ id: sample.id, hints });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [playlist]);

  if (!playlist) {
    const capabilities = [
      {
        title: t("feature.video.title"),
        desc: t("feature.video.desc"),
        icon: <Film size={16} />,
        tone: "border-red-500/20 bg-red-500/10 text-red-500",
      },
      {
        title: t("feature.spotify.title"),
        desc: t("feature.spotify.desc"),
        icon: <SpotifyIcon className="h-4 w-4" />,
        tone: "border-emerald-500/20 bg-emerald-500/10 text-emerald-500",
      },
      {
        title: t("feature.sponsorblock.title"),
        desc: t("feature.sponsorblock.desc"),
        icon: <ShieldCheck size={16} />,
        tone: "border-amber-500/20 bg-amber-500/10 text-amber-500",
      },
      {
        title: t("feature.trimmer.title"),
        desc: t("feature.trimmer.desc"),
        icon: <Scissors size={16} />,
        tone: "border-blue-500/20 bg-blue-500/10 text-blue-500",
        onClick: () => setView("trimmer"),
      },
    ];

    return (
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {capabilities.map((cap) => (
          <div
            key={cap.title}
            onClick={cap.onClick}
            className={`panel p-4 space-y-2.5 ${
              cap.onClick
                ? "cursor-pointer transition-colors hover:border-primary/40"
                : ""
            }`}
          >
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl border ${cap.tone}`}
            >
              {cap.icon}
            </div>
            <div>
              <p className="text-[13px] font-semibold text-foreground">
                {cap.title}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {cap.desc}
              </p>
            </div>
          </div>
        ))}
      </section>
    );
  }

  const selectedVideos = playlist.videos.filter((v) => selectedIds.has(v.id));
  const selectedCount = selectedVideos.length;

  const sampleVideo = probe
    ? playlist.videos.find((v) => v.id === probe.id)
    : undefined;
  const calibration = calibrationFactor(
    sampleVideo && probe
      ? { duration: sampleVideo.duration, size_hints: probe.hints }
      : undefined,
    quality
  );
  const estimatedBytes = estimateTotalBytes(
    selectedVideos.map((v) =>
      probe && v.id === probe.id && !v.size_hints
        ? { ...v, size_hints: probe.hints }
        : v
    ),
    { type: formatType, quality, ext },
    calibration
  );
  const sizeText = estimatedBytes > 0 ? ` (~${formatBytesApprox(estimatedBytes)})` : "";

  const handleDownloadAll = async () => {
    if (selectedCount === 0) return;
    setIsStarting(true);

    try {
      // Playlist klasörünü ve sıra numaralarını adlandırma motoru çözer.
      await enqueueBatch(
        selectedVideos,
        formatType,
        quality,
        ext,
        undefined,
        playlist.source,
        {
          title: playlist.title,
          allVideos: playlist.videos,
          useFolder: playlist.video_count > 1 && settings.playlist_subfolder,
        }
      );
    } finally {
      setIsStarting(false);
    }
  };

  return (
    <section className="panel overflow-hidden">
      {/* Kapak Görselli Başlık (Ambient Cover Header) */}
      <div className="relative overflow-hidden border-b border-border p-5">
        {playlist.thumbnail && (
          <div
            className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-15 blur-2xl scale-110"
            style={{ backgroundImage: `url(${playlist.thumbnail})` }}
          />
        )}
        <div className="relative flex items-center gap-4">
          {playlist.thumbnail && (
            <img
              src={playlist.thumbnail}
              alt={playlist.title}
              className="h-20 w-32 rounded-xl object-cover shrink-0 border border-border shadow-md"
              onError={(e) => (e.currentTarget.style.display = "none")}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                {playlist.source === "youtube" ? (
                  <YouTubeIcon className="h-3.5 w-3.5" />
                ) : playlist.source === "spotify" ? (
                  <SpotifyIcon className="h-3.5 w-3.5" />
                ) : null}
                {playlist.source === "youtube"
                  ? "YouTube"
                  : playlist.source === "spotify"
                  ? "Spotify"
                  : playlist.source}
              </span>
              <span className="num rounded-lg bg-secondary/85 px-2 py-0.5 text-[11px] font-medium text-foreground">
                {t("playlist.items", { n: playlist.video_count })}
              </span>
              {maxResolution && (
                <span className="num rounded-lg border border-border bg-background/70 px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                  {maxResolution}p
                </span>
              )}
            </div>

            <h3 className="mt-1.5 truncate text-base font-bold text-foreground">
              {playlist.title}
            </h3>
            {playlist.channel && (
              <p className="truncate text-xs text-muted-foreground mt-0.5">
                {playlist.channel}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Format Kapsülleri ve İndirme Eylemi */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-border bg-secondary/30 px-5 py-3.5">
        <FormatSelector
          maxResolution={maxResolution}
          defaultType={playlist.source === "spotify" ? "audio" : "video"}
          onFormatChange={(ft, q, e) => {
            setFormatType(ft);
            setQuality(q);
            setExt(e);
          }}
        />

        <button
          onClick={handleDownloadAll}
          disabled={selectedCount === 0 || isStarting}
          className="btn-primary shrink-0 px-5 py-2.5"
        >
          {isStarting ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Download size={15} />
          )}
          <span className="num">
            {formatType === "audio"
              ? t("playlist.btn.downloadA", { n: selectedCount })
              : t("playlist.btn.downloadV", { n: selectedCount })}
          </span>
          {sizeText && (
            <span className="num text-xs opacity-85 font-normal">
              {sizeText}
            </span>
          )}
        </button>
      </div>

      {/* Seçim ve Liste İçi Arama Satırı */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-2.5 text-xs">
        <div className="flex items-center gap-3">
          <button
            onClick={selectAll}
            className="font-semibold text-primary hover:underline"
          >
            {t("playlist.selectAll")}
          </button>
          <span className="h-3.5 w-px bg-border" />
          <button
            onClick={deselectAll}
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            {t("playlist.clear")}
          </button>
          <span className="num rounded-md bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {selectedCount} / {playlist.video_count} {t("playlist.selected")}
          </span>
        </div>

        {playlist.videos.length > 5 && (
          <div className="relative w-full sm:w-60">
            <Search
              size={13}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={t("playlist.filterPlaceholder")}
              className="field-input py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
        )}
      </div>

      {(playlist.skipped_count ?? 0) > 0 && (
        <div className="border-t border-border/60 bg-amber-500/[0.06] px-5 py-2 text-[11px] leading-relaxed text-muted-foreground">
          {t("playlist.skipped", { count: playlist.skipped_count ?? 0 })}{" "}
          {!settings.use_browser_cookies && t("playlist.skipped.cookies")}
        </div>
      )}

      {/* İçerik Satırları */}
      <div className="max-h-80 overflow-y-auto divide-y divide-border/60">
        {filteredVideos.map((video, index) => {
          const isSelected = selectedIds.has(video.id);
          return (
            <div
              key={video.id}
              onClick={() => toggleVideo(video.id)}
              className={`flex items-center gap-3.5 px-5 py-2.5 transition-colors cursor-pointer ${
                isSelected ? "bg-primary/[0.04] hover:bg-primary/[0.08]" : "hover:bg-accent/50"
              }`}
            >
              <span className="num w-5 text-right text-[11px] text-muted-foreground/70 shrink-0">
                {index + 1}
              </span>

              <div className="shrink-0">
                {isSelected ? (
                  <CheckSquare size={16} className="text-primary" />
                ) : (
                  <Square size={16} className="text-muted-foreground/50" />
                )}
              </div>

              {video.thumbnail && (
                <img
                  src={video.thumbnail}
                  alt=""
                  className="h-10 w-[70px] rounded-lg object-cover shrink-0 border border-border/60"
                  onError={(e) => (e.currentTarget.style.display = "none")}
                />
              )}

              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-foreground">
                  {video.title}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {video.channel}
                </p>
              </div>

              {video.duration > 0 && (
                <span className="num flex items-center gap-1 rounded-md bg-secondary/75 px-2 py-0.5 text-[11px] font-medium text-muted-foreground shrink-0">
                  <Clock size={11} />
                  {formatDuration(video.duration)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
