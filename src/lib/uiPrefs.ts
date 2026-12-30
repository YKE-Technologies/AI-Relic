import type {
  DisplayInfo,
  DisplayProfile,
  NavRailMode,
  NavSection,
  TableLayoutMode,
  UiDensityMode,
} from "./types";
import {
  applyCockpitCursorToDocument,
  normalizeCockpitCursorStyle,
  type CockpitCursorStyleId,
} from "./cursors/cockpitCursors";

export const UI_ZOOM_MIN = 0.75;
export const UI_ZOOM_MAX = 2.0;
export const UI_ZOOM_STEPS: readonly number[] = [
  0.75, 0.85, 0.9, 1, 1.1, 1.25, 1.4, 1.5, 1.75, 2,
];

export function clampUiZoom(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.round(Math.min(UI_ZOOM_MAX, Math.max(UI_ZOOM_MIN, scale)) * 100) / 100;
}

export function stepUiZoom(current: number, delta: -1 | 1): number {
  const safe = clampUiZoom(current);
  let idx = UI_ZOOM_STEPS.findIndex((v) => Math.abs(v - safe) < 0.02);
  if (idx === -1) {
    idx = UI_ZOOM_STEPS.reduce(
      (best, v, i) =>
        Math.abs(v - safe) < Math.abs(UI_ZOOM_STEPS[best] - safe) ? i : best,
      3
    );
  }
  return UI_ZOOM_STEPS[Math.min(UI_ZOOM_STEPS.length - 1, Math.max(0, idx + delta))];
}

export function filterCompletedManifestRows<T extends { rawRemaining: number }>(
  rows: readonly T[],
  hideCompleted: boolean
): T[] {
  if (!hideCompleted) return [...rows];
  return rows.filter((r) => r.rawRemaining > 0);
}

export type UiAccentPaletteId =
  | "fusion"
  | "amber"
  | "contrast"
  | "crimson"
  | "emerald";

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
    name: "Containment Monochrome",
    hex: "#3B9EFF",
    hiHex: "#6CC6FF",
    rgb: "59, 158, 255",
    barClass: "bg-[#3B9EFF]",
    textClass: "text-[#6CC6FF]",
    hint: "Default chassis with Fusion Blue accent",
  },
  {
    id: "amber",
    name: "Elite Amber HUD",
    hex: "#D99B38",
    hiHex: "#F5C97B",
    rgb: "217, 155, 56",
    barClass: "bg-[#D99B38]",
    textClass: "text-[#F5C97B]",
    hint: "Classic Elite HUD amber",
  },
  {
    id: "contrast",
    name: "Deep-Space High Contrast",
    hex: "#3B9EFF",
    hiHex: "#6CC6FF",
    rgb: "59, 158, 255",
    barClass: "bg-[#3B9EFF]",
    textClass: "text-[#6CC6FF]",
    hint: "Brighter labels and hairlines for dark-room and tablet play",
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
  { id: "missions", label: "Missions" },
  { id: "passengers", label: "Passengers" },
  { id: "trade", label: "Trade" },
  { id: "orrery2d", label: "2D Orrery" },
  { id: "planetary", label: "Planetary" },
  { id: "planning", label: "Planning" },
  { id: "hauling", label: "Hauling" },
  { id: "mining", label: "Mining" },
  { id: "engineering", label: "Engineering" },
  { id: "carriers", label: "Carriers" },
  { id: "commodities", label: "Commodities" },
  { id: "economy", label: "Overview" },
  { id: "factions", label: "Factions" },
  { id: "territory", label: "Territory" },
  { id: "galnet", label: "GalNet" },
  { id: "comms", label: "Forums" },
  { id: "gallery", label: "Gallery" },
];

export type UiExperimentalThemeId =
  | "obsidian-glass"
  | "ion-wake"
  | "ember-flight-deck"
  | "graphite-horizon"
  | "verdant-survey"
  | "neon-overdrive"
  | "synth-horizon"
  | "california-salvage"
  | "astral-observatory"
  | "zaonce-exchange";

export type HudFrameMode = "off" | "minimal" | "tactical";
export type UiMotionMode = "system" | "reduced";

export const DEFAULT_GLOW_INTENSITY = 45;
export const DEFAULT_SCANLINE_INTENSITY = 0;
export const DEFAULT_HUD_FRAME: HudFrameMode = "minimal";
export const DEFAULT_MOTION_MODE: UiMotionMode = "system";

