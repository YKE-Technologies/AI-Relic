/**
 * Plan 53 M53.2 — pure validation rules and page sub-tab registry for the
 * Local Control Bridge. Kept framework-free so Vitest can test every rule
 * directly without React or Tauri.
 */

import type { NavSection } from "../types";
import { redirectViewForAiState } from "../ai/zeroAiMode";

export type SettingsTabId =
  | "appearance"
  | "audio"
  | "keybinds"
  | "general"
  | "cloud"
  | "ai"
  | "baseline"
  | "diagnostics";

export type BridgeMapScale = "galaxy" | "system" | "planetary";

export const VALID_NAV_SECTIONS: readonly NavSection[] = [
  "dashboard",
  "missions",
  "passengers",
  "trade",
  "galaxy",
  "orrery2d",
  "map3d",
  "planetary",
  "planning",
  "hauling",
  "construction",
  "field_manual",
  "mining",
  "engineering",
  "xenobiology",
  "commodities",
  "carriers",
  "factions",
  "territory",
  "economy",
  "archive",
  "timeline",
  "galnet",
  "codex",
  "beacons",
  "field_logs",
  "wiki",
  "corporations",
  "npc_encounters",
  "relic",
  "comms",
  "gallery",
  "squadron",
  "roster",
  "profile",
  "settings",
] as const;

export const VALID_SETTINGS_TABS: readonly SettingsTabId[] = [
  "appearance",
  "audio",
  "keybinds",
  "general",
  "cloud",
  "ai",
  "baseline",
  "diagnostics",
] as const;

export const VALID_MAP_SCALES: readonly BridgeMapScale[] = [
  "galaxy",
  "system",
  "planetary",
] as const;

/**
 * Plan 53 D2 (locked): all 8 tabbed surfaces covered by the sub-tab registry.
 * Profile & Roster share ProfileRosterPage (`profile` / `roster`).
 */
export const KNOWN_PAGE_SUB_TABS: Readonly<Record<string, readonly string[]>> = {
  construction: ["hauling", "planning", "timeline"],
  hauling: ["depots", "timeline"],
  mining: ["active", "sites", "materials"],
  economy: ["sliders", "matrix", "markets", "finance"],
  factions: ["roster", "conflicts", "states"],
  missions: ["active", "history", "bgs"],
  trade: ["desk", "book", "treasury", "macro"],
  squadron: ["initiatives", "events", "chronicle", "charter", "contributions"],
  commodities: ["commodities", "modules", "ships"],
  profile: ["loadout", "career", "hangar", "kit_crew", "security", "my_profile", "roster"],
  // Plan 53 F4: the roster page only shows the roster; profile panes live on "profile".
  roster: ["roster"],
  galnet: ["feed", "pf_alerts", "entity_graph"],
  corporations: ["dossiers", "network", "matrix"],
  archive: [
    "timeline",
    "crossref",
    "field_logs",
    "galnet",
    "beacons",
    "codex",
    "npc_encounters",
    "field_manual",
  ],
  settings: VALID_SETTINGS_TABS,
};

export interface NavigateViewRequest {
  view: string;
  subTab?: string | null;
  settingsTab?: string | null;
  systemName?: string | null;
  systemAddress?: number | null;
  bodyId?: number | null;
  mapScale?: string | null;
}

export interface ValidatedNavTarget {
  requestedView: NavSection;
  resolvedView: NavSection;
  redirected: boolean;
  redirectReason: string | null;
  subTab: string | null;
  settingsTab: SettingsTabId | null;
  mapScale: BridgeMapScale | null;
  systemName: string | null;
  systemAddress: number | null;
  bodyId: number | null;
}

export function isValidNavSection(value: string): value is NavSection {
  return (VALID_NAV_SECTIONS as readonly string[]).includes(value);
}

export function isValidSettingsTab(value: string): value is SettingsTabId {
  return (VALID_SETTINGS_TABS as readonly string[]).includes(value);
}

export function isValidMapScale(value: string): value is BridgeMapScale {
  return (VALID_MAP_SCALES as readonly string[]).includes(value);
}

export function validSubTabsForView(view: NavSection): readonly string[] | null {
  const reg = liveSubTabRegistry.get(view);
  if (reg) return reg.validTabs;
  return KNOWN_PAGE_SUB_TABS[view] ?? null;
}

