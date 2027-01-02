/**
 * Plan 63 M63.1: Typed Unified Config & Settings Registry.
 *
 * Indexes real user preferences across frontend `localStorage` and backend
 * SQLite `app_settings` without renaming, moving, or migrating existing keys.
 * Internal backfill flags, caches, cursors, and credentials/secrets are never
 * registered here.
 */

import {
  DISPLAY_PROFILES_STORAGE_KEY,
  UI_ACCENT_PALETTES,
  clampUiZoom,
  loadAccountUiPrefs,
  loadDisplayProfiles,
  saveAccountUiPrefs,
  type UiAccentPaletteId,
} from "../uiPrefs";
import { FKEY_PRESET, loadTabKeybinds, saveTabKeybinds, type TabKeybindConfig } from "../keybinds";
import {
  DEFAULT_NAV_HISTORY_PREFS,
  NAV_HISTORY_PREFS_KEY,
  loadNavHistoryPrefs,
  normalizeNavHistoryPrefs,
  saveNavHistoryPrefs,
} from "../shell/navigationHistory";
import {
  DEFAULT_SHIP_VOICE_PREFS,
  SHIP_VOICE_PREFS_KEY,
  loadShipVoicePrefs,
  normalizeShipVoicePrefs,
  saveShipVoicePrefs,
} from "../audio/shipVoice";
import {
  loadSoundEnginePrefs,
  saveSoundEnginePrefs,
  type SoundEnginePrefs,
} from "../notifications/soundEngine";
import {
  STATUS_STRIP_STORAGE_KEY,
  loadStatusStripCollapsed,
  saveStatusStripCollapsed,
} from "../telemetry/flightStatus";
import {
  GALAXY_CENTER_ON_CLICK_KEY,
  loadGalaxyCenterOnClickPref,
  saveGalaxyCenterOnClickPref,
} from "../galaxy/galaxyPrefs";
import {
  PREFERRED_SYSTEM_MAP_KEY,
  ZOOM_OUT_STEP_UP_KEY,
  loadPreferredSystemMap,
  loadZoomOutStepUpPref,
  savePreferredSystemMap,
  saveZoomOutStepUpPref,
  type PreferredSystemMap,
} from "../galaxy/mapNav";
import {
  TYPEFACE_STORAGE_KEY,
  UI_TYPEFACE_IDS,
  loadTypefacePref,
  normalizeTypefaceId,
  saveTypefacePref,
  type UiTypefaceId,
} from "./typeface";
import { getConfigValues, setConfigValue } from "../ipc";
import type { NavSection } from "../types";

export type ConfigValueType =
  | "boolean"
  | "number"
  | "string"
  | "enum"
  | "object"
  | "string[]";

export type ConfigScope = "device" | "account";
export type ConfigStorage = "localStorage" | "app_settings";
export type SettingsTabId =
  | "appearance"
  | "audio"
  | "keybinds"
  | "general"
  | "cloud"
  | "ai"
  | "baseline"
  | "diagnostics";

export interface ConfigPreferenceDescriptor<T = unknown> {
  id: string;
  label: string;
  description: string;
  type: ConfigValueType;
  defaultValue: T;
  scope: ConfigScope;
  storage: ConfigStorage;
  key?: string;
  keyFor?: (userId: string) => string;
  settingsTab: SettingsTabId;
  aiGated: boolean;
  options?: readonly string[];
}

export const SCOPE_LABELS: Record<ConfigScope, string> = {
  device: "This device",
  account: "This account",
};

export const SETTINGS_TAB_LABELS: Record<SettingsTabId, string> = {
  appearance: "Appearance",
  audio: "Audio & Packs",
  keybinds: "Keybinds",
  general: "Journals & Status",
  cloud: "YTEC Cloud",
  ai: "AI Core (Nadir)",
  baseline: "System Data",
  diagnostics: "Diagnostics",
};

export const DEFAULT_SOUND_ENGINE_PREFS: SoundEnginePrefs = {
  enabled: true,
  uiSoundsEnabled: true,
  musicEnabled: false,
  musicCue: "ambient_containment",
  musicVolume: 0.35,
  activePackId: null,
  volume: 0.75,
};

export const DEFAULT_TAB_KEYBINDS: TabKeybindConfig = {
  enabled: true,
  bindings: { ...FKEY_PRESET },
};

