import {
  CheckCircle2,
  Download,
  Film,
  FolderOpen,
  Loader2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import type { DownloadTask } from "@/types";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";

interface DownloadCardProps {
  task: DownloadTask;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  onOpenFolder: (path: string) => void;
  onOpenTrimmer: (path: string) => void;
}

/**
 * Küçük görselli, renkli durum rozetli ve tam genişlik ilerleme çubuklu görev kartı.
 */
export function DownloadCard({
  task,
  onPause,
  onResume,
  onCancel,
  onRetry,
  onRemove,
  onOpenFolder,
  onOpenTrimmer,
}: DownloadCardProps) {
  const language = useSettingsStore((s) => s.settings.language);
  const t = useTranslation(language);

  const qualityLabel =
    task.format.type === "video"
      ? task.format.resolution === "best"
        ? "MAX"
        : `${task.format.resolution}p`
      : task.format.resolution === "0"
      ? "VBR"
      : task.format.resolution.replace("K", " kbps");

  // Ham yt-dlp metni yerine yerelleştirilmiş, eyleme yönelik bir açıklama göster.
  // yt-dlp kodları `queue.err.*`, uygulama içi kodlar (izin, dosya, motor) `err.*` anahtarındadır.
  const ytKey = task.error_code ? `queue.err.${task.error_code}` : "";
  const appKey = task.error_code ? `err.${task.error_code}` : "";
  const errKey = ytKey && t(ytKey) !== ytKey ? ytKey : appKey && t(appKey) !== appKey ? appKey : "";
  const localizedTitle = errKey ? t(errKey) : "";
  const hasLocalizedError = !!errKey;
  const errorTitle = hasLocalizedError
    ? localizedTitle
    : task.error_message || t("queue.error");
  const errorHint = hasLocalizedError ? t(`${errKey}.desc`) : "";

  const resolvedPath = task.output_path || task.output_dir;

  return (
    <div className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-accent/40 transition-colors">
      {/* Medya Önizleme Küçük Resmi + Durum İkonu */}
      <div className="relative flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-secondary/70">
        {task.video.thumbnail ? (
          <img
            src={task.video.thumbnail}
            alt=""
            className="h-full w-full object-cover"
            onError={(e) => (e.currentTarget.style.display = "none")}
          />
        ) : task.format.type === "audio" ? (
          <Music size={16} className="text-muted-foreground" />
        ) : (
          <Film size={16} className="text-muted-foreground" />
        )}

        <div className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-md bg-background/90 shadow-sm">
          {task.status === "downloading" && (
            <Loader2 size={12} className="text-primary animate-spin" />
          )}
          {task.status === "paused" && (
            <Pause size={12} className="text-amber-500" />
          )}
          {task.status === "completed" && (
            <CheckCircle2 size={12} className="text-emerald-500" />
          )}
          {task.status === "error" && (
            <XCircle size={12} className="text-destructive" />
          )}
          {task.status === "cancelled" && (
            <XCircle size={12} className="text-muted-foreground" />
          )}
          {task.status === "queued" && (
            <Download size={12} className="text-muted-foreground" />
          )}
        </div>
      </div>

      {/* Başlık, Rozetler ve İlerleme */}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <p
            className="truncate text-[13px] font-semibold text-foreground"
            title={task.video.title}
          >
            {task.video.title}
          </p>
          {(task.status === "downloading" || task.status === "paused") && (
            <span className="num shrink-0 font-mono text-xs font-semibold text-foreground">
              %{task.progress.toFixed(0)}
            </span>
          )}
        </div>

        {task.status === "error" ? (
          <div className="min-w-0 space-y-0.5">
            <p
              className="truncate text-xs font-medium text-destructive"
              title={task.error_message || t("queue.error")}
            >
              {errorTitle}
            </p>
            {errorHint && (
              <p
                className="line-clamp-2 text-[11px] leading-snug text-muted-foreground"
                title={task.error_message || undefined}
              >
                {errorHint}
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded-md bg-secondary px-2 py-0.5 text-[11px] font-semibold text-secondary-foreground">
              {task.format.ext.toUpperCase()} {qualityLabel}
            </span>
            {task.sponsorblock_enabled && (
              <span className="rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-500">
                SponsorBlock
              </span>
            )}
            {task.status === "queued" && (
              <span className="rounded-md bg-secondary/70 px-1.5 py-0.5 text-[11px]">
                {t("queue.status.queued")}
              </span>
            )}
            {task.status === "paused" && (
              <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-500">
                {t("queue.status.paused")}
              </span>
            )}
            {task.status === "cancelled" && (
              <span>{t("queue.status.cancelled")}</span>
            )}
            {task.status === "completed" && (
              <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-500">
                {t("queue.status.completed")}
              </span>
            )}
            {task.status === "completed" && task.warning_message && (
              <span
                className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-500"
                title={t(`queue.warning.${task.warning_message}.desc`)}
              >
                {t(`queue.warning.${task.warning_message}`)}
              </span>
            )}
            {task.speed && (
              <span className="num font-mono text-[11px] text-foreground/80">
                {task.speed}
              </span>
            )}
            {task.eta && (
              <span className="num font-mono text-[11px]">
                {t("queue.eta")} {task.eta}
              </span>
            )}
          </div>
        )}

        {(task.status === "downloading" || task.status === "paused") && (
          <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                task.status === "paused" ? "bg-amber-500" : "bg-primary"
              }`}
              style={{ width: `${Math.min(100, Math.max(0, task.progress))}%` }}
            />
          </div>
        )}
      </div>

      {/* Eylem Düğmeleri */}
      <div className="flex items-center gap-1 shrink-0">
        {(task.status === "downloading" ||
          task.status === "queued" ||
          task.status === "paused") && (
          <>
            {task.status === "paused" ? (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onResume(task.id);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-secondary/60 text-emerald-500 hover:bg-emerald-500/15 transition-colors"
                title={t("queue.action.resume")}
              >
                <Play size={14} />
              </button>
            ) : (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPause(task.id);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-secondary/60 text-amber-500 hover:bg-amber-500/15 transition-colors"
                title={t("queue.action.pause")}
              >
                <Pause size={14} />
              </button>
            )}

            <button
              onClick={(e) => {
                e.stopPropagation();
                onCancel(task.id);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-secondary/60 text-muted-foreground hover:bg-destructive/15 hover:text-destructive transition-colors"
              title={t("queue.action.cancel")}
            >
              <X size={14} />
            </button>
          </>
        )}

        {task.status === "completed" && (
          <>
            {resolvedPath && (
              <>
                <button
                  onClick={() => onOpenFolder(resolvedPath)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-secondary/60 text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors"
                  title={t("queue.action.openFolder")}
                >
                  <FolderOpen size={14} />
                </button>
                <button
                  onClick={() => onOpenTrimmer(resolvedPath)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-secondary/60 text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors"
                  title={t("queue.action.trim")}
                >
                  <Scissors size={14} />
                </button>
              </>
            )}
            <button
              onClick={() => onRemove(task.id)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
              title={t("queue.action.remove")}
            >
              <Trash2 size={14} />
            </button>
          </>
        )}

        {(task.status === "error" || task.status === "cancelled") && (
          <>
            <button
              onClick={() => onRetry(task.id)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-secondary/60 text-primary hover:bg-primary/15 transition-colors"
              title={t("queue.action.retry")}
            >
              <RotateCcw size={14} />
            </button>
            <button
              onClick={() => onRemove(task.id)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
              title={t("queue.action.remove")}
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
