import { useEffect, useState } from "react";
import { useSettingsStore } from "@/store/settingsStore";
import { useAppStore, type SettingsTab } from "@/store/appStore";
import { useToastStore } from "@/store/toastStore";
import { open } from "@tauri-apps/plugin-shell";
import {
  checkEngineHealth,
  checkForUpdates,
  getAutostartEnabled,
  getDiagnostics,
  getExtensionInstallInfo,
  installMissingEngines,
  prepareAndOpenExtensionFolder,
  regenerateBridgeToken,
  saveSettings,
  selectOutputDirectory,
  updateYtDlp,
} from "@/services/tauriApi";
import {
  Moon,
  Sun,
  FolderOpen,
  Monitor,
  RefreshCw,
  DownloadCloud,
  Cpu,
  Loader2,
  Network,
  Plug,
  Copy,
  Check,
  KeyRound,
  Bug,
  Wrench,
  Power,
  Rocket,
  Minimize2,
  PanelBottomClose,
  MemoryStick,
  Gauge,
  AlertCircle,
  CheckCircle2,
  Info,
  EyeOff,
  FolderTree,
  ClipboardPaste,
  ShieldCheck,
  Tags,
  Image as ImageIcon,
  Captions,
  SlidersHorizontal,
  Download,
  FileText,
  Film,
  Music,
  Sparkles,
  Puzzle,
  ExternalLink,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { formatError } from "@/lib/errors";
import { reportError } from "@/lib/reportError";
import { cn } from "@/lib/utils";
import { NamingSettings } from "./NamingSettings";
import { CookieStatus } from "./CookieStatus";
import type { DiagnosticsInfo, ExtensionInstallInfo } from "@/types";

const CHROME_WEB_STORE_URL =
  "https://chromewebstore.google.com/detail/crabdl/gjhidljncfmnhgbpihjbdedhckpndaep";
const EXTENSION_RELEASES_URL = "https://github.com/taskhostw/CrabDL/releases/latest";

const BROWSER_EXT_URLS = [
  { id: "chrome", label: "Chrome", url: "chrome://extensions" },
  { id: "edge", label: "Edge", url: "edge://extensions" },
  { id: "brave", label: "Brave", url: "brave://extensions" },
  { id: "opera", label: "Opera", url: "opera://extensions" },
  { id: "firefox", label: "Firefox", url: "about:debugging#/runtime/this-firefox" },
] as const;

const VIDEO_QUALITY_OPTIONS = [
  { value: "best", labelKey: "format.bestVideo" },
  { value: "2160", label: "4K" },
  { value: "1080", label: "1080p" },
  { value: "720", label: "720p" },
  { value: "480", label: "480p" },
  { value: "360", label: "360p" },
] as const;

const VIDEO_FORMAT_OPTIONS = [
  { value: "mp4", label: "MP4" },
  { value: "mkv", label: "MKV" },
  { value: "webm", label: "WebM" },
] as const;

const AUDIO_QUALITY_OPTIONS = [
  { value: "0", label: "VBR" },
  { value: "320K", label: "320 kbps" },
  { value: "256K", label: "256 kbps" },
  { value: "192K", label: "192 kbps" },
  { value: "128K", label: "128 kbps" },
] as const;

const AUDIO_FORMAT_OPTIONS = [
  { value: "mp3", label: "MP3" },
  { value: "m4a", label: "M4A" },
  { value: "wav", label: "WAV" },
] as const;

export const SPEED_LIMIT_STEPS = [
  { value: "", bytes: 0, tr: "Sınırsız", en: "Unlimited" },
  { value: "500K", bytes: 500_000, tr: "500 KB/sn", en: "500 KB/s" },
  { value: "1M", bytes: 1_000_000, tr: "1 MB/sn", en: "1 MB/s" },
  { value: "2M", bytes: 2_000_000, tr: "2 MB/sn", en: "2 MB/s" },
  { value: "5M", bytes: 5_000_000, tr: "5 MB/sn", en: "5 MB/s" },
  { value: "10M", bytes: 10_000_000, tr: "10 MB/sn", en: "10 MB/s" },
  { value: "20M", bytes: 20_000_000, tr: "20 MB/sn", en: "20 MB/s" },
  { value: "50M", bytes: 50_000_000, tr: "50 MB/sn", en: "50 MB/s" },
  { value: "100M", bytes: 100_000_000, tr: "100 MB/sn", en: "100 MB/s" },
] as const;

/** Kayıtlı hız sınırı değerini (`""`, `"5M"`, `"500K"`) en yakın kaydırıcı adımına eşler. */
export function rateLimitToStepIndex(raw: string): { index: number; isCustom: boolean } {
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned) return { index: 0, isCustom: false };
  const exact = SPEED_LIMIT_STEPS.findIndex((s) => s.value === cleaned);
  if (exact >= 0) return { index: exact, isCustom: false };

  const m = cleaned.match(/^(\d+(?:\.\d+)?)\s*([KMG]?)$/);
  if (!m) return { index: 0, isCustom: true };
  const num = Number(m[1]);
  const unit = m[2];
  const mult = unit === "G" ? 1_000_000_000 : unit === "M" ? 1_000_000 : unit === "K" ? 1_000 : 1;
  const bytes = num * mult;
  let bestIdx = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < SPEED_LIMIT_STEPS.length; i++) {
    const diff = Math.abs(SPEED_LIMIT_STEPS[i].bytes - bytes);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return { index: bestIdx, isCustom: true };
}

