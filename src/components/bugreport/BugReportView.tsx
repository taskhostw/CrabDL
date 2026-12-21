import { useCallback, useEffect, useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-shell";
import {
  ArrowRight,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  Gauge,
  HardDrive,
  Inbox,
  Loader2,
  Lock,
  MessageSquareText,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  collectAnonymousDiagnostics,
  deleteSubmittedBugReport,
  exportBugReport,
  getSubmittedBugReports,
  openInExplorer,
  refreshBugReportStatuses,
  submitBugReport,
} from "@/services/tauriApi";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import { formatError } from "@/lib/errors";
import { reportError } from "@/lib/reportError";
import type {
  AnonymousDiagnostics,
  BugReportCategory,
  BugReportQuotaStatus,
  BugReportReceipt,
  BugReportSeverity,
  SubmittedBugReport,
} from "@/types";

export type BugReportTab = "new" | "submitted";
type SubmittedFilter = "all" | "open" | "triaging" | "resolved";

export interface BugReportViewProps {
  initialTab?: BugReportTab;
}

const CATEGORIES: {
  id: BugReportCategory;
  icon: typeof Bug;
  tone: string;
  activeClass: string;
  badgeClass: string;
}[] = [
  {
    id: "bug",
    icon: Bug,
    tone: "text-rose-500",
    activeClass:
      "border-rose-500/55 bg-rose-500/12 text-rose-600 dark:text-rose-400 shadow-sm ring-1 ring-rose-500/20",
    badgeClass: "border-rose-500/30 bg-rose-500/12 text-rose-600 dark:text-rose-400",
  },
  {
    id: "download",
    icon: Download,
    tone: "text-primary",
    activeClass:
      "border-primary/60 bg-primary/15 text-primary shadow-sm ring-1 ring-primary/20",
    badgeClass: "border-primary/30 bg-primary/12 text-primary",
  },
  {
    id: "improvement",
    icon: Sparkles,
    tone: "text-amber-500",
    activeClass:
      "border-amber-500/55 bg-amber-500/12 text-amber-600 dark:text-amber-400 shadow-sm ring-1 ring-amber-500/20",
    badgeClass: "border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400",
  },
  {
    id: "performance",
    icon: Gauge,
    tone: "text-emerald-500",
    activeClass:
      "border-emerald-500/55 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 shadow-sm ring-1 ring-emerald-500/20",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  },
];

const SEVERITIES: {
  id: BugReportSeverity;
  dotClass: string;
  activeClass: string;
  idleHoverClass: string;
  badgeClass: string;
  accentBorderClass: string;
  hintKey: string;
}[] = [
  {
    id: "low",
    dotClass: "bg-emerald-500",
    activeClass:
      "border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 shadow-sm ring-1 ring-emerald-500/20",
    idleHoverClass:
      "hover:border-emerald-500/40 hover:text-emerald-700 dark:hover:text-emerald-400",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
    accentBorderClass: "border-l-emerald-500",
    hintKey: "bug.sevHint.low",
  },
  {
    id: "medium",
    dotClass: "bg-amber-500",
    activeClass:
      "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-400 shadow-sm ring-1 ring-amber-500/20",
    idleHoverClass:
      "hover:border-amber-500/40 hover:text-amber-700 dark:hover:text-amber-400",
    badgeClass:
      "border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-400",
    accentBorderClass: "border-l-amber-500",
    hintKey: "bug.sevHint.medium",
  },
  {
    id: "high",
    dotClass: "bg-orange-500",
    activeClass:
      "border-orange-500/60 bg-orange-500/15 text-orange-700 dark:text-orange-400 shadow-sm ring-1 ring-orange-500/20",
    idleHoverClass:
      "hover:border-orange-500/40 hover:text-orange-700 dark:hover:text-orange-400",
    badgeClass:
      "border-orange-500/30 bg-orange-500/12 text-orange-700 dark:text-orange-400",
    accentBorderClass: "border-l-orange-500",
    hintKey: "bug.sevHint.high",
  },
  {
    id: "critical",
    dotClass: "bg-rose-500",
    activeClass:
      "border-rose-500/60 bg-rose-500/15 text-rose-700 dark:text-rose-400 shadow-sm ring-1 ring-rose-500/20",
    idleHoverClass:
      "hover:border-rose-500/40 hover:text-rose-700 dark:hover:text-rose-400",
    badgeClass:
      "border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-400",
    accentBorderClass: "border-l-rose-500",
    hintKey: "bug.sevHint.critical",
  },
];

const DEFAULT_QUOTA: BugReportQuotaStatus = {
  cooldown_remaining_sec: 0,
  cooldown_total_sec: 600,
  daily_used: 0,
  daily_limit: 5,
  daily_remaining: 5,
};

function formatCooldownDuration(totalSec: number, lang: "tr" | "en"): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins > 0) {
    if (secs > 0) {
      return lang === "tr" ? `${mins} dk ${secs} sn` : `${mins}m ${secs}s`;
    }
    return lang === "tr" ? `${mins} dk` : `${mins}m`;
  }
  return lang === "tr" ? `${totalSec} sn` : `${totalSec}s`;
}

