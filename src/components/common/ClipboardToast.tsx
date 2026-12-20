import { useEffect } from "react";
import { useAppStore } from "@/store/appStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import { Clipboard, Search, X } from "lucide-react";

/**
 * Panoda YouTube veya Spotify bağlantısı algılandığında sağ altta açılan bildirim.
 */
export function ClipboardToast() {
  const prompt = useAppStore((s) => s.clipboardPrompt);
  const setClipboardPrompt = useAppStore((s) => s.setClipboardPrompt);
  const triggerAnalyzeUrl = useAppStore((s) => s.triggerAnalyzeUrl);
  const language = useSettingsStore((s) => s.settings.language);
  const t = useTranslation(language);

  useEffect(() => {
    if (!prompt) return;
    const timer = window.setTimeout(() => {
      setClipboardPrompt(null);
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [prompt, setClipboardPrompt]);

  if (!prompt) return null;

  const sourceLabel =
    prompt.source === "youtube"
      ? "YouTube"
      : prompt.source === "spotify"
      ? "Spotify"
      : prompt.source;

  return (
    <div className="fixed bottom-5 right-5 z-50 w-96 max-w-[calc(100vw-2rem)] panel border-primary/40 p-4 shadow-xl">
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
          <Clipboard size={15} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-foreground">
            {t("clipboard.detected", { source: sourceLabel })}
          </p>
          <p
            className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground"
            title={prompt.url}
          >
            {prompt.url}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              onClick={() => triggerAnalyzeUrl(prompt.url)}
              className="btn-primary px-3 py-1.5 text-xs"
            >
              <Search size={12} />
              {t("clipboard.analyze")}
            </button>
            <button
              onClick={() => setClipboardPrompt(null)}
              className="btn-secondary"
            >
              {t("clipboard.dismiss")}
            </button>
          </div>
        </div>
        <button
          onClick={() => setClipboardPrompt(null)}
          className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
          aria-label={t("clipboard.dismiss")}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
