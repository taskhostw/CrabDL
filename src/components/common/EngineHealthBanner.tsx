import { useState } from "react";
import { AlertTriangle, DownloadCloud, Loader2 } from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { installMissingEngines } from "@/services/tauriApi";
import { formatError } from "@/lib/errors";
import { formatFileSize } from "@/lib/utils";
import { useTranslation, type Language } from "@/lib/i18n";
import type { EngineHealthStatus, EngineInstallProgress } from "@/types";

export interface EngineHealthBannerViewProps {
  engineHealth: EngineHealthStatus | null;
  progress: EngineInstallProgress | null;
  isInstalling: boolean;
  errorMsg: string | null;
  language: Language;
  onInstall: () => void;
}

/**
 * Saf sunum bileşeni: eksik motor uyarısını ve canlı kurulum ilerlemesini çizer.
 */
export function EngineHealthBannerView({
  engineHealth,
  progress,
  isInstalling,
  errorMsg,
  language,
  onInstall,
}: EngineHealthBannerViewProps) {
  const t = useTranslation(language);

  if (!isInstalling && (!engineHealth || engineHealth.ready)) {
    return null;
  }

  const missingNames: string[] = [];
  if (engineHealth && !engineHealth.ytdlp.available) missingNames.push("yt-dlp");
  if (engineHealth && !engineHealth.ffmpeg.available) missingNames.push("FFmpeg");

  const stageLabel = progress
    ? t(`engine.banner.stage.${progress.stage}`)
    : "";

  return (
    <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-5xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="icon-tile h-8 w-8 rounded-lg border-amber-500/30 bg-amber-500/15 text-amber-500">
            {isInstalling ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <AlertTriangle size={15} />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground">
              {isInstalling && progress
                ? t("engine.banner.installing", { component: progress.component })
                : t("engine.banner.title", {
                    missing: missingNames.join(" + ") || "yt-dlp + FFmpeg",
                  })}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {isInstalling && progress ? (
                <span className="num">
                  {stageLabel}
                  {progress.total_bytes > 0
                    ? ` (${formatFileSize(progress.downloaded_bytes)} / ${formatFileSize(
                        progress.total_bytes
                      )})`
                    : ""}
                </span>
              ) : (
                t("engine.banner.desc")
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onInstall}
          disabled={isInstalling}
          className="btn-primary py-1.5 px-3.5 text-xs shrink-0"
        >
          {isInstalling ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <DownloadCloud size={13} />
          )}
          <span>
            {isInstalling
              ? `${Math.round(progress?.percent ?? 0)}%`
              : t("engine.banner.install")}
          </span>
        </button>
      </div>

      {isInstalling && progress && (
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary/80">
          <div
            className="h-full rounded-full bg-primary transition-all duration-200"
            style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
          />
        </div>
      )}

        {errorMsg && (
          <p className="mt-2 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive break-words">
            {t("engine.banner.error", { error: errorMsg })}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Sıfır kurulum veya antivirüs silmesi nedeniyle yt-dlp / FFmpeg eksikse
 * tek tıkla yazılabilir kullanıcı dizinine (%LOCALAPPDATA%/.../bin) indirip kuran şerit.
 */
export function EngineHealthBanner() {
  const engineHealth = useAppStore((s) => s.engineHealth);
  const setEngineHealth = useAppStore((s) => s.setEngineHealth);
  const progress = useAppStore((s) => s.engineInstallProgress);
  const setProgress = useAppStore((s) => s.setEngineInstallProgress);
  const isInstalling = useAppStore((s) => s.isInstallingEngines);
  const setIsInstalling = useAppStore((s) => s.setIsInstallingEngines);
  const language = useSettingsStore((s) => s.settings.language);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleInstall = async () => {
    setErrorMsg(null);
    setIsInstalling(true);
    setProgress(null);
    try {
      const refreshed = await installMissingEngines();
      setEngineHealth(refreshed);
    } catch (err) {
      setErrorMsg(formatError(err, language));
    } finally {
      setIsInstalling(false);
    }
  };

  return (
    <EngineHealthBannerView
      engineHealth={engineHealth}
      progress={progress}
      isInstalling={isInstalling}
      errorMsg={errorMsg}
      language={language}
      onInstall={handleInstall}
    />
  );
}
