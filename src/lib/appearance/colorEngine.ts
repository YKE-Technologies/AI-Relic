/**
 * Plan 91 M91.1 — Deterministic Two-Layer Color Engine:
 *   Layer 0: Pure achromatic monochrome luminance ladder (`C ≈ 0`)
 *   Layer 1: Strictly additive chromatic accent, luminance-invariant OKLCH surface
 *            tint (`L_out === L_mono`), gradient overlay, and APCA-solved semantic status.
 */

import { calcAPCA } from "./apca";
import { hexToOklch, hexToRgbTriplet, oklchToHex } from "./oklch";
import type { AppearanceConfig, ChassisBaseId } from "./appearanceConfig";

interface ChassisLadder {
  insetL: number;
  canvasL: number;
  panelL: number;
  elevatedL: number;
  hoverL: number;
  borderHairlineL: number;
  borderStrongL: number;
  textPrimaryL: number;
  textSecondaryL: number;
  textHintL: number;
  textDisabledL: number;
}

const CHASSIS_LADDERS: Record<ChassisBaseId, ChassisLadder> = {
  "comfort-charcoal": {
    insetL: 0.18,
    canvasL: 0.21,
    panelL: 0.25,
    elevatedL: 0.295,
    hoverL: 0.34,
    borderHairlineL: 0.37,
    borderStrongL: 0.47,
    textPrimaryL: 0.905,
    textSecondaryL: 0.785,
    textHintL: 0.715,
    textDisabledL: 0.59,
  },
  "deep-cockpit": {
    insetL: 0.145,
    canvasL: 0.175,
    panelL: 0.215,
    elevatedL: 0.26,
    hoverL: 0.305,
    borderHairlineL: 0.34,
    borderStrongL: 0.44,
    textPrimaryL: 0.895,
    textSecondaryL: 0.77,
    textHintL: 0.70,
    textDisabledL: 0.56,
  },
  "midnight-obsidian": {
    insetL: 0.135,
    canvasL: 0.148,
    panelL: 0.185,
    elevatedL: 0.228,
    hoverL: 0.275,
    borderHairlineL: 0.32,
    borderStrongL: 0.42,
    textPrimaryL: 0.89,
    textSecondaryL: 0.76,
    textHintL: 0.685,
    textDisabledL: 0.54,
  },
  "high-clarity-slate": {
    insetL: 0.215,
    canvasL: 0.245,
    panelL: 0.285,
    elevatedL: 0.33,
    hoverL: 0.375,
    borderHairlineL: 0.415,
    borderStrongL: 0.52,
    textPrimaryL: 0.935,
    textSecondaryL: 0.835,
    textHintL: 0.765,
    textDisabledL: 0.64,
  },
};

export interface SolvedAppearanceTokens {
  chassis: ChassisBaseId;
  surfaces: {
    inset: string;
    canvas: string;
    panel: string;
    elevated: string;
    hover: string;
    borderHairline: string;
    borderStrong: string;
    mapSpaceBg: string;
  };
  ink: {
    primary: string;
    secondary: string;
    hint: string;
    disabled: string;
  };
  accent: {
    base: string;
    hi: string;
    actionBg: string;
    actionText: string;
  };
  status: {
    nominal: string;
    active: string;
    critical: string;
    complete: string;
  };
  apcaReport: {
    primaryOnPanel: number;
    secondaryOnElevated: number;
    hintOnElevated: number;
    accentHiOnElevated: number;
    actionInkOnFill: number;
  };
  cssVars: Record<string, string>;
}

/**
 * Binary-searches OKLCH lightness L upward (on dark surfaces) until
 * `|calcAPCA(candidate, bgHex)| >= minAbsLc`, preserving hue and capping chroma.
 */
function solveLightnessForApca(
  hue: number,
  chroma: number,
  startL: number,
  bgHex: string,
  minAbsLc: number,
  maxL = 0.96
): string {
  const cappedC = Math.min(chroma, 0.16);
  const initialHex = oklchToHex({ l: startL, c: cappedC, h: hue });
  if (Math.abs(calcAPCA(initialHex, bgHex)) >= minAbsLc) {
    return initialHex;
  }
  let lo = startL;
  let hi = maxL;
  let best = oklchToHex({ l: hi, c: cappedC, h: hue });
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) * 0.5;
    const cand = oklchToHex({ l: mid, c: cappedC, h: hue });
    if (Math.abs(calcAPCA(cand, bgHex)) >= minAbsLc) {
      best = cand;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return best;
}

