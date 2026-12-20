import { reportError } from "@/lib/reportError";
import { create } from "zustand";
import type { HistoryEntry } from "@/types";
import {
  addHistoryEntry,
  clearHistory,
  deleteHistoryEntry,
  getHistory,
} from "@/services/tauriApi";

interface HistoryState {
  entries: HistoryEntry[];
  isLoading: boolean;
  loadHistory: () => Promise<void>;
  recordCompletion: (entry: HistoryEntry) => Promise<void>;
  removeEntry: (id: string) => Promise<void>;
  clearAll: () => Promise<void>;
}

export const useHistoryStore = create<HistoryState>((set) => ({
  entries: [],
  isLoading: false,

  loadHistory: async () => {
    set({ isLoading: true });
    try {
      const entries = await getHistory();
      set({ entries });
    } catch (err) {
      reportError("history.load", err, { silent: true });
    } finally {
      set({ isLoading: false });
    }
  },

  recordCompletion: async (entry) => {
    try {
      const entries = await addHistoryEntry(entry);
      set({ entries });
    } catch (err) {
      reportError("history.add", err);
    }
  },

  removeEntry: async (id) => {
    try {
      const entries = await deleteHistoryEntry(id);
      set({ entries });
    } catch (err) {
      reportError("history.remove", err);
    }
  },

  clearAll: async () => {
    try {
      await clearHistory();
      set({ entries: [] });
    } catch (err) {
      reportError("history.clear", err);
    }
  },
}));
