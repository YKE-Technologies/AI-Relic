import type { NavSection } from "../types";

export const NAV_HISTORY_PREFS_KEY = "airelic.nav.mouseHistory.v1";

export type NavHistoryScope = "pages_and_subtabs" | "pages_only";

export interface NavHistoryPrefs {
  enabled: boolean;
  scope: NavHistoryScope;
  swapMouseButtons: boolean;
  altArrowEnabled: boolean;
  showTitleBarButtons: boolean;
  rememberScrollPosition: boolean;
}

export const DEFAULT_NAV_HISTORY_PREFS: NavHistoryPrefs = {
  enabled: true,
  scope: "pages_and_subtabs",
  swapMouseButtons: false,
  altArrowEnabled: true,
  showTitleBarButtons: false,
  rememberScrollPosition: true,
};

const prefListeners = new Set<() => void>();

export function normalizeNavHistoryPrefs(raw: unknown): NavHistoryPrefs {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_NAV_HISTORY_PREFS };
  }
  const obj = raw as Partial<NavHistoryPrefs>;
  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : DEFAULT_NAV_HISTORY_PREFS.enabled,
    scope:
      obj.scope === "pages_only" || obj.scope === "pages_and_subtabs"
        ? obj.scope
        : DEFAULT_NAV_HISTORY_PREFS.scope,
    swapMouseButtons:
      typeof obj.swapMouseButtons === "boolean"
        ? obj.swapMouseButtons
        : DEFAULT_NAV_HISTORY_PREFS.swapMouseButtons,
    altArrowEnabled:
      typeof obj.altArrowEnabled === "boolean"
        ? obj.altArrowEnabled
        : DEFAULT_NAV_HISTORY_PREFS.altArrowEnabled,
    showTitleBarButtons:
      typeof obj.showTitleBarButtons === "boolean"
        ? obj.showTitleBarButtons
        : DEFAULT_NAV_HISTORY_PREFS.showTitleBarButtons,
    rememberScrollPosition:
      typeof obj.rememberScrollPosition === "boolean"
        ? obj.rememberScrollPosition
        : DEFAULT_NAV_HISTORY_PREFS.rememberScrollPosition,
  };
}

export function loadNavHistoryPrefs(): NavHistoryPrefs {
  if (typeof window === "undefined") {
    return { ...DEFAULT_NAV_HISTORY_PREFS };
  }
  try {
    const raw = window.localStorage.getItem(NAV_HISTORY_PREFS_KEY);
    if (!raw) return { ...DEFAULT_NAV_HISTORY_PREFS };
    return normalizeNavHistoryPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_NAV_HISTORY_PREFS };
  }
}

export function saveNavHistoryPrefs(next: NavHistoryPrefs): NavHistoryPrefs {
  const clean = normalizeNavHistoryPrefs(next);
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(NAV_HISTORY_PREFS_KEY, JSON.stringify(clean));
    }
  } catch {
    // ignore storage quota errors
  }
  for (const fn of prefListeners) fn();
  return clean;
}

export function subscribeNavHistoryPrefs(fn: () => void): () => void {
  prefListeners.add(fn);
  return () => {
    prefListeners.delete(fn);
  };
}

export interface NavHistoryEntry {
  view: NavSection;
  subTab: string | null;
  commsRoomId?: string | null;
  visitedAtMs: number;
}

export interface NavHistoryState {
  entries: NavHistoryEntry[];
  index: number;
  maxEntries: number;
}

export const DEFAULT_NAV_HISTORY_LIMIT = 64;

export function createNavHistory(
  initialView: NavSection = "dashboard",
  initialSubTab: string | null = null,
  maxEntries = DEFAULT_NAV_HISTORY_LIMIT
): NavHistoryState {
  return {
    entries: [
      {
        view: initialView,
        subTab: initialSubTab,
        commsRoomId: null,
        visitedAtMs: Date.now(),
      },
    ],
    index: 0,
    maxEntries: Math.max(4, maxEntries),
  };
}

function entriesMatch(a: NavHistoryEntry, b: NavHistoryEntry): boolean {
  return (
    a.view === b.view &&
    (a.subTab ?? null) === (b.subTab ?? null) &&
    (a.commsRoomId ?? null) === (b.commsRoomId ?? null)
  );
}

/**
 * Push a new location onto the linear browser-style navigation history stack.
 * - Suppresses consecutive identical entries.
 * - In `pages_only` mode, same-view sub-tab changes update the current entry in place.
 * - Truncates forward history when navigating from the middle of the stack.
 * - Enforces the `maxEntries` cap by shifting oldest entries off the front.
 */
export function pushNavHistory(
  state: NavHistoryState,
  incoming: Omit<NavHistoryEntry, "visitedAtMs"> & { visitedAtMs?: number },
  scope: NavHistoryScope = "pages_and_subtabs"
): NavHistoryState {
  const entry: NavHistoryEntry = {
    view: incoming.view,
    subTab: incoming.subTab ?? null,
    commsRoomId: incoming.commsRoomId ?? null,
    visitedAtMs: incoming.visitedAtMs ?? Date.now(),
  };

  if (state.index < 0 || state.entries.length === 0) {
    return {
      entries: [entry],
      index: 0,
      maxEntries: state.maxEntries,
    };
  }

  const current = state.entries[state.index];
  if (current && entriesMatch(current, entry)) {
    return state;
  }

  if (scope === "pages_only" && current && current.view === entry.view) {
    const nextEntries = state.entries.slice();
    nextEntries[state.index] = {
      ...current,
      subTab: entry.subTab ?? current.subTab,
      commsRoomId: entry.commsRoomId ?? current.commsRoomId,
    };
    return {
      ...state,
      entries: nextEntries,
    };
  }

  let nextEntries = state.entries.slice(0, state.index + 1);
  nextEntries.push(entry);
  if (nextEntries.length > state.maxEntries) {
    nextEntries = nextEntries.slice(nextEntries.length - state.maxEntries);
  }
  return {
    entries: nextEntries,
    index: nextEntries.length - 1,
    maxEntries: state.maxEntries,
  };
}

