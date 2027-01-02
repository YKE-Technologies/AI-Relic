/**
 * Plan 91 M91.4 — Canonical Universal Appearance Config (`appearance.json` v1).
 *
 * Portable visual appearance configuration stored at `%APPDATA%\YTEC\AI-Relic\appearance.json`
 * (mirrored synchronously in `localStorage` for zero-FOUC boot) and shareable via
 * `.relic-theme.json` files without leaking personal paths, tokens, or hardware display IDs.
 */

export type ChassisBaseId =
  | "comfort-charcoal"
  | "deep-cockpit"
  | "midnight-obsidian"
  | "high-clarity-slate";

export type GradientStyleId =
  | "none"
  | "top-bloom"
  | "horizon-sweep"
  | "panel-sheen"
  | "thermal-edge";

export type AppearanceDensity = "compact" | "comfort" | "relaxed";

export interface AppearanceConfig {
  schemaVersion: 1;
  profileName: string;
  base: {
    chassis: ChassisBaseId;
    contrastBoost: "standard" | "high";
  };
  chromaticLayer: {
    accentHex: string;
    tintHueMode: "match-accent" | "custom" | "neutral";
    customTintHex: string | null;
    /** 0.0 (pure achromatic monochrome) to 0.18 (atmospheric tint) */
    tintStrength: number;
    gradientStyle: GradientStyleId;
    /** 0.0 to 1.0 */
    gradientIntensity: number;
    /** 0.0 to 1.0 */
    glowIntensity: number;
    /** 0.0 to 0.25 */
    scanlineOpacity: number;
  };
  typography: {
    fontPreset: "clean-humanist" | "cockpit-mono" | "editorial-serif" | "system-default";
    /** 0.88 (compact) to 1.25 (large reading), default 1.0 */
    textScale: number;
    monoNumbersOnly: boolean;
    uppercaseHeadings: boolean;
  };
  layout: {
    density: AppearanceDensity;
    hudFraming: "minimal" | "tactical" | "full";
    motionMode: "system" | "reduced" | "full";
    cursorStyle: "os" | "tactical-pointer" | "fusion-reticle";
  };
}

export const APPEARANCE_CACHE_KEY = "airelic.appearance.cache.v1";

export const DEFAULT_APPEARANCE_CONFIG: AppearanceConfig = {
  schemaVersion: 1,
  profileName: "YTEC Comfort Monochrome",
  base: {
    chassis: "comfort-charcoal",
    contrastBoost: "standard",
  },
  chromaticLayer: {
    accentHex: "#3B9EFF",
    tintHueMode: "match-accent",
    customTintHex: null,
    tintStrength: 0.04,
    gradientStyle: "top-bloom",
    gradientIntensity: 0.4,
    glowIntensity: 0.28,
    scanlineOpacity: 0,
  },
  typography: {
    fontPreset: "clean-humanist",
    textScale: 1.0,
    monoNumbersOnly: true,
    uppercaseHeadings: false,
  },
  layout: {
    density: "comfort",
    hudFraming: "minimal",
    motionMode: "system",
    cursorStyle: "os",
  },
};

export const BUILTIN_APPEARANCE_PRESETS: readonly AppearanceConfig[] = [
  DEFAULT_APPEARANCE_CONFIG,
  {
    ...DEFAULT_APPEARANCE_CONFIG,
    profileName: "Pure Achromatic + Fusion Blue",
    base: { chassis: "comfort-charcoal", contrastBoost: "standard" },
    chromaticLayer: {
      ...DEFAULT_APPEARANCE_CONFIG.chromaticLayer,
      accentHex: "#3B9EFF",
      tintHueMode: "neutral",
      tintStrength: 0,
      gradientStyle: "none",
      gradientIntensity: 0,
    },
  },
  {
    ...DEFAULT_APPEARANCE_CONFIG,
    profileName: "Deep Cockpit Amber",
    base: { chassis: "deep-cockpit", contrastBoost: "standard" },
    chromaticLayer: {
      ...DEFAULT_APPEARANCE_CONFIG.chromaticLayer,
      accentHex: "#E8A038",
      tintHueMode: "match-accent",
      tintStrength: 0.06,
      gradientStyle: "horizon-sweep",
      gradientIntensity: 0.45,
    },
  },
  {
    ...DEFAULT_APPEARANCE_CONFIG,
    profileName: "Midnight Obsidian (Legacy OLED)",
    base: { chassis: "midnight-obsidian", contrastBoost: "standard" },
    chromaticLayer: {
      ...DEFAULT_APPEARANCE_CONFIG.chromaticLayer,
      accentHex: "#3B9EFF",
      tintHueMode: "match-accent",
      tintStrength: 0.05,
      gradientStyle: "top-bloom",
      gradientIntensity: 0.35,
    },
  },
  {
    ...DEFAULT_APPEARANCE_CONFIG,
    profileName: "High-Clarity Studio Slate",
    base: { chassis: "high-clarity-slate", contrastBoost: "high" },
    chromaticLayer: {
      ...DEFAULT_APPEARANCE_CONFIG.chromaticLayer,
      accentHex: "#4FB39A",
      tintHueMode: "neutral",
      tintStrength: 0,
      gradientStyle: "none",
      gradientIntensity: 0,
      glowIntensity: 0,
    },
  },
];

const HEX_RE = /^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;
const VALID_CHASSIS = new Set<ChassisBaseId>([
  "comfort-charcoal",
  "deep-cockpit",
  "midnight-obsidian",
  "high-clarity-slate",
]);
const VALID_GRADIENTS = new Set<GradientStyleId>([
  "none",
  "top-bloom",
  "horizon-sweep",
  "panel-sheen",
  "thermal-edge",
]);

