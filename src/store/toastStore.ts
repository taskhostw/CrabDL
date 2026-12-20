import { create } from "zustand";

export type ToastTone = "error" | "success" | "info";

export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  detail?: string;
}

interface ToastState {
  toasts: Toast[];
  push: (toast: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;
const MAX_TOASTS = 4;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (toast) =>
    set((state) => {
      // Aynı mesaj peş peşe gelirse tekrar etme
      const last = state.toasts[state.toasts.length - 1];
      if (last && last.title === toast.title && last.detail === toast.detail) return state;
      const next = [...state.toasts, { ...toast, id: nextId++ }];
      return { toasts: next.slice(-MAX_TOASTS) };
    }),
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