export type EntryAccessPredicate = (entry: NavHistoryEntry) => boolean;

function findNextValidIndex(
  state: NavHistoryState,
  delta: -1 | 1,
  isAccessible?: EntryAccessPredicate
): number {
  let cursor = state.index + delta;
  while (cursor >= 0 && cursor < state.entries.length) {
    const candidate = state.entries[cursor];
    if (!isAccessible || isAccessible(candidate)) {
      return cursor;
    }
    cursor += delta;
  }
  return -1;
}

export function canStepBack(
  state: NavHistoryState,
  isAccessible?: EntryAccessPredicate
): boolean {
  return findNextValidIndex(state, -1, isAccessible) >= 0;
}

export function canStepForward(
  state: NavHistoryState,
  isAccessible?: EntryAccessPredicate
): boolean {
  return findNextValidIndex(state, 1, isAccessible) >= 0;
}

export function peekBackEntry(
  state: NavHistoryState,
  isAccessible?: EntryAccessPredicate
): NavHistoryEntry | null {
  const idx = findNextValidIndex(state, -1, isAccessible);
  return idx >= 0 ? state.entries[idx] : null;
}

export function peekForwardEntry(
  state: NavHistoryState,
  isAccessible?: EntryAccessPredicate
): NavHistoryEntry | null {
  const idx = findNextValidIndex(state, 1, isAccessible);
  return idx >= 0 ? state.entries[idx] : null;
}

export function stepNavHistoryBack(
  state: NavHistoryState,
  isAccessible?: EntryAccessPredicate
): { nextState: NavHistoryState; target: NavHistoryEntry | null } {
  const idx = findNextValidIndex(state, -1, isAccessible);
  if (idx < 0) return { nextState: state, target: null };
  return {
    nextState: { ...state, index: idx },
    target: state.entries[idx],
  };
}

export function stepNavHistoryForward(
  state: NavHistoryState,
  isAccessible?: EntryAccessPredicate
): { nextState: NavHistoryState; target: NavHistoryEntry | null } {
  const idx = findNextValidIndex(state, 1, isAccessible);
  if (idx < 0) return { nextState: state, target: null };
  return {
    nextState: { ...state, index: idx },
    target: state.entries[idx],
  };
}

/**
 * Resolves a DOM MouseEvent button/buttons pair into a back/forward navigation intent.
 * - Mouse 4 (`button === 3`) -> Back (or Forward when `swapMouseButtons` is true)
 * - Mouse 5 (`button === 4`) -> Forward (or Back when `swapMouseButtons` is true)
 * - Ignores thumb-button bumps while Left, Right, or Middle buttons are held (e.g. 3D map orbit/pan).
 */
export function resolveMouseHistoryDirection(
  button: number,
  buttonsMask: number,
  prefs: Pick<NavHistoryPrefs, "enabled" | "swapMouseButtons">
): "back" | "forward" | null {
  if (!prefs.enabled) return null;
  if (button !== 3 && button !== 4) return null;
  // Ignore accidental thumb bumps while dragging with primary/secondary/middle buttons.
  if ((buttonsMask & 0b111) !== 0) return null;
  const isBackButton = button === 3;
  if (prefs.swapMouseButtons) {
    return isBackButton ? "forward" : "back";
  }
  return isBackButton ? "back" : "forward";
}

const VIEW_LABELS: Record<NavSection, string> = {
  dashboard: "Dashboard",
  galaxy: "Galactic Map",
  map3d: "3D Map",
  orrery2d: "2D Orrery",
  planetary: "Planetary",
  planning: "Planning",
  hauling: "Hauling",
  construction: "Construction",
  field_manual: "Field Manual",
  carriers: "Carriers",
  missions: "Missions",
  passengers: "Passengers",
  trade: "Trade Desk",
  mining: "Mining",
  engineering: "Engineering",
  xenobiology: "Xenobiology",
  economy: "System Economy",
  factions: "Factions",
  territory: "Territory",
  archive: "Cross-Ref Search",
  timeline: "Timeline",
  galnet: "GalNet",
  beacons: "Tourist Beacons",
  codex: "Codex",
  field_logs: "Field Logs",
  wiki: "Encyclopedia",
  corporations: "Corporations",
  npc_encounters: "NPC Registry",
  commodities: "Commodities",
  comms: "Comms",
  gallery: "Gallery",
  squadron: "Squadron",
  roster: "Roster",
  profile: "Profile",
  relic: "Nadir",
  settings: "Settings",
};

export function formatHistoryEntryLabel(entry: NavHistoryEntry): string {
  const base = VIEW_LABELS[entry.view] ?? entry.view;
  if (entry.subTab) {
    const cleanTab = entry.subTab
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
    return `${base} (${cleanTab})`;
  }
  return base;
}

// ---- Per-page scroll position memory (in-memory for current session) ----

const pageScrollPositions = new Map<string, number>();

export function buildPageScrollKey(view: NavSection, subTab?: string | null): string {
  return `${view}:${subTab || "root"}`;
}

export function savePageScrollTop(key: string, scrollTop: number): void {
  if (!Number.isFinite(scrollTop) || scrollTop < 0) return;
  pageScrollPositions.set(key, Math.round(scrollTop));
}

export function getPageScrollTop(key: string): number {
  return pageScrollPositions.get(key) ?? 0;
}

export function resetPageScrollMemory(): void {
  pageScrollPositions.clear();
}
