import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { useTranslation, type Language } from "@/lib/i18n";
import { clearBrowserCookies, getCookieStatus } from "@/services/tauriApi";
import { onCookiesUpdated } from "@/services/eventBus";
import type { CookieInfo } from "@/types";

function formatUpdated(ms: number, language: Language): string {
  if (!ms) return "-";
  return new Date(ms).toLocaleString(language === "tr" ? "tr-TR" : "en-US", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

/**
 * Eklentiden paylaşılan YouTube çerezlerinin durumu. Çerez içeriği hiçbir zaman arayüze gelmez,
 * yalnızca sayı, oturum durumu ve güncelleme zamanı gösterilir.
 */
export function CookieStatus({ language }: { language: Language }) {
  const t = useTranslation(language);
  const [info, setInfo] = useState<CookieInfo | null>(null);

  const refresh = useCallback(() => {
    void getCookieStatus()
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);

  useEffect(() => {
    refresh();
    let un: (() => void) | undefined;
    let alive = true;
    void onCookiesUpdated((payload) => alive && setInfo(payload)).then((u) => {
      if (alive) un = u;
      else u();
    });
    return () => {
      alive = false;
      un?.();
    };
  }, [refresh]);

  if (!info) return null;

  if (!info.present) {
    return (
      <p className="rounded-lg bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">
        {t("settings.cookies.empty")}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3 rounded-lg bg-secondary/50 px-3 py-2">
        <span className="num text-xs text-foreground">
          {t("settings.cookies.status", {
            count: info.count,
            time: formatUpdated(info.updated_at, language),
          })}
        </span>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void clearBrowserCookies().then(setInfo)}
        >
          <Trash2 size={12} />
          {t("settings.cookies.clear")}
        </button>
      </div>
      {!info.signed_in && (
        <p className="flex items-center gap-1.5 text-xs text-amber-500">
          <AlertTriangle size={12} />
          {t("settings.cookies.signedOut")}
        </p>
      )}
    </div>
  );
}
