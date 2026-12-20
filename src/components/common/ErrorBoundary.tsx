import React from "react";
import { AlertTriangle, Check, Copy, RotateCcw } from "lucide-react";
import { translate } from "@/lib/i18n";
import { useSettingsStore } from "@/store/settingsStore";
import { logClientError } from "@/services/tauriApi";

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  copied: boolean;
}

/**
 * Beklenmeyen arayüz hatalarında boş pencere yerine kurtarma ve hata ekranı gösterir.
 * Hata ayrıca anonim tanılama günlüğüne yazılır (kişisel veriler Rust tarafında maskelenir).
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: "", copied: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || String(error),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Arayüz hatası yakalandı:", error, info.componentStack);
    const stack = (info.componentStack ?? "").trim().split("\n").slice(0, 4).join(" | ");
    void logClientError("ui.boundary", `${error?.message ?? String(error)} @ ${stack}`).catch(
      () => undefined
    );
  }

  private copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(this.state.errorMessage);
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 1800);
    } catch {
      // Pano izni yoksa metin zaten ekranda seçilebilir
    }
  };

  render() {
    if (this.state.hasError) {
      const lang = useSettingsStore.getState().settings.language;
      const t = (key: string) => translate(lang, key);
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-background p-6 text-foreground">
          <div className="panel w-full max-w-lg space-y-4 p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-destructive/40 bg-destructive/10 text-destructive">
                <AlertTriangle size={18} />
              </div>
              <h1 className="text-base font-semibold text-foreground">{t("boundary.title")}</h1>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{t("boundary.desc")}</p>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-background p-3 font-mono text-xs text-destructive">
              {this.state.errorMessage}
            </pre>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => window.location.reload()}
                className="btn-primary px-4 py-2 text-xs"
              >
                <RotateCcw size={13} />
                {t("boundary.reload")}
              </button>
              <button onClick={this.copyDetails} className="btn-secondary px-4 py-2 text-xs">
                {this.state.copied ? <Check size={13} /> : <Copy size={13} />}
                {this.state.copied ? t("boundary.copied") : t("boundary.copy")}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
