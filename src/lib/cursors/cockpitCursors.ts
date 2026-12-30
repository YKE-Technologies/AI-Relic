/**
 * Plan 86 M86.3 — Main-build Zero-AI Custom & Animated Cockpit Cursors.
 *
 * All pointer tips remain hardware-rendered via inline SVG data URIs so cursor
 * tracking stays locked to OS refresh rate with zero input lag. Animated presets
 * pair the hardware tip with an optional GPU-composited hover/click halo that
 * automatically disables itself under Reduced Motion.
 */

import type { UiMotionMode } from "../uiPrefs";

export type CockpitCursorStyleId =
  | "os"
  | "reticle-static"
  | "chevron-static"
  | "reticle-animated"
  | "telemetry-orbital";

export interface CockpitCursorPreset {
  id: CockpitCursorStyleId;
  name: string;
  hint: string;
  animated: boolean;
  defaultCursorCss: string | null;
  pointerCursorCss: string | null;
}

function encodeSvgCursor(svg: string, hotX: number, hotY: number, fallback: string): string {
  const encoded = encodeURIComponent(svg.replace(/\s+/g, " ").trim());
  return `url("data:image/svg+xml,${encoded}") ${hotX} ${hotY}, ${fallback}`;
}

const RETICLE_DEFAULT_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
  <circle cx="12" cy="12" r="7.5" stroke="#090A0D" stroke-width="2.6"/>
  <circle cx="12" cy="12" r="7.5" stroke="#DCE6F5" stroke-width="1.25"/>
  <path d="M12 2V6.5M12 17.5V22M2 12H6.5M17.5 12H22" stroke="#090A0D" stroke-width="2.6" stroke-linecap="square"/>
  <path d="M12 2V6.5M12 17.5V22M2 12H6.5M17.5 12H22" stroke="#6CC6FF" stroke-width="1.3" stroke-linecap="square"/>
  <circle cx="12" cy="12" r="1.4" fill="#FFFFFF"/>
</svg>`;

const RETICLE_POINTER_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
  <circle cx="12" cy="12" r="8" stroke="#090A0D" stroke-width="2.8"/>
  <circle cx="12" cy="12" r="8" stroke="#6CC6FF" stroke-width="1.5"/>
  <path d="M12 1.5V6M12 18V22.5M1.5 12H6M18 12H22.5" stroke="#6CC6FF" stroke-width="1.6"/>
  <circle cx="12" cy="12" r="2.1" fill="#6CC6FF"/>
</svg>`;

const CHEVRON_DEFAULT_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
  <path d="M3.5 3L19.5 10.2L12.6 12.6L10.2 19.5L3.5 3Z" fill="#090A0D" stroke="#090A0D" stroke-width="2.6" stroke-linejoin="round"/>
  <path d="M3.5 3L19.5 10.2L12.6 12.6L10.2 19.5L3.5 3Z" fill="#131823" stroke="#E4ECF7" stroke-width="1.35" stroke-linejoin="round"/>
  <path d="M5.6 5.6L11.5 11.5" stroke="#6CC6FF" stroke-width="1.35" stroke-linecap="round"/>
</svg>`;

const CHEVRON_POINTER_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
  <path d="M3.5 3L19.5 10.2L12.6 12.6L10.2 19.5L3.5 3Z" fill="#090A0D" stroke="#090A0D" stroke-width="2.8" stroke-linejoin="round"/>
  <path d="M3.5 3L19.5 10.2L12.6 12.6L10.2 19.5L3.5 3Z" fill="#1D2B42" stroke="#6CC6FF" stroke-width="1.5" stroke-linejoin="round"/>
  <circle cx="11.2" cy="11.2" r="1.6" fill="#FFFFFF"/>
</svg>`;

const RETICLE_DEFAULT_CSS = encodeSvgCursor(RETICLE_DEFAULT_SVG, 12, 12, "crosshair");
const RETICLE_POINTER_CSS = encodeSvgCursor(RETICLE_POINTER_SVG, 12, 12, "pointer");
const CHEVRON_DEFAULT_CSS = encodeSvgCursor(CHEVRON_DEFAULT_SVG, 4, 3, "default");
const CHEVRON_POINTER_CSS = encodeSvgCursor(CHEVRON_POINTER_SVG, 4, 3, "pointer");

