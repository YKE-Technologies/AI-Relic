import type { NavSection } from "./types";

export type UiAccentPaletteId = "fusion" | "amber" | "crimson" | "emerald";

export interface UiAccentPalette {
  id: UiAccentPaletteId;
  name: string;
  hex: string;
  hiHex: string;
  rgb: string;
  barClass: string;
  textClass: string;
  hint: string;
}

export const UI_ACCENT_PALETTES: readonly UiAccentPalette[] = [
  {
    id: "fusion",
    name: "Fusion Blue",
    hex: "#3B9EFF",
    hiHex: "#6CC6FF",
    rgb: "59, 158, 255",
    barClass: "bg-[#3B9EFF]",
    textClass: "text-[#6CC6FF]",
    hint: "Canonical YTEC containment blue",
  },
  {
    id: "amber",
    name: "Cockpit Amber",
    hex: "#D99B38",
    hiHex: "#F5C97B",
    rgb: "217, 155, 56",
    barClass: "bg-[#D99B38]",
    textClass: "text-[#F5C97B]",
    hint: "Classic Elite HUD amber",
  },
  {
    id: "crimson",
    name: "Thermal Crimson",
    hex: "#D93848",
    hiHex: "#F04E5E",
    rgb: "217, 56, 72",
    barClass: "bg-[#D93848]",
    textClass: "text-[#F04E5E]",
    hint: "Blackbody containment crimson",
  },
  {
    id: "emerald",
    name: "Survey Emerald",
    hex: "#4FB39A",
    hiHex: "#76D7BE",
    rgb: "79, 179, 154",
    barClass: "bg-[#4FB39A]",
    textClass: "text-[#76D7BE]",
    hint: "Cartographic landable emerald",
  },
];

export const HIDEABLE_WORKSPACES: ReadonlyArray<{
  id: NavSection;
  label: string;
}> = [
  { id: "orrery2d", label: "2D Orrery" },
  { id: "planetary", label: "Planetary" },
  { id: "mining", label: "Mining" },
  { id: "carriers", label: "Carriers" },
  { id: "commodities", label: "Commodities" },
  { id: "economy", label: "Overview" },
  { id: "factions", label: "Factions" },
  { id: "territory", label: "Territory" },
  { id: "galnet", label: "GalNet" },
  { id: "comms", label: "Comms" },
  { id: "gallery", label: "Gallery" },
];

export interface AccountUiPrefs {
  palette: UiAccentPaletteId;
  hiddenWorkspaces: NavSection[];
}

const DEFAULT_PREFS: AccountUiPrefs = {
  palette: "fusion",
  hiddenWorkspaces: [],
};

const listeners = new Set<() => void>();

function storageKey(userId: string): string {
  return `ai-relic:ui-prefs:v1:${userId || "local:default"}`;
}

export function loadAccountUiPrefs(userId: string): AccountUiPrefs {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return { ...DEFAULT_PREFS, hiddenWorkspaces: [] };
    const parsed = JSON.parse(raw) as Partial<AccountUiPrefs>;
    const validPalette = UI_ACCENT_PALETTES.some((p) => p.id === parsed.palette)
      ? (parsed.palette as UiAccentPaletteId)
      : "fusion";
    const hidden = Array.isArray(parsed.hiddenWorkspaces)
      ? parsed.hiddenWorkspaces.filter((x): x is NavSection => typeof x === "string")
      : [];
    return { palette: validPalette, hiddenWorkspaces: hidden };
  } catch {
    return { ...DEFAULT_PREFS, hiddenWorkspaces: [] };
  }
}

export function saveAccountUiPrefs(userId: string, prefs: AccountUiPrefs): void {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
  applyUiPaletteToDocument(prefs.palette);
  for (const fn of listeners) fn();
}

export function subscribeAccountUiPrefs(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getPaletteSpec(id: UiAccentPaletteId): UiAccentPalette {
  return UI_ACCENT_PALETTES.find((p) => p.id === id) ?? UI_ACCENT_PALETTES[0];
}

export function applyUiPaletteToDocument(palette: UiAccentPaletteId): void {
  if (typeof document === "undefined") return;
  const spec = getPaletteSpec(palette);
  const root = document.documentElement;
  root.setAttribute("data-ui-palette", spec.id);
  root.style.setProperty("--relic-accent", spec.hex);
  root.style.setProperty("--relic-accent-hi", spec.hiHex);
  root.style.setProperty("--relic-accent-rgb", spec.rgb);
  root.style.accentColor = spec.hex;
}
