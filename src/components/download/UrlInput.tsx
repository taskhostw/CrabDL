import { useEffect } from "react";
import { usePlaylist } from "@/hooks/usePlaylist";
import { useAppStore } from "@/store/appStore";
import { detectUrlType } from "@/lib/utils";
import { AlertTriangle, ClipboardPaste, KeyRound, Link2, Loader2, Search, X } from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import {
  SpotifyIcon,
  YouTubeIcon,
  YouTubeMusicIcon,
} from "@/components/common/BrandIcons";

/**
 * Modern bağlantı giriş çubuğu: tek tık pano yapıştırma ve platform rozetleriyle.
 */
export function UrlInput() {
  const url = useAppStore((s) => s.urlInput);
  const setUrl = useAppStore((s) => s.setUrlInput);
  const pendingAnalyzeUrl = useAppStore((s) => s.pendingAnalyzeUrl);
  const clearPendingAnalyzeUrl = useAppStore((s) => s.clearPendingAnalyzeUrl);
  const setPlaylist = useAppStore((s) => s.setPlaylist);
  const openSettingsTab = useAppStore((s) => s.openSettingsTab);

  const { analyze, isAnalyzing, error } = usePlaylist();
  const language = useSettingsStore((s) => s.settings.language);
  const t = useTranslation(language);

  const urlType = url ? detectUrlType(url) : null;

  useEffect(() => {
    if (pendingAnalyzeUrl) {
      const target = pendingAnalyzeUrl;
      clearPendingAnalyzeUrl();
      analyze(target);
    }
  }, [pendingAnalyzeUrl, clearPendingAnalyzeUrl, analyze]);

  useEffect(() => {
    if (url.trim() === "") {
      setPlaylist(null);
    }
  }, [url, setPlaylist]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (url.trim()) {
      analyze(url.trim());
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        setUrl(text.trim());
        if (detectUrlType(text.trim())) {
          analyze(text.trim());
        }
      }
    } catch {
      // Tarayıcı izin vermezse sessiz geç
    }
  };

  return (
    <section className="panel p-5 space-y-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="icon-tile h-8 w-8 rounded-lg">
            <Link2 size={15} />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              {t("url.title")}
            </h2>
          </div>
        </div>

        {/* Desteklenen Platform İkon Rozetleri */}
        <div className="hidden sm:flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/60 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <YouTubeIcon className="h-3.5 w-3.5 text-red-500" />
            YouTube
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/60 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <YouTubeMusicIcon className="h-3.5 w-3.5 text-rose-500" />
            YT Music
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/60 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <SpotifyIcon className="h-3.5 w-3.5 text-emerald-500" />
            Spotify
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2">
            {urlType === "youtube" ? (
              <YouTubeIcon className="h-4 w-4 text-red-500" />
            ) : urlType === "spotify" ? (
              <SpotifyIcon className="h-4 w-4 text-emerald-500" />
            ) : (
              <Search size={15} className="text-muted-foreground" />
            )}
          </div>

          <input
            id="url-input"
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={t("url.placeholder")}
            className="field-input pl-10 pr-24 py-2.5 text-sm"
          />

          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {url.length > 0 ? (
              <button
                type="button"
                onClick={() => setUrl("")}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                aria-label="Clear URL"
              >
                <X size={14} />
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePasteClipboard}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary/80 px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <ClipboardPaste size={12} />
                {t("url.paste")}
              </button>
            )}
          </div>
        </div>

        <button
          id="analyze-button"
          type="submit"
          disabled={!url.trim() || isAnalyzing}
          className="btn-primary px-6 py-2.5 shrink-0"
        >
          {isAnalyzing ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Search size={15} />
          )}
          <span>{isAnalyzing ? t("url.analyzing") : t("url.analyze")}</span>
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3"
        >
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-destructive/15 text-destructive">
            <AlertTriangle size={15} />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-[13px] font-semibold text-destructive">{error.title}</p>
            {error.hint && (
              <p className="text-xs leading-relaxed text-muted-foreground">{error.hint}</p>
            )}
            {(error.code === "unknown" || error.code === "parse") && error.detail && (
              <p className="line-clamp-2 break-words pt-1 font-mono text-[11px] text-muted-foreground/80">
                {error.detail}
              </p>
            )}
          </div>
          {error.needsCookies && (
            <button
              type="button"
              onClick={() => openSettingsTab("bridge")}
              className="btn-secondary shrink-0"
            >
              <KeyRound size={13} />
              {t("url.err.cookies")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