const VALID_HUD_FRAMES: readonly HudFrameMode[] = ["off", "minimal", "tactical"];
const VALID_MOTION_MODES: readonly UiMotionMode[] = ["system", "reduced"];

export interface UiExperimentalTheme {
  id: UiExperimentalThemeId;
  name: string;
  hint: string;
  accentHex: string;
  secondaryHex: string;
  surfaceHex: string;
  /** Plan 85: separates promoted Signature cockpit themes from stylized Experimental themes. */
  tier: "signature" | "experimental";
}

export const UI_EXPERIMENTAL_THEMES: readonly UiExperimentalTheme[] = [
  {
    id: "obsidian-glass",
    name: "Obsidian Glass",
    hint: "Frosted shell chrome, specular panel edge & soft ambient depth",
    accentHex: "#7FB8FF",
    secondaryHex: "#B8C4D9",
    surfaceHex: "#12151D",
    tier: "signature",
  },
  {
    id: "ion-wake",
    name: "Ion Wake",
    hint: "Directional cyan header wash, indigo canvas atmosphere & active edge glow",
    accentHex: "#38D9F5",
    secondaryHex: "#6E8CFF",
    surfaceHex: "#0B1220",
    tier: "signature",
  },
  {
    id: "ember-flight-deck",
    name: "Ember Flight Deck",
    hint: "Top-lit warm amber panels, cool-ice focus cues & subtle canvas vignette",
    accentHex: "#F0A23A",
    secondaryHex: "#7CC4FA",
    surfaceHex: "#15100B",
    tier: "signature",
  },
  {
    id: "graphite-horizon",
    name: "Graphite Horizon",
    hint: "Brushed titanium sheen, neutral multi-layer shadow & specular top borders",
    accentHex: "#DBE4F0",
    secondaryHex: "#8FA4B8",
    surfaceHex: "#141619",
    tier: "signature",
  },
  {
    id: "verdant-survey",
    name: "Verdant Survey",
    hint: "Cartographic mesh, brass KPI rail & seafoam survey instrumentation",
    accentHex: "#4FD1C5",
    secondaryHex: "#D6C27A",
    surfaceHex: "#0C1512",
    tier: "experimental",
  },
  {
    id: "neon-overdrive",
    name: "Neon Overdrive",
    hint: "Cyberpunk deep-slate chassis with electric cyan & crimson tactical highlights",
    accentHex: "#2DE2E6",
    secondaryHex: "#FF3864",
    surfaceHex: "#0E1320",
    tier: "experimental",
  },
  {
    id: "synth-horizon",
    name: "Synth Horizon",
    hint: "Vaporwave deep-indigo terminal with pastel cyan-mint & magenta atmosphere",
    accentHex: "#70F0FF",
    secondaryHex: "#FF6EC7",
    surfaceHex: "#130E24",
    tier: "experimental",
  },
  {
    id: "california-salvage",
    name: "California Salvage",
    hint: "Containment charcoal with platinum controls & Wien blackbody KPI spectrum rim",
    accentHex: "#DCE6F5",
    secondaryHex: "#D99B38",
    surfaceHex: "#101218",
    tier: "signature",
  },
  {
    id: "astral-observatory",
    name: "Astral Observatory",
    hint: "Midnight indigo astrometry deck with celestial brass rules & starlight controls",
    accentHex: "#5CAEFF",
    secondaryHex: "#E5C17B",
    surfaceHex: "#0C1022",
    tier: "signature",
  },
  {
    id: "zaonce-exchange",
    name: "Zaonce Exchange",
    hint: "Institutional slate order-book terminal with ivory numerals & exchange cobalt",
    accentHex: "#64A4FF",
    secondaryHex: "#B8C3D6",
    surfaceHex: "#11161F",
    tier: "signature",
  },
];

export function resolveExperimentalThemeId(
  value: unknown
): UiExperimentalThemeId | null {
  if (typeof value !== "string") return null;
  return UI_EXPERIMENTAL_THEMES.some((t) => t.id === value)
    ? (value as UiExperimentalThemeId)
    : null;
}

export function getExperimentalThemeSpec(
  id: UiExperimentalThemeId
): UiExperimentalTheme {
  return (
    UI_EXPERIMENTAL_THEMES.find((t) => t.id === id) ?? UI_EXPERIMENTAL_THEMES[0]
  );
}