const AUTO_FOLLOW_KEY = "airelic.navigation.autoFollowSystem.v1";
const TOAST_MUTED_KEY = "airelic.toasts.mutedCategories.v1";
const SOUND_PREFS_KEY = "airelic.audio.soundPackPrefs.v1";
const TAB_KEYBINDS_KEY = "ai-relic:tab-keybinds:v1";

function normUid(userId?: string): string {
  const trimmed = userId?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "local:default";
}

export const CONFIG_REGISTRY: readonly ConfigPreferenceDescriptor[] = [
  // ---- Appearance (localStorage) ----
  {
    id: "ui_typeface",
    label: "Typeface",
    description:
      "Offline-safe system font stack for UI headers, body copy, and tabular telemetry.",
    type: "enum",
    defaultValue: "default" as UiTypefaceId,
    options: UI_TYPEFACE_IDS,
    scope: "device",
    storage: "localStorage",
    key: TYPEFACE_STORAGE_KEY,
    settingsTab: "appearance",
    aiGated: false,
  },
  {
    id: "ui_palette",
    label: "Cockpit Theme Preset",
    description: "Accent color palette applied to the containment chassis.",
    type: "enum",
    defaultValue: "fusion" as UiAccentPaletteId,
    options: UI_ACCENT_PALETTES.map((p) => p.id),
    scope: "account",
    storage: "localStorage",
    keyFor: (uid) => `ai-relic:ui-prefs:v1:${normUid(uid)}`,
    settingsTab: "appearance",
    aiGated: false,
  },
  {
    id: "ui_hidden_workspaces",
    label: "Hidden Workspaces",
    description: "Sidebar workspaces hidden for the active commander account.",
    type: "string[]",
    defaultValue: [] as NavSection[],
    scope: "account",
    storage: "localStorage",
    keyFor: (uid) => `ai-relic:ui-prefs:v1:${normUid(uid)}`,
    settingsTab: "appearance",
    aiGated: false,
  },
  {
    id: "display_profiles",
    label: "Per-Monitor Display Profiles",
    description:
      "Zoom, density, table layout, and sidebar mode saved per connected monitor.",
    type: "object",
    defaultValue: {},
    scope: "device",
    storage: "localStorage",
    key: DISPLAY_PROFILES_STORAGE_KEY,
    settingsTab: "appearance",
    aiGated: false,
  },
  {
    id: "ui_scale",
    label: "UI Zoom Scale",
    description: "Viewport zoom factor for the active window (75%–200%).",
    type: "number",
    defaultValue: 1,
    scope: "device",
    storage: "localStorage",
    key: "relic.ui.scale",
    settingsTab: "appearance",
    aiGated: false,
  },
  {
    id: "ui_nav_collapsed",
    label: "Navigation Rail Collapsed",
    description: "Whether the left workspace navigation rail is collapsed to icons.",
    type: "boolean",
    defaultValue: false,
    scope: "device",
    storage: "localStorage",
    key: "relic.ui.navCollapsed",
    settingsTab: "appearance",
    aiGated: false,
  },
  {
    id: "ui_inspector_open",
    label: "Right Inspector Panel Open",
    description: "Whether the contextual right-hand inspector drawer is open.",
    type: "boolean",
    defaultValue: true,
    scope: "device",
    storage: "localStorage",
    key: "relic.ui.inspectorOpen",
    settingsTab: "appearance",
    aiGated: false,
  },
  {
    id: "ui_status_strip_collapsed",
    label: "Flight Status Strip Collapsed",
    description: "Whether the live flight status strip at the top is collapsed.",
    type: "boolean",
    defaultValue: false,
    scope: "device",
    storage: "localStorage",
    key: STATUS_STRIP_STORAGE_KEY,
    settingsTab: "appearance",
    aiGated: false,
  },

  // ---- Audio & Packs (localStorage) ----
  {
    id: "ship_voice_prefs",
    label: "Ship Voice & Chatter",
    description:
      "Layer 1 flight-event ship voice (enabled, mute, volume) and Layer 2 Nadir chatter level.",
    type: "object",
    defaultValue: DEFAULT_SHIP_VOICE_PREFS,
    scope: "device",
    storage: "localStorage",
    key: SHIP_VOICE_PREFS_KEY,
    settingsTab: "audio",
    aiGated: false,
  },
  {
    id: "sound_pack_prefs",
    label: "Sound Packs & UI Audio",
    description:
      "Active notification sound pack, UI feedback sounds, ambient music, and volume.",
    type: "object",
    defaultValue: DEFAULT_SOUND_ENGINE_PREFS,
    scope: "device",
    storage: "localStorage",
    key: SOUND_PREFS_KEY,
    settingsTab: "audio",
    aiGated: false,
  },
  {
    id: "toast_muted_categories",
    label: "Muted Toast Categories",
    description: "Notification event categories silenced from toast alerts.",
    type: "string[]",
    defaultValue: [],
    scope: "device",
    storage: "localStorage",
    key: TOAST_MUTED_KEY,
    settingsTab: "audio",
    aiGated: false,
  },

  // ---- Keybinds (localStorage) ----
  {
    id: "tab_keybinds",
    label: "Workspace Tab Keybinds",
    description: "Keyboard shortcuts for switching between YKE Network workspaces.",
    type: "object",
    defaultValue: DEFAULT_TAB_KEYBINDS,
    scope: "device",
    storage: "localStorage",
    key: TAB_KEYBINDS_KEY,
    settingsTab: "keybinds",
    aiGated: false,
  },

  // ---- Journals & Status (app_settings + localStorage) ----
  {
    id: "local_only_mode",
    label: "Hard Local-Only Mode",
    description:
      "Blocks all outbound cloud sync and external API calls, keeping YKE Network air-gapped.",
    type: "boolean",
    defaultValue: false,
    scope: "device",
    storage: "app_settings",
    key: "local_only_mode",
    settingsTab: "general",
    aiGated: false,
  },
  {
    id: "auto_follow_ingame_system",
    label: "Follow My In-Game System",
    description:
      "Automatically switch the active managed system when your journal records a jump.",
    type: "boolean",
    defaultValue: false,
    scope: "device",
    storage: "localStorage",
    key: AUTO_FOLLOW_KEY,
    settingsTab: "general",
    aiGated: false,
  },
  {
    id: "map_preferred_system_view",
    label: "Preferred System Map View",
    description: "Default system map representation (3D Map or 2D Orrery).",
    type: "enum",
    defaultValue: "map3d" as PreferredSystemMap,
    options: ["map3d", "orrery2d"],
    scope: "device",
    storage: "localStorage",
    key: PREFERRED_SYSTEM_MAP_KEY,
    settingsTab: "general",
    aiGated: false,
  },
  {
    id: "map_zoom_out_step_up",
    label: "Map Zoom-Out Step-Up",
    description: "Step up to the parent map scale when zooming all the way out.",
    type: "boolean",
    defaultValue: false,
    scope: "device",
    storage: "localStorage",
    key: ZOOM_OUT_STEP_UP_KEY,
    settingsTab: "general",
    aiGated: false,
  },
  {
    id: "galaxy_center_on_click",
    label: "Galaxy Map: Center on Click",
    description:
      "Smoothly glide the Galactic Map camera to center on a star system whenever you click it.",
    type: "boolean",
    defaultValue: true,
    scope: "device",
    storage: "localStorage",
    key: GALAXY_CENTER_ON_CLICK_KEY,
    settingsTab: "general",
    aiGated: false,
  },
  {
    id: "npc_registry_share",
    label: "Share NPC Encounters",
    description: "Share locally scanned NPC encounters with YTEC cloud sync.",
    type: "boolean",
    defaultValue: false,
    scope: "device",
    storage: "app_settings",
    key: "npc_registry_share",
    settingsTab: "general",
    aiGated: false,
  },
  {
    id: "npc_registry_include_role_npcs",
    label: "Include Role NPCs",
    description: "Include System Authority and role-prefixed NPCs in the NPC registry.",
    type: "boolean",
    defaultValue: false,
    scope: "device",
    storage: "app_settings",
    key: "npc_registry_include_role_npcs",
    settingsTab: "general",
    aiGated: false,
  },
  {
    id: "npc_registry_cooldown_min",
    label: "NPC Re-Scan Cooldown (minutes)",
    description: "Minimum minutes between logging repeated scans of the same NPC.",
    type: "number",
    defaultValue: 15,
    scope: "device",
    storage: "app_settings",
    key: "npc_registry_cooldown_min",
    settingsTab: "general",
    aiGated: false,
  },

  // ---- YTEC Cloud (app_settings) ----
  {
    id: "telemetry_privacy_mode",
    label: "Telemetry Privacy Mode",
    description:
      "Controls whether live flight presence is shared with YTEC (off, docked only, or live).",
    type: "enum",
    defaultValue: "live_telemetry",
    options: ["off", "docked_only", "live_telemetry"],
    scope: "device",
    storage: "app_settings",
    key: "telemetry_privacy_mode",
    settingsTab: "cloud",
    aiGated: false,
  },
  {
    id: "capi_poll_minutes",
    label: "Frontier cAPI Poll Interval (minutes)",
    description: "Interval in minutes between Frontier Companion API refreshes.",
    type: "number",
    defaultValue: 15,
    scope: "device",
    storage: "app_settings",
    key: "capi_poll_minutes",
    settingsTab: "cloud",
    aiGated: false,
  },

  // ---- AI Core / Zero-AI Mode (app_settings, per-account) ----
  {
    id: "ai_core_enabled",
    label: "AI Core (Zero-AI Master Switch)",
    description:
      "Single per-account master switch enabling local Nadir AI sidecar and AI surfaces.",
    type: "boolean",
    defaultValue: false,
    scope: "account",
    storage: "app_settings",
    keyFor: (uid) => `ai_core:enabled:${normUid(uid)}`,
    settingsTab: "ai",
    aiGated: false,
  },
  {
    id: "ai_core_compute_mode",
    label: "AI Core Compute Backend",
    description: "Inference backend for the local Nadir sidecar (CPU or Vulkan GPU).",
    type: "enum",
    defaultValue: "cpu",
    options: ["cpu", "vulkan"],
    scope: "account",
    storage: "app_settings",
    keyFor: (uid) => `ai_core:compute_mode:${normUid(uid)}`,
    settingsTab: "ai",
    aiGated: true,
  },

  // ---- Keybinds & Navigation (localStorage) ----
  {
    id: "nav_mouse_history_prefs",
    label: "Mouse 4 / Mouse 5 Navigation History",
    description:
      "Browser-style Back & Forward navigation using Mouse 4/5, Alt+Left/Right, scroll restoration, and optional TitleBar arrows.",
    type: "object",
    defaultValue: DEFAULT_NAV_HISTORY_PREFS,
    scope: "device",
    storage: "localStorage",
    key: NAV_HISTORY_PREFS_KEY,
    settingsTab: "keybinds",
    aiGated: false,
  },
  // ---- Diagnostics / Control Bridge (app_settings, per-account) ----
  {
    id: "control_bridge_enabled",
    label: "Local Control Bridge Enabled",
    description:
      "Opt-in localhost bridge for external automation tools (strictly OFF by default per account).",
    type: "boolean",
    defaultValue: false,
    scope: "account",
    storage: "app_settings",
    keyFor: (uid) => `control_bridge:enabled:${normUid(uid)}`,
    settingsTab: "diagnostics",
    aiGated: false,
  },
  {
    id: "control_bridge_port",
    label: "Local Control Bridge Port",
    description: "Localhost TCP port for the opt-in Control Bridge (default 47321).",
    type: "number",
    defaultValue: 47321,
    scope: "account",
    storage: "app_settings",
    keyFor: (uid) => `control_bridge:port:${normUid(uid)}`,
    settingsTab: "diagnostics",
    aiGated: false,
  },
] as const;

