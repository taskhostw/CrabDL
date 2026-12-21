import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Code2,
  Eye,
  FileText,
  Film,
  Folder,
  FolderOpen,
  ListMusic,
  Music,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { previewFilename, saveSettings } from "@/services/tauriApi";
import { useTranslation } from "@/lib/i18n";
import { reportError } from "@/lib/reportError";
import { cn } from "@/lib/utils";
import {
  NAMING_FOLDER_MODES,
  NAMING_PRESETS,
  NAMING_SEPARATORS,
  NAMING_TOKENS,
  PRIMARY_NAMING_TOKENS,
  SECONDARY_NAMING_TOKENS,
  buildTemplateFromVisual,
  estimateLocalNamingPreview,
  insertToken,
  localDateString,
  parseTemplateToVisual,
  type NamingFolderMode,
  type NamingSeparator,
  type NamingToken,
} from "@/lib/naming";
import type { NamingIssue, NamingPreview, NamingPreviewRequest } from "@/types";

type Scope = "single" | "playlist";
type SampleKind = "audio" | "video";

const SAMPLE_AUDIO_TITLE = "Sezen Aksu - Gülpembe (Official Audio)";
const SAMPLE_VIDEO_TITLE = "Barış Manço - Dönence (Official Video)";

const TOKEN_ACCENTS: Record<NamingToken, string> = {
  title: "border-primary/40 bg-primary/12 text-primary",
  track: "border-primary/40 bg-primary/12 text-primary",
  artist: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-400",
  channel: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-400",
  index: "border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-400",
  total: "border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-400",
  playlist: "border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-400",
  quality: "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-400",
  type: "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-400",
  source: "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-400",
  date: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  year: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  month: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  day: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  duration: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  id: "border-border bg-secondary/80 text-muted-foreground",
};

const SEPARATOR_KEY: Record<NamingSeparator, string> = {
  " - ": "naming.sep.dash",
  ". ": "naming.sep.dot",
  _: "naming.sep.underscore",
  " ": "naming.sep.space",
};

function sampleRequest(
  template: string,
  scope: Scope,
  useFolder: boolean,
  sampleKind: SampleKind,
  downloadDir: string
): NamingPreviewRequest {
  const isPlaylist = scope === "playlist";
  const isAudio = sampleKind === "audio";
  const baseDir = downloadDir?.trim() || "Downloads";
  return {
    template,
    title: isAudio ? SAMPLE_AUDIO_TITLE : SAMPLE_VIDEO_TITLE,
    format_type: isAudio ? "audio" : "video",
    quality: isAudio ? "320K" : "1080",
    ext: isAudio ? "mp3" : "mp4",
    output_dir: baseDir,
    naming: {
      index: isPlaylist ? 7 : 0,
      total: isPlaylist ? 24 : 0,
      playlist_title: isPlaylist ? "Favori Listem 2026" : "",
      channel: isAudio ? "Sezen Aksu Official" : "Barış Manço Official",
      media_id: "dQw4w9WgXcQ",
      source: isAudio ? "spotify" : "youtube",
      duration: isAudio ? 245 : 318,
      date: localDateString(),
      use_playlist_folder: isPlaylist && useFolder,
    },
  };
}

function tokenSampleValue(token: NamingToken, scope: Scope, sampleKind: SampleKind): string {
  const isAudio = sampleKind === "audio";
  const dateStr = localDateString();
  const [y, m, d] = dateStr.split("-");
  switch (token) {
    case "title":
      return isAudio ? "Sezen Aksu - Gülpembe" : "Barış Manço - Dönence";
    case "artist":
      return isAudio ? "Sezen Aksu" : "Barış Manço";
    case "track":
      return isAudio ? "Gülpembe" : "Dönence";
    case "channel":
      return isAudio ? "Sezen Aksu Official" : "Barış Manço Official";
    case "playlist":
      return scope === "playlist" ? "Favori Listem 2026" : "Liste";
    case "index":
      return "07";
    case "total":
      return "24";
    case "id":
      return "dQw4w9WgXcQ";
    case "quality":
      return isAudio ? "320K" : "1080p";
    case "type":
      return isAudio ? "audio" : "video";
    case "source":
      return isAudio ? "spotify" : "youtube";
    case "date":
      return dateStr;
    case "year":
      return y;
    case "month":
      return m;
    case "day":
      return d;
    case "duration":
      return isAudio ? "4m05s" : "5m18s";
  }
}