const SETTINGS_TABS: {
  id: SettingsTab;
  labelKey: string;
  icon: LucideIcon;
}[] = [
  { id: "general", labelKey: "settings.tab.general", icon: SlidersHorizontal },
  { id: "downloads", labelKey: "settings.tab.downloads", icon: Download },
  { id: "naming", labelKey: "settings.tab.naming", icon: FileText },
  { id: "bridge", labelKey: "settings.tab.bridge", icon: Plug },
  { id: "system", labelKey: "settings.tab.system", icon: Cpu },
];

function ToggleRow({
  title,
  desc,
  checked,
  onToggle,
  icon: Icon,
  disabled = false,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onToggle: () => void;
  icon?: LucideIcon;
  disabled?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 py-2.5 transition-opacity ${
        disabled ? "opacity-50" : ""
      }`}
    >
      <div className="flex min-w-0 items-start gap-3">
        {Icon && (
          <div
            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              checked && !disabled
                ? "border-primary/30 bg-primary/12 text-primary"
                : "border-border bg-secondary/60 text-muted-foreground"
            }`}
          >
            <Icon size={14} />
          </div>
        )}
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground">{title}</p>
          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{desc}</p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-disabled={disabled}
        disabled={disabled}
        onClick={onToggle}
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed ${
          checked ? "bg-primary" : "bg-secondary border border-border"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}

export interface SettingsPanelProps {
  initialTab?: SettingsTab;
}

/**
 * Kategorili ve sekmeli Ayarlar paneli: Genel, İndirme, Adlandırma, Tarayıcı ve Ağ, Motor ve Sistem.
 */
