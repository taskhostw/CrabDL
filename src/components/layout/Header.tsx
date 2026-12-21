import { useMemo } from "react";
import { useAppStore } from "@/store/appStore";
import { useDownloadStore } from "@/store/downloadStore";
import { useSettingsStore } from "@/store/settingsStore";
import { saveSettings } from "@/services/tauriApi";
import { useTranslation } from "@/lib/i18n";
import { formatSpeed, parseSpeedToBytesPerSec } from "@/lib/utils";
import {
  Bug,
  CircleHelp,
  Download,
  History,
  Loader2,
  Moon,
  Scissors,
  Settings,
  Sun,
} from "lucide-react";

/**
 * Üst çalışma çubuğu: bölüm ikonu, başlık, canlı hız, hızlı tema geçişi ve hata bildirimi.
 */
export function Header() {
  const currentView = useAppStore((s) => s.currentView);
  const setView = useAppStore((s) => s.setView);
  const settings = useSettingsStore((s) => s.settings);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const tasksMap = useDownloadStore((s) => s.tasks);
  const t = useTranslation(settings.language);

  const liveStats = useMemo(() => {
    let count = 0;
    let totalBytes = 0;
    for (const task of tasksMap.values()) {
      if (task.status === "downloading") {
        count++;
        totalBytes += parseSpeedToBytesPerSec(task.speed);
      }
    }
    return { count, speed: formatSpeed(totalBytes) };
  }, [tasksMap]);

  const viewMeta =
    currentView === "download"
      ? { title: t("header.download"), icon: <Download size={15} /> }
      : currentView === "history"
      ? { title: t("header.history"), icon: <History size={15} /> }
      : currentView === "trimmer"
      ? { title: t("header.trimmer"), icon: <Scissors size={15} /> }
      : currentView === "faq"
      ? { title: t("header.faq"), icon: <CircleHelp size={15} /> }
      : currentView === "bugreport"
      ? { title: t("header.bugreport"), icon: <Bug size={15} /> }
      : { title: t("header.settings"), icon: <Settings size={15} /> };

  const handleQuickTheme = async () => {
    const nextTheme = settings.theme === "light" ? "dark" : "light";
    updateSetting("theme", nextTheme);
    saveSettings({ ...settings, theme: nextTheme }).catch(() => undefined);
  };

  return (
    <header
      className="flex h-16 shrink-0 items-center border-b border-border bg-card/80 px-4 sm:px-6 lg:px-8"
      data-tauri-drag-region
    >
      <div
        className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3"
        data-tauri-drag-region
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="icon-tile h-8 w-8 rounded-lg">{viewMeta.icon}</div>
          <h1 className="truncate text-[15px] font-bold tracking-tight text-foreground">
            {viewMeta.title}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {liveStats.count > 0 && (
            <div className="num flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary">
              <Loader2 size={13} className="animate-spin" />
              <span>{t("header.activeTasks", { n: liveStats.count })}</span>
              {liveStats.speed && (
                <span className="border-l border-primary/25 pl-2 font-mono text-[11px]">
                  {liveStats.speed}
                </span>
              )}
            </div>
          )}

          <button
            onClick={handleQuickTheme}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-border bg-secondary/60 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title={t("header.toggleTheme")}
            aria-label={t("header.toggleTheme")}
          >
            {settings.theme === "light" ? <Moon size={14} /> : <Sun size={14} />}
          </button>

          {currentView !== "bugreport" && (
            <button
              onClick={() => setView("bugreport")}
              className="btn-secondary h-8 px-3 text-xs text-muted-foreground hover:text-foreground"
              title={t("nav.bugreport")}
            >
              <Bug size={13} />
              <span className="hidden sm:inline">{t("nav.bugreport")}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