export function validateNavigateRequest(
  req: NavigateViewRequest,
  aiEnabled: boolean
): { ok: true; target: ValidatedNavTarget } | { ok: false; error: string } {
  const rawView = (req.view ?? "").trim();
  if (!rawView || !isValidNavSection(rawView)) {
    return {
      ok: false,
      error: `Invalid view '${rawView}'. Valid views: ${VALID_NAV_SECTIONS.join(", ")}.`,
    };
  }

  let settingsTab: SettingsTabId | null = null;
  if (req.settingsTab != null && String(req.settingsTab).trim() !== "") {
    const rawSettings = String(req.settingsTab).trim();
    if (!isValidSettingsTab(rawSettings)) {
      return {
        ok: false,
        error: `Invalid settingsTab '${rawSettings}'. Valid settings tabs: ${VALID_SETTINGS_TABS.join(", ")}.`,
      };
    }
    settingsTab = rawSettings;
  }

  let mapScale: BridgeMapScale | null = null;
  if (req.mapScale != null && String(req.mapScale).trim() !== "") {
    const rawScale = String(req.mapScale).trim();
    if (!isValidMapScale(rawScale)) {
      return {
        ok: false,
        error: `Invalid mapScale '${rawScale}'. Valid map scales: ${VALID_MAP_SCALES.join(", ")}.`,
      };
    }
    mapScale = rawScale;
  }

  let subTab: string | null = null;
  let promotedView: NavSection | null = null;
  let promotedReason: string | null = null;
  if (req.subTab != null && String(req.subTab).trim() !== "") {
    const rawSub = String(req.subTab).trim();
    // Plan 77 D4: Legacy `mining --tab engineering` redirects to the dedicated `engineering` view.
    if (rawView === "mining" && rawSub === "engineering") {
      promotedView = "engineering";
      promotedReason = "Engineering promoted to top-level view";
    } else if (rawView === "missions" && rawSub === "passengers") {
      // Plan 81: Legacy `missions --tab passengers` redirects to the dedicated `passengers` view.
      promotedView = "passengers";
      promotedReason = "Passengers promoted to top-level view";
    } else if (rawView === "missions" && rawSub === "missions") {
      // Plan 81: Legacy `missions --tab missions` maps cleanly to `active`.
      subTab = "active";
    } else if (rawView === "construction" && rawSub === "planning") {
      // Plan 83: Legacy `construction --tab planning` redirects to dedicated `planning` view.
      promotedView = "planning";
      promotedReason = "Planning promoted to top-level view";
    } else if (rawView === "construction" && rawSub === "timeline") {
      // Plan 83: Legacy `construction --tab timeline` redirects to `hauling` -> `timeline`.
      promotedView = "hauling";
      promotedReason = "Timeline moved under dedicated Hauling view";
      subTab = "timeline";
    } else if (rawView === "construction" && rawSub === "hauling") {
      // Plan 83: Legacy `construction --tab hauling` redirects to dedicated `hauling` view.
      promotedView = "hauling";
      promotedReason = "Hauling promoted to top-level view";
      subTab = "depots";
    } else if (rawView === "settings") {
      if (!isValidSettingsTab(rawSub)) {
        return {
          ok: false,
          error: `Invalid subTab '${rawSub}' for view 'settings'. Valid sub-tabs: ${VALID_SETTINGS_TABS.join(", ")}.`,
        };
      }
      settingsTab = settingsTab ?? rawSub;
      subTab = rawSub;
    } else {
      const valid = validSubTabsForView(rawView);
      if (!valid || valid.length === 0) {
        return {
          ok: false,
          error: `View '${rawView}' does not expose sub-tabs.`,
        };
      }
      if (!valid.includes(rawSub)) {
        return {
          ok: false,
          error: `Invalid subTab '${rawSub}' for view '${rawView}'. Valid sub-tabs: ${valid.join(", ")}.`,
        };
      }
      subTab = rawSub;
    }
  }

  const candidateView = promotedView ?? rawView;
  const resolvedView = redirectViewForAiState(candidateView, aiEnabled);
  const redirected = resolvedView !== rawView;
  const redirectReason =
    resolvedView !== candidateView
      ? "Zero-AI Mode"
      : promotedReason;

  const systemName =
    req.systemName != null && String(req.systemName).trim() !== ""
      ? String(req.systemName).trim()
      : null;
  const systemAddress =
    typeof req.systemAddress === "number" && Number.isFinite(req.systemAddress)
      ? req.systemAddress
      : null;
  const bodyId =
    typeof req.bodyId === "number" && Number.isFinite(req.bodyId)
      ? req.bodyId
      : null;

  return {
    ok: true,
    target: {
      requestedView: rawView,
      resolvedView,
      redirected,
      redirectReason,
      subTab,
      settingsTab,
      mapScale,
      systemName,
      systemAddress,
      bodyId,
    },
  };
}

