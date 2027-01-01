import type { NavSection } from "./types";

const STORAGE_KEY = "ai-relic:tab-keybinds:v1";

export interface WorkspaceKeybindTarget {
  id: NavSection;
  label: string;
  requiresAiCore?: boolean;
}

export const WORKSPACE_KEYBIND_TARGETS: readonly WorkspaceKeybindTarget[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "missions", label: "Missions" },
  { id: "passengers", label: "Passengers" },
  { id: "trade", label: "Trade Desk" },
  { id: "galaxy", label: "Galactic Map" },
  { id: "map3d", label: "3D Map" },
  { id: "orrery2d", label: "2D Orrery" },
  { id: "planetary", label: "Planetary" },
  { id: "planning", label: "Planning" },
  { id: "hauling", label: "Hauling" },
  { id: "construction", label: "Construction (Legacy)" },
  { id: "mining", label: "Mining & Materials" },
  { id: "engineering", label: "Engineering" },
  { id: "carriers", label: "Carriers" },
  { id: "commodities", label: "Commodities" },
  { id: "economy", label: "System Overview" },
  { id: "factions", label: "Factions" },
  { id: "territory", label: "Territory" },
  { id: "archive", label: "Lore Archive (Cross-Ref)" },
  { id: "timeline", label: "Lore Timeline" },
  { id: "galnet", label: "GalNet Intelligence" },
  { id: "codex", label: "Codex" },
  { id: "beacons", label: "Tourist Beacons" },
  { id: "field_logs", label: "Field Logs" },
  { id: "wiki", label: "Galactic Encyclopedia" },
  { id: "corporations", label: "Corporations Intelligence" },
  { id: "npc_encounters", label: "NPC Registry" },
  { id: "field_manual", label: "Field Manual" },
  { id: "comms", label: "Forums" },
  { id: "gallery", label: "Gallery" },
  { id: "roster", label: "YTEC Roster" },
  { id: "squadron", label: "Squadron" },
  { id: "profile", label: "My Profile" },
  { id: "relic", label: "Nadir (NDR-11)", requiresAiCore: true },
  { id: "settings", label: "Settings" },
];

export type TabKeybindMap = Partial<Record<NavSection, string>>;

export interface TabKeybindConfig {
  enabled: boolean;
  bindings: TabKeybindMap;
}

export const FKEY_PRESET: TabKeybindMap = {
  map3d: "F1",
  orrery2d: "F2",
  planetary: "F3",
  construction: "F4",
  carriers: "F6",
  commodities: "F7",
  economy: "F8",
  factions: "F9",
  comms: "F10",
};

export const NUMPAD_PRESET: TabKeybindMap = {
  map3d: "Numpad1",
  orrery2d: "Numpad2",
  planetary: "Numpad3",
  construction: "Numpad4",
  carriers: "Numpad5",
  commodities: "Numpad6",
  economy: "Numpad7",
  factions: "Numpad8",
  comms: "Numpad9",
  profile: "Numpad0",
};

const DEFAULT_CONFIG: TabKeybindConfig = {
  enabled: true,
  bindings: { ...FKEY_PRESET },
};

const listeners = new Set<() => void>();

export function loadTabKeybinds(): TabKeybindConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { enabled: DEFAULT_CONFIG.enabled, bindings: { ...DEFAULT_CONFIG.bindings } };
    const parsed = JSON.parse(raw) as Partial<TabKeybindConfig>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
      bindings:
        parsed.bindings && typeof parsed.bindings === "object"
          ? { ...parsed.bindings }
          : { ...DEFAULT_CONFIG.bindings },
    };
  } catch {
    return { enabled: DEFAULT_CONFIG.enabled, bindings: { ...DEFAULT_CONFIG.bindings } };
  }
}

export function saveTabKeybinds(cfg: TabKeybindConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
  for (const fn of listeners) fn();
}

export function subscribeTabKeybinds(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Serialize a KeyboardEvent into a stable binding token (e.g. "F1", "Numpad4", "Alt+Digit1"). */
export function eventToBindingToken(ev: KeyboardEvent): string | null {
  if (
    ev.key === "Control" ||
    ev.key === "Shift" ||
    ev.key === "Alt" ||
    ev.key === "Meta"
  ) {
    return null;
  }
  const parts: string[] = [];
  if (ev.ctrlKey) parts.push("Ctrl");
  if (ev.altKey) parts.push("Alt");
  if (ev.shiftKey) parts.push("Shift");
  parts.push(ev.code || ev.key);
  return parts.join("+");
}

export function formatBindingToken(token: string | undefined): string {
  if (!token) return "Unbound";
  return token
    .replace(/Numpad(\d)/g, "Num $1")
    .replace(/Digit(\d)/g, "$1")
    .replace(/Key([A-Z])/g, "$1");
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function matchTabKeybind(
  ev: KeyboardEvent,
  cfg: TabKeybindConfig,
  aiCoreEnabled: boolean
): NavSection | null {
  if (!cfg.enabled) return null;
  if (isTypingTarget(ev.target)) return null;
  const token = eventToBindingToken(ev);
  if (!token) return null;

  for (const target of WORKSPACE_KEYBIND_TARGETS) {
    if (target.requiresAiCore && !aiCoreEnabled) continue;
    if (cfg.bindings[target.id] === token) {
      return target.id;
    }
  }
  return null;
}