export function solveAppearanceTokens(cfg: AppearanceConfig): SolvedAppearanceTokens {
  const ladder = CHASSIS_LADDERS[cfg.base.chassis] ?? CHASSIS_LADDERS["comfort-charcoal"];
  const highBoost = cfg.base.contrastBoost === "high";

  // Layer 0 + Layer 1 luminance-invariant surface tinting
  const accentOklch = hexToOklch(cfg.chromaticLayer.accentHex);
  const tintSourceHex =
    cfg.chromaticLayer.tintHueMode === "custom" && cfg.chromaticLayer.customTintHex
      ? cfg.chromaticLayer.customTintHex
      : cfg.chromaticLayer.accentHex;
  const tintHue =
    cfg.chromaticLayer.tintHueMode === "neutral" ? 250 : hexToOklch(tintSourceHex).h;
  const tintC =
    cfg.chromaticLayer.tintHueMode === "neutral"
      ? 0.004
      : Math.max(0.004, Math.min(0.18, cfg.chromaticLayer.tintStrength) * 0.14);

  const surface = (l: number, cScale = 1) =>
    oklchToHex({ l, c: tintC * cScale, h: tintHue });

  const inset = surface(ladder.insetL, 0.85);
  const canvas = surface(ladder.canvasL, 0.9);
  const panel = surface(ladder.panelL, 1.0);
  const elevated = surface(ladder.elevatedL, 1.05);
  const hover = surface(ladder.hoverL, 1.1);
  const borderHairline = surface(ladder.borderHairlineL + (highBoost ? 0.04 : 0), 1.1);
  const borderStrong = surface(ladder.borderStrongL + (highBoost ? 0.05 : 0), 1.2);

  // APCA-verified ink hierarchy against worst-case brightest L2 Elevated surface
  const primaryFloor = highBoost ? 84 : 76;
  const secondaryFloor = highBoost ? 68 : 60;
  const hintFloor = highBoost ? 60 : 50;
  const disabledFloor = 35;

  const inkC = Math.min(0.012, tintC * 0.45);
  const primary = solveLightnessForApca(tintHue, inkC, ladder.textPrimaryL, panel, primaryFloor, 0.96);
  const secondary = solveLightnessForApca(tintHue, inkC, ladder.textSecondaryL, elevated, secondaryFloor, 0.93);
  const hint = solveLightnessForApca(tintHue, inkC, ladder.textHintL, elevated, hintFloor, 0.88);
  const disabled = solveLightnessForApca(tintHue, inkC * 0.5, ladder.textDisabledL, inset, disabledFloor, 0.78);

  // Layer 1 Accent solver: two tokens (accentHi for text/icons + actionBg/actionText for solid buttons)
  const accentHi = solveLightnessForApca(
    accentOklch.h,
    Math.min(accentOklch.c, 0.155),
    Math.max(0.68, accentOklch.l),
    elevated,
    highBoost ? 68 : 62,
    0.92
  );
  let actionBgL = Math.max(0.48, Math.min(0.76, accentOklch.l));
  const actionBgC = Math.min(0.18, Math.max(0.08, accentOklch.c));
  let actionBg = oklchToHex({ l: actionBgL, c: actionBgC, h: accentOklch.h });
  let darkInkLc = Math.abs(calcAPCA("#0B0E14", actionBg));
  let lightInkLc = Math.abs(calcAPCA("#F5F7FA", actionBg));
  // If mid-lightness accent sits in the APCA dead zone between dark & light ink,
  // nudge actionBg L slightly until the winning ink reaches >= 62 Lc.
  if (Math.max(darkInkLc, lightInkLc) < 62) {
    const preferLightInk = lightInkLc >= darkInkLc;
    for (let step = 0; step < 20; step++) {
      actionBgL = preferLightInk
        ? Math.max(0.28, actionBgL - 0.025)
        : Math.min(0.88, actionBgL + 0.025);
      actionBg = oklchToHex({ l: actionBgL, c: actionBgC, h: accentOklch.h });
      darkInkLc = Math.abs(calcAPCA("#0B0E14", actionBg));
      lightInkLc = Math.abs(calcAPCA("#F5F7FA", actionBg));
      if (Math.max(darkInkLc, lightInkLc) >= 62) break;
    }
  }
  const actionText = darkInkLc >= lightInkLc ? "#0B0E14" : "#F5F7FA";

  // Protected semantic status tokens (all APCA >= 60 on L2 Elevated)
  const statusFloor = highBoost ? 66 : 60;
  const statusNominal = solveLightnessForApca(245, 0.14, 0.72, elevated, statusFloor);
  const statusActive = solveLightnessForApca(78, 0.145, 0.76, elevated, statusFloor);
  const statusCritical = solveLightnessForApca(18, 0.155, 0.70, elevated, statusFloor);
  const statusComplete = solveLightnessForApca(162, 0.125, 0.74, elevated, statusFloor);

  // Additive translucent gradient overlay (strictly <= 0.10 alpha so text contrast never breaks)
  const gradAlpha =
    cfg.chromaticLayer.gradientStyle === "none"
      ? 0
      : Number((cfg.chromaticLayer.gradientIntensity * 0.09).toFixed(3));
  const accentRgbComma = hexToRgbTriplet(cfg.chromaticLayer.accentHex).replace(/ /g, ", ");
  const accentHiRgbComma = hexToRgbTriplet(accentHi).replace(/ /g, ", ");
  const gradientCss =
    gradAlpha <= 0
      ? "none"
      : cfg.chromaticLayer.gradientStyle === "horizon-sweep"
        ? `linear-gradient(180deg, rgba(${accentHiRgbComma}, ${gradAlpha}) 0%, transparent 42%)`
        : cfg.chromaticLayer.gradientStyle === "panel-sheen"
          ? `linear-gradient(135deg, rgba(${accentHiRgbComma}, ${gradAlpha}) 0%, transparent 55%)`
          : cfg.chromaticLayer.gradientStyle === "thermal-edge"
            ? `radial-gradient(ellipse at 0% 0%, rgba(${accentHiRgbComma}, ${gradAlpha}), transparent 50%)`
            : `radial-gradient(ellipse at 50% 0%, rgba(${accentHiRgbComma}, ${gradAlpha}), transparent 58%)`;

  const cssVars: Record<string, string> = {
    "--relic-inset": inset,
    "--relic-void": canvas,
    "--relic-panel": panel,
    "--relic-elevated": elevated,
    "--surface-hover": hover,
    "--surface-selected": hover,
    "--relic-border": borderHairline,
    "--relic-border-strong": borderStrong,
    "--relic-text": primary,
    "--relic-text-dim": secondary,
    "--relic-text-muted": secondary,
    "--text-secondary": secondary,
    "--text-muted": secondary,
    "--text-hint": hint,
    "--text-disabled": disabled,
    "--relic-accent": cfg.chromaticLayer.accentHex,
    "--relic-accent-hi": accentHi,
    "--relic-accent-rgb": accentRgbComma,
    "--accent-hi": accentHi,
    "--relic-action-bg": actionBg,
    "--relic-action-text": actionText,
    "--status-nominal": statusNominal,
    "--status-active": statusActive,
    "--status-critical": statusCritical,
    "--status-complete": statusComplete,
    "--map-space-bg": "#07090E",
    "--relic-font-scale": String(cfg.typography.textScale),
    "--relic-canvas-grad": gradientCss,
  };

  return {
    chassis: cfg.base.chassis,
    surfaces: {
      inset,
      canvas,
      panel,
      elevated,
      hover,
      borderHairline,
      borderStrong,
      mapSpaceBg: "#07090E",
    },
    ink: { primary, secondary, hint, disabled },
    accent: { base: cfg.chromaticLayer.accentHex, hi: accentHi, actionBg, actionText },
    status: {
      nominal: statusNominal,
      active: statusActive,
      critical: statusCritical,
      complete: statusComplete,
    },
    apcaReport: {
      primaryOnPanel: Math.abs(calcAPCA(primary, panel)),
      secondaryOnElevated: Math.abs(calcAPCA(secondary, elevated)),
      hintOnElevated: Math.abs(calcAPCA(hint, elevated)),
      accentHiOnElevated: Math.abs(calcAPCA(accentHi, elevated)),
      actionInkOnFill: Math.abs(calcAPCA(actionText, actionBg)),
    },
    cssVars,
  };
}

export function applyAppearanceTokens(
  cfg: AppearanceConfig,
  root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null
): SolvedAppearanceTokens {
  const solved = solveAppearanceTokens(cfg);
  if (root) {
    root.dataset.appearanceChassis = cfg.base.chassis;
    root.dataset.appearanceDensity = cfg.layout.density;
    for (const [k, v] of Object.entries(solved.cssVars)) {
      root.style.setProperty(k, v);
    }
  }
  return solved;
}