const REGISTRY_BY_ID = new Map<string, ConfigPreferenceDescriptor>(
  CONFIG_REGISTRY.map((entry) => [entry.id, entry])
);

export function getConfigDescriptor(
  id: string
): ConfigPreferenceDescriptor | undefined {
  return REGISTRY_BY_ID.get(id);
}

export function resolveConfigKey(
  desc: ConfigPreferenceDescriptor,
  userId?: string
): string {
  if (desc.keyFor) return desc.keyFor(normUid(userId));
  if (desc.key) return desc.key;
  throw new Error(`Config descriptor "${desc.id}" has neither key nor keyFor`);
}

export function readLocalConfigValue(id: string, userId?: string): unknown {
  const desc = REGISTRY_BY_ID.get(id);
  if (!desc || desc.storage !== "localStorage") {
    throw new Error(`Unknown localStorage config id: ${id}`);
  }
  const uid = normUid(userId);
  switch (id) {
    case "ui_typeface":
      return loadTypefacePref();
    case "ui_palette":
      return loadAccountUiPrefs(uid).palette;
    case "ui_hidden_workspaces":
      return loadAccountUiPrefs(uid).hiddenWorkspaces;
    case "display_profiles":
      return loadDisplayProfiles();
    case "ui_scale": {
      try {
        const raw =
          typeof window !== "undefined"
            ? window.localStorage.getItem("relic.ui.scale")
            : null;
        if (!raw) return 1;
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? clampUiZoom(parsed) : 1;
      } catch {
        return 1;
      }
    }
    case "ui_nav_collapsed": {
      try {
        const raw =
          typeof window !== "undefined"
            ? window.localStorage.getItem("relic.ui.navCollapsed")
            : null;
        return raw === null ? false : raw === "1";
      } catch {
        return false;
      }
    }
    case "ui_inspector_open": {
      try {
        const raw =
          typeof window !== "undefined"
            ? window.localStorage.getItem("relic.ui.inspectorOpen")
            : null;
        return raw === null ? true : raw === "1";
      } catch {
        return true;
      }
    }
    case "ui_status_strip_collapsed":
      return loadStatusStripCollapsed();
    case "tab_keybinds":
      return loadTabKeybinds();
    case "nav_mouse_history_prefs":
      return loadNavHistoryPrefs();
    case "ship_voice_prefs":
      return loadShipVoicePrefs();
    case "sound_pack_prefs":
      return loadSoundEnginePrefs();
    case "toast_muted_categories": {
      try {
        const raw =
          typeof window !== "undefined"
            ? window.localStorage.getItem(TOAST_MUTED_KEY)
            : null;
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    case "map_preferred_system_view":
      return loadPreferredSystemMap();
    case "map_zoom_out_step_up":
      return loadZoomOutStepUpPref();
    case "galaxy_center_on_click":
      return loadGalaxyCenterOnClickPref();
    case "auto_follow_ingame_system": {
      try {
        const raw =
          typeof window !== "undefined"
            ? window.localStorage.getItem(AUTO_FOLLOW_KEY)
            : null;
        return raw === "1" || raw === "true";
      } catch {
        return false;
      }
    }
    default:
      return desc.defaultValue;
  }
}

export function writeLocalConfigValue(
  id: string,
  value: unknown,
  userId?: string
): unknown {
  const desc = REGISTRY_BY_ID.get(id);
  if (!desc || desc.storage !== "localStorage") {
    throw new Error(`Unknown localStorage config id: ${id}`);
  }
  const uid = normUid(userId);
  switch (id) {
    case "ui_typeface":
      return saveTypefacePref(normalizeTypefaceId(value));
    case "ui_palette": {
      const current = loadAccountUiPrefs(uid);
      const nextPalette = UI_ACCENT_PALETTES.some((p) => p.id === value)
        ? (value as UiAccentPaletteId)
        : "fusion";
      saveAccountUiPrefs(uid, { ...current, palette: nextPalette });
      return nextPalette;
    }
    case "ui_hidden_workspaces": {
      const current = loadAccountUiPrefs(uid);
      const nextHidden = Array.isArray(value)
        ? (value.filter((x): x is NavSection => typeof x === "string") as NavSection[])
        : [];
      saveAccountUiPrefs(uid, { ...current, hiddenWorkspaces: nextHidden });
      return nextHidden;
    }
    case "ui_scale": {
      const clamped = clampUiZoom(Number(value));
      if (typeof window !== "undefined") {
        window.localStorage.setItem("relic.ui.scale", String(clamped));
      }
      return clamped;
    }
    case "ui_nav_collapsed": {
      const b = Boolean(value);
      if (typeof window !== "undefined") {
        window.localStorage.setItem("relic.ui.navCollapsed", b ? "1" : "0");
      }
      return b;
    }
    case "ui_inspector_open": {
      const b = Boolean(value);
      if (typeof window !== "undefined") {
        window.localStorage.setItem("relic.ui.inspectorOpen", b ? "1" : "0");
      }
      return b;
    }
    case "ui_status_strip_collapsed": {
      const b = Boolean(value);
      saveStatusStripCollapsed(b);
      return b;
    }
    case "tab_keybinds": {
      const cfg = (value && typeof value === "object"
        ? value
        : DEFAULT_TAB_KEYBINDS) as TabKeybindConfig;
      saveTabKeybinds(cfg);
      return loadTabKeybinds();
    }
    case "nav_mouse_history_prefs": {
      const norm = normalizeNavHistoryPrefs(value);
      return saveNavHistoryPrefs(norm);
    }
    case "ship_voice_prefs": {
      const norm = normalizeShipVoicePrefs(value);
      saveShipVoicePrefs(norm);
      return norm;
    }
    case "sound_pack_prefs": {
      const merged = {
        ...loadSoundEnginePrefs(),
        ...(value && typeof value === "object" ? (value as Partial<SoundEnginePrefs>) : {}),
      };
      saveSoundEnginePrefs(merged);
      return loadSoundEnginePrefs();
    }
    case "toast_muted_categories": {
      const arr = Array.isArray(value)
        ? value.filter((x): x is string => typeof x === "string")
        : [];
      if (typeof window !== "undefined") {
        window.localStorage.setItem(TOAST_MUTED_KEY, JSON.stringify(arr));
      }
      return arr;
    }
    case "map_preferred_system_view": {
      const next: PreferredSystemMap = value === "orrery2d" ? "orrery2d" : "map3d";
      savePreferredSystemMap(next);
      return next;
    }
    case "map_zoom_out_step_up": {
      const b = Boolean(value);
      saveZoomOutStepUpPref(b);
      return b;
    }
    case "galaxy_center_on_click": {
      const b = Boolean(value);
      saveGalaxyCenterOnClickPref(b);
      return b;
    }
    case "auto_follow_ingame_system": {
      const b = Boolean(value);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(AUTO_FOLLOW_KEY, b ? "1" : "0");
      }
      return b;
    }
    case "display_profiles": {
      if (typeof window !== "undefined" && value && typeof value === "object") {
        window.localStorage.setItem(
          DISPLAY_PROFILES_STORAGE_KEY,
          JSON.stringify(value)
        );
      }
      return loadDisplayProfiles();
    }
    default:
      throw new Error(`Unsupported localStorage write for config id: ${id}`);
  }
}

export async function readAllConfigValues(
  userId?: string
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const desc of CONFIG_REGISTRY) {
    if (desc.storage === "localStorage") {
      out[desc.id] = readLocalConfigValue(desc.id, userId);
    }
  }
  const backendIds = CONFIG_REGISTRY.filter((d) => d.storage === "app_settings").map(
    (d) => d.id
  );
  const backendValues = await getConfigValues(backendIds);
  for (const desc of CONFIG_REGISTRY) {
    if (desc.storage === "app_settings") {
      out[desc.id] =
        desc.id in backendValues ? backendValues[desc.id] : desc.defaultValue;
    }
  }
  return out;
}

