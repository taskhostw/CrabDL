import { useEffect } from "react";
import { onClipboardDetected } from "@/services/eventBus";
import { useSettingsStore } from "@/store/settingsStore";
import { useAppStore } from "@/store/appStore";

/**
 * Clipboard monitor hook.
 * Backend panodaki YouTube/Spotify linklerini algıladığında toast bildirimi tetikler.
 */
export function useClipboard() {
  const clipboardEnabled = useSettingsStore((s) => s.settings.clipboard_monitor);
  const setClipboardPrompt = useAppStore((s) => s.setClipboardPrompt);

  useEffect(() => {
    if (!clipboardEnabled) {
      setClipboardPrompt(null);
      return;
    }

    let unlisten: (() => void) | undefined;
    let active = true;

    const setup = async () => {
      try {
        const fn = await onClipboardDetected((payload) => {
          if (!active) return;
          setClipboardPrompt(payload);
        });
        if (!active) {
          fn();
        } else {
          unlisten = fn;
        }
      } catch {
        // Tarayıcı önizleme modunda Tauri event runtime olmayabilir
      }
    };

    setup();

    return () => {
      active = false;
      unlisten?.();
    };
  }, [clipboardEnabled, setClipboardPrompt]);
}
