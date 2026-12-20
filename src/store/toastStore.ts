import { create } from "zustand";
import { sendWindowsToast } from "../lib/ipc";
import {
  createNotificationEvent,
  type AppEventCategory,
  type AppEventSeverity,
  type AppEventType,
  type AppNotificationEvent,
} from "../lib/notifications/events";
import type { NavSection } from "../lib/types";

const MUTED_STORAGE_KEY = "airelic.toasts.mutedCategories.v1";
const MAX_VISIBLE = 4;
const MAX_HISTORY = 40;

type EventListener = (event: AppNotificationEvent) => void;
const listeners = new Set<EventListener>();

/**
 * Subscribe to all non-muted notification events (used by v1.1 Audio Engine).
 */
export function subscribeAppEvents(listener: EventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function loadMutedCategories(): AppEventCategory[] {
  try {
    const raw = window.localStorage.getItem(MUTED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AppEventCategory[]) : [];
  } catch {
    return [];
  }
}

function saveMutedCategories(cats: AppEventCategory[]): void {
  try {
    window.localStorage.setItem(MUTED_STORAGE_KEY, JSON.stringify(cats));
  } catch {
    // ignore storage errors
  }
}

interface ToastStoreState {
  visible: AppNotificationEvent[];
  history: AppNotificationEvent[];
  unreadCount: number;
  mutedCategories: AppEventCategory[];
  recentDedupe: Record<string, number>;

  pushEvent: (event: AppNotificationEvent) => void;
  pushSimpleToast: (opts: {
    type?: AppEventType;
    category?: AppEventCategory;
    severity?: AppEventSeverity;
    title: string;
    detail: string;
    actionView?: NavSection;
    actionBodyId?: number | null;
    durationMs?: number;
    dedupeKey?: string;
  }) => void;
  dismissToast: (id: string) => void;
  clearVisible: () => void;
  clearHistory: () => void;
  markAllRead: () => void;
  toggleCategoryMute: (category: AppEventCategory) => void;
}

export const useToastStore = create<ToastStoreState>((set, get) => ({
  visible: [],
  history: [],
  unreadCount: 0,
  mutedCategories: loadMutedCategories(),
  recentDedupe: {},

  pushEvent: (event) => {
    const st = get();
    if (st.mutedCategories.includes(event.category)) return;
    const prevAt = st.recentDedupe[event.dedupeKey];
    if (prevAt && event.createdAtMs - prevAt < 15_000) return;

    const appFocused =
      typeof document === "undefined" ? true : document.hasFocus();

    const nextDedupe = { ...st.recentDedupe, [event.dedupeKey]: event.createdAtMs };
    set({
      visible: appFocused
        ? [event, ...st.visible].slice(0, MAX_VISIBLE)
        : st.visible,
      history: [event, ...st.history].slice(0, MAX_HISTORY),
      unreadCount: st.unreadCount + 1,
      recentDedupe: nextDedupe,
    });

    // When alt-tabbed (e.g. in Elite Dangerous), surface a native Windows toast
    // so the commander sees the alert without having to switch back to AI-Relic.
    if (!appFocused) {
      void sendWindowsToast(event.title, event.detail);
    }

    for (const fn of listeners) {
      try {
        fn(event);
      } catch {
        // isolate subscriber errors
      }
    }
  },

  pushSimpleToast: (opts) => {
    const evt = createNotificationEvent({
      type: opts.type ?? "system_info",
      category: opts.category ?? "system",
      severity: opts.severity ?? "info",
      title: opts.title,
      detail: opts.detail,
      actionView: opts.actionView,
      actionBodyId: opts.actionBodyId ?? null,
      dedupeKey: opts.dedupeKey ?? `simple:${opts.title}:${opts.detail}`,
      durationMs: opts.durationMs ?? 4500,
    });
    get().pushEvent(evt);
  },

  dismissToast: (id) =>
    set((st) => ({
      visible: st.visible.filter((t) => t.id !== id),
    })),

  clearVisible: () => set({ visible: [] }),

  clearHistory: () => set({ history: [], unreadCount: 0 }),

  markAllRead: () => set({ unreadCount: 0 }),

  toggleCategoryMute: (category) =>
    set((st) => {
      const exists = st.mutedCategories.includes(category);
      const next = exists
        ? st.mutedCategories.filter((c) => c !== category)
        : [...st.mutedCategories, category];
      saveMutedCategories(next);
      return { mutedCategories: next };
    }),
}));