export async function writeConfigValue(
  id: string,
  value: unknown,
  userId?: string
): Promise<unknown> {
  const desc = REGISTRY_BY_ID.get(id);
  if (!desc) {
    throw new Error(`Unknown config id: ${id}`);
  }
  if (desc.storage === "localStorage") {
    return writeLocalConfigValue(id, value, userId);
  }
  return setConfigValue(id, value);
}

export function filterConfigRegistry(
  query: string,
  opts?: { includeAiTab?: boolean; aiEnabled?: boolean }
): ConfigPreferenceDescriptor[] {
  const includeAiTab = opts?.includeAiTab ?? true;
  const aiEnabled = opts?.aiEnabled ?? true;
  const needle = query.trim().toLowerCase();

  return CONFIG_REGISTRY.filter((entry) => {
    if (entry.settingsTab === "ai" && !includeAiTab) return false;
    if (entry.aiGated && !aiEnabled) return false;
    if (!needle) return true;
    const tabLabel = SETTINGS_TAB_LABELS[entry.settingsTab].toLowerCase();
    const scopeLabel = SCOPE_LABELS[entry.scope].toLowerCase();
    return (
      entry.label.toLowerCase().includes(needle) ||
      entry.description.toLowerCase().includes(needle) ||
      entry.id.toLowerCase().includes(needle) ||
      tabLabel.includes(needle) ||
      scopeLabel.includes(needle)
    );
  });
}

export function groupConfigByTab(
  entries: readonly ConfigPreferenceDescriptor[]
): Array<{ tab: SettingsTabId; label: string; items: ConfigPreferenceDescriptor[] }> {
  const tabOrder: SettingsTabId[] = [
    "appearance",
    "audio",
    "keybinds",
    "general",
    "cloud",
    "ai",
    "baseline",
    "diagnostics",
  ];
  const map = new Map<SettingsTabId, ConfigPreferenceDescriptor[]>();
  for (const e of entries) {
    const list = map.get(e.settingsTab) ?? [];
    list.push(e);
    map.set(e.settingsTab, list);
  }
  return tabOrder
    .filter((tab) => (map.get(tab)?.length ?? 0) > 0)
    .map((tab) => ({
      tab,
      label: SETTINGS_TAB_LABELS[tab],
      items: map.get(tab)!,
    }));
}