function splitPreviewPath(fullPath: string): { folders: string[]; fileName: string } {
  const parts = fullPath.split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return { folders: [], fileName: "" };
  const fileName = parts[parts.length - 1];
  const folders = parts.slice(0, -1);
  return { folders, fileName };
}

/**
 * Görsel blok tabanlı dosya adlandırma düzenleyicisi ve anlık canlı önizleme.
 * Şablonun kesin doğrulaması ve yolu Rust motoru ile senkronize edilir.
 */
export function NamingSettings() {
  const { settings, updateSetting, setSettings } = useSettingsStore();
  const t = useTranslation(settings.language);

  const [scope, setScope] = useState<Scope>("single");
  const [sampleKind, setSampleKind] = useState<SampleKind>("audio");
  const [showMoreBlocks, setShowMoreBlocks] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [drafts, setDrafts] = useState<Record<Scope, string>>({
    single: settings.filename_template,
    playlist: settings.playlist_filename_template,
  });
  const [rustPreviews, setRustPreviews] = useState<Record<Scope, NamingPreview | null>>({
    single: null,
    playlist: null,
  });

  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDrafts({
      single: settings.filename_template,
      playlist: settings.playlist_filename_template,
    });
  }, [settings.filename_template, settings.playlist_filename_template]);

  const activeTemplate = drafts[scope];
  const visual = useMemo(() => parseTemplateToVisual(activeTemplate), [activeTemplate]);

  // Anlık sıfır gecikmeli yerel önizleme
  const activeRequest = useMemo(
    () =>
      sampleRequest(
        activeTemplate,
        scope,
        settings.playlist_subfolder,
        sampleKind,
        settings.download_dir
      ),
    [activeTemplate, scope, settings.playlist_subfolder, sampleKind, settings.download_dir]
  );

  const localPreview = useMemo(
    () => estimateLocalNamingPreview(activeRequest),
    [activeRequest]
  );

  // Rust motorundan kesin doğrulama ve önizleme çek
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      previewFilename(activeRequest)
        .then((result) => {
          if (!cancelled && result && typeof result.path === "string") {
            setRustPreviews((prev) => ({ ...prev, [scope]: result }));
          }
        })
        .catch(() => undefined);
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeRequest, scope]);

  const effectivePreview = rustPreviews[scope] ?? localPreview;
  const issues = effectivePreview.issues ?? [];
  const { folders, fileName } = useMemo(
    () => splitPreviewPath(effectivePreview.path || localPreview.path),
    [effectivePreview.path, localPreview.path]
  );

  const settingKey = (targetScope: Scope) =>
    targetScope === "single" ? "filename_template" : "playlist_filename_template";

  const commit = async (targetScope: Scope, value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (trimmed === settings[settingKey(targetScope)]) return;
    try {
      const req = sampleRequest(
        trimmed,
        targetScope,
        settings.playlist_subfolder,
        sampleKind,
        settings.download_dir
      );
      const localCheck = estimateLocalNamingPreview(req);
      let check = localCheck;
      try {
        const rustCheck = await previewFilename(req);
        if (rustCheck && Array.isArray(rustCheck.issues)) {
          check = rustCheck;
        }
      } catch {
        // Mock veya geçici IPC hatasında yerel doğrulama kullan
      }
      if (check.issues.length > 0) return;

      const key = settingKey(targetScope);
      updateSetting(key, trimmed);
      const saved = await saveSettings({ ...settings, [key]: trimmed });
      setSettings(saved);
    } catch (err) {
      reportError("naming.save", err);
    }
  };

  const applyTemplate = (targetScope: Scope, template: string) => {
    setDrafts((d) => ({ ...d, [targetScope]: template }));
    setRustPreviews((p) => ({ ...p, [targetScope]: null }));
    void commit(targetScope, template);
  };

  const updateVisual = (
    nextFolder: NamingFolderMode,
    nextBlocks: NamingToken[],
    nextSep: NamingSeparator
  ) => {
    const nextTemplate = buildTemplateFromVisual(nextFolder, nextBlocks, nextSep);
    applyTemplate(scope, nextTemplate);
  };

  const handleAddBlock = (token: NamingToken) => {
    const nextBlocks = [...visual.blocks, token];
    updateVisual(visual.folder, nextBlocks, visual.separator);
  };

  const handleRemoveBlock = (index: number) => {
    if (visual.blocks.length <= 1) return;
    const nextBlocks = visual.blocks.filter((_, i) => i !== index);
    updateVisual(visual.folder, nextBlocks, visual.separator);
  };

  const handleMoveBlock = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= visual.blocks.length) return;
    const nextBlocks = [...visual.blocks];
    const [moved] = nextBlocks.splice(index, 1);
    nextBlocks.splice(target, 0, moved);
    updateVisual(visual.folder, nextBlocks, visual.separator);
  };

  const handleRawTokenInsert = (token: string) => {
    const input = codeInputRef.current;
    const { value, caret } = insertToken(
      activeTemplate,
      token,
      input?.selectionStart ?? null,
      input?.selectionEnd ?? null
    );
    applyTemplate(scope, value);
    window.requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(caret, caret);
    });
  };

  const handleResetScope = () => {
    applyTemplate(scope, scope === "playlist" ? "{index} - {title}" : "{title}");
  };

  const availableFolderModes = NAMING_FOLDER_MODES.filter(
    (mode) => scope === "playlist" || mode !== "playlist"
  );

  const visiblePresets = NAMING_PRESETS.filter(
    (p) => p.scope === "both" || p.scope === scope
  );

  const visiblePaletteTokens = showMoreBlocks
    ? [...PRIMARY_NAMING_TOKENS, ...SECONDARY_NAMING_TOKENS]
    : PRIMARY_NAMING_TOKENS;

  const issueText = (issue: NamingIssue) =>
    t(`naming.issue.${issue.code}`, { detail: issue.detail });

  const displayFolders = folders.length > 2 ? ["...", ...folders.slice(-2)] : folders;

  return (
    <section className="panel p-5 space-y-5">
      {/* Başlık + Kapsam Seçici */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2.5">
            <div className="icon-tile h-8 w-8 rounded-lg">
              <FileText size={15} />
            </div>
            <h3 className="text-sm font-semibold text-foreground">
              {t("naming.title")}
            </h3>
          </div>
          <p className="text-xs text-muted-foreground">{t("naming.desc")}</p>
        </div>

        <button
          type="button"
          onClick={handleResetScope}
          className="btn-secondary self-start py-1.5 text-xs shrink-0"
        >
          <RotateCcw size={12} />
          {t("naming.reset")}
        </button>
      </div>

      {/* Tekil / Oynatma Listesi Sekme Anahtarı */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {(
          [
            {
              id: "single" as const,
              icon: Music,
              label: t("naming.scope.single"),
              template: drafts.single,
            },
            {
              id: "playlist" as const,
              icon: ListMusic,
              label: t("naming.scope.playlist"),
              template: drafts.playlist,
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = scope === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              className={cn(
                "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all",
                active
                  ? "border-primary/45 bg-primary/10 text-foreground shadow-sm ring-1 ring-primary/15"
                  : "border-border bg-secondary/40 text-muted-foreground hover:bg-accent/60 hover:text-foreground"
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
                    active
                      ? "border-primary/30 bg-primary/15 text-primary"
                      : "border-border bg-background/70 text-muted-foreground"
                  )}
                >
                  <Icon size={14} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">{item.label}</p>
                  <p className="font-mono text-[10px] text-muted-foreground truncate">
                    {item.template}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Canlı Görsel Önizleme Kartı */}
      <div className="rounded-xl border border-primary/25 bg-gradient-to-br from-primary/[0.06] via-secondary/40 to-secondary/20 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Eye size={14} className="text-primary" />
            <span className="text-xs font-semibold text-foreground">
              {t("naming.preview")}
            </span>
          </div>

          <div className="inline-flex rounded-lg border border-border bg-background/80 p-0.5">
            {(
              [
                { id: "audio" as const, icon: Music, label: t("naming.sampleAudio") },
                { id: "video" as const, icon: Film, label: t("naming.sampleVideo") },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSampleKind(opt.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                    sampleKind === opt.id
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon size={11} />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {issues.length > 0 ? (
          <ul className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {issues.map((issue) => (
              <li key={`${issue.code}:${issue.detail}`}>{issueText(issue)}</li>
            ))}
          </ul>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/80 bg-background/85 px-3 py-2.5">
              {displayFolders.map((dir, idx) => (
                <span
                  key={`${dir}-${idx}`}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                >
                  <Folder size={13} className="text-amber-500/85 shrink-0" />
                  <span className="max-w-[180px] truncate">{dir}</span>
                  <span className="text-border px-0.5">/</span>
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-foreground break-all">
                {sampleKind === "audio" ? (
                  <Music size={12} className="text-primary shrink-0" />
                ) : (
                  <Film size={12} className="text-primary shrink-0" />
                )}
                {fileName}
              </span>
            </div>

            <p className="truncate font-mono text-[11px] text-muted-foreground/85 px-0.5">
              {effectivePreview.path || localPreview.path}
            </p>
          </div>
        )}
      </div>

      {/* Klasör Gruplaması + Ayraç Satırı */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="panel-inset p-3.5 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <FolderOpen size={13} className="text-primary" />
            <span>{t("naming.folderGroup")}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {availableFolderModes.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => updateVisual(mode, visual.blocks, visual.separator)}
                className={cn(
                  "pill-chip py-1 px-2.5",
                  visual.folder === mode && "pill-chip-active"
                )}
              >
                {t(`naming.folder.${mode}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="panel-inset p-3.5 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Sparkles size={13} className="text-primary" />
            <span>{t("naming.separator")}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {NAMING_SEPARATORS.map((sep) => (
              <button
                key={sep}
                type="button"
                onClick={() => updateVisual(visual.folder, visual.blocks, sep)}
                className={cn(
                  "pill-chip py-1 px-2.5",
                  visual.separator === sep && visual.isSimple && "pill-chip-active"
                )}
              >
                {t(SEPARATOR_KEY[sep])}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Aktif Dosya Adı Blok Sıralaması */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-foreground">
            {t("naming.blocksTitle")}
          </p>
          {!visual.isSimple && (
            <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-400">
              {t("naming.customNotice")}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-border bg-secondary/25 p-3">
          {visual.blocks.map((token, idx) => (
            <div key={`${token}-${idx}`} className="flex items-center gap-2">
              {idx > 0 && (
                <span className="rounded-md border border-border bg-background/80 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground select-none">
                  {visual.separator === " " ? "␣" : visual.separator.trim()}
                </span>
              )}
              <div
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-2.5 py-1.5 shadow-sm transition-all",
                  TOKEN_ACCENTS[token]
                )}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold leading-tight">
                    {t(`naming.block.${token}`)}
                  </p>
                  <p className="max-w-[115px] truncate text-[10px] opacity-75">
                    {tokenSampleValue(token, scope, sampleKind)}
                  </p>
                </div>

                <div className="flex items-center gap-0.5 border-l border-current/20 pl-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveBlock(idx, -1)}
                    title={t("naming.moveLeft")}
                    aria-label={t("naming.moveLeft")}
                    className="rounded p-0.5 transition-opacity hover:bg-background/40 disabled:opacity-25 disabled:cursor-not-allowed"
                  >
                    <ArrowLeft size={11} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === visual.blocks.length - 1}
                    onClick={() => handleMoveBlock(idx, 1)}
                    title={t("naming.moveRight")}
                    aria-label={t("naming.moveRight")}
                    className="rounded p-0.5 transition-opacity hover:bg-background/40 disabled:opacity-25 disabled:cursor-not-allowed"
                  >
                    <ArrowRight size={11} />
                  </button>
                  <button
                    type="button"
                    disabled={visual.blocks.length <= 1}
                    onClick={() => handleRemoveBlock(idx)}
                    title={t("naming.removeBlock")}
                    aria-label={t("naming.removeBlock")}
                    className="rounded p-0.5 transition-opacity hover:bg-destructive/20 hover:text-destructive disabled:opacity-25 disabled:cursor-not-allowed"
                  >
                    <X size={11} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* + Blok Ekle Paleti */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-foreground">
            {t("naming.addBlock")}
          </p>
          <button
            type="button"
            onClick={() => setShowMoreBlocks((v) => !v)}
            className="text-xs font-medium text-primary hover:underline"
          >
            {showMoreBlocks
              ? t("naming.lessBlocks")
              : t("naming.moreBlocks", { n: SECONDARY_NAMING_TOKENS.length })}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {visiblePaletteTokens.map((token) => {
            const count = visual.blocks.filter((b) => b === token).length;
            return (
              <button
                key={token}
                type="button"
                title={t(`naming.token.${token}`)}
                onClick={() => handleAddBlock(token)}
                className="group flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-2 text-left transition-all hover:border-primary/45 hover:bg-primary/[0.06]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {t(`naming.block.${token}`)}
                    </span>
                    {count > 0 && (
                      <span className="num rounded-full bg-primary/15 px-1.5 py-0.2 text-[10px] font-bold text-primary">
                        {count}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[10px] text-muted-foreground mt-0.5">
                    {tokenSampleValue(token, scope, sampleKind)}
                  </p>
                </div>
                <Plus
                  size={13}
                  className="shrink-0 text-muted-foreground transition-colors group-hover:text-primary"
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Hazır Kombinasyonlar */}
      <div className="space-y-2 border-t border-border/60 pt-4">
        <p className="text-xs font-semibold text-foreground">
          {t("naming.presetsTitle")}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {visiblePresets.map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.template}
              onClick={() => applyTemplate(scope, p.template)}
              className={
                activeTemplate.trim() === p.template ? "pill-chip-active" : "pill-chip"
              }
            >
              {t(`naming.preset.${p.id}`)}
            </button>
          ))}
        </div>
      </div>

      {/* Gelişmiş Şablon Kodu (İsteğe Bağlı Açılır Çekmece) */}
      <div className="border-t border-border/60 pt-3">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
        >
          <span className="flex items-center gap-2">
            <Code2 size={13} />
            {t("naming.advancedToggle")}
          </span>
          {showAdvanced ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {showAdvanced && (
          <div className="mt-3 space-y-3 rounded-xl border border-border bg-secondary/25 p-3.5">
            <input
              ref={codeInputRef}
              type="text"
              value={activeTemplate}
              spellCheck={false}
              maxLength={200}
              onChange={(e) => {
                setDrafts((d) => ({ ...d, [scope]: e.target.value }));
                setRustPreviews((p) => ({ ...p, [scope]: null }));
              }}
              onBlur={() => void commit(scope, drafts[scope])}
              onKeyDown={(e) => {
                if (e.key === "Enter") void commit(scope, drafts[scope]);
              }}
              className="field-input py-1.5 font-mono text-xs"
              aria-invalid={issues.length > 0}
            />

            <div className="flex flex-wrap gap-1.5">
              {NAMING_TOKENS.map((token) => (
                <button
                  key={token}
                  type="button"
                  title={t(`naming.token.${token}`)}
                  onClick={() => handleRawTokenInsert(token)}
                  className="pill-chip font-mono text-[11px]"
                >
                  {token}
                </button>
              ))}
            </div>

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {t("naming.help")}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