function clamp(v: number, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function sanitizeAppearanceConfig(raw: unknown): AppearanceConfig {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const baseObj = (obj.base && typeof obj.base === "object" ? obj.base : {}) as Record<string, unknown>;
  const chrObj = (obj.chromaticLayer && typeof obj.chromaticLayer === "object" ? obj.chromaticLayer : {}) as Record<string, unknown>;
  const typObj = (obj.typography && typeof obj.typography === "object" ? obj.typography : {}) as Record<string, unknown>;
  const layObj = (obj.layout && typeof obj.layout === "object" ? obj.layout : {}) as Record<string, unknown>;

  const chassis = VALID_CHASSIS.has(baseObj.chassis as ChassisBaseId)
    ? (baseObj.chassis as ChassisBaseId)
    : DEFAULT_APPEARANCE_CONFIG.base.chassis;

  const accentHex =
    typeof chrObj.accentHex === "string" && HEX_RE.test(chrObj.accentHex.trim())
      ? chrObj.accentHex.trim().toUpperCase()
      : DEFAULT_APPEARANCE_CONFIG.chromaticLayer.accentHex;

  const customTintHex =
    typeof chrObj.customTintHex === "string" && HEX_RE.test(chrObj.customTintHex.trim())
      ? chrObj.customTintHex.trim().toUpperCase()
      : null;

  const tintHueMode =
    chrObj.tintHueMode === "match-accent" ||
    chrObj.tintHueMode === "custom" ||
    chrObj.tintHueMode === "neutral"
      ? chrObj.tintHueMode
      : DEFAULT_APPEARANCE_CONFIG.chromaticLayer.tintHueMode;

  const gradientStyle = VALID_GRADIENTS.has(chrObj.gradientStyle as GradientStyleId)
    ? (chrObj.gradientStyle as GradientStyleId)
    : DEFAULT_APPEARANCE_CONFIG.chromaticLayer.gradientStyle;

  const fontPreset =
    typObj.fontPreset === "clean-humanist" ||
    typObj.fontPreset === "cockpit-mono" ||
    typObj.fontPreset === "editorial-serif" ||
    typObj.fontPreset === "system-default"
      ? typObj.fontPreset
      : DEFAULT_APPEARANCE_CONFIG.typography.fontPreset;

  const density =
    layObj.density === "compact" ||
    layObj.density === "comfort" ||
    layObj.density === "relaxed"
      ? layObj.density
      : DEFAULT_APPEARANCE_CONFIG.layout.density;

  const hudFraming =
    layObj.hudFraming === "minimal" ||
    layObj.hudFraming === "tactical" ||
    layObj.hudFraming === "full"
      ? layObj.hudFraming
      : DEFAULT_APPEARANCE_CONFIG.layout.hudFraming;

  const motionMode =
    layObj.motionMode === "system" ||
    layObj.motionMode === "reduced" ||
    layObj.motionMode === "full"
      ? layObj.motionMode
      : DEFAULT_APPEARANCE_CONFIG.layout.motionMode;

  const cursorStyle =
    layObj.cursorStyle === "os" ||
    layObj.cursorStyle === "tactical-pointer" ||
    layObj.cursorStyle === "fusion-reticle"
      ? layObj.cursorStyle
      : DEFAULT_APPEARANCE_CONFIG.layout.cursorStyle;

  return {
    schemaVersion: 1,
    profileName:
      typeof obj.profileName === "string" && obj.profileName.trim()
        ? obj.profileName.trim().slice(0, 64)
        : DEFAULT_APPEARANCE_CONFIG.profileName,
    base: {
      chassis,
      contrastBoost: baseObj.contrastBoost === "high" ? "high" : "standard",
    },
    chromaticLayer: {
      accentHex,
      tintHueMode,
      customTintHex,
      tintStrength: clamp(Number(chrObj.tintStrength), 0, 0.18, DEFAULT_APPEARANCE_CONFIG.chromaticLayer.tintStrength),
      gradientStyle,
      gradientIntensity: clamp(Number(chrObj.gradientIntensity), 0, 1, DEFAULT_APPEARANCE_CONFIG.chromaticLayer.gradientIntensity),
      glowIntensity: clamp(Number(chrObj.glowIntensity), 0, 1, DEFAULT_APPEARANCE_CONFIG.chromaticLayer.glowIntensity),
      scanlineOpacity: clamp(Number(chrObj.scanlineOpacity), 0, 0.25, DEFAULT_APPEARANCE_CONFIG.chromaticLayer.scanlineOpacity),
    },
    typography: {
      fontPreset,
      textScale: clamp(Number(typObj.textScale), 0.88, 1.25, DEFAULT_APPEARANCE_CONFIG.typography.textScale),
      monoNumbersOnly:
        typeof typObj.monoNumbersOnly === "boolean"
          ? typObj.monoNumbersOnly
          : DEFAULT_APPEARANCE_CONFIG.typography.monoNumbersOnly,
      uppercaseHeadings:
        typeof typObj.uppercaseHeadings === "boolean"
          ? typObj.uppercaseHeadings
          : DEFAULT_APPEARANCE_CONFIG.typography.uppercaseHeadings,
    },
    layout: {
      density,
      hudFraming,
      motionMode,
      cursorStyle,
    },
  };
}

export function loadCachedAppearanceConfig(): AppearanceConfig | null {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_CACHE_KEY);
    if (!raw) return null;
    return sanitizeAppearanceConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveCachedAppearanceConfig(cfg: AppearanceConfig): void {
  try {
    window.localStorage.setItem(APPEARANCE_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}
