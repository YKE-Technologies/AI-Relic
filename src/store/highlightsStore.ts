import { create } from "zustand";
import {
  deleteTextHighlight,
  listTextHighlights,
  upsertTextHighlight,
  type TextHighlightRecord,
  type UpsertTextHighlightInput,
} from "../lib/ipc";

export type HighlightVisibilityMode = "all" | "local" | "global" | "off";

const VISIBILITY_KEY = "airelic.highlights.visibility.v1";

function loadVisibility(): HighlightVisibilityMode {
  try {
    const raw = localStorage.getItem(VISIBILITY_KEY);
    if (raw === "all" || raw === "local" || raw === "global" || raw === "off") {
      return raw;
    }
  } catch {
    // ignore
  }
  return "all";
}

interface HighlightsStoreState {
  highlights: TextHighlightRecord[];
  loading: boolean;
  visibility: HighlightVisibilityMode;
  drawerOpen: boolean;

  setVisibility: (mode: HighlightVisibilityMode) => void;
  setDrawerOpen: (open: boolean) => void;
  refreshHighlights: () => Promise<void>;
  saveHighlight: (input: UpsertTextHighlightInput) => Promise<TextHighlightRecord | null>;
  removeHighlight: (id: string) => Promise<boolean>;
}

export const useHighlightsStore = create<HighlightsStoreState>((set, get) => ({
  highlights: [],
  loading: false,
  visibility: loadVisibility(),
  drawerOpen: false,

  setVisibility: (mode) => {
    try {
      localStorage.setItem(VISIBILITY_KEY, mode);
    } catch {
      // ignore
    }
    set({ visibility: mode });
  },

  setDrawerOpen: (open) => {
    set({ drawerOpen: open });
    if (open && get().highlights.length === 0) {
      void get().refreshHighlights();
    }
  },

  refreshHighlights: async () => {
    set({ loading: true });
    try {
      const list = await listTextHighlights();
      set({ highlights: list, loading: false });
    } catch {
      set({ loading: false });
    }
  },

  saveHighlight: async (input) => {
    const saved = await upsertTextHighlight(input);
    if (saved) {
      set((state) => ({
        highlights: [saved, ...state.highlights.filter((h) => h.id !== saved.id)],
      }));
    }
    return saved;
  },

  removeHighlight: async (id) => {
    const ok = await deleteTextHighlight(id);
    if (ok) {
      set((state) => ({
        highlights: state.highlights.filter((h) => h.id !== id),
      }));
    }
    return ok;
  },
}));