// ---------------------------------------------------------------------------
// Live Page Sub-Tab Registry (Plan 53 M53.2 / D2)
// ---------------------------------------------------------------------------

interface RegisteredSubTabController {
  validTabs: readonly string[];
  getCurrent: () => string;
  setTab: (tab: string) => void;
}

const liveSubTabRegistry = new Map<NavSection, RegisteredSubTabController>();
const pendingSubTabs = new Map<NavSection, string>();

export function registerPageSubTab(
  view: NavSection,
  validTabs: readonly string[],
  getCurrent: () => string,
  setTab: (tab: string) => void
): () => void {
  const controller: RegisteredSubTabController = {
    validTabs,
    getCurrent,
    setTab,
  };
  liveSubTabRegistry.set(view, controller);
  const queued = pendingSubTabs.get(view);
  if (queued && validTabs.includes(queued)) {
    pendingSubTabs.delete(view);
    setTab(queued);
  }
  return () => {
    if (liveSubTabRegistry.get(view) === controller) {
      liveSubTabRegistry.delete(view);
    }
  };
}

export function applyPageSubTab(
  view: NavSection,
  subTab: string
): { ok: true; appliedImmediately: boolean } | { ok: false; error: string } {
  const valid = validSubTabsForView(view);
  if (!valid || valid.length === 0) {
    return { ok: false, error: `View '${view}' does not expose sub-tabs.` };
  }
  if (!valid.includes(subTab)) {
    return {
      ok: false,
      error: `Invalid subTab '${subTab}' for view '${view}'. Valid sub-tabs: ${valid.join(", ")}.`,
    };
  }
  const reg = liveSubTabRegistry.get(view);
  if (reg) {
    pendingSubTabs.delete(view);
    reg.setTab(subTab);
    return { ok: true, appliedImmediately: true };
  }
  pendingSubTabs.set(view, subTab);
  return { ok: true, appliedImmediately: false };
}

export function getRegisteredSubTab(view: NavSection): string | null {
  return liveSubTabRegistry.get(view)?.getCurrent() ?? null;
}

export function clearSubTabRegistryForTests(): void {
  liveSubTabRegistry.clear();
  pendingSubTabs.clear();
}

// ---------------------------------------------------------------------------
// Transient Capture Overlay Hooks (hides DevFloatingWidget during bridge shots)
// ---------------------------------------------------------------------------

// Plan 53 F3: WebGL views (Galaxy is render-on-demand) redraw when the bridge asks.
export const WEBGL_REDRAW_EVENT = "ai-relic:redraw-webgl";
export const WEBGL_CAPTURE_VIEWS: readonly string[] = ["galaxy", "map3d", "planetary"];

export function requestWebglRedraw(): void {
  window.dispatchEvent(new Event(WEBGL_REDRAW_EVENT));
}

export interface CanvasRectFraction {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Largest visible <canvas> as fractions of the viewport, for blank-region checks. */
export function largestVisibleCanvasRect(): CanvasRectFraction | null {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw <= 0 || vh <= 0) return null;
  let best: DOMRect | null = null;
  for (const c of Array.from(document.querySelectorAll("canvas"))) {
    const r = c.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw) continue;
    if (!best || r.width * r.height > best.width * best.height) best = r;
  }
  if (!best) return null;
  return {
    x: best.left / vw,
    y: best.top / vh,
    w: best.width / vw,
    h: best.height / vh,
  };
}

const captureHideListeners = new Set<(hidden: boolean) => void>();

export function subscribeCaptureHide(fn: (hidden: boolean) => void): () => void {
  captureHideListeners.add(fn);
  return () => captureHideListeners.delete(fn);
}

export function notifyCaptureHide(hidden: boolean): void {
  for (const fn of captureHideListeners) {
    try {
      fn(hidden);
    } catch {
      // ignore listener errors
    }
  }
}
