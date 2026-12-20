import { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { useToastStore, type Toast } from "@/store/toastStore";

const AUTO_DISMISS_MS = 7000;

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useToastStore((s) => s.dismiss);

  useEffect(() => {
    const timer = window.setTimeout(() => dismiss(toast.id), AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [toast.id, dismiss]);

  const tone =
    toast.tone === "error"
      ? { icon: <AlertTriangle size={15} />, cls: "border-destructive/40 text-destructive bg-destructive/10" }
      : toast.tone === "success"
      ? { icon: <CheckCircle2 size={15} />, cls: "border-emerald-500/40 text-emerald-500 bg-emerald-500/10" }
      : { icon: <Info size={15} />, cls: "border-primary/40 text-primary bg-primary/10" };

  return (
    <div
      role={toast.tone === "error" ? "alert" : "status"}
      className="panel pointer-events-auto flex w-80 items-start gap-3 p-3.5 shadow-xl"
    >
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${tone.cls}`}
      >
        {tone.icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold leading-snug text-foreground">{toast.title}</p>
        {toast.detail && (
          <p className="mt-0.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
            {toast.detail}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => dismiss(toast.id)}
        className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        aria-label="Kapat"
      >
        <X size={13} />
      </button>
    </div>
  );
}

/** Sol altta, engellemeyen hata ve başarı bildirimleri. */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed right-5 top-20 z-[70] flex flex-col gap-2">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} />
      ))}
    </div>
  );
}