export interface AccountUiPrefs {
  palette: UiAccentPaletteId;
  hiddenWorkspaces: NavSection[];
  experimentalTheme?: UiExperimentalThemeId | null;
  glowIntensity?: number;
  scanlineIntensity?: number;
  hudFrame?: HudFrameMode;
  motion?: UiMotionMode;
  customAccentHex?: string | null;
  cursorStyle?: CockpitCursorStyleId;
}

export interface AccentContrastResult {
  valid: boolean;
  inputHex: string;
  clampedHex: string;
  wasClamped: boolean;
  hiHex: string;
  rgb: string;
  actionText: "#070a10" | "#f4f7fc";
  contrastOnSurface: number;
  actionContrast: number;
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return null;
  return [
    parseInt(m[1].slice(0, 2), 16),
    parseInt(m[1].slice(2, 4), 16),
    parseInt(m[1].slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatioRgb(a: [number, number, number], b: [number, number, number]): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function rgbToHsl([r, g, b]: [number, number, number]): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb([h, s, l]: [number, number, number]): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

const DARK_INK_RGB: [number, number, number] = [7, 10, 16];
const LIGHT_INK_RGB: [number, number, number] = [244, 247, 252];

function bestActionText(rgb: [number, number, number]): {
  text: "#070a10" | "#f4f7fc";
  ratio: number;
} {
  const darkCr = contrastRatioRgb(rgb, DARK_INK_RGB);
  const lightCr = contrastRatioRgb(rgb, LIGHT_INK_RGB);
  return darkCr >= lightCr
    ? { text: "#070a10", ratio: darkCr }
    : { text: "#f4f7fc", ratio: lightCr };
}

/**
 * Plan 74 §7 & D9: Validates a custom accent hex against the active panel surface
 * (>= 3.0:1) and primary action text (>= 7.0:1), clamping luminance to the nearest
 * D9-compliant shade of the same hue if needed.
 */
export function validateAccentContrast(
  hex: string,
  surfaceHex = "#101218"
): AccentContrastResult {
  const parsed = parseHexRgb(hex);
  const surface = parseHexRgb(surfaceHex) ?? [16, 18, 24];
  if (!parsed) {
    return {
      valid: false,
      inputHex: hex,
      clampedHex: "#3b9eff",
      wasClamped: true,
      hiHex: "#6cc6ff",
      rgb: "59, 158, 255",
      actionText: "#070a10",
      contrastOnSurface: contrastRatioRgb([59, 158, 255], surface),
      actionContrast: contrastRatioRgb([59, 158, 255], DARK_INK_RGB),
    };
  }

  const normInput = rgbToHex(parsed[0], parsed[1], parsed[2]);
  let candidate: [number, number, number] = parsed;
  let onSurface = contrastRatioRgb(candidate, surface);
  let act = bestActionText(candidate);
  let wasClamped = false;

  if (onSurface < 3.0 || act.ratio < 7.0) {
    wasClamped = true;
    const [h, s, startL] = rgbToHsl(parsed);
    let best: [number, number, number] | null = null;
    let bestDist = Infinity;
    for (let step = 20; step <= 92; step += 1) {
      const l = step / 100;
      const rgb = hslToRgb([h, Math.max(s, 0.35), l]);
      const crSurf = contrastRatioRgb(rgb, surface);
      const crAct = bestActionText(rgb);
      if (crSurf >= 3.0 && crAct.ratio >= 7.0) {
        const dist = Math.abs(l - startL);
        if (dist < bestDist) {
          bestDist = dist;
          best = rgb;
        }
      }
    }
    candidate = best ?? [112, 240, 255];
    onSurface = contrastRatioRgb(candidate, surface);
    act = bestActionText(candidate);
  }

  const clampedHex = rgbToHex(candidate[0], candidate[1], candidate[2]);
  const hiRgb: [number, number, number] = [
    Math.min(255, Math.round(candidate[0] + (255 - candidate[0]) * 0.28)),
    Math.min(255, Math.round(candidate[1] + (255 - candidate[1]) * 0.28)),
    Math.min(255, Math.round(candidate[2] + (255 - candidate[2]) * 0.28)),
  ];

  return {
    valid: true,
    inputHex: normInput,
    clampedHex,
    wasClamped,
    hiHex: rgbToHex(hiRgb[0], hiRgb[1], hiRgb[2]),
    rgb: `${candidate[0]}, ${candidate[1]}, ${candidate[2]}`,
    actionText: act.text,
    contrastOnSurface: Math.round(onSurface * 100) / 100,
    actionContrast: Math.round(act.ratio * 100) / 100,
  };
}

/**
 * Plan 85 M85.1: Chromatic Separation Contract.
 *
 * Uses weighted redmean perceptual RGB distance ([0..765]) to verify that a theme's
 * interactive accent stays visually distinct from the fixed telemetry status channels
 * (complete/profit, active/caution, warning, critical/deficit).
 */
export const CHROMATIC_SEPARATION_FLOOR = 110;

export interface ChromaticStatusChannels {
  complete: string;
  active: string;
  warning: string;
  critical: string;
}

export const DEFAULT_STATUS_CHANNELS: ChromaticStatusChannels = {
  complete: "#4fb39a",
  active: "#d99b38",
  warning: "#f04e5e",
  critical: "#ff4d5e",
};

export interface ChromaticChannelDistance {
  channel: keyof ChromaticStatusChannels;
  statusHex: string;
  distance: number;
  collides: boolean;
}

export interface ChromaticSeparationResult {
  ok: boolean;
  minDistance: number;
  channels: ChromaticChannelDistance[];
  collisions: ChromaticChannelDistance[];
}

function redmeanDistanceRgb(
  a: [number, number, number],
  b: [number, number, number]
): number {
  const rMean = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr +
      4 * dg * dg +
      (2 + (255 - rMean) / 256) * db * db
  );
}

export function auditThemeChromaticSeparation(
  accentHex: string,
  statusChannels: Partial<ChromaticStatusChannels> = {},
  floor = CHROMATIC_SEPARATION_FLOOR
): ChromaticSeparationResult {
  const accentRgb = parseHexRgb(accentHex) ?? [59, 158, 255];
  const merged: ChromaticStatusChannels = {
    complete: statusChannels.complete ?? DEFAULT_STATUS_CHANNELS.complete,
    active: statusChannels.active ?? DEFAULT_STATUS_CHANNELS.active,
    warning: statusChannels.warning ?? DEFAULT_STATUS_CHANNELS.warning,
    critical: statusChannels.critical ?? DEFAULT_STATUS_CHANNELS.critical,
  };
  const keys: Array<keyof ChromaticStatusChannels> = [
    "complete",
    "active",
    "warning",
    "critical",
  ];
  const channels: ChromaticChannelDistance[] = keys.map((channel) => {
    const statusHex = merged[channel];
    const statusRgb = parseHexRgb(statusHex) ?? [128, 128, 128];
    const distance = Math.round(redmeanDistanceRgb(accentRgb, statusRgb) * 10) / 10;
    return {
      channel,
      statusHex,
      distance,
      collides: distance < floor,
    };
  });
  const collisions = channels.filter((c) => c.collides);
  const minDistance = channels.reduce(
    (min, c) => (c.distance < min ? c.distance : min),
    Infinity
  );
  return {
    ok: collisions.length === 0,
    minDistance,
    channels,
    collisions,
  };
}

function clampPct(val: unknown, fallback: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.round(Math.min(100, Math.max(0, val)));
}

function sanitizeCustomAccent(val: unknown): string | null {
  if (typeof val !== "string" || !val.trim()) return null;
  const parsed = parseHexRgb(val);
  return parsed ? rgbToHex(parsed[0], parsed[1], parsed[2]) : null;
}

const DEFAULT_PREFS: AccountUiPrefs = {
  palette: "fusion",
  hiddenWorkspaces: [],
  experimentalTheme: null,
  glowIntensity: DEFAULT_GLOW_INTENSITY,
  scanlineIntensity: DEFAULT_SCANLINE_INTENSITY,
  hudFrame: DEFAULT_HUD_FRAME,
  motion: DEFAULT_MOTION_MODE,
  customAccentHex: null,
  cursorStyle: "os",
};

const listeners = new Set<() => void>();

function storageKey(userId: string): string {
  return `ai-relic:ui-prefs:v1:${userId || "local:default"}`;
}

function normalizePrefs(parsed: Partial<AccountUiPrefs>): AccountUiPrefs {
  const validPalette = UI_ACCENT_PALETTES.some((p) => p.id === parsed.palette)
    ? (parsed.palette as UiAccentPaletteId)
    : "fusion";
  const hidden = Array.isArray(parsed.hiddenWorkspaces)
    ? parsed.hiddenWorkspaces.filter((x): x is NavSection => typeof x === "string")
    : [];
  const experimentalTheme = resolveExperimentalThemeId(parsed.experimentalTheme);
  const glowIntensity = clampPct(parsed.glowIntensity, DEFAULT_GLOW_INTENSITY);
  const scanlineIntensity = clampPct(parsed.scanlineIntensity, DEFAULT_SCANLINE_INTENSITY);
  const hudFrame = VALID_HUD_FRAMES.includes(parsed.hudFrame as HudFrameMode)
    ? (parsed.hudFrame as HudFrameMode)
    : DEFAULT_HUD_FRAME;
  const motion = VALID_MOTION_MODES.includes(parsed.motion as UiMotionMode)
    ? (parsed.motion as UiMotionMode)
    : DEFAULT_MOTION_MODE;
  const customAccentHex = sanitizeCustomAccent(parsed.customAccentHex);
  const cursorStyle = normalizeCockpitCursorStyle(parsed.cursorStyle);
  return {
    palette: validPalette,
    hiddenWorkspaces: hidden,
    experimentalTheme,
    glowIntensity,
    scanlineIntensity,
    hudFrame,
    motion,
    customAccentHex,
    cursorStyle,
  };
}

export function loadAccountUiPrefs(userId: string): AccountUiPrefs {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return { ...DEFAULT_PREFS, hiddenWorkspaces: [] };
    return normalizePrefs(JSON.parse(raw) as Partial<AccountUiPrefs>);
  } catch {
    return { ...DEFAULT_PREFS, hiddenWorkspaces: [] };
  }
}

export function saveAccountUiPrefs(userId: string, prefs: AccountUiPrefs): void {
  const normalized = normalizePrefs(prefs);
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
  applyAccountUiPrefsToDocument(normalized);
  for (const fn of listeners) fn();
}

export function subscribeAccountUiPrefs(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getPaletteSpec(id: UiAccentPaletteId): UiAccentPalette {
  return UI_ACCENT_PALETTES.find((p) => p.id === id) ?? UI_ACCENT_PALETTES[0];
}

export interface HudVisualOptions {
  glowIntensity?: number;
  scanlineIntensity?: number;
  hudFrame?: HudFrameMode;
  motion?: UiMotionMode;
  customAccentHex?: string | null;
}

export function applyAccountUiPrefsToDocument(prefs: AccountUiPrefs): void {
  applyUiPaletteToDocument(prefs.palette, prefs.experimentalTheme ?? null, {
    glowIntensity: prefs.glowIntensity,
    scanlineIntensity: prefs.scanlineIntensity,
    hudFrame: prefs.hudFrame,
    motion: prefs.motion,
    customAccentHex: prefs.customAccentHex,
  });
  applyCockpitCursorToDocument(prefs.cursorStyle ?? "os");
}

export function applyUiPaletteToDocument(
  palette: UiAccentPaletteId,
  experimentalTheme: UiExperimentalThemeId | null = null,
  hud?: HudVisualOptions
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const validExperimental = resolveExperimentalThemeId(experimentalTheme);

  // Plan 74 HUD visual controls (glow, scanlines, framing, reduced motion)
  const glowPct = clampPct(hud?.glowIntensity, DEFAULT_GLOW_INTENSITY);
  const scanPct = clampPct(hud?.scanlineIntensity, DEFAULT_SCANLINE_INTENSITY);
  const frameMode = VALID_HUD_FRAMES.includes(hud?.hudFrame as HudFrameMode)
    ? (hud?.hudFrame as HudFrameMode)
    : DEFAULT_HUD_FRAME;
  const motionMode = VALID_MOTION_MODES.includes(hud?.motion as UiMotionMode)
    ? (hud?.motion as UiMotionMode)
    : DEFAULT_MOTION_MODE;

  root.setAttribute("data-hud-frame", frameMode);
  root.style.setProperty("--relic-glow-scale", (glowPct / 100).toFixed(2));
  root.style.setProperty("--relic-scanline-opacity", ((scanPct / 100) * 0.08).toFixed(4));
  if (motionMode === "reduced") {
    root.setAttribute("data-reduced-motion", "true");
  } else {
    root.removeAttribute("data-reduced-motion");
  }

  const customHex = sanitizeCustomAccent(hud?.customAccentHex);

  // Plan 65 D8: suspend saved palette on DOM while an experimental theme is active
  // so stylesheet rules under html[data-relic-theme] are the sole source of truth
  // without colliding with inline accent vars or non-fusion !important remaps.
  if (validExperimental) {
    root.removeAttribute("data-ui-palette");
    root.setAttribute("data-relic-theme", validExperimental);
    if (customHex) {
      const themeSpec = getExperimentalThemeSpec(validExperimental);
      const checked = validateAccentContrast(customHex, themeSpec.surfaceHex);
      root.style.setProperty("--relic-accent", checked.clampedHex);
      root.style.setProperty("--relic-accent-hi", checked.hiHex);
      root.style.setProperty("--relic-accent-rgb", checked.rgb);
      root.style.setProperty("--relic-action-bg", checked.clampedHex);
      root.style.setProperty("--relic-action-bg-hover", checked.hiHex);
      root.style.setProperty("--relic-action-text", checked.actionText);
      root.style.accentColor = checked.clampedHex;
    } else {
      root.style.removeProperty("--relic-accent");
      root.style.removeProperty("--relic-accent-hi");
      root.style.removeProperty("--relic-accent-rgb");
      root.style.removeProperty("--relic-action-bg");
      root.style.removeProperty("--relic-action-bg-hover");
      root.style.removeProperty("--relic-action-text");
      root.style.removeProperty("accent-color");
    }
    return;
  }

  const spec = getPaletteSpec(palette);
  root.removeAttribute("data-relic-theme");
  root.setAttribute("data-ui-palette", spec.id);
  if (customHex) {
    const checked = validateAccentContrast(customHex, "#101218");
    root.style.setProperty("--relic-accent", checked.clampedHex);
    root.style.setProperty("--relic-accent-hi", checked.hiHex);
    root.style.setProperty("--relic-accent-rgb", checked.rgb);
    root.style.setProperty("--relic-action-bg", checked.clampedHex);
    root.style.setProperty("--relic-action-bg-hover", checked.hiHex);
    root.style.setProperty("--relic-action-text", checked.actionText);
    root.style.accentColor = checked.clampedHex;
  } else {
    root.style.setProperty("--relic-accent", spec.hex);
    root.style.setProperty("--relic-accent-hi", spec.hiHex);
    root.style.setProperty("--relic-accent-rgb", spec.rgb);
    root.style.removeProperty("--relic-action-bg");
    root.style.removeProperty("--relic-action-bg-hover");
    root.style.removeProperty("--relic-action-text");
    root.style.accentColor = spec.hex;
  }
}

// ---------------------------------------------------------------------------
// Per-Display Viewport Profiles (Plan 30 — machine-local, persisted in localStorage)
// ---------------------------------------------------------------------------

export const DISPLAY_PROFILES_STORAGE_KEY = "ai-relic:display-profiles:v1";
const displayListeners = new Set<() => void>();

const VALID_DENSITIES: readonly UiDensityMode[] = ["standard", "compact", "tablet-hud"];
const VALID_TABLE_LAYOUTS: readonly TableLayoutMode[] = ["auto", "proportional", "full"];
const VALID_NAV_MODES: readonly NavRailMode[] = ["auto", "expanded", "collapsed"];

export function suggestedDisplayProfile(
  display: DisplayInfo | null,
  fallbackGlobalScale = 1
): DisplayProfile {
  const baseScale = clampUiZoom(fallbackGlobalScale);
  if (!display || display.isPrimary) {
    return {
      zoom: baseScale,
      density: "standard",
      tableLayout: "auto",
      hideCompletedRows: false,
      navRail: "auto",
      compactTitleBar: false,
    };
  }
  return {
    zoom: 1.5,
    density: "compact",
    tableLayout: "proportional",
    hideCompletedRows: true,
    navRail: "auto",
    compactTitleBar: true,
  };
}

export function sanitizeDisplayProfile(
  raw: Partial<DisplayProfile> | null | undefined,
  fallback: DisplayProfile
): DisplayProfile {
  if (!raw || typeof raw !== "object") return { ...fallback };
  return {
    zoom: typeof raw.zoom === "number" ? clampUiZoom(raw.zoom) : fallback.zoom,
    density: VALID_DENSITIES.includes(raw.density as UiDensityMode)
      ? (raw.density as UiDensityMode)
      : fallback.density,
    tableLayout: VALID_TABLE_LAYOUTS.includes(raw.tableLayout as TableLayoutMode)
      ? (raw.tableLayout as TableLayoutMode)
      : fallback.tableLayout,
    hideCompletedRows:
      typeof raw.hideCompletedRows === "boolean"
        ? raw.hideCompletedRows
        : fallback.hideCompletedRows,
    navRail: VALID_NAV_MODES.includes(raw.navRail as NavRailMode)
      ? (raw.navRail as NavRailMode)
      : fallback.navRail,
    compactTitleBar:
      typeof raw.compactTitleBar === "boolean"
        ? raw.compactTitleBar
        : fallback.compactTitleBar,
  };
}

export function loadDisplayProfiles(): Record<string, DisplayProfile> {
  try {
    const raw = window.localStorage.getItem(DISPLAY_PROFILES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<DisplayProfile>>;
    if (!parsed || typeof parsed !== "object") return {};
    const fallback = suggestedDisplayProfile(null, 1);
    const out: Record<string, DisplayProfile> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!k || typeof k !== "string") continue;
      out[k] = sanitizeDisplayProfile(v, fallback);
    }
    return out;
  } catch {
    return {};
  }
}

function writeDisplayProfiles(map: Record<string, DisplayProfile>): void {
  try {
    window.localStorage.setItem(DISPLAY_PROFILES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
  for (const fn of displayListeners) fn();
}

export function saveDisplayProfile(
  fingerprint: string,
  profile: DisplayProfile
): Record<string, DisplayProfile> {
  const existing = loadDisplayProfiles();
  const clean = sanitizeDisplayProfile(profile, suggestedDisplayProfile(null, 1));
  const next = { ...existing, [fingerprint]: clean };
  writeDisplayProfiles(next);
  return next;
}

export function resetDisplayProfile(
  fingerprint: string
): Record<string, DisplayProfile> {
  return resetDisplayProfileKeys([fingerprint]);
}

/** Deletes several stored profile keys in a single write (Plan 30 F3: exact + fallback-matched key). */
export function resetDisplayProfileKeys(
  fingerprints: readonly (string | null | undefined)[]
): Record<string, DisplayProfile> {
  const existing = loadDisplayProfiles();
  const next = { ...existing };
  for (const k of fingerprints) {
    if (k) delete next[k];
  }
  writeDisplayProfiles(next);
  return next;
}

export function resetAllDisplayProfiles(): Record<string, DisplayProfile> {
  writeDisplayProfiles({});
  return {};
}

export function subscribeDisplayProfiles(fn: () => void): () => void {
  displayListeners.add(fn);
  return () => displayListeners.delete(fn);
}

function fingerprintMonitorName(key: string): string {
  const idx = key.lastIndexOf("|");
  return idx === -1 ? key : key.slice(0, idx);
}

function sameResolutionAndScale(a: DisplayInfo, b: DisplayInfo): boolean {
  return (
    a.physicalWidth === b.physicalWidth &&
    a.physicalHeight === b.physicalHeight &&
    Math.round(a.scaleFactor * 100) === Math.round(b.scaleFactor * 100)
  );
}

/**
 * Resolves the active DisplayProfile for `display`:
 * 1. Exact fingerprint match (`name|WxH@scale`)
 * 2. Name-only prefix match (handles OS DPI tweak on same monitor)
 * 3. Resolution+scale suffix match (handles Windows DISPLAYn renumbering) — only when the
 *    connected display list is known, no *other* connected display shares this resolution and
 *    scale, and the candidate key's monitor name does not belong to a different connected display.
 *    Without this guard, `\\.\DISPLAY1` and `\\.\DISPLAY2` (both 1920x1080@100) would inherit
 *    each other's profile whenever only one of them has been saved (Plan 30 F1).
 * 4. Suggested default (primary inherits global scale; secondary favors tablet readability)
 *
 * `connectedDisplays` should be the currently detected display list (`knownDisplays`). When it is
 * empty or does not contain `display`, the suffix fallback is skipped (conservative).
 */
export function resolveDisplayProfile(
  display: DisplayInfo | null,
  profiles: Record<string, DisplayProfile>,
  fallbackGlobalScale = 1,
  connectedDisplays: readonly DisplayInfo[] = []
): { profile: DisplayProfile; isSaved: boolean; matchedKey: string | null } {
  const fallback = suggestedDisplayProfile(display, fallbackGlobalScale);
  if (!display) {
    return { profile: fallback, isSaved: false, matchedKey: null };
  }
  const exact = profiles[display.fingerprint];
  if (exact) {
    return {
      profile: sanitizeDisplayProfile(exact, fallback),
      isSaved: true,
      matchedKey: display.fingerprint,
    };
  }
  const namePrefix = `${display.name}|`;
  const byNameKey = Object.keys(profiles).find((k) => k.startsWith(namePrefix));
  if (byNameKey) {
    return {
      profile: sanitizeDisplayProfile(profiles[byNameKey], fallback),
      isSaved: true,
      matchedKey: byNameKey,
    };
  }
  const suffixKey = findRenumberedProfileKey(display, profiles, connectedDisplays);
  if (suffixKey) {
    return {
      profile: sanitizeDisplayProfile(profiles[suffixKey], fallback),
      isSaved: true,
      matchedKey: suffixKey,
    };
  }
  return { profile: fallback, isSaved: false, matchedKey: null };
}

function findRenumberedProfileKey(
  display: DisplayInfo,
  profiles: Record<string, DisplayProfile>,
  connectedDisplays: readonly DisplayInfo[]
): string | null {
  if (connectedDisplays.length === 0) return null;
  const selfKnown = connectedDisplays.some(
    (d) => d.fingerprint === display.fingerprint || d.name === display.name
  );
  if (!selfKnown) return null;
  const otherConnectedSharesGeometry = connectedDisplays.some(
    (d) =>
      d.fingerprint !== display.fingerprint &&
      d.name !== display.name &&
      sameResolutionAndScale(d, display)
  );
  if (otherConnectedSharesGeometry) return null;

  const scalePct = Math.round(display.scaleFactor * 100);
  const resSuffix = `|${display.physicalWidth}x${display.physicalHeight}@${scalePct}`;
  const connectedNames = new Set(connectedDisplays.map((d) => d.name));
  const candidates = Object.keys(profiles).filter((k) => {
    if (!k.endsWith(resSuffix)) return false;
    const keyName = fingerprintMonitorName(k);
    if (keyName === display.name) return false;
    // Never adopt a key that belongs to a different display that is connected right now.
    if (connectedNames.has(keyName)) return false;
    return true;
  });
  return candidates.length === 1 ? candidates[0] : null;
}

/**
 * Returns every stored key that currently resolves to `display` (its exact fingerprint plus any
 * name-prefix or renumber fallback key), so "Reset this display" can clear all of them (Plan 30 F3).
 */
export function displayProfileKeysForDisplay(
  display: DisplayInfo,
  profiles: Record<string, DisplayProfile>,
  connectedDisplays: readonly DisplayInfo[] = []
): string[] {
  const keys = new Set<string>([display.fingerprint]);
  // Every key saved under this monitor's name (e.g. before a DPI change) belongs to this display,
  // even if a newer exact-fingerprint key currently wins resolution.
  const namePrefix = `${display.name}|`;
  for (const k of Object.keys(profiles)) {
    if (k.startsWith(namePrefix)) keys.add(k);
  }
  const { matchedKey } = resolveDisplayProfile(display, profiles, 1, connectedDisplays);
  if (matchedKey) keys.add(matchedKey);
  const renumbered = findRenumberedProfileKey(display, profiles, connectedDisplays);
  if (renumbered) keys.add(renumbered);
  return [...keys];
}

/**
 * Keys of saved profiles that are applied to some currently connected display through a fallback
 * match. These belong to connected displays and must not be listed as disconnected orphans (F3).
 */
export function fallbackMatchedProfileKeys(
  connectedDisplays: readonly DisplayInfo[],
  profiles: Record<string, DisplayProfile>
): Set<string> {
  const out = new Set<string>();
  for (const d of connectedDisplays) {
    const { matchedKey } = resolveDisplayProfile(d, profiles, 1, connectedDisplays);
    if (matchedKey && matchedKey !== d.fingerprint) out.add(matchedKey);
  }
  return out;
}
