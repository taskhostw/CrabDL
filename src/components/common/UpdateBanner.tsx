import { useEffect, useState } from "react";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import { formatError } from "@/lib/errors";
import { downloadAndVerifyUpdate, openInExplorer } from "@/services/tauriApi";
import { onUpdateDownloadProgress } from "@/services/eventBus";
import { open } from "@tauri-apps/plugin-shell";
import {
  CheckCircle2,
  DownloadCloud,
  ExternalLink,
  FolderOpen,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";

/**
 * Yeni uygulama sürümü algılandığında üst kısımda açılan, SHA-256 doğrulamalı güncelleme şeridi.
 */
export function UpdateBanner() {
  const updateInfo = useAppStore((s) => s.updateInfo);
  const dismissedVersion = useAppStore((s) => s.dismissedUpdateVersion);
  const dismissUpdate = useAppStore((s) => s.dismissUpdate);
  const language = useSettingsStore((s) => s.settings.language);
  const t = useTranslation(language);

  const [isDownloading, setIsDownloading] = useState(false);
  const [percent, setPercent] = useState(0);
  const [verifiedPath, setVerifiedPath] = useState<string | null>(null);
  const [shaVerified, setShaVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    onUpdateDownloadProgress((payload) => {
      if (!active) return;
      setPercent(payload.percent);
    })
      .then((fn) => {
        if (!active) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  if (
    !updateInfo ||
    !updateInfo.available ||
    !updateInfo.latest_version ||
    (!updateInfo.mandatory && dismissedVersion === updateInfo.latest_version)
  ) {
    return null;
  }

  const handleDownloadAndVerify = async () => {
    if (!updateInfo.download_url || !updateInfo.latest_version) return;
    setIsDownloading(true);
    setPercent(0);
    setError(null);
    setVerifiedPath(null);

    try {
      const res = await downloadAndVerifyUpdate(
        updateInfo.download_url,
        updateInfo.sha256,
        updateInfo.latest_version
      );
      setVerifiedPath(res.file_path);
      setShaVerified(res.verified);
    } catch (err) {
      setError(formatError(err, language));
    } finally {
      setIsDownloading(false);
    }
  };

  const handleOpenExternal = async () => {
    if (!updateInfo.download_url) return;
    try {
      await open(updateInfo.download_url);
    } catch {
      window.open(updateInfo.download_url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="border-b border-primary/30 bg-primary/10 px-4 py-2.5 text-xs sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-5xl space-y-1.5">
        <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          {verifiedPath ? (
            <ShieldCheck size={15} className="shrink-0 text-emerald-500" />
          ) : (
            <DownloadCloud size={15} className="shrink-0 text-primary" />
          )}

          <span className="font-semibold text-foreground">
            {verifiedPath
              ? shaVerified
                ? t("update.verified")
                : t("update.available", { version: updateInfo.latest_version })
              : t("update.available", { version: updateInfo.latest_version })}
          </span>

          {updateInfo.mandatory && (
            <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[11px] font-semibold text-destructive">
              {t("update.mandatory")}
            </span>
          )}

          {updateInfo.release_notes && !verifiedPath && (
            <span className="truncate text-muted-foreground hidden md:inline">
              ({updateInfo.release_notes})
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {verifiedPath ? (
            <button
              onClick={() => openInExplorer(verifiedPath).catch(() => undefined)}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors"
            >
              <FolderOpen size={13} />
              {t("update.openInstaller")}
            </button>
          ) : updateInfo.download_url ? (
            <>
              <button
                onClick={handleDownloadAndVerify}
                disabled={isDownloading}
                className="btn-primary px-3 py-1 text-xs"
              >
                {isDownloading ? (
                  <>
                    <Loader2 size={12} className="animate-spin" />
                    <span className="num">
                      {t("update.downloading", { pct: percent.toFixed(0) })}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={12} />
                    {t("update.download")}
                  </>
                )}
              </button>
              <button
                onClick={handleOpenExternal}
                className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                title={t("update.openExternal")}
              >
                <ExternalLink size={13} />
              </button>
            </>
          ) : null}

          {!updateInfo.mandatory && !isDownloading && (
            <button
              onClick={() => dismissUpdate(updateInfo.latest_version!)}
              className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
              title={t("update.dismiss")}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {isDownloading && (
        <div className="h-1 w-full rounded-full bg-secondary overflow-hidden">
          <div
            className="h-full rounded-full bg-primary transition-all duration-150"
            style={{ width: `${Math.min(100, percent)}%` }}
          />
        </div>
      )}

        {error && <p className="text-[11px] text-destructive break-words">{error}</p>}
      </div>
    </div>
  );
}
