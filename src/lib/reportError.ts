import { describeError } from "@/lib/errors";
import { useSettingsStore } from "@/store/settingsStore";
import { useToastStore } from "@/store/toastStore";
import { translate } from "@/lib/i18n";
import { logClientError } from "@/services/tauriApi";

interface ReportOptions {
  /** Kullanıcıya bildirim gösterme, yalnızca tanılama günlüğüne yaz. */
  silent?: boolean;
}

const recent = new Map<string, number>();
const DEDUPE_MS = 4000;

/**
 * Yakalanan bir hatayı hem kullanıcıya (toast) hem anonim tanılama günlüğüne bildirir.
 * `context` kısa bir yer etiketidir (örn. "history.load").
 */
export function reportError(context: string, err: unknown, options: ReportOptions = {}): void {
  const lang = useSettingsStore.getState().settings.language;
  const d = describeError(err, lang);

  const key = `${context}|${d.code}|${d.detail}`;
  const now = Date.now();
  const last = recent.get(key);
  if (last !== undefined && now - last < DEDUPE_MS) return;
  recent.set(key, now);
  if (recent.size > 50) recent.clear();

  // Tanılama günlüğü başarısız olsa bile döngüye girme
  void logClientError(context, `${d.code}: ${d.detail}`).catch(() => undefined);

  if (!options.silent) {
    useToastStore.getState().push({
      tone: "error",
      title: d.title,
      detail: d.hint || undefined,
    });
  }
}

/** Başarı bildirimi için kısa yardımcı. */
export function notifySuccess(titleKey: string): void {
  const lang = useSettingsStore.getState().settings.language;
  useToastStore.getState().push({ tone: "success", title: translate(lang, titleKey) });
}

/**
 * `window.onerror` ve `unhandledrejection` yakalayıcıları. Yakalanmamış hatalar sessizce
 * kaybolmasın ve uygulama "bir şey olmadı" gibi görünmesin.
 */
export function installGlobalErrorHandlers(): void {
  window.addEventListener("unhandledrejection", (event) => {
    reportError("ui.unhandled", event.reason);
  });
  window.addEventListener("error", (event) => {
    // Tarayıcının zararsız bildirimi
    if (typeof event.message === "string" && event.message.includes("ResizeObserver loop")) return;
    reportError("ui.error", event.error ?? event.message);
  });
}
