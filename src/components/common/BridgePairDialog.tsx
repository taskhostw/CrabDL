import { useCallback, useEffect, useState } from "react";
import { Check, Plug, ShieldCheck, X } from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { useTranslation } from "@/lib/i18n";
import {
  bridgePairDecide,
  bridgePairPending,
  getSettings,
} from "@/services/tauriApi";
import {
  onBridgePairRequest,
  onBridgePaired,
  onCookiesUpdated,
} from "@/services/eventBus";
import type { BridgePairRequest } from "@/types";

const PAIR_TTL_SECONDS = 120;

/**
 * Tarayıcı eklentisi anahtarsız eşleştirme istediğinde açılan onay penceresi.
 * Kullanıcı eklentide görünen kodla buradaki kodu karşılaştırıp izin verir; token kopyalamak gerekmez.
 */
export function BridgePairDialog() {
  const language = useSettingsStore((s) => s.settings.language);
  const setSettings = useSettingsStore((s) => s.setSettings);
  const t = useTranslation(language);

  const [request, setRequest] = useState<BridgePairRequest | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(PAIR_TTL_SECONDS);
  const [doneNotice, setDoneNotice] = useState(false);

  const show = useCallback((req: BridgePairRequest) => {
    setRequest(req);
    setSecondsLeft(PAIR_TTL_SECONDS);
  }, []);

  useEffect(() => {
    let active = true;
    const unlisteners: Array<() => void> = [];

    void (async () => {
      // Pencere açılmadan önce gelmiş bir istek varsa göster.
      try {
        const pending = await bridgePairPending();
        if (active && pending.length > 0) show(pending[pending.length - 1]);
      } catch {
        // Tauri dışında (testte) çağrı başarısız olabilir.
      }
      const u1 = await onBridgePairRequest((req) => active && show(req));
      const u2 = await onBridgePaired(() => {
        if (!active) return;
        setRequest(null);
        setDoneNotice(true);
        window.setTimeout(() => active && setDoneNotice(false), 4000);
      });
      // Eklenti çerez paylaştığında uygulama ayarı da değişir, arayüze yansıt.
      const u3 = await onCookiesUpdated(() => {
        void getSettings()
          .then((s) => active && setSettings(s))
          .catch(() => undefined);
      });
      unlisteners.push(u1, u2, u3);
    })();

    return () => {
      active = false;
      unlisteners.forEach((u) => u());
    };
  }, [show, setSettings]);

  useEffect(() => {
    if (!request) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          setRequest(null);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [request]);

  const decide = async (approve: boolean) => {
    const current = request;
    if (!current) return;
    setRequest(null);
    try {
      await bridgePairDecide(current.requestId, approve);
    } catch {
      // İstek zaten süresi dolmuş olabilir.
    }
  };

  if (doneNotice && !request) {
    return (
      <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 panel border-primary/40 px-4 py-3 text-sm shadow-xl">
        <Check size={15} className="text-emerald-500" />
        {t("pair.done")}
      </div>
    );
  }

  if (!request) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t("pair.title")}
    >
      <div className="panel w-[26rem] max-w-full space-y-4 border-primary/40 p-5 shadow-2xl">
        <div className="flex items-center gap-2.5">
          <div className="icon-tile h-9 w-9 rounded-lg">
            <Plug size={16} />
          </div>
          <h3 className="text-sm font-semibold text-foreground">{t("pair.title")}</h3>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("pair.body", { browser: request.browser })}
        </p>

        <div className="panel-inset space-y-1 py-4 text-center">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {t("pair.code")}
          </p>
          <p className="num font-mono text-3xl font-bold tracking-[0.3em] text-foreground">
            {request.code}
          </p>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck size={12} />
            {t("pair.expires", { seconds: secondsLeft })}
          </span>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={() => void decide(false)}>
              <X size={12} />
              {t("pair.deny")}
            </button>
            <button type="button" className="btn-primary" onClick={() => void decide(true)}>
              <Check size={12} />
              {t("pair.allow")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
