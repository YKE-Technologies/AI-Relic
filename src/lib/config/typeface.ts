/**
 * Plan 63 M63.4: Offline-safe Typeface presets.
 *
 * Uses strictly local Windows/system font stacks with zero external CDN requests
 * so Local-Only Mode stays completely air-gapped.
 */

export const TYPEFACE_STORAGE_KEY = "airelic.appearance.typeface.v1";
export const PROSE_MONO_STORAGE_KEY = "airelic.appearance.prose-mono.v1";
export const DEFAULT_PROSE_FONT =
  '"Segoe UI Variable", "Segoe UI", "Inter", system-ui, -apple-system, sans-serif';

export type UiTypefaceId =
  | "default"
  | "terminal-mono"
  | "hud-geometric"
  | "clean-humanist"
  | "classic-crisp";

export interface UiTypefacePreset {
  id: UiTypefaceId;
  label: string;
  description: string;
  sans: string;
  mono: string;
}

export const UI_TYPEFACE_PRESETS: readonly UiTypefacePreset[] = [
  {
    id: "default",
    label: "System Default",
    description: "Segoe UI & JetBrains Mono (current app look)",
    sans: '"Segoe UI", "Inter", system-ui, -apple-system, sans-serif',
    mono: '"JetBrains Mono", "Cascadia Mono", "Consolas", monospace',
  },
  {
    id: "terminal-mono",
    label: "Terminal Mono",
    description: "Cascadia Mono & Consolas across UI & telemetry",
    sans: '"Cascadia Mono", "Consolas", "Courier New", monospace',
    mono: '"Cascadia Mono", "Consolas", "Courier New", monospace',
  },
  {
    id: "hud-geometric",
    label: "HUD Geometric",
    description: "Bahnschrift & Cascadia Mono (condensed cockpit HUD feel)",
    sans: '"Bahnschrift", "Segoe UI", system-ui, sans-serif',
    mono: '"Cascadia Mono", "Consolas", monospace',
  },
  {
    id: "clean-humanist",
    label: "Clean Humanist",
    description: "Segoe UI Variable & Calibri (high legibility at 150% scaling)",
    sans: '"Segoe UI Variable", "Calibri", "Segoe UI", system-ui, sans-serif',
    mono: '"Consolas", "Cascadia Mono", monospace',
  },
  {
    id: "classic-crisp",
    label: "Classic Crisp",
    description: "Consolas & Lucida Console",
    sans: '"Consolas", "Lucida Console", monospace',
    mono: '"Consolas", "Lucida Console", monospace',
  },
] as const;

export const UI_TYPEFACE_IDS: readonly UiTypefaceId[] = UI_TYPEFACE_PRESETS.map(
  (p) => p.id
);

const listeners = new Set<() => void>();

export function subscribeTypefacePref(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function normalizeTypefaceId(raw: unknown): UiTypefaceId {
  if (typeof raw === "string") {
    const found = UI_TYPEFACE_PRESETS.find((p) => p.id === raw);
    if (found) return found.id;
  }
  return "default";
}

export function getTypefacePreset(id: unknown): UiTypefacePreset {
  const normalized = normalizeTypefaceId(id);
  return (
    UI_TYPEFACE_PRESETS.find((p) => p.id === normalized) ??
    UI_TYPEFACE_PRESETS[0]
  );
}

export function loadTypefacePref(): UiTypefaceId {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return "default";
    }
    return normalizeTypefaceId(window.localStorage.getItem(TYPEFACE_STORAGE_KEY));
  } catch {
    return "default";
  }
}

export function loadProseMonoPref(): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return false;
    }
    return window.localStorage.getItem(PROSE_MONO_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function resolveProseFont(
  id: UiTypefaceId,
  proseMonoOverride: boolean
): string {
  const preset = getTypefacePreset(id);
  const isMonoPreset = id === "terminal-mono" || id === "classic-crisp";
  if (isMonoPreset) {
    return proseMonoOverride ? preset.mono : DEFAULT_PROSE_FONT;
  }
  return preset.sans;
}

export function applyTypefaceToDocument(
  id: UiTypefaceId,
  doc?: Document,
  proseMonoOverride?: boolean
): UiTypefacePreset {
  const preset = getTypefacePreset(id);
  const useMonoProse = proseMonoOverride ?? loadProseMonoPref();
  const proseFont = resolveProseFont(preset.id, useMonoProse);
  const targetDoc =
    doc ?? (typeof document !== "undefined" ? document : undefined);
  if (targetDoc?.documentElement) {
    const root = targetDoc.documentElement;
    root.style.setProperty("--relic-font-sans", preset.sans);
    root.style.setProperty("--relic-font-mono", preset.mono);
    root.style.setProperty("--relic-font-prose", proseFont);
    root.setAttribute("data-ui-typeface", preset.id);
    root.setAttribute("data-prose-mono", useMonoProse ? "true" : "false");
  }
  return preset;
}

export function saveProseMonoPref(enabled: boolean): boolean {
  const flag = Boolean(enabled);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(PROSE_MONO_STORAGE_KEY, flag ? "1" : "0");
    }
  } catch {
    // Storage unavailable; still apply live to document.
  }
  applyTypefaceToDocument(loadTypefacePref(), undefined, flag);
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
  return flag;
}

export function saveTypefacePref(id: UiTypefaceId): UiTypefaceId {
  const normalized = normalizeTypefaceId(id);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(TYPEFACE_STORAGE_KEY, normalized);
    }
  } catch {
    // Storage unavailable; still apply live to document.
  }
  applyTypefaceToDocument(normalized);
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
  return normalized;
}
