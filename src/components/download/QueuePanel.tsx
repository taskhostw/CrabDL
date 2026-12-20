import { useMemo } from "react";
import { useDownloadStore } from "@/store/downloadStore";
import { useAppStore } from "@/store/appStore";
import { useDownload } from "@/hooks/useDownload";
import { openInExplorer } from "@/services/tauriApi";
import { formatSpeed, parseSpeedToBytesPerSec } from "@/lib/utils";
import {
  Download,
  Gauge,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  StopCircle,
  Trash2,
} from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import { reportError } from "@/lib/reportError";
import { DownloadCard } from "./DownloadCard";

/**
 * İndirme kuyruğu paneli: canlı toplu hız özeti, ilerleme çubuğu ve görselli görev kartları.
 */
export function QueuePanel() {
  const tasksMap = useDownloadStore((s) => s.tasks);
  const clearCompleted = useDownloadStore((s) => s.clearCompleted);
  const retryAllFailed = useDownloadStore((s) => s.retryAllFailed);
  const removeTask = useDownloadStore((s) => s.removeTask);
  const openInTrimmer = useAppStore((s) => s.openInTrimmer);

  const tasks = useMemo(() => Array.from(tasksMap.values()), [tasksMap]);

  const stats = useMemo(() => {
    let completed = 0;
    let failed = 0;
    let totalBytesPerSec = 0;
    let progressSum = 0;

    for (const task of tasks) {
      if (task.status === "completed") {
        completed++;
        progressSum += 100;
      } else if (task.status === "error") {
        // Kalıcı hatalar (silinmiş video vb.) tekrar denenince aynı sonucu verir, sayma.
        if (task.error_retryable !== false) failed++;
      } else if (task.status === "downloading") {
        progressSum += task.progress;
        totalBytesPerSec += parseSpeedToBytesPerSec(task.speed);
      } else if (task.status === "paused") {
        progressSum += task.progress;
      }
    }

    const overallPercent = tasks.length > 0 ? progressSum / tasks.length : 0;
    return {
      completed,
      failed,
      overallPercent,
      aggregateSpeed: formatSpeed(totalBytesPerSec),
    };
  }, [tasks]);

  const { cancel, pause, resume, retry } = useDownload();
  const language = useSettingsStore((s) => s.settings.language);
  const t = useTranslation(language);

  const handlePauseAll = () => {
    tasks.forEach((task) => {
      if (task.status === "downloading" || task.status === "queued") {
        pause(task.id);
      }
    });
  };

  const handleResumeAll = () => {
    tasks.forEach((task) => {
      if (task.status === "paused") {
        resume(task.id);
      }
    });
  };

  const handleCancelAll = () => {
    tasks.forEach((task) => {
      if (
        task.status === "downloading" ||
        task.status === "queued" ||
        task.status === "paused"
      ) {
        cancel(task.id);
      }
    });
  };

  const handleOpenFolder = async (path: string) => {
    try {
      await openInExplorer(path);
    } catch (err) {
      reportError("queue.openFolder", err);
    }
  };

  if (tasks.length === 0) {
    return (
      <section className="panel px-6 py-9 text-center">
        <div className="mx-auto flex max-w-sm flex-col items-center gap-2.5">
          <div className="icon-tile h-11 w-11">
            <Download size={19} />
          </div>
          <p className="text-sm font-semibold text-foreground">
            {t("queue.empty.title")}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t("queue.empty.desc")}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/25 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="icon-tile h-7 w-7 rounded-lg">
            <Download size={14} />
          </div>
          <h3 className="text-sm font-semibold text-foreground">
            {t("queue.title")}
          </h3>
          <span className="num rounded-lg bg-secondary px-2 py-0.5 text-xs font-medium text-muted-foreground">
            {t("queue.summary", { done: stats.completed, total: tasks.length })}
          </span>
          {stats.aggregateSpeed && (
            <span className="num flex items-center gap-1 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-primary">
              <Gauge size={12} />
              {stats.aggregateSpeed}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={handlePauseAll}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background/60 text-muted-foreground hover:text-amber-500 transition-colors"
            title={t("queue.pauseAll")}
          >
            <PauseCircle size={15} />
          </button>
          <button
            onClick={handleResumeAll}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background/60 text-muted-foreground hover:text-emerald-500 transition-colors"
            title={t("queue.resumeAll")}
          >
            <PlayCircle size={15} />
          </button>
          <button
            onClick={handleCancelAll}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background/60 text-muted-foreground hover:text-destructive transition-colors"
            title={t("queue.cancelAll")}
          >
            <StopCircle size={15} />
          </button>

          {stats.failed > 0 && (
            <button
              onClick={retryAllFailed}
              className="btn-secondary h-8 text-primary border-primary/30"
            >
              <RotateCcw size={12} />
              {t("queue.retryFailed")} ({stats.failed})
            </button>
          )}

          <button onClick={clearCompleted} className="btn-secondary h-8">
            <Trash2 size={12} />
            {t("queue.clearCompleted")}
          </button>
        </div>
      </div>

      {tasks.length > 1 && (
        <div className="h-1 w-full bg-secondary overflow-hidden">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${Math.min(100, stats.overallPercent)}%` }}
          />
        </div>
      )}

      <div className="divide-y divide-border/60">
        {tasks.map((task) => (
          <DownloadCard
            key={task.id}
            task={task}
            onPause={pause}
            onResume={resume}
            onCancel={cancel}
            onRetry={retry}
            onRemove={removeTask}
            onOpenFolder={handleOpenFolder}
            onOpenTrimmer={openInTrimmer}
          />
        ))}
      </div>
    </section>
  );
}