export const COCKPIT_CURSOR_PRESETS: readonly CockpitCursorPreset[] = [
  {
    id: "os",
    name: "System Default",
    hint: "Standard Windows pointer with zero custom chrome.",
    animated: false,
    defaultCursorCss: null,
    pointerCursorCss: null,
  },
  {
    id: "reticle-static",
    name: "Astrometric Crosshair",
    hint: "Crisp hardware SVG targeting reticle for maps and tables.",
    animated: false,
    defaultCursorCss: RETICLE_DEFAULT_CSS,
    pointerCursorCss: RETICLE_POINTER_CSS,
  },
  {
    id: "chevron-static",
    name: "YTEC Containment Chevron",
    hint: "High-contrast flight-deck arrow with Fusion Blue core.",
    animated: false,
    defaultCursorCss: CHEVRON_DEFAULT_CSS,
    pointerCursorCss: CHEVRON_POINTER_CSS,
  },
  {
    id: "reticle-animated",
    name: "Live Fusion Reticle",
    hint: "Zero-lag precision reticle + reactive hover halo and click pulse.",
    animated: true,
    defaultCursorCss: RETICLE_DEFAULT_CSS,
    pointerCursorCss: RETICLE_POINTER_CSS,
  },
  {
    id: "telemetry-orbital",
    name: "Orbital Tracking Ring",
    hint: "Containment chevron + subtle theme-tinted orbital tracking ring.",
    animated: true,
    defaultCursorCss: CHEVRON_DEFAULT_CSS,
    pointerCursorCss: CHEVRON_POINTER_CSS,
  },
];

export const VALID_COCKPIT_CURSORS: readonly CockpitCursorStyleId[] =
  COCKPIT_CURSOR_PRESETS.map((p) => p.id);

export function normalizeCockpitCursorStyle(value: unknown): CockpitCursorStyleId {
  if (
    typeof value === "string" &&
    VALID_COCKPIT_CURSORS.includes(value as CockpitCursorStyleId)
  ) {
    return value as CockpitCursorStyleId;
  }
  return "os";
}

export function getCockpitCursorPreset(id: CockpitCursorStyleId): CockpitCursorPreset {
  return (
    COCKPIT_CURSOR_PRESETS.find((p) => p.id === id) ?? COCKPIT_CURSOR_PRESETS[0]
  );
}

export interface EffectiveCursorResolution {
  styleId: CockpitCursorStyleId;
  useCustomHardwareTip: boolean;
  animateOverlay: boolean;
  degradedForReducedMotion: boolean;
}

/**
 * Pure resolver enforcing Reduced Motion: animated presets gracefully retain
 * their crisp hardware SVG tip while turning off the animated ring overlay.
 */
export function resolveEffectiveCursorMode(
  styleId: CockpitCursorStyleId,
  motionMode: UiMotionMode = "system",
  prefersReducedMotion = false
): EffectiveCursorResolution {
  const preset = getCockpitCursorPreset(styleId);
  const reduced = motionMode === "reduced" || prefersReducedMotion;
  const animateOverlay = preset.animated && !reduced;
  return {
    styleId: preset.id,
    useCustomHardwareTip: preset.id !== "os",
    animateOverlay,
    degradedForReducedMotion: preset.animated && reduced,
  };
}

export function applyCockpitCursorToDocument(styleId: CockpitCursorStyleId): void {
  if (typeof document === "undefined") return;
  const preset = getCockpitCursorPreset(styleId);
  const root = document.documentElement;
  if (preset.id === "os" || !preset.defaultCursorCss || !preset.pointerCursorCss) {
    root.removeAttribute("data-cursor");
    root.style.removeProperty("--relic-cursor-default");
    root.style.removeProperty("--relic-cursor-pointer");
    return;
  }
  root.setAttribute("data-cursor", preset.id);
  root.style.setProperty("--relic-cursor-default", preset.defaultCursorCss);
  root.style.setProperty("--relic-cursor-pointer", preset.pointerCursorCss);
}
