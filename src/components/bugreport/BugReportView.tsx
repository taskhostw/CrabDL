import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-shell";
import {
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FolderOpen,
  Gauge,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  collectAnonymousDiagnostics,
  exportBugReport,
  openInExplorer,
  submitBugReport,
} from "@/services/tauriApi";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import { formatError } from "@/lib/errors";
import { reportError } from "@/lib/reportError";
import type {
  AnonymousDiagnostics,
  BugReportCategory,
  BugReportReceipt,
  BugReportSeverity,
} from "@/types";

const CATEGORIES: {
  id: BugReportCategory;
  icon: typeof Bug;
  tone: string;
}[] = [
  { id: "bug", icon: Bug, tone: "text-rose-500" },
  { id: "download", icon: Download, tone: "text-primary" },
  { id: "improvement", icon: Sparkles, tone: "text-amber-500" },
  { id: "performance", icon: Gauge, tone: "text-emerald-500" },
];

const SEVERITIES: BugReportSeverity[] = ["low", "medium", "high", "critical"];

/**
 * Hata bildirimi, iyileştirme önerisi ve şeffaf anonim sistem tanılaması ekranı.
 */
export function BugReportView() {
  const language = useSettingsStore((s) => s.settings.language);
  const t = useTranslation(language);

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
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<BugReportReceipt | null>(null);
  const [exportedPath, setExportedPath] = useState<string | null>(null);

  const loadDiag = async () => {
    setLoadingDiag(true);
    try {
      const data = await collectAnonymousDiagnostics();
      setDiagnostics(data);
    } catch (err) {
      reportError("bugreport.diagnostics", err, { silent: true });
    } finally {
      setLoadingDiag(false);
    }
  };

  useEffect(() => {
    loadDiag();
  }, []);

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
    setSubmitting(true);
    setError(null);
    setReceipt(null);
    try {
      const res = await submitBugReport(buildPayload());
      setReceipt(res);
    } catch (err) {
      setError(formatError(err, language));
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

  const handleCopyMarkdown = async () => {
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
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleOpenGithub = async (url: string) => {
    try {
      await open(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Sol Sütun: Rapor Formu */}
        <form onSubmit={handleSubmit} className="lg:col-span-7 panel p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="icon-tile border-rose-500/20 bg-rose-500/15 text-rose-500">
              <Bug size={17} />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">
                {t("bug.formTitle")}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("bug.formDesc")}
              </p>
            </div>
          </div>

          {/* Kategori */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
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
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-xs font-medium transition-all ${
                      active
                        ? "border-primary bg-primary/15 text-primary shadow-sm"
                        : "border-border bg-secondary/45 text-muted-foreground hover:text-foreground hover:border-foreground/20"
                    }`}
                  >
                    <CatIcon size={13} className={active ? "text-primary" : cat.tone} />
                    <span>{t(`bug.cat.${cat.id}`)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Önem Derecesi */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">
              {t("bug.severity")}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {SEVERITIES.map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverity(sev)}
                  className={
                    severity === sev
                      ? "pill-chip-active"
                      : "pill-chip"
                  }
                >
                  {t(`bug.sev.${sev}`)}
                </button>
              ))}
            </div>
          </div>

          {/* Konu */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("bug.subject")}
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("bug.subjectPlaceholder")}
              className="field-input"
            />
          </div>

          {/* Açıklama */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("bug.description")}
            </label>
            <textarea
              required
              minLength={10}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("bug.descriptionPlaceholder")}
              className="field-input resize-y"
            />
          </div>

          {/* Yeniden Oluşturma Adımları */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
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
          <div className="panel-inset p-3.5 flex items-start justify-between gap-4">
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
          </div>

          {/* Hata Mesajı */}
          {error && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive break-words">
              {error}
            </p>
          )}

          {/* Başarılı Gönderim Kartı */}
          {receipt && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2.5">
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
                  onClick={handleCopyMarkdown}
                  className="btn-secondary"
                >
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? t("settings.bridge.copied") : t("bug.copyMarkdown")}
                </button>
              </div>
            </div>
          )}

          {exportedPath && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/50 px-3 py-2 text-xs">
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
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={submitting || title.trim().length < 3 || description.trim().length < 10}
              className="btn-primary px-5 py-2"
            >
              {submitting ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Send size={14} />
              )}
              {submitting ? t("bug.sending") : t("bug.submit")}
            </button>

            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              className="btn-secondary py-2 px-3.5"
            >
              <Download size={13} />
              {t("bug.exportFile")}
            </button>

            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="btn-secondary py-2 px-3.5"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? t("settings.bridge.copied") : t("bug.copyMarkdown")}
            </button>
          </div>
        </form>

        {/* Sağ Sütun: Canlı Şeffaf Anonim Tanılama Önizlemesi */}
        <aside className="lg:col-span-5 panel p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-3">
              <span className="icon-tile border-emerald-500/20 bg-emerald-500/15 text-emerald-500">
                <Cpu size={17} />
              </span>
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  {t("bug.diagPanelTitle")}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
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
              <div className="divide-y divide-border/60 rounded-lg border border-border bg-secondary/35 text-xs">
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">{t("bug.diag.app")}</span>
                  <span className="num font-mono text-foreground">
                    v{diagnostics.app_version}
                  </span>
                </div>
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">{t("bug.diag.device")}</span>
                  <span className="num font-mono text-foreground">
                    {diagnostics.os} / {diagnostics.arch} ({diagnostics.cpu_cores})
                  </span>
                </div>
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">yt-dlp</span>
                  <span className="num font-mono text-foreground">
                    {diagnostics.ytdlp_version || "N/A"} ({diagnostics.ytdlp_source})
                  </span>
                </div>
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">FFmpeg</span>
                  <span className="truncate max-w-[190px] font-mono text-foreground">
                    {diagnostics.ffmpeg_version || "N/A"}
                  </span>
                </div>
                <div className="flex justify-between px-3 py-2">
                  <span className="text-muted-foreground">{t("bug.diag.logs")}</span>
                  <span className="num font-mono text-foreground">
                    {diagnostics.recent_logs.length}
                  </span>
                </div>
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
                <span>v0.3.2</span>
              </div>
              <p className="leading-relaxed">{t("bug.privacyNote")}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
