import { useTranslation, type Language } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type SplashStage = "settings" | "engine" | "ready";

export interface SplashScreenProps {
  visible: boolean;
  fadingOut: boolean;
  stage: SplashStage;
  language: Language;
}

/**
 * Transparan CrabDL yengeç maskotlu açılış yükleme ekranı.
 * Ayarlar, eklenti köprüsü ve medya motorları hazır olana kadar görünür.
 */
export function SplashScreen({
  visible,
  fadingOut,
  stage,
  language,
}: SplashScreenProps) {
  const t = useTranslation(language);

  if (!visible) return null;

  const statusText =
    stage === "ready"
      ? t("splash.ready")
      : stage === "engine"
      ? t("splash.checkingEngines")
      : t("splash.loadingSettings");

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="CrabDL"
      className={cn(
        "fixed inset-0 z-50 flex flex-col items-center justify-center bg-background workspace-canvas transition-opacity duration-300",
        fadingOut ? "opacity-0 pointer-events-none" : "opacity-100"
      )}
    >
      {/* Yumuşak marka ışığı (transparan maskotun arkasında derinlik sağlar) */}
      <div className="relative flex flex-col items-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-6 h-40 w-40 rounded-full blur-3xl opacity-35"
          style={{
            background:
              "radial-gradient(circle, rgba(240,82,50,0.45) 0%, rgba(59,130,246,0.35) 60%, transparent 100%)",
          }}
        />

        <img
          src="/crabdl-mascot.png"
          alt="CrabDL"
          width={120}
          height={120}
          className="crab-float relative h-28 w-28 object-contain select-none drop-shadow-[0_12px_24px_rgba(0,0,0,0.28)]"
        />

        <div className="mt-4 flex items-center gap-2">
          <span className="text-2xl font-bold tracking-tight text-foreground">
            CrabDL
          </span>
          <span className="num rounded-full border border-border bg-secondary/75 px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
            v0.3.1
          </span>
        </div>

        <p className="mt-1.5 text-xs text-muted-foreground">
          {t("splash.subtitle")}
        </p>

        {/* Minimal yükleme çubuğu */}
        <div className="mt-6 h-1.5 w-48 overflow-hidden rounded-full bg-secondary/80">
          <div
            className={cn(
              "h-full rounded-full bg-primary transition-all duration-300",
              stage === "ready" ? "w-full" : "w-2/5 splash-bar"
            )}
          />
        </div>

        <p className="mt-2.5 text-[11px] font-medium text-muted-foreground">
          {statusText}
        </p>
      </div>
    </div>
  );
}
