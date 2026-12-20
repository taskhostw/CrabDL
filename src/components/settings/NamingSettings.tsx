import { reportError } from "@/lib/reportError";
import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { previewFilename, saveSettings } from "@/services/tauriApi";
import { useTranslation } from "@/lib/i18n";
import {
  NAMING_PRESETS,
  NAMING_TOKENS,
  insertToken,
  localDateString,
} from "@/lib/naming";
import type { NamingIssue, NamingPreview, NamingPreviewRequest } from "@/types";

type Scope = "single" | "playlist";

const SAMPLE_TITLE = "Sezen Aksu - Gülpembe (Official Video)";
const SCOPES: readonly Scope[] = ["single", "playlist"];

function sampleRequest(
  template: string,
  scope: Scope,
  useFolder: boolean
): NamingPreviewRequest {
  const isPlaylist = scope === "playlist";
  return {
    template,
    title: SAMPLE_TITLE,
    format_type: "audio",
    quality: "320K",
    ext: "mp3",
    output_dir: "C:\\Users\\user\\Downloads",
    naming: {
      index: isPlaylist ? 7 : 0,
      total: isPlaylist ? 120 : 0,
      playlist_title: isPlaylist ? "Yaz Listesi 2026" : "",
      channel: "Sezen Aksu Official",
      media_id: "dQw4w9WgXcQ",
      source: "youtube",
      duration: 245,
      date: localDateString(),
      use_playlist_folder: isPlaylist && useFolder,
    },
  };
}

/**
 * Dosya adlandırma şablonu düzenleyicisi. Önizleme, indirmede kullanılan Rust motoru ile
 * üretilir; böylece ekranda görülen ad ile diske yazılan ad her zaman aynıdır.
 */
export function NamingSettings() {
  const { settings, updateSetting, setSettings } = useSettingsStore();
  const t = useTranslation(settings.language);

  const [drafts, setDrafts] = useState<Record<Scope, string>>({
    single: settings.filename_template,
    playlist: settings.playlist_filename_template,
  });
  const [previews, setPreviews] = useState<Record<Scope, NamingPreview | null>>({
    single: null,
    playlist: null,
  });
  const [active, setActive] = useState<Scope>("single");
  const singleRef = useRef<HTMLInputElement>(null);
  const playlistRef = useRef<HTMLInputElement>(null);
  const inputRefs: Record<Scope, React.RefObject<HTMLInputElement>> = {
    single: singleRef,
    playlist: playlistRef,
  };

  useEffect(() => {
    setDrafts({
      single: settings.filename_template,
      playlist: settings.playlist_filename_template,
    });
  }, [settings.filename_template, settings.playlist_filename_template]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      for (const scope of SCOPES) {
        previewFilename(
          sampleRequest(drafts[scope], scope, settings.playlist_subfolder)
        )
          .then((result) => {
            if (!cancelled) setPreviews((p) => ({ ...p, [scope]: result }));
          })
          .catch(() => undefined);
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [drafts, settings.playlist_subfolder]);

  const settingKey = (scope: Scope) =>
    scope === "single" ? "filename_template" : "playlist_filename_template";

  const commit = async (scope: Scope, value: string) => {
    const trimmed = value.trim();
    if (trimmed === settings[settingKey(scope)]) return;
    try {
      const check = await previewFilename(
        sampleRequest(trimmed, scope, settings.playlist_subfolder)
      );
      if (check.issues.length > 0) return;
      const key = settingKey(scope);
      updateSetting(key, trimmed);
      const saved = await saveSettings({ ...settings, [key]: trimmed });
      setSettings(saved);
    } catch (err) {
      reportError("naming.save", err);
    }
  };

  const applyTemplate = (scope: Scope, template: string) => {
    setDrafts((d) => ({ ...d, [scope]: template }));
    void commit(scope, template);
  };

  const handleToken = (token: string) => {
    const input = inputRefs[active].current;
    const { value, caret } = insertToken(
      drafts[active],
      token,
      input?.selectionStart ?? null,
      input?.selectionEnd ?? null
    );
    setDrafts((d) => ({ ...d, [active]: value }));
    void commit(active, value);
    window.requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(caret, caret);
    });
  };

  const issueText = (issue: NamingIssue) =>
    t(`naming.issue.${issue.code}`, { detail: issue.detail });

  return (
    <section className="panel p-5">
      <div className="mb-1 flex items-center gap-2.5">
        <div className="icon-tile h-8 w-8 rounded-lg">
          <FileText size={15} />
        </div>
        <h3 className="text-sm font-semibold text-foreground">{t("naming.title")}</h3>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">{t("naming.desc")}</p>

      <div className="space-y-5">
        {SCOPES.map((scope) => {
          const preview = previews[scope];
          const issues = preview?.issues ?? [];
          const presets = NAMING_PRESETS.filter(
            (p) => p.scope === "both" || p.scope === scope
          );
          return (
            <div key={scope} className="space-y-2">
              <label className="text-[13px] font-medium text-foreground">
                {t(`naming.scope.${scope}`)}
              </label>
              <input
                ref={inputRefs[scope]}
                type="text"
                value={drafts[scope]}
                spellCheck={false}
                maxLength={200}
                onFocus={() => setActive(scope)}
                onChange={(e) => setDrafts((d) => ({ ...d, [scope]: e.target.value }))}
                onBlur={() => void commit(scope, drafts[scope])}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void commit(scope, drafts[scope]);
                }}
                className="field-input py-1.5 font-mono text-xs"
                aria-invalid={issues.length > 0}
              />

              <div className="flex flex-wrap gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={p.template}
                    onClick={() => applyTemplate(scope, p.template)}
                    className={
                      drafts[scope].trim() === p.template ? "pill-chip-active" : "pill-chip"
                    }
                  >
                    {t(`naming.preset.${p.id}`)}
                  </button>
                ))}
              </div>

              {issues.length > 0 ? (
                <ul className="space-y-0.5 text-xs text-destructive">
                  {issues.map((issue) => (
                    <li key={`${issue.code}:${issue.detail}`}>{issueText(issue)}</li>
                  ))}
                </ul>
              ) : (
                preview && (
                  <p className="text-xs text-muted-foreground">
                    {t("naming.preview")}:{" "}
                    <span className="break-all font-mono text-foreground/90">
                      {preview.path}
                    </span>
                  </p>
                )
              )}
            </div>
          );
        })}

        <div className="space-y-2 border-t border-border/60 pt-4">
          <p className="text-[13px] font-medium text-foreground">{t("naming.tokens")}</p>
          <div className="flex flex-wrap gap-1.5">
            {NAMING_TOKENS.map((token) => (
              <button
                key={token}
                type="button"
                title={t(`naming.token.${token}`)}
                onClick={() => handleToken(token)}
                className="pill-chip font-mono"
              >
                {token}
              </button>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t("naming.help")}
          </p>
        </div>
      </div>
    </section>
  );
}
