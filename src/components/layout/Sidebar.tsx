import { useAppStore, type ViewType } from "@/store/appStore";
import { useDownloadStore } from "@/store/downloadStore";
import { useHistoryStore } from "@/store/historyStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  Bug,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Download,
  History,
  Plug,
  Scissors,
  Settings,
} from "lucide-react";

type NavItem = {
  id: ViewType;
  label: string;
  icon: React.ReactNode;
};

/**
 * Modern sol gezinme rayı: CrabDL maskotu, duotone ikon kutuları, canlı sayaçlar ve motor durumu kartı.
 */
export function Sidebar() {
  const currentView = useAppStore((s) => s.currentView);
  const setView = useAppStore((s) => s.setView);
  const openSettingsTab = useAppStore((s) => s.openSettingsTab);
  const sidebarOpen = useAppStore((s) => s.sidebarOpen);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const engineHealth = useAppStore((s) => s.engineHealth);
  const engineReady = engineHealth === null ? true : engineHealth.ready;
  const activeCount = useDownloadStore((s) => {
    let count = 0;
    for (const task of s.tasks.values()) {
      if (task.status === "downloading" || task.status === "queued") count++;
    }
    return count;
  });
  const historyCount = useHistoryStore((s) => s.entries.length);
  const language = useSettingsStore((s) => s.settings.language);
  const bridgeEnabled = useSettingsStore((s) => s.settings.bridge_enabled);
  const t = useTranslation(language);

  const PRIMARY_NAV: NavItem[] = [
    { id: "download", label: t("nav.download"), icon: <Download size={16} /> },
    { id: "history", label: t("nav.history"), icon: <History size={16} /> },
    { id: "trimmer", label: t("nav.trimmer"), icon: <Scissors size={16} /> },
  ];

  const UTILITY_NAV: NavItem[] = [
    { id: "settings", label: t("nav.settings"), icon: <Settings size={16} /> },
    { id: "faq", label: t("nav.faq"), icon: <CircleHelp size={16} /> },
    { id: "bugreport", label: t("nav.bugreport"), icon: <Bug size={16} /> },
  ];

  const renderItem = (item: NavItem) => {
    const isActive = currentView === item.id;
    return (
      <button
        key={item.id}
        onClick={() => setView(item.id)}
        title={!sidebarOpen ? item.label : undefined}
        className={cn(
          "group relative flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-all",
          isActive
            ? "bg-primary/15 text-foreground shadow-sm ring-1 ring-primary/25"
            : "text-muted-foreground hover:bg-accent/70 hover:text-foreground"
        )}
      >
        <span
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors",
            isActive
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-secondary/80 text-muted-foreground group-hover:text-foreground"
          )}
        >
          {item.icon}
        </span>

        {sidebarOpen && <span className="truncate">{item.label}</span>}

        {item.id === "download" && activeCount > 0 && (
          <span className="ml-auto num flex h-5 min-w-[20px] items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground">
            {activeCount}
          </span>
        )}
        {item.id === "history" && sidebarOpen && historyCount > 0 && (
          <span className="ml-auto num rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {historyCount}
          </span>
        )}
      </button>
    );
  };

  return (
    <aside
      className={cn(
        "fixed left-0 top-0 z-40 flex h-full flex-col border-r border-border bg-card transition-all duration-200",
        sidebarOpen ? "w-60" : "w-[68px]"
      )}
    >
      {/* Marka Başlığı */}
      <div className="flex h-16 items-center gap-3 border-b border-border px-3.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center">
          <img
            src="/crabdl-mascot.png"
            alt="CrabDL"
            className="h-9 w-9 object-contain drop-shadow-sm select-none"
          />
        </div>
        {sidebarOpen && (
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[14.5px] font-bold tracking-tight text-foreground">
              CrabDL
            </p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <span className="num text-[11px] text-muted-foreground">
                v0.3.3
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Ana Gezinme */}
      <nav className="flex-1 space-y-1.5 p-3">{PRIMARY_NAV.map(renderItem)}</nav>

      {/* Canlı Motor ve Köprü Durum Özeti */}
      {sidebarOpen && (
        <div className="mx-3 mb-2">
          <button
            type="button"
            onClick={() => openSettingsTab(engineReady ? "bridge" : "system")}
            className="w-full rounded-xl border border-border/80 bg-secondary/45 p-2.5 text-left transition-colors hover:bg-accent/70"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    engineReady ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                  )}
                />
                {engineReady ? t("sidebar.engineReady") : t("sidebar.engineMissing")}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">
                yt-dlp + FFmpeg
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Plug
                size={11}
                className={bridgeEnabled ? "text-emerald-500" : "text-muted-foreground"}
              />
              <span className="truncate">
                {bridgeEnabled ? t("sidebar.bridgeOn") : t("sidebar.bridgeOff")}
              </span>
            </div>
          </button>
        </div>
      )}

      {/* Alt Araç Bölümü */}
      <div className="border-t border-border p-3 space-y-1.5">
        {UTILITY_NAV.map(renderItem)}
      </div>

      {/* Daralt / Genişlet */}
      <button
        onClick={toggleSidebar}
        className="flex h-10 items-center justify-center border-t border-border text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
        aria-label="Toggle sidebar"
      >
        {sidebarOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
    </aside>
  );
}
