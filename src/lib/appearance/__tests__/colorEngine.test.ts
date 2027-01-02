import { describe, expect, it } from "vitest";
import { calcAPCA, compositeOverHex } from "../apca";
import { hexToOklch, oklchToHex } from "../oklch";
import {
  BUILTIN_APPEARANCE_PRESETS,
  DEFAULT_APPEARANCE_CONFIG,
  sanitizeAppearanceConfig,
  type ChassisBaseId,
} from "../appearanceConfig";
import { solveAppearanceTokens } from "../colorEngine";

describe("Plan 91 M91.1 — APCA-W3 + OKLCH Monochrome/Additive Color Engine", () => {
  it("matches APCA-W3 polarity and reference magnitude ranges", () => {
    // White on black ~ -107.88; black on white ~ +106.04
    expect(calcAPCA("#FFFFFF", "#000000")).toBeLessThan(-105);
    expect(calcAPCA("#000000", "#FFFFFF")).toBeGreaterThan(104);
    // Discord comfort pair (#DBDEE1 on #313338) ~ -80.5
    const discordLc = calcAPCA("#DBDEE1", "#313338");
    expect(discordLc).toBeLessThan(-78);
    expect(discordLc).toBeGreaterThan(-84);
    expect(compositeOverHex("#FFFFFF", 0.5, "#000000")).toBe("#808080");
  });

  it("round-trips sRGB <-> OKLCH accurately with chroma-preserving gamut clamp", () => {
    for (const hex of ["#17191E", "#3B9EFF", "#D99B38", "#4FB39A", "#D93848"]) {
      const lch = hexToOklch(hex);
      const back = oklchToHex(lch);
      const lchBack = hexToOklch(back);
      expect(Math.abs(lch.l - lchBack.l)).toBeLessThan(0.01);
    }
  });

  it("satisfies all APCA Lc floors across all 4 monochrome bases, 0..18% tint, and hard accents", () => {
    const bases: ChassisBaseId[] = [
      "comfort-charcoal",
      "deep-cockpit",
      "midnight-obsidian",
      "high-clarity-slate",
    ];
    const accents = ["#3B9EFF", "#D93848", "#E8A038", "#4FB39A", "#8B5CF6", "#111111"];
    const tints = [0, 0.06, 0.18];

    for (const chassis of bases) {
      for (const accentHex of accents) {
        for (const tintStrength of tints) {
          const solved = solveAppearanceTokens({
            ...DEFAULT_APPEARANCE_CONFIG,
            base: { chassis, contrastBoost: "standard" },
            chromaticLayer: {
              ...DEFAULT_APPEARANCE_CONFIG.chromaticLayer,
              accentHex,
              tintStrength,
            },
          });

          expect(solved.apcaReport.primaryOnPanel).toBeGreaterThanOrEqual(75);
          expect(solved.apcaReport.secondaryOnElevated).toBeGreaterThanOrEqual(60);
          expect(solved.apcaReport.hintOnElevated).toBeGreaterThanOrEqual(50);
          expect(solved.apcaReport.accentHiOnElevated).toBeGreaterThanOrEqual(61.5);
          expect(solved.apcaReport.actionInkOnFill).toBeGreaterThanOrEqual(60);
          expect(solved.surfaces.mapSpaceBg).toBe("#07090E");
        }
      }
    }
  });

  it("keeps OKLCH surface lightness L invariant when applying additive surface tint", () => {
    const neutral = solveAppearanceTokens({
      ...DEFAULT_APPEARANCE_CONFIG,
      chromaticLayer: {
        ...DEFAULT_APPEARANCE_CONFIG.chromaticLayer,
        tintHueMode: "neutral",
        tintStrength: 0,
      },
    });
    const tinted = solveAppearanceTokens({
      ...DEFAULT_APPEARANCE_CONFIG,
      chromaticLayer: {
        ...DEFAULT_APPEARANCE_CONFIG.chromaticLayer,
        accentHex: "#3B9EFF",
        tintHueMode: "match-accent",
        tintStrength: 0.15,
      },
    });

    const lMono = hexToOklch(neutral.surfaces.panel).l;
    const lTint = hexToOklch(tinted.surfaces.panel).l;
    expect(Math.abs(lMono - lTint)).toBeLessThan(0.015);
  });

  it("sanitizes hostile/malformed appearance.json payloads safely and validates all built-in presets", () => {
    const safe = sanitizeAppearanceConfig({
      profileName: "   ",
      base: { chassis: "nonexistent", contrastBoost: "extreme" },
      chromaticLayer: { accentHex: "not-a-hex", tintStrength: 99, gradientIntensity: -5 },
      typography: { textScale: 10 },
    });
    expect(safe.base.chassis).toBe("comfort-charcoal");
    expect(safe.chromaticLayer.accentHex).toBe("#3B9EFF");
    expect(safe.chromaticLayer.tintStrength).toBe(0.18);
    expect(safe.typography.textScale).toBe(1.25);

    for (const preset of BUILTIN_APPEARANCE_PRESETS) {
      const solved = solveAppearanceTokens(preset);
      expect(solved.apcaReport.primaryOnPanel).toBeGreaterThanOrEqual(75);
      expect(solved.apcaReport.secondaryOnElevated).toBeGreaterThanOrEqual(60);
    }
  });
});