export function SettingsPanel({ initialTab }: SettingsPanelProps) {
  const { settings, updateSetting, setSettings } = useSettingsStore();
  const storeTab = useAppStore((s) => s.settingsTab);
  const setStoreTab = useAppStore((s) => s.setSettingsTab);
  const setUpdateInfo = useAppStore((s) => s.setUpdateInfo);
  const setEngineHealth = useAppStore((s) => s.setEngineHealth);
  const isInstallingEngines = useAppStore((s) => s.isInstallingEngines);
  const setIsInstallingEngines = useAppStore((s) => s.setIsInstallingEngines);
  const setEngineInstallProgress = useAppStore((s) => s.setEngineInstallProgress);
  const setView = useAppStore((s) => s.setView);
  const t = useTranslation(settings.language);

  const [localTab, setLocalTab] = useState<SettingsTab | null>(initialTab ?? null);
  const activeTab: SettingsTab = localTab ?? storeTab;
  const selectTab = (tab: SettingsTab) => {
    setLocalTab(null);
    setStoreTab(tab);
  };

  const [manifestDraft, setManifestDraft] = useState(settings.update_manifest_url);
  const [proxyDraft, setProxyDraft] = useState(settings.proxy_url);
  const [subLangsDraft, setSubLangsDraft] = useState(settings.subtitle_langs);
  const [bridgePortDraft, setBridgePortDraft] = useState(String(settings.bridge_port));

  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedPair, setCopiedPair] = useState(false);
  const [copiedBrowserId, setCopiedBrowserId] = useState<string | null>(null);
  const [copiedExtPath, setCopiedExtPath] = useState(false);
  const [extInfo, setExtInfo] = useState<ExtensionInstallInfo | null>(null);
  const [openingExt, setOpeningExt] = useState(false);
  const [extFeedback, setExtFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updatingEngine, setUpdatingEngine] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<{
    tone: "info" | "success" | "error";
    text: string;
  } | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsInfo | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);

  useEffect(() => {
    setManifestDraft(settings.update_manifest_url);
    setProxyDraft(settings.proxy_url);
    setSubLangsDraft(settings.subtitle_langs);
    setBridgePortDraft(String(settings.bridge_port));
  }, [
    settings.update_manifest_url,
    settings.proxy_url,
    settings.subtitle_langs,
    settings.bridge_port,
  ]);

  const loadDiagnostics = async () => {
    setLoadingDiag(true);
    try {
      const info = await getDiagnostics();
      setDiagnostics(info);
    } catch (err) {
      reportError("settings.diagnostics", err, { silent: true });
    } finally {
      setLoadingDiag(false);
    }
  };

  useEffect(() => {
    loadDiagnostics();
    getExtensionInstallInfo()
      .then((info) => setExtInfo(info))
      .catch(() => undefined);
  }, []);

  const handleUpdate = async <K extends keyof typeof settings>(
    key: K,
    value: (typeof settings)[K]
  ) => {
    updateSetting(key, value);
    try {
      const saved = await saveSettings({ ...settings, [key]: value });
      setSettings(saved);
    } catch (err) {
      reportError("settings.save", err);
    }
  };

  /** Windows ile başlatmayı değiştirir, kayıt defteri gerçekten güncellendi mi doğrular. */
  const handleToggleStartup = async () => {
    const next = !settings.launch_at_startup;
    await handleUpdate("launch_at_startup", next);
    try {
      const actual = await getAutostartEnabled();
      if (actual !== next) {
        updateSetting("launch_at_startup", actual);
        useToastStore.getState().push({
          tone: "error",
          title: t("settings.system.startup"),
          detail: t("settings.system.autostartMismatch"),
        });
      }
    } catch (err) {
      reportError("settings.autostart", err);
    }
  };

  const handleSelectDir = async () => {
    try {
      const dir = await selectOutputDirectory();
      if (dir) {
        await handleUpdate("download_dir", dir);
      }
    } catch (err) {
      reportError("settings.pickDir", err);
    }
  };

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateFeedback(null);
    try {
      if (manifestDraft !== settings.update_manifest_url) {
        await handleUpdate("update_manifest_url", manifestDraft.trim());
      }
      const info = await checkForUpdates();
      setUpdateInfo(info);
      if (info.available && info.latest_version) {
        setUpdateFeedback({
          tone: "info",
          text: t("update.available", { version: info.latest_version }),
        });
      } else {
        setUpdateFeedback({
          tone: "success",
          text: t("settings.upToDate", { version: info.current_version }),
        });
      }
    } catch (err) {
      reportError("settings.checkUpdates", err, { silent: true });
      setUpdateFeedback({
        tone: "error",
        text: t("settings.checkUpdateError", {
          error: formatError(err, settings.language),
        }),
      });
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleUpdateEngine = async () => {
    setUpdatingEngine(true);
    setUpdateFeedback(null);
    try {
      const res = await updateYtDlp();
      const curr = res?.current_version?.trim() || "";
      const prev = res?.previous_version?.trim() || "";
      let text: string;

      if (res?.status === "installed") {
        text = curr
          ? t("settings.engineInstalled", { version: curr })
          : t("settings.engineInstalledNoVer");
      } else if (res?.status === "updated" || res?.updated) {
        text =
          prev && curr && prev !== curr
            ? t("settings.engineUpdatedFrom", { prev, version: curr })
            : curr
            ? t("settings.engineUpdated", { version: curr })
            : t("settings.engineUpdatedNoVer");
      } else {
        text = curr
          ? t("settings.engineUpToDate", { version: curr })
          : t("settings.engineUpToDateNoVer");
      }

      setUpdateFeedback({ tone: "success", text });
      await loadDiagnostics();
      checkEngineHealth()
        .then((h) => setEngineHealth(h))
        .catch(() => undefined);
    } catch (err) {
      reportError("settings.updateEngine", err, { silent: true });
      setUpdateFeedback({
        tone: "error",
        text: t("settings.engineUpdateError", {
          error: formatError(err, settings.language),
        }),
      });
    } finally {
      setUpdatingEngine(false);
    }
  };

  const handleRepairEngines = async () => {
    setIsInstallingEngines(true);
    setEngineInstallProgress(null);
    setUpdateFeedback(null);
    try {
      const health = await installMissingEngines(["yt-dlp", "ffmpeg"]);
      setEngineHealth(health);
      setUpdateFeedback({ tone: "success", text: t("settings.repairSuccess") });
      await loadDiagnostics();
    } catch (err) {
      reportError("settings.repairEngines", err, { silent: true });
      setUpdateFeedback({
        tone: "error",
        text: t("settings.repairError", {
          error: formatError(err, settings.language),
        }),
      });
    } finally {
      setIsInstallingEngines(false);
    }
  };

  const handleCopyToken = async () => {
    if (!settings.bridge_token) return;
    try {
      await navigator.clipboard.writeText(settings.bridge_token);
      setCopiedToken(true);
      window.setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyPairCode = async () => {
    if (!settings.bridge_token) return;
    const pairJson = JSON.stringify({
      port: settings.bridge_port,
      token: settings.bridge_token,
    });
    try {
      await navigator.clipboard.writeText(`crabdl-pair:${pairJson}`);
      setCopiedPair(true);
      window.setTimeout(() => setCopiedPair(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleRegenerateToken = async () => {
    try {
      const updated = await regenerateBridgeToken();
      setSettings(updated);
    } catch (err) {
      reportError("settings.token", err);
    }
  };

  const handleOpenExtensionFolder = async () => {
    setOpeningExt(true);
    setExtFeedback(null);
    try {
      const info = await prepareAndOpenExtensionFolder();
      setExtInfo(info);
      setExtFeedback({
        tone: "success",
        text: t("settings.ext.openedNotice"),
      });
    } catch (err) {
      reportError("settings.extension", err, { silent: true });
      setExtFeedback({
        tone: "error",
        text: formatError(err, settings.language),
      });
    } finally {
      setOpeningExt(false);
    }
  };

  const handleCopyBrowserUrl = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedBrowserId(id);
      window.setTimeout(() => setCopiedBrowserId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyExtPath = async () => {
    if (!extInfo?.folder_path) return;
    try {
      await navigator.clipboard.writeText(extInfo.folder_path);
      setCopiedExtPath(true);
      window.setTimeout(() => setCopiedExtPath(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleOpenChromeWebStore = async () => {
    try {
      await open(CHROME_WEB_STORE_URL);
    } catch {
      window.open(CHROME_WEB_STORE_URL, "_blank", "noopener,noreferrer");
    }
  };

  const handleOpenExtensionReleases = async () => {
    try {
      await open(EXTENSION_RELEASES_URL);
    } catch {
      window.open(EXTENSION_RELEASES_URL, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-8">
      {/* Kategori Sekme Çubuğu */}
      <nav
        role="tablist"
        aria-label={t("settings.tabsLabel")}
        className="panel grid grid-cols-2 gap-1.5 p-1.5 sm:grid-cols-3 lg:grid-cols-5"
      >
        {SETTINGS_TABS.map((tab) => {
          const TabIcon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`settings-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`settings-panel-${tab.id}`}
              onClick={() => selectTab(tab.id)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "bg-primary/15 text-primary ring-1 ring-primary/30 shadow-sm"
                  : "text-muted-foreground hover:bg-accent/70 hover:text-foreground"
              )}
            >
              <TabIcon
                size={14}
                className={isActive ? "text-primary shrink-0" : "text-muted-foreground shrink-0"}
              />
              <span className="truncate">{t(tab.labelKey)}</span>
            </button>
          );
        })}
      </nav>

      {/* Aktif Sekme İçeriği */}
      <div
        role="tabpanel"
        id={`settings-panel-${activeTab}`}
        aria-labelledby={`settings-tab-${activeTab}`}
        className="space-y-5"
      >
        {/* 1. GENEL */}
        {activeTab === "general" && (
          <>
            <section className="panel p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="icon-tile h-8 w-8 rounded-lg">
                  <Sun size={15} />
                </div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("settings.appearance")}
                </h3>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="inline-flex rounded-lg border border-border bg-secondary/70 p-0.5">
                  {[
                    { value: "dark" as const, icon: <Moon size={13} />, label: t("settings.theme.dark") },
                    { value: "light" as const, icon: <Sun size={13} />, label: t("settings.theme.light") },
                    { value: "system" as const, icon: <Monitor size={13} />, label: t("settings.theme.system") },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleUpdate("theme", opt.value)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                        settings.theme === opt.value
                          ? "bg-card text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {opt.icon}
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{t("settings.language")}</span>
                  <div className="inline-flex rounded-lg border border-border bg-secondary/70 p-0.5">
                    {(["tr", "en"] as const).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => handleUpdate("language", lang)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          settings.language === lang
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {t(`settings.language.${lang}`)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            <section className="panel p-5">
              <div className="flex items-center gap-2.5 mb-1.5">
                <div className="icon-tile h-8 w-8 rounded-lg">
                  <Power size={15} />
                </div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("settings.system")}
                </h3>
              </div>

              <div className="divide-y divide-border/60">
                <ToggleRow
                  title={t("settings.system.startup")}
                  desc={t("settings.system.startup.desc")}
                  icon={Rocket}
                  checked={settings.launch_at_startup}
                  onToggle={handleToggleStartup}
                />
                <ToggleRow
                  title={t("settings.system.minimized")}
                  desc={t("settings.system.minimized.desc")}
                  icon={EyeOff}
                  checked={settings.start_minimized}
                  disabled={!settings.launch_at_startup}
                  onToggle={() => handleUpdate("start_minimized", !settings.start_minimized)}
                />
                <ToggleRow
                  title={t("settings.system.minimizeTray")}
                  desc={t("settings.system.minimizeTray.desc")}
                  icon={Minimize2}
                  checked={settings.minimize_to_tray}
                  onToggle={() => handleUpdate("minimize_to_tray", !settings.minimize_to_tray)}
                />
                <ToggleRow
                  title={t("settings.system.tray")}
                  desc={t("settings.system.tray.desc")}
                  icon={PanelBottomClose}
                  checked={settings.close_to_tray}
                  onToggle={() => handleUpdate("close_to_tray", !settings.close_to_tray)}
                />
                <ToggleRow
                  title={t("settings.system.ram")}
                  desc={t("settings.system.ram.desc")}
                  icon={MemoryStick}
                  checked={settings.ram_saver && (settings.close_to_tray || settings.minimize_to_tray)}
                  disabled={!settings.close_to_tray && !settings.minimize_to_tray}
                  onToggle={() => handleUpdate("ram_saver", !settings.ram_saver)}
                />
              </div>
            </section>
          </>
        )}

        {/* 2. İNDİRME */}
        {activeTab === "downloads" && (
          <>
            {/* Varsayılan Kalite ve Biçim (Video + Tüm Platformlar Ses) */}
            <section className="panel p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="icon-tile h-8 w-8 rounded-lg">
                  <Sparkles size={15} />
                </div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("settings.defaults")}
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="panel-inset p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Film size={14} className="text-primary" />
                    <span>{t("settings.defaults.video")}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {VIDEO_QUALITY_OPTIONS.map((q) => (
                      <button
                        key={q.value}
                        type="button"
                        onClick={() => handleUpdate("default_resolution", q.value)}
                        className={cn(
                          "pill-chip num py-1 px-2.5",
                          settings.default_resolution === q.value && "pill-chip-active"
                        )}
                      >
                        {"labelKey" in q ? t(q.labelKey) : q.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
                    <span className="text-[11px] text-muted-foreground mr-1">
                      {t("format.ext")}:
                    </span>
                    {VIDEO_FORMAT_OPTIONS.map((f) => (
                      <button
                        key={f.value}
                        type="button"
                        onClick={() => handleUpdate("default_video_format", f.value)}
                        className={cn(
                          "pill-chip py-1 px-2.5",
                          settings.default_video_format === f.value && "pill-chip-active"
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="panel-inset p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <Music size={14} className="text-primary" />
                    <span>{t("settings.defaults.audio")}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {AUDIO_QUALITY_OPTIONS.map((q) => (
                      <button
                        key={q.value}
                        type="button"
                        onClick={() => handleUpdate("default_audio_quality", q.value)}
                        className={cn(
                          "pill-chip num py-1 px-2.5",
                          settings.default_audio_quality === q.value && "pill-chip-active"
                        )}
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
                    <span className="text-[11px] text-muted-foreground mr-1">
                      {t("format.ext")}:
                    </span>
                    {AUDIO_FORMAT_OPTIONS.map((f) => (
                      <button
                        key={f.value}
                        type="button"
                        onClick={() => handleUpdate("default_audio_format", f.value)}
                        className={cn(
                          "pill-chip py-1 px-2.5",
                          settings.default_audio_format === f.value && "pill-chip-active"
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Klasör, Kuyruk ve Pano */}
            <section className="panel p-5">
              <div className="flex items-center gap-2.5 mb-2">
                <div className="icon-tile h-8 w-8 rounded-lg">
                  <FolderOpen size={15} />
                </div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("settings.download")}
                </h3>
              </div>

              <div className="divide-y divide-border/60">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-foreground">{t("settings.dir")}</p>
                    <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                      {settings.download_dir || t("settings.dir.notSet")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSelectDir}
                    className="btn-secondary shrink-0 self-start sm:self-center"
                  >
                    <FolderOpen size={13} />
                    {t("settings.dir.change")}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5">
                  <div>
                    <p className="text-[13px] font-medium text-foreground">
                      {t("settings.concurrent")}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t("settings.concurrent.desc")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={settings.concurrent_downloads}
                      onChange={(e) =>
                        handleUpdate("concurrent_downloads", Number(e.target.value))
                      }
                      className="w-28 accent-primary cursor-pointer"
                    />
                    <span className="num w-6 text-right font-mono text-sm font-semibold text-foreground">
                      {settings.concurrent_downloads}
                    </span>
                  </div>
                </div>

                <ToggleRow
                  title={t("settings.subfolder")}
                  icon={FolderTree}
                  desc={t("settings.subfolder.desc")}
                  checked={settings.playlist_subfolder}
                  onToggle={() => handleUpdate("playlist_subfolder", !settings.playlist_subfolder)}
                />

                <ToggleRow
                  title={t("settings.clipboard")}
                  icon={ClipboardPaste}
                  desc={t("settings.clipboard.desc")}
                  checked={settings.clipboard_monitor}
                  onToggle={() => handleUpdate("clipboard_monitor", !settings.clipboard_monitor)}
                />
              </div>
            </section>

            {/* İçerik İşleme */}
            <section className="panel p-5">
              <div className="flex items-center gap-2.5 mb-2">
                <div className="icon-tile h-8 w-8 rounded-lg">
                  <ShieldCheck size={15} />
                </div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("settings.processing")}
                </h3>
              </div>

              <div className="divide-y divide-border/60">
                <ToggleRow
                  title={t("settings.sponsorblock")}
                  icon={ShieldCheck}
                  desc={t("settings.sponsorblock.desc")}
                  checked={settings.sponsorblock_default}
                  onToggle={() =>
                    handleUpdate("sponsorblock_default", !settings.sponsorblock_default)
                  }
                />

                <ToggleRow
                  title={t("settings.embedMetadata")}
                  icon={Tags}
                  desc={t("settings.embedMetadata.desc")}
                  checked={settings.embed_metadata}
                  onToggle={() => handleUpdate("embed_metadata", !settings.embed_metadata)}
                />

                <ToggleRow
                  title={t("settings.embedThumbnail")}
                  icon={ImageIcon}
                  desc={t("settings.embedThumbnail.desc")}
                  checked={settings.embed_thumbnail}
                  onToggle={() => handleUpdate("embed_thumbnail", !settings.embed_thumbnail)}
                />

                <div className="py-1">
                  <ToggleRow
                    title={t("settings.subtitles")}
                    icon={Captions}
                    desc={t("settings.subtitles.desc")}
                    checked={settings.download_subtitles}
                    onToggle={() =>
                      handleUpdate("download_subtitles", !settings.download_subtitles)
                    }
                  />
                  {settings.download_subtitles && (
                    <div className="mb-2 mt-1 space-y-1 pl-3 border-l-2 border-primary/40">
                      <label className="text-xs text-muted-foreground">
                        {t("settings.subtitleLangs")}
                      </label>
                      <input
                        type="text"
                        value={subLangsDraft}
                        onChange={(e) => setSubLangsDraft(e.target.value)}
                        onBlur={() => {
                          if (subLangsDraft.trim() !== settings.subtitle_langs) {
                            handleUpdate("subtitle_langs", subLangsDraft.trim());
                          }
                        }}
                        placeholder="tr,en"
                        className="field-input max-w-xs py-1.5 font-mono text-xs"
                      />
                    </div>
                  )}
                </div>
              </div>
            </section>
          </>
        )}

        {/* 3. ADLANDIRMA */}
        {activeTab === "naming" && <NamingSettings />}

        {/* 4. TARAYICI VE AĞ */}
        {activeTab === "bridge" && (
          <>
            {/* Tarayıcı Eklentisini Kur */}
            <section className="panel p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <div className="icon-tile h-8 w-8 rounded-lg">
                      <Puzzle size={15} />
                    </div>
                    <h3 className="text-sm font-semibold text-foreground">
                      {t("settings.ext.title")}
                    </h3>
                    {extInfo?.version && (
                      <span className="num rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                        v{extInfo.version}
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t("settings.ext.desc")}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleOpenChromeWebStore}
                    className="btn-primary px-3.5 py-2 text-xs"
                  >
                    <ExternalLink size={13} />
                    {t("settings.ext.chromeStore")}
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenExtensionFolder}
                    disabled={openingExt}
                    className="btn-secondary py-2 px-3 text-xs"
                  >
                    {openingExt ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <FolderOpen size={13} />
                    )}
                    {t("settings.ext.openFolder")}
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenExtensionReleases}
                    className="btn-secondary py-2 px-3 text-xs"
                  >
                    <DownloadCloud size={12} />
                    {t("settings.ext.downloadWeb")}
                  </button>
                </div>
              </div>

              {/* Tarayıcı Eklenti Sayfası Hızlı Kopyalama */}
              <div className="panel-inset p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    {t("settings.ext.copyBrowserUrl")}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {BROWSER_EXT_URLS.map((b) => {
                      const isCopied = copiedBrowserId === b.id;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => handleCopyBrowserUrl(b.id, b.url)}
                          title={b.url}
                          className={cn(
                            "pill-chip inline-flex items-center gap-1.5 py-1 px-2.5 text-[11px]",
                            isCopied && "pill-chip-active"
                          )}
                        >
                          {isCopied ? <Check size={11} /> : <Copy size={11} />}
                          {isCopied ? t("settings.bridge.copied") : b.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
                  {[1, 2, 3].map((step) => (
                    <li
                      key={step}
                      className="flex items-start gap-2 rounded-lg border border-border/70 bg-background/60 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground"
                    >
                      <span className="num flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 font-mono text-[10px] font-bold text-primary">
                        {step}
                      </span>
                      <span>{t(`settings.ext.step${step}`)}</span>
                    </li>
                  ))}
                </ol>

                {extInfo?.folder_path && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {extInfo.folder_path}
                      </p>
                      <p className="text-[10px] text-muted-foreground/80 mt-0.5">
                        {t("settings.ext.autoSyncNote")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyExtPath}
                      className="btn-secondary py-1 text-[11px] shrink-0"
                    >
                      {copiedExtPath ? <Check size={11} /> : <Copy size={11} />}
                      {copiedExtPath ? t("settings.bridge.copied") : t("settings.ext.copyPath")}
                    </button>
                  </div>
                )}
              </div>

              {extFeedback && (
                <div
                  role={extFeedback.tone === "error" ? "alert" : "status"}
                  className={cn(
                    "flex items-start gap-2 rounded-xl border px-3.5 py-2 text-xs",
                    extFeedback.tone === "error"
                      ? "border-destructive/35 bg-destructive/10 text-destructive"
                      : "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  )}
                >
                  {extFeedback.tone === "error" ? (
                    <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  ) : (
                    <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                  )}
                  <span>{extFeedback.text}</span>
                </div>
              )}
            </section>

            <section className="panel p-5 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="icon-tile h-8 w-8 rounded-lg">
                  <Plug size={15} />
                </div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("settings.bridge")}
                </h3>
              </div>

              <ToggleRow
                title={t("settings.bridge.enable")}
                icon={Plug}
                desc={t("settings.bridge.desc")}
                checked={settings.bridge_enabled}
                onToggle={() => handleUpdate("bridge_enabled", !settings.bridge_enabled)}
              />

              {settings.bridge_enabled && (
                <div className="space-y-3 border-t border-border pt-3">
                  <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                    <div className="w-full sm:w-28 space-y-1">
                      <label className="text-xs text-muted-foreground">
                        {t("settings.bridge.port")}
                      </label>
                      <input
                        type="number"
                        min={1024}
                        max={65535}
                        value={bridgePortDraft}
                        onChange={(e) => setBridgePortDraft(e.target.value)}
                        onBlur={() => {
                          const p = Number(bridgePortDraft);
                          if (Number.isInteger(p) && p >= 1024 && p <= 65535) {
                            handleUpdate("bridge_port", p);
                          } else {
                            setBridgePortDraft(String(settings.bridge_port));
                          }
                        }}
                        className="field-input num py-1.5 font-mono text-xs"
                      />
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <label className="text-xs text-muted-foreground">
                        {t("settings.bridge.address")}
                      </label>
                      <div className="panel-inset px-3 py-1.5 font-mono text-xs text-foreground truncate">
                        http://127.0.0.1:{settings.bridge_port}/analyze
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">
                      {t("settings.bridge.token")}
                    </label>
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={settings.bridge_token}
                        className="field-input min-w-0 flex-1 py-1.5 font-mono text-xs text-muted-foreground"
                      />
                      <button type="button" onClick={handleCopyToken} className="btn-secondary shrink-0">
                        {copiedToken ? <Check size={12} /> : <Copy size={12} />}
                        {copiedToken ? t("settings.bridge.copied") : t("settings.bridge.copy")}
                      </button>
                      <button type="button" onClick={handleRegenerateToken} className="btn-secondary shrink-0">
                        <KeyRound size={12} />
                        {t("settings.bridge.regenerate")}
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyPairCode}
                    className="btn-primary px-3.5 py-2 text-xs"
                  >
                    {copiedPair ? <Check size={13} /> : <Plug size={13} />}
                    {copiedPair ? t("settings.bridge.copied") : t("settings.bridge.copyPair")}
                  </button>
                </div>
              )}
            </section>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 items-start">
              <section className="panel p-5 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="icon-tile h-8 w-8 rounded-lg">
                    <KeyRound size={15} />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">
                    {t("settings.cookies")}
                  </h3>
                </div>

                <ToggleRow
                  title={t("settings.cookies.use")}
                  icon={KeyRound}
                  desc={t("settings.cookies.desc")}
                  checked={settings.use_browser_cookies}
                  onToggle={() =>
                    handleUpdate("use_browser_cookies", !settings.use_browser_cookies)
                  }
                />
                <CookieStatus language={settings.language} />
              </section>

              <section className="panel p-5 space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="icon-tile h-8 w-8 rounded-lg">
                    <Network size={15} />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">
                    {t("settings.network")}
                  </h3>
                </div>

                <div className="space-y-4">
                  {(() => {
                    const { index: speedIdx, isCustom } = rateLimitToStepIndex(
                      settings.download_rate_limit
                    );
                    const activeStep = SPEED_LIMIT_STEPS[speedIdx];
                    const badgeLabel = isCustom
                      ? t("settings.rateLimit.custom", {
                          value: settings.download_rate_limit,
                        })
                      : settings.language === "tr"
                      ? activeStep.tr
                      : activeStep.en;
                    return (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <label
                              htmlFor="rate-limit-slider"
                              className="text-xs font-medium text-foreground"
                            >
                              {t("settings.rateLimit")}
                            </label>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {t("settings.rateLimit.desc")}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "num inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold shrink-0",
                              speedIdx === 0 && !isCustom
                                ? "border-border bg-secondary/70 text-muted-foreground"
                                : "border-primary/35 bg-primary/12 text-primary"
                            )}
                          >
                            <Gauge size={12} />
                            {badgeLabel}
                          </span>
                        </div>

                        <input
                          id="rate-limit-slider"
                          type="range"
                          min={0}
                          max={SPEED_LIMIT_STEPS.length - 1}
                          step={1}
                          value={speedIdx}
                          onChange={(e) => {
                            const nextIdx = Number(e.target.value);
                            const nextStep = SPEED_LIMIT_STEPS[nextIdx];
                            if (nextStep) {
                              handleUpdate("download_rate_limit", nextStep.value);
                            }
                          }}
                          className="w-full accent-primary cursor-pointer"
                        />

                        <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground select-none">
                          <span>{t("settings.rateLimit.unlimited")}</span>
                          <span>2 MB</span>
                          <span>10 MB</span>
                          <span>50 MB</span>
                          <span>100 MB</span>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="space-y-1 border-t border-border/60 pt-3">
                    <label className="text-xs font-medium text-muted-foreground">
                      {t("settings.proxy")}
                    </label>
                    <input
                      type="text"
                      value={proxyDraft}
                      onChange={(e) => setProxyDraft(e.target.value)}
                      onBlur={() => {
                        if (proxyDraft.trim() !== settings.proxy_url) {
                          handleUpdate("proxy_url", proxyDraft.trim());
                        }
                      }}
                      placeholder={t("settings.proxy.placeholder")}
                      className="field-input font-mono text-xs"
                    />
                  </div>
                </div>
              </section>
            </div>
          </>
        )}

        {/* 5. MOTOR VE SİSTEM */}
        {activeTab === "system" && (
          <>
            <section className="panel p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="icon-tile h-8 w-8 rounded-lg">
                  <DownloadCloud size={15} />
                </div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("settings.updates")}
                </h3>
              </div>

              <ToggleRow
                title={t("settings.autoUpdateYtdlp")}
                icon={DownloadCloud}
                desc={t("settings.autoUpdateYtdlp.desc")}
                checked={settings.auto_update_ytdlp}
                onToggle={() => handleUpdate("auto_update_ytdlp", !settings.auto_update_ytdlp)}
              />

              <div className="space-y-1">
                <label className="text-xs text-muted-foreground">
                  {t("settings.manifestUrl")}
                </label>
                <input
                  type="url"
                  value={manifestDraft}
                  onChange={(e) => setManifestDraft(e.target.value)}
                  onBlur={() => {
                    if (manifestDraft.trim() !== settings.update_manifest_url) {
                      handleUpdate("update_manifest_url", manifestDraft.trim());
                    }
                  }}
                  placeholder={t("settings.manifestUrl.placeholder")}
                  className="field-input text-xs font-mono"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleUpdateEngine}
                  disabled={updatingEngine}
                  className="btn-primary px-3.5 py-2 text-xs"
                >
                  {updatingEngine ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <RefreshCw size={13} />
                  )}
                  {updatingEngine ? t("settings.updating") : t("settings.updateEngine")}
                </button>

                <button
                  type="button"
                  onClick={handleRepairEngines}
                  disabled={isInstallingEngines}
                  className="btn-secondary py-2 px-3.5"
                >
                  {isInstallingEngines ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Wrench size={13} />
                  )}
                  {isInstallingEngines
                    ? t("settings.repairingEngines")
                    : t("settings.repairEngines")}
                </button>

                <button
                  type="button"
                  onClick={handleCheckUpdates}
                  disabled={checkingUpdate}
                  className="btn-secondary py-2 px-3.5"
                >
                  {checkingUpdate ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <DownloadCloud size={13} />
                  )}
                  {checkingUpdate ? t("settings.updating") : t("settings.checkUpdates")}
                </button>
              </div>

              {updateFeedback && (
                <div
                  role={updateFeedback.tone === "error" ? "alert" : "status"}
                  className={cn(
                    "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs break-words",
                    updateFeedback.tone === "error"
                      ? "border-destructive/35 bg-destructive/10 text-destructive"
                      : updateFeedback.tone === "success"
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                      : "border-primary/35 bg-primary/10 text-foreground"
                  )}
                >
                  {updateFeedback.tone === "error" ? (
                    <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  ) : updateFeedback.tone === "success" ? (
                    <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                  ) : (
                    <Info size={14} className="mt-0.5 shrink-0 text-primary" />
                  )}
                  <span>{updateFeedback.text}</span>
                </div>
              )}

              {/* Hata Raporu İletimi */}
              <div className="border-t border-border pt-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bug size={14} className="text-primary" />
                    <span className="text-xs font-semibold text-foreground">
                      {t("settings.bugReportConfig")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setView("bugreport")}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    {t("nav.bugreport")}
                  </button>
                </div>

                <ToggleRow
                  icon={ShieldCheck}
                  title={t("settings.bugRemoteEnabled")}
                  desc={t("settings.bugRemoteEnabledDesc")}
                  checked={settings.bug_report_remote_enabled}
                  onToggle={() =>
                    handleUpdate(
                      "bug_report_remote_enabled",
                      !settings.bug_report_remote_enabled
                    )
                  }
                />
              </div>
            </section>

            {/* Sistem Tanılaması */}
            <section className="panel p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <div className="icon-tile h-8 w-8 rounded-lg">
                      <Cpu size={15} />
                    </div>
                    <h3 className="text-sm font-semibold text-foreground">
                      {t("settings.diagnostics")}
                    </h3>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t("settings.diagnostics.privacyNotice")}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadDiagnostics}
                  disabled={loadingDiag}
                  className="btn-secondary py-1 text-xs shrink-0"
                >
                  <RefreshCw size={12} className={loadingDiag ? "animate-spin" : ""} />
                  {t("settings.diagnostics.refresh")}
                </button>
              </div>

              {diagnostics ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                  <div className="panel-inset p-2.5">
                    <span className="text-muted-foreground">App: </span>
                    <span className="text-foreground">
                      v{diagnostics.app_version} (şema v{diagnostics.settings_schema_version})
                    </span>
                  </div>
                  <div className="panel-inset p-2.5">
                    <span className="text-muted-foreground">Platform: </span>
                    <span className="text-foreground">
                      {diagnostics.os}/{diagnostics.arch}
                    </span>
                  </div>
                  <div className="panel-inset p-2.5">
                    <span className="text-muted-foreground">{t("nav.history")}: </span>
                    <span className="num text-foreground">{diagnostics.history_count}</span>
                  </div>
                  <div className="panel-inset p-2.5">
                    <span className="text-muted-foreground">Bridge: </span>
                    <span className="text-foreground">
                      {diagnostics.bridge_enabled
                        ? `127.0.0.1:${diagnostics.bridge_port}`
                        : t("settings.off")}
                    </span>
                  </div>
                  <div className="panel-inset p-2.5 sm:col-span-2">
                    <span className="text-muted-foreground">yt-dlp: </span>
                    <span className="text-foreground">
                      {diagnostics.ytdlp_version || "N/A"} (
                      {t(`settings.source.${diagnostics.ytdlp.source}`)})
                    </span>
                    <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                      {diagnostics.ytdlp.path}
                    </p>
                  </div>
                  <div className="panel-inset p-2.5 sm:col-span-2">
                    <span className="text-muted-foreground">FFmpeg: </span>
                    <span className="text-foreground">
                      {diagnostics.ffmpeg_version?.split(" ").slice(0, 3).join(" ") || "N/A"} (
                      {t(`settings.source.${diagnostics.ffmpeg.source}`)})
                    </span>
                    <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                      {diagnostics.ffmpeg.path}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">...</p>
              )}
            </section>

            {/* Hakkında */}
            <section className="panel p-5 flex items-center gap-3.5">
              <img
                src="/crabdl-mascot.png"
                alt="CrabDL"
                className="h-11 w-11 shrink-0 object-contain select-none"
              />
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("settings.about")}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  CrabDL v0.3.6
                </p>
                <p className="text-xs text-muted-foreground/75 mt-0.5">
                  Tauri v2, React, Rust Core, yt-dlp, FFmpeg
                </p>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