function formatDateTime(ms: number, lang: "tr" | "en"): string {
  if (!ms) return "";
  try {
    return new Intl.DateTimeFormat(lang === "tr" ? "tr-TR" : "en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

function getSeverityVisual(sev: string) {
  return SEVERITIES.find((s) => s.id === sev) ?? SEVERITIES[1];
}

function getCategoryVisual(cat: string) {
  return CATEGORIES.find((c) => c.id === cat) ?? CATEGORIES[0];
}

function getStatusVisual(status: string) {
  switch (status) {
    case "triaging":
      return {
        key: "bug.status.triaging",
        badgeClass:
          "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-400",
        Icon: Search,
      };
    case "resolved":
      return {
        key: "bug.status.resolved",
        badgeClass:
          "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
        Icon: CheckCircle2,
      };
    case "wontfix":
      return {
        key: "bug.status.wontfix",
        badgeClass:
          "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-400",
        Icon: XCircle,
      };
    case "local_saved":
      return {
        key: "bug.status.local_saved",
        badgeClass: "border-border bg-secondary/70 text-muted-foreground",
        Icon: HardDrive,
      };
    default:
      return {
        key: "bug.status.new",
        badgeClass:
          "border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-400",
        Icon: Clock,
      };
  }
}

/**
 * Hata bildirimi, iyileştirme önerisi, şeffaf anonim sistem tanılaması ve gönderilen rapor takibi ekranı.
 */
export function BugReportView({ initialTab }: BugReportViewProps) {
  const language = useSettingsStore((s) => s.settings.language);
  const setView = useAppStore((s) => s.setView);
  const t = useTranslation(language);

  const [activeTab, setActiveTab] = useState<BugReportTab>(initialTab ?? "new");
  const [submittedFilter, setSubmittedFilter] = useState<SubmittedFilter>("all");

  const [category, setCategory] = useState<BugReportCategory>("bug");
  const [severity, setSeverity] = useState<BugReportSeverity>("medium");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [steps, setSteps] = useState("");
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);

  const [diagnostics, setDiagnostics] = useState<AnonymousDiagnostics | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BugReportReceipt | null>(null);
  const [exportedPath, setExportedPath] = useState<string | null>(null);

  const [submittedReports, setSubmittedReports] = useState<SubmittedBugReport[]>([]);
  const [quota, setQuota] = useState<BugReportQuotaStatus>(DEFAULT_QUOTA);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [refreshingStatuses, setRefreshingStatuses] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [markdownVisibleId, setMarkdownVisibleId] = useState<string | null>(null);

  const applyOverview = useCallback(
    (overview?: { reports?: SubmittedBugReport[]; quota?: BugReportQuotaStatus } | null) => {
      if (!overview) return;
      if (Array.isArray(overview.reports)) {
        setSubmittedReports(overview.reports);
      }
      if (overview.quota) {
        setQuota(overview.quota);
        setCooldownSec(overview.quota.cooldown_remaining_sec || 0);
      }
    },
    []
  );

  const loadDiag = useCallback(async () => {
    setLoadingDiag(true);
    try {
      const data = await collectAnonymousDiagnostics();
      setDiagnostics(data);
    } catch (err) {
      reportError("bugreport.diagnostics", err, { silent: true });
    } finally {
      setLoadingDiag(false);
    }
  }, []);

  const loadSubmitted = useCallback(async () => {
    try {
      const overview = await getSubmittedBugReports();
      applyOverview(overview);
    } catch (err) {
      reportError("bugreport.list", err, { silent: true });
    }
  }, [applyOverview]);

  const handleRefreshStatuses = useCallback(async () => {
    setRefreshingStatuses(true);
    setSyncError(null);
    try {
      const overview = await refreshBugReportStatuses();
      applyOverview(overview);
    } catch (err) {
      setSyncError(formatError(err, language));
    } finally {
      setRefreshingStatuses(false);
    }
  }, [applyOverview, language]);

  useEffect(() => {
    loadDiag();
    loadSubmitted();
  }, [loadDiag, loadSubmitted]);

  useEffect(() => {
    if (activeTab !== "submitted") return;
    if (submittedReports.some((r) => r.trackable)) {
      handleRefreshStatuses();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const buildPayload = () => ({
    category,
    severity,
    title: title.trim(),
    description: description.trim(),
    steps_to_reproduce: steps.trim(),
    include_diagnostics: includeDiagnostics,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || cooldownSec > 0 || quota.daily_remaining === 0) return;
    if (title.trim().length < 3 || description.trim().length < 10) {
      setError(t("bug.validationShort"));
      return;
    }
    setSubmitting(true);
    setError(null);
    setReceipt(null);
    try {
      const res = await submitBugReport(buildPayload());
      setReceipt(res);
      setTitle("");
      setDescription("");
      setSteps("");
      setExpandedReportId(res.report_id);
      await loadSubmitted();
    } catch (err) {
      setError(formatError(err, language));
      await loadSubmitted();
    } finally {
      setSubmitting(false);
    }
  };

  const handleExport = async () => {
    if (title.trim().length < 3 || description.trim().length < 10) {
      setError(t("bug.validationShort"));
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const saved = await exportBugReport(buildPayload());
      if (saved) {
        setExportedPath(saved);
      }
    } catch (err) {
      setError(formatError(err, language));
    } finally {
      setExporting(false);
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyCurrentMarkdown = async () => {
    const text =
      receipt?.markdown ||
      JSON.stringify(
        {
          ...buildPayload(),
          diagnostics: includeDiagnostics ? diagnostics : null,
        },
        null,
        2
      );
    await handleCopyText("current", text);
  };

  const handleOpenGithub = async (url: string) => {
    try {
      await open(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleDeleteLocal = async (reportId: string) => {
    try {
      const overview = await deleteSubmittedBugReport(reportId);
      applyOverview(overview);
      if (expandedReportId === reportId) setExpandedReportId(null);
    } catch (err) {
      setSyncError(formatError(err, language));
    }
  };

  const selectedSeverityVisual = getSeverityVisual(severity);

  const hasUpdatesCount = submittedReports.filter(
    (r) => r.status === "triaging" || r.status === "resolved"
  ).length;
  const quotaExhausted = quota.daily_remaining === 0 && quota.daily_limit > 0;

  const filteredSubmittedReports = useMemo(() => {
    if (submittedFilter === "all") return submittedReports;
    if (submittedFilter === "open") {
      return submittedReports.filter((r) => r.status === "new" || r.status === "triaging");
    }
    if (submittedFilter === "triaging") {
      return submittedReports.filter((r) => r.status === "triaging");
    }
    return submittedReports.filter(
      (r) => r.status === "resolved" || r.status === "wontfix"
    );
  }, [submittedFilter, submittedReports]);

  return (
    <div className="mx-auto w-full max-w-5xl pb-8 space-y-4">
      {/* Üst Sekme Çubuğu + SSS Kısayolu */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={t("header.bugreport")}
          className="panel p-1.5 grid grid-cols-2 gap-1.5 w-full sm:w-auto sm:min-w-[340px]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "new"}
            onClick={() => setActiveTab("new")}
            className={`flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
              activeTab === "new"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-secondary/65 hover:text-foreground"
            }`}
          >
            <Send size={13} />
            <span>{t("bug.tab.new")}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "submitted"}
            onClick={() => setActiveTab("submitted")}
            className={`flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
              activeTab === "submitted"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-secondary/65 hover:text-foreground"
            }`}
          >
            <Inbox size={13} />
            <span>{t("bug.tab.submitted")}</span>
            {submittedReports.length > 0 && (
              <span
                className={`num inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  activeTab === "submitted"
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : hasUpdatesCount > 0
                      ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                      : "bg-secondary text-foreground"
                }`}
              >
                {submittedReports.length}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setView("faq")}
          className="btn-secondary py-2 px-3.5 text-xs shrink-0"
        >
          <CircleHelp size={14} className="text-primary" />
          <span>{t("bug.browseFaq")}</span>
          <ArrowRight size={12} className="text-muted-foreground" />
        </button>
      </div>

      {activeTab === "new" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Sol Sütun: Rapor Formu */}
          <form onSubmit={handleSubmit} className="lg:col-span-7 panel p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-border/70 pb-4">
              <div className="flex items-start gap-3">
                <span className="icon-tile border-rose-500/25 bg-rose-500/15 text-rose-500">
                  <Bug size={17} />
                </span>
                <div>
                  <h2 className="text-[15px] font-semibold text-foreground">
                    {t("bug.formTitle")}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                    {t("bug.formDesc")}
                  </p>
                </div>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                <Lock size={11} />
                {t("bug.e2eeBadge")}
              </span>
            </div>

            {/* Kategori */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground">
                {t("bug.category")}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {CATEGORIES.map((cat) => {
                  const CatIcon = cat.icon;
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? cat.activeClass
                          : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground hover:border-foreground/20"
                      }`}
                    >
                      <CatIcon size={13} className={active ? "" : cat.tone} />
                      <span className="truncate">{t(`bug.cat.${cat.id}`)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Renkli Öncelik Seçici */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground">
                {t("bug.severity")}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {SEVERITIES.map((sev) => {
                  const active = severity === sev.id;
                  return (
                    <button
                      key={sev.id}
                      type="button"
                      onClick={() => setSeverity(sev.id)}
                      className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? sev.activeClass
                          : `border-border bg-secondary/35 text-muted-foreground ${sev.idleHoverClass}`
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${sev.dotClass} ${
                          active ? "ring-2 ring-current/25" : "opacity-80"
                        }`}
                      />
                      <span>{t(`bug.sev.${sev.id}`)}</span>
                    </button>
                  );
                })}
              </div>
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${selectedSeverityVisual.dotClass}`}
                />
                <span>{t(selectedSeverityVisual.hintKey)}</span>
              </p>
            </div>

            {/* Konu */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">
                  {t("bug.subject")}
                </label>
                <span className="num text-[11px] text-muted-foreground">
                  {title.trim().length}/120
                </span>
              </div>
              <input
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={t("bug.subjectPlaceholder")}
                className="field-input"
              />
            </div>

            {/* Açıklama */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">
                  {t("bug.description")}
                </label>
                <span className="num text-[11px] text-muted-foreground">
                  {description.trim().length < 10
                    ? t("bug.minChars", { cur: description.trim().length, min: 10 })
                    : `${description.trim().length}`}
                </span>
              </div>
              <textarea
                required
                minLength={10}
                rows={4}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={t("bug.descriptionPlaceholder")}
                className="field-input resize-y"
              />
            </div>

            {/* Yeniden Oluşturma Adımları */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                {t("bug.steps")}
              </label>
              <textarea
                rows={3}
                value={steps}
                onChange={(e) => setSteps(e.target.value)}
                placeholder={t("bug.stepsPlaceholder")}
                className="field-input resize-y"
              />
            </div>

            {/* Anonim Tanılama Onayı */}
            <label className="panel-inset p-3.5 flex items-start justify-between gap-4 cursor-pointer hover:border-primary/30 transition-colors">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <ShieldCheck size={14} className="text-emerald-500" />
                  {t("bug.includeDiag")}
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {t("bug.privacyNote")}
                </p>
              </div>
              <input
                type="checkbox"
                checked={includeDiagnostics}
                onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                className="mt-1 h-4 w-4 accent-primary cursor-pointer shrink-0"
              />
            </label>

            {/* Kota Dolu Uyarısı */}
            {quotaExhausted && !error && (
              <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-400">
                {t("bug.quotaReached", { limit: quota.daily_limit })}
              </p>
            )}

            {/* Hata Mesajı */}
            {error && (
              <p className="rounded-xl border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive break-words">
                {error}
              </p>
            )}

            {/* Başarılı Gönderim Kartı */}
            {receipt && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 size={16} className="mt-0.5 text-emerald-500 shrink-0" />
                  <div className="min-w-0 text-xs">
                    <p className="font-semibold text-foreground">
                      {receipt.delivery === "remote_api"
                        ? t("bug.sentRemote", { id: receipt.report_id })
                        : t("bug.savedLocal", { id: receipt.report_id })}
                    </p>
                    {receipt.saved_path && (
                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                        {receipt.saved_path}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedReportId(receipt.report_id);
                      setActiveTab("submitted");
                    }}
                    className="btn-primary px-3.5 py-1.5 text-xs"
                  >
                    <Eye size={12} />
                    {t("bug.inspectSubmitted")}
                  </button>
                  {receipt.saved_path && (
                    <button
                      type="button"
                      onClick={() => openInExplorer(receipt.saved_path!).catch(() => undefined)}
                      className="btn-secondary"
                    >
                      <FolderOpen size={12} />
                      {t("queue.action.openFolder")}
                    </button>
                  )}
                  {receipt.github_issue_url && (
                    <button
                      type="button"
                      onClick={() => handleOpenGithub(receipt.github_issue_url!)}
                      className="btn-secondary"
                    >
                      <ExternalLink size={12} />
                      {t("bug.openGithub")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyCurrentMarkdown}
                    className="btn-secondary"
                  >
                    {copiedId === "current" ? <Check size={12} /> : <Copy size={12} />}
                    {copiedId === "current"
                      ? t("settings.bridge.copied")
                      : t("bug.copyMarkdown")}
                  </button>
                </div>
              </div>
            )}

            {exportedPath && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/50 px-3 py-2 text-xs">
                <span className="truncate font-mono text-muted-foreground">
                  {exportedPath}
                </span>
                <button
                  type="button"
                  onClick={() => openInExplorer(exportedPath).catch(() => undefined)}
                  className="btn-secondary py-1 shrink-0"
                >
                  <FolderOpen size={12} />
                  {t("queue.action.openFolder")}
                </button>
              </div>
            )}

            {/* Eylem Düğmeleri */}
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/60">
              <button
                type="submit"
                disabled={submitting || cooldownSec > 0 || quotaExhausted}
                className="btn-primary px-5 py-2.5"
              >
                {submitting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : cooldownSec > 0 ? (
                  <Clock size={14} />
                ) : (
                  <Send size={14} />
                )}
                {submitting
                  ? t("bug.sending")
                  : cooldownSec > 0
                    ? t("bug.cooldownWait", {
                        time: formatCooldownDuration(cooldownSec, language),
                      })
                    : t("bug.submit")}
              </button>

              <button
                type="button"
                onClick={handleExport}
                disabled={exporting}
                className="btn-secondary py-2.5 px-3.5"
              >
                <Download size={13} />
                {t("bug.exportFile")}
              </button>

              <button
                type="button"
                onClick={handleCopyCurrentMarkdown}
                className="btn-secondary py-2.5 px-3.5"
              >
                {copiedId === "current" ? <Check size={13} /> : <Copy size={13} />}
                {copiedId === "current" ? t("settings.bridge.copied") : t("bug.copyMarkdown")}
              </button>
            </div>
          </form>

          {/* Sağ Sütun: Canlı Şeffaf Anonim Tanılama + Hızlı SSS Kartı */}
          <aside className="lg:col-span-5 space-y-4">
            <div className="panel p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-3">
                  <span className="icon-tile border-emerald-500/25 bg-emerald-500/15 text-emerald-500">
                    <Cpu size={17} />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      {t("bug.diagPanelTitle")}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                      {t("bug.diagPanelDesc")}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={loadDiag}
                  disabled={loadingDiag}
                  className="btn-secondary py-1.5 px-2.5 shrink-0"
                  title={t("settings.diagnostics.refresh")}
                >
                  <RefreshCw size={12} className={loadingDiag ? "animate-spin" : ""} />
                </button>
              </div>

              {diagnostics ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="panel-inset p-2.5 space-y-0.5">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        {t("bug.diag.app")}
                      </p>
                      <p className="num font-mono font-semibold text-foreground">
                        v{diagnostics.app_version}
                      </p>
                    </div>
                    <div className="panel-inset p-2.5 space-y-0.5">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        {t("bug.diag.device")}
                      </p>
                      <p className="num font-mono font-semibold text-foreground truncate">
                        {diagnostics.os}/{diagnostics.arch} ({diagnostics.cpu_cores})
                      </p>
                    </div>
                    <div className="panel-inset p-2.5 space-y-0.5">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        yt-dlp
                      </p>
                      <p className="num font-mono font-semibold text-foreground truncate">
                        {diagnostics.ytdlp_version || "N/A"}
                      </p>
                    </div>
                    <div className="panel-inset p-2.5 space-y-0.5">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        FFmpeg
                      </p>
                      <p className="font-mono font-semibold text-foreground truncate">
                        {diagnostics.ffmpeg_version || "N/A"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/35 px-3 py-2 text-xs">
                    <span className="text-muted-foreground">{t("bug.diag.logs")}</span>
                    <span className="num font-mono font-semibold text-foreground">
                      {diagnostics.recent_logs.length}
                    </span>
                  </div>

                  {diagnostics.recent_logs.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        {t("bug.diag.recentErrors")}
                      </p>
                      <div className="max-h-36 overflow-y-auto rounded-lg border border-border bg-background p-2.5 font-mono text-[11px] space-y-1.5 text-muted-foreground">
                        {diagnostics.recent_logs.slice(0, 8).map((log, i) => (
                          <div key={i} className="break-words">
                            <span className="text-destructive font-semibold">
                              [{log.module}]
                            </span>{" "}
                            {log.message}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowRawJson((v) => !v)}
                      className="flex w-full items-center justify-between rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <span>{t("bug.diag.rawJson")}</span>
                      {showRawJson ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    {showRawJson && (
                      <pre className="mt-2 max-h-56 overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] text-muted-foreground">
                        {JSON.stringify(diagnostics, null, 2)}
                      </pre>
                    )}
                  </div>
                </div>
              ) : loadingDiag ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground py-4">
                  <Loader2 size={14} className="animate-spin" />
                  <span>{t("bug.diag.loading")}</span>
                </div>
              ) : (
                <div className="rounded-xl border border-border bg-secondary/35 p-3.5 text-xs text-muted-foreground space-y-1.5">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <ShieldCheck size={14} className="text-emerald-500" />
                    <span>v0.3.6</span>
                  </div>
                  <p className="leading-relaxed">{t("bug.privacyNote")}</p>
                </div>
              )}
            </div>

            {/* Hızlı SSS Yönlendirme Kartı */}
            <div className="panel p-4 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="icon-tile h-8 w-8 rounded-lg border-primary/25 bg-primary/12 text-primary">
                  <CircleHelp size={15} />
                </span>
                <div className="space-y-0.5">
                  <h4 className="text-xs font-semibold text-foreground">
                    {t("bug.faqCardTitle")}
                  </h4>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {t("bug.faqCardDesc")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setView("faq")}
                className="btn-secondary py-1.5 px-2.5 text-xs shrink-0"
              >
                <span>{t("nav.faq")}</span>
                <ArrowRight size={11} />
              </button>
            </div>
          </aside>
        </div>
      ) : (
        /* Sekme 2: Gönderilen Raporlarım ve Canlı Durum Takibi */
        <section className="panel p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="icon-tile border-primary/25 bg-primary/15 text-primary">
                <Inbox size={17} />
              </span>
              <div>
                <h2 className="text-[15px] font-semibold text-foreground">
                  {t("bug.listTitle")}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t("bug.listDesc")}
                </p>
              </div>
            </div>

            {submittedReports.some((r) => r.trackable) && (
              <button
                type="button"
                onClick={handleRefreshStatuses}
                disabled={refreshingStatuses}
                className="btn-secondary py-1.5 px-3 text-xs shrink-0"
              >
                <RefreshCw size={12} className={refreshingStatuses ? "animate-spin" : ""} />
                <span>
                  {refreshingStatuses ? t("bug.refreshingStatus") : t("bug.refreshStatus")}
                </span>
              </button>
            )}
          </div>

          {submittedReports.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: t("bug.filter.all") },
                  { id: "open", label: t("bug.filter.open") },
                  { id: "triaging", label: t("bug.filter.triaging") },
                  { id: "resolved", label: t("bug.filter.resolved") },
                ] as { id: SubmittedFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSubmittedFilter(f.id)}
                  className={
                    submittedFilter === f.id ? "pill-chip-active" : "pill-chip"
                  }
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {syncError && (
            <p className="rounded-xl border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive break-words">
              {syncError}
            </p>
          )}

          {submittedReports.length === 0 ? (
            <div className="panel-inset py-12 px-4 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground">
                <Inbox size={20} />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">{t("bug.emptyTitle")}</p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  {t("bug.emptyDesc")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("new")}
                className="btn-primary px-4 py-2 text-xs"
              >
                <Send size={13} />
                {t("bug.createFirst")}
              </button>
            </div>
          ) : filteredSubmittedReports.length === 0 ? (
            <div className="panel-inset py-8 px-4 text-center space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                {t("bug.filter.empty")}
              </p>
              <button
                type="button"
                onClick={() => setSubmittedFilter("all")}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                {t("bug.filter.all")}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredSubmittedReports.map((item) => {
                const visual = getStatusVisual(item.status);
                const sevVisual = getSeverityVisual(item.severity);
                const catVisual = getCategoryVisual(item.category);
                const StatusIcon = visual.Icon;
                const expanded = expandedReportId === item.report_id;
                const showMd = markdownVisibleId === item.report_id;
                const isClosedWontfix = item.status === "wontfix";
                const stepLevel =
                  item.status === "resolved" || item.status === "wontfix"
                    ? 3
                    : item.status === "triaging"
                      ? 2
                      : 1;

                return (
                  <article
                    key={item.report_id}
                    className={`rounded-xl border border-border border-l-[3px] ${sevVisual.accentBorderClass} bg-secondary/20 overflow-hidden transition-colors`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedReportId(expanded ? null : item.report_id)
                      }
                      className="w-full p-4 text-left flex flex-wrap items-start justify-between gap-3 hover:bg-secondary/45 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${visual.badgeClass}`}
                          >
                            <StatusIcon size={11} />
                            {t(visual.key)}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${sevVisual.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${sevVisual.dotClass}`}
                            />
                            {t(`bug.sev.${item.severity}`)}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${catVisual.badgeClass}`}
                          >
                            {t(`bug.cat.${item.category}`)}
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {item.report_id}
                          </span>
                          {item.resolution_note && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                              <MessageSquareText size={10} />
                              {t("bug.hasReply")}
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-semibold text-foreground break-words">
                          {item.title}
                        </h3>

                        {!expanded && item.resolution_note && (
                          <p className="rounded-lg border border-primary/25 bg-primary/10 px-3 py-2 text-xs text-foreground line-clamp-2">
                            <span className="font-semibold text-primary">
                              {t("bug.devNote")}:{" "}
                            </span>
                            {item.resolution_note}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                          <span>
                            {t("bug.sentAt")}: {formatDateTime(item.created_at_ms, language)}
                          </span>
                          {item.updated_at_ms > item.created_at_ms && (
                            <span className="text-foreground/85 font-medium">
                              {t("bug.updatedAt")}:{" "}
                              {formatDateTime(item.updated_at_ms, language)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground shrink-0 pt-0.5">
                        <span>{expanded ? t("bug.collapse") : t("bug.expand")}</span>
                        {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </div>
                    </button>

                    {expanded && (
                      <div className="border-t border-border/70 bg-background/45 p-4 space-y-4">
                        {/* 3 Adımlı Durum Çizelgesi */}
                        {item.delivery === "remote_api" && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {[
                              { num: 1, label: t("bug.step.received") },
                              { num: 2, label: t("bug.step.review") },
                              {
                                num: 3,
                                label: isClosedWontfix
                                  ? t("bug.step.closed")
                                  : t("bug.step.done"),
                              },
                            ].map((st) => {
                              const reached = stepLevel >= st.num;
                              const tone = !reached
                                ? "border-border bg-secondary/35 text-muted-foreground"
                                : st.num === 3 && isClosedWontfix
                                  ? "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-400"
                                  : st.num === 3
                                    ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                    : st.num === 2
                                      ? "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-400"
                                      : "border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-400";
                              return (
                                <div
                                  key={st.num}
                                  className={`rounded-lg border px-3 py-2 text-xs font-semibold flex items-center gap-2 ${tone}`}
                                >
                                  <span className="num flex h-4 w-4 items-center justify-center rounded-full bg-background/70 text-[10px]">
                                    {st.num}
                                  </span>
                                  <span className="truncate">{st.label}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Geliştirici Cevabı */}
                        {item.resolution_note && (
                          <div className="rounded-xl border border-primary/35 bg-primary/10 p-3.5 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                              <MessageSquareText size={13} />
                              <span>{t("bug.devNote")}</span>
                            </div>
                            <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap break-words">
                              {item.resolution_note}
                            </p>
                          </div>
                        )}

                        {/* Gönderilen Açıklama ve Adımlar */}
                        <div className="space-y-3">
                          <div className="space-y-1">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                              {t("bug.description")}
                            </p>
                            <div className="panel-inset p-3 text-xs text-foreground whitespace-pre-wrap break-words leading-relaxed">
                              {item.description}
                            </div>
                          </div>

                          {item.steps_to_reproduce && (
                            <div className="space-y-1">
                              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                {t("bug.steps")}
                              </p>
                              <div className="panel-inset p-3 text-xs text-muted-foreground whitespace-pre-wrap break-words font-mono">
                                {item.steps_to_reproduce}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Tam Markdown İnceleme */}
                        {item.markdown && (
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setMarkdownVisibleId(showMd ? null : item.report_id)
                              }
                              className="flex w-full items-center justify-between rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                            >
                              <span className="flex items-center gap-1.5">
                                <FileText size={13} />
                                {t("bug.viewMarkdown")}
                              </span>
                              {showMd ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>
                            {showMd && (
                              <pre className="mt-2 max-h-60 overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] text-muted-foreground whitespace-pre-wrap break-words">
                                {item.markdown}
                              </pre>
                            )}
                          </div>
                        )}

                        {/* Alt Eylemler ve Son Senkron Bilgisi */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
                          <div className="flex flex-wrap items-center gap-2">
                            {item.markdown && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(item.report_id, item.markdown)}
                                className="btn-secondary py-1.5 px-2.5 text-xs"
                              >
                                {copiedId === item.report_id ? (
                                  <Check size={12} />
                                ) : (
                                  <Copy size={12} />
                                )}
                                {copiedId === item.report_id
                                  ? t("settings.bridge.copied")
                                  : t("bug.copyMarkdown")}
                              </button>
                            )}
                            {item.saved_path && (
                              <button
                                type="button"
                                onClick={() =>
                                  openInExplorer(item.saved_path!).catch(() => undefined)
                                }
                                className="btn-secondary py-1.5 px-2.5 text-xs"
                              >
                                <FolderOpen size={12} />
                                {t("queue.action.openFolder")}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteLocal(item.report_id)}
                              className="btn-secondary py-1.5 px-2.5 text-xs text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 size={12} />
                              {t("bug.removeLocal")}
                            </button>
                          </div>

                          {item.last_synced_at_ms && (
                            <span className="text-[11px] text-muted-foreground">
                              {t("bug.lastSync")}:{" "}
                              {formatDateTime(item.last_synced_at_ms, language)}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
