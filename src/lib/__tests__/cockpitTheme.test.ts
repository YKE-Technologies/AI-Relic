
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  applyAccountUiPrefsToDocument,
  applyUiPaletteToDocument,
  auditThemeChromaticSeparation,
  CHROMATIC_SEPARATION_FLOOR,
  DEFAULT_GLOW_INTENSITY,
  DEFAULT_HUD_FRAME,
  DEFAULT_MOTION_MODE,
  DEFAULT_SCANLINE_INTENSITY,
  loadAccountUiPrefs,
  saveAccountUiPrefs,
  validateAccentContrast,
  UI_ACCENT_PALETTES,
  UI_EXPERIMENTAL_THEMES,
  type UiAccentPaletteId,
  type UiExperimentalThemeId,
} from "../uiPrefs";

const tokensCss = readFileSync(resolve(process.cwd(), "src/styles/tokens.css"), "utf8");

type Vars = Record<string, string>;

/** Extracts the custom properties declared directly inside the first block matching selector. */
function blockVars(css: string, selector: string): Vars {
  const start = css.indexOf(selector + " {");
  if (start === -1) throw new Error("selector not found: " + selector);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  const body = css.slice(open + 1, close);
  const out: Vars = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

function resolveVar(name: string, layers: Vars[], depth = 0): string {
  if (depth > 10) throw new Error("var cycle at " + name);
  let value: string | undefined;
  for (const layer of layers) {
    if (layer[name] !== undefined) {
      value = layer[name];
      break;
    }
  }
  if (value === undefined) throw new Error("undefined token " + name);
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolveVar(ref[1], layers, depth + 1) : value;
}

function luminance(hex: string): number {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) throw new Error("not a hex color: " + hex);
  const ch = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
  const lin = ch.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const root = blockVars(tokensCss, ":root");

function presetLayers(id: UiAccentPaletteId): Vars[] {
  if (id === "fusion") return [root];
  return [blockVars(tokensCss, 'html[data-ui-palette="' + id + '"]'), root];
}

describe("Plan 36 cockpit theme presets", () => {
  it("keeps the saved palette ids and adds Deep-Space High Contrast", () => {
    const ids = UI_ACCENT_PALETTES.map((p) => p.id);
    expect(ids).toEqual(["fusion", "amber", "contrast", "crimson", "emerald"]);
    const names = Object.fromEntries(UI_ACCENT_PALETTES.map((p) => [p.id, p.name]));
    expect(names.fusion).toBe("Containment Monochrome");
    expect(names.amber).toBe("Elite Amber HUD");
    expect(names.contrast).toBe("Deep-Space High Contrast");
  });

  it("reconciles the default chassis tokens to the lore values", () => {
    expect(root["--relic-void"]).toBe("#090a0d");
    expect(root["--relic-panel"]).toBe("#101218");
    expect(root["--relic-elevated"]).toBe("#161922");
    expect(root["--relic-border"]).toBe("#242936");
    expect(root["--relic-text"]).toBe("#e6e8ee");
  });

  it("exposes semantic utilities through @theme inline so preset swaps propagate", () => {
    const theme = blockVars(tokensCss, "@theme inline");
    expect(theme["--color-surface-panel"]).toBe("var(--surface-panel)");
    expect(theme["--color-hairline"]).toBe("var(--border-hairline)");
    expect(theme["--color-ink-muted"]).toBe("var(--text-muted)");
    expect(theme["--color-accent"]).toBe("var(--accent)");
    expect(root["--surface-panel"]).toBe("var(--relic-panel)");
    expect(root["--border-hairline"]).toBe("var(--relic-border)");
  });

  it("meets the 4.5:1 contrast floor for secondary and muted text in every preset", () => {
    for (const p of UI_ACCENT_PALETTES) {
      const layers = presetLayers(p.id);
      for (const text of ["--text-secondary", "--text-muted"]) {
        for (const surface of ["--surface-panel", "--surface-elevated"]) {
          const ratio = contrast(resolveVar(text, layers), resolveVar(surface, layers));
          expect(ratio, p.id + " " + text + " on " + surface).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it("gives Deep-Space High Contrast stronger text and hairlines than the default", () => {
    const hi = presetLayers("contrast");
    expect(contrast(resolveVar("--text-muted", hi), resolveVar("--surface-panel", hi))).toBeGreaterThan(
      contrast(resolveVar("--text-muted", [root]), resolveVar("--surface-panel", [root]))
    );
    expect(resolveVar("--border-hairline", hi)).not.toBe(resolveVar("--border-hairline", [root]));
    // Same Fusion Blue accent as the default preset.
    const contrastSpec = UI_ACCENT_PALETTES.find((p) => p.id === "contrast")!;
    const fusionSpec = UI_ACCENT_PALETTES.find((p) => p.id === "fusion")!;
    expect(contrastSpec.hex).toBe(fusionSpec.hex);
  });

  it("defines a keyboard focus ring and a reduced-motion rule", () => {
    expect(tokensCss).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--border-focus\)/);
    expect(tokensCss).toContain("@media (prefers-reduced-motion: reduce)");
  });
});

describe("Plan 36 uiPrefs compatibility", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    };
    const attrs = new Map<string, string>();
    const props = new Map<string, string>();
    (globalThis as any).document = {
      documentElement: {
        style: {
          setProperty: (k: string, v: string) => void props.set(k, v),
          removeProperty: (k: string) => { props.delete(k); if (k === "accent-color") (globalThis as any).document.documentElement.style.accentColor = ""; },
          accentColor: "",
          props,
        },
        setAttribute: (k: string, v: string) => void attrs.set(k, v),
        removeAttribute: (k: string) => void attrs.delete(k),
        attrs,
      },
    };
  });

  it("loads previously saved crimson and emerald preferences unchanged", () => {
    for (const id of ["crimson", "emerald", "amber", "fusion"] as UiAccentPaletteId[]) {
      store.set("ai-relic:ui-prefs:v1:cmdr", JSON.stringify({ palette: id, hiddenWorkspaces: ["mining"] }));
      expect(loadAccountUiPrefs("cmdr")).toMatchObject({ palette: id, hiddenWorkspaces: ["mining"], experimentalTheme: null });
    }
  });

  it("persists the contrast preset per account and falls back to fusion for unknown ids", () => {
    saveAccountUiPrefs("cmdr", { palette: "contrast", hiddenWorkspaces: [] });
    expect(loadAccountUiPrefs("cmdr").palette).toBe("contrast");
    expect(loadAccountUiPrefs("other").palette).toBe("fusion");
    store.set("ai-relic:ui-prefs:v1:cmdr", JSON.stringify({ palette: "neon", hiddenWorkspaces: [] }));
    expect(loadAccountUiPrefs("cmdr").palette).toBe("fusion");
  });

  it("applies the preset id to the document and sets the accent variables", () => {
    applyUiPaletteToDocument("contrast");
    const el = (globalThis as any).document.documentElement;
    expect(el.attrs.get("data-ui-palette")).toBe("contrast");
    expect(el.style.props.get("--relic-accent")).toBe("#3B9EFF");
    applyUiPaletteToDocument("amber");
    expect(el.attrs.get("data-ui-palette")).toBe("amber");
    expect(el.style.props.get("--relic-accent")).toBe("#D99B38");
  });
});

describe("Plan 36 scoped shell readability", () => {
  const scoped = [
    "src/components/shell/TitleBar.tsx",
    "src/components/shell/NavRail.tsx",
    "src/components/settings/UiCustomizationPanel.tsx",
    "src/components/construction/HaulingTab.tsx",
    "src/components/dashboard/DashboardPage.tsx",
    "src/components/settings/SettingsPage.tsx",
    "src/App.tsx",
  ];

  it("has no sub-10px text and no low-contrast muted hex labels in scoped surfaces", () => {
    for (const f of scoped) {
      const src = readFileSync(resolve(process.cwd(), f), "utf8");
      expect(src.match(/text-\[(8|8\.5|9|9\.5)px\]/g) ?? [], f).toEqual([]);
      expect(src.match(/#5A6275|#656E85/gi) ?? [], f).toEqual([]);
    }
  });

  it("styles scoped surfaces from semantic tokens", () => {
    for (const f of scoped) {
      const src = readFileSync(resolve(process.cwd(), f), "utf8");
      expect(src, f).toMatch(/surface-|hairline|text-ink/);
    }
  });
});

function parseRgbColor(color: string, bgHex?: string): [number, number, number] {
  const hexMatch = color.trim().match(/^#([0-9a-f]{6})$/i);
  if (hexMatch) {
    return [
      parseInt(hexMatch[1].slice(0, 2), 16),
      parseInt(hexMatch[1].slice(2, 4), 16),
      parseInt(hexMatch[1].slice(4, 6), 16),
    ];
  }
  const rgbaMatch = color
    .trim()
    .match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (rgbaMatch) {
    const r = Number(rgbaMatch[1]);
    const g = Number(rgbaMatch[2]);
    const b = Number(rgbaMatch[3]);
    const a = rgbaMatch[4] === undefined ? 1 : Number(rgbaMatch[4]);
    if (a >= 1 || !bgHex) return [r, g, b];
    const [br, bg, bb] = parseRgbColor(bgHex);
    return [
      Math.round(r * a + br * (1 - a)),
      Math.round(g * a + bg * (1 - a)),
      Math.round(b * a + bb * (1 - a)),
    ];
  }
  throw new Error("Unsupported color format: " + color);
}

function luminanceRgb([r, g, b]: [number, number, number]): number {
  const lin = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRgb(a: [number, number, number], b: [number, number, number]): number {
  const la = luminanceRgb(a);
  const lb = luminanceRgb(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function experimentalLayers(id: UiExperimentalThemeId): Vars[] {
  return [blockVars(tokensCss, 'html[data-relic-theme="' + id + '"]'), root];
}

describe("Plan 65 experimental cockpit themes & visual depth", () => {
  it("registers all signature and experimental themes with swatch metadata", () => {
    expect(UI_EXPERIMENTAL_THEMES.map((t) => t.id)).toEqual([
      "obsidian-glass",
      "ion-wake",
      "ember-flight-deck",
      "graphite-horizon",
      "verdant-survey",
      "neon-overdrive",
      "synth-horizon",
      "california-salvage",
      "astral-observatory",
      "zaonce-exchange",
    ]);
    for (const t of UI_EXPERIMENTAL_THEMES) {
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.hint.length).toBeGreaterThan(0);
      expect(t.accentHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(t.secondaryHex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(["signature", "experimental"]).toContain(t.tier);
    }
  });

  it("M65.0 & M65.1: preserves exact pre-Plan-65 :root defaults for existing presets", () => {
    expect(root["--relic-card-bg"]).toBe("var(--relic-panel)");
    expect(root["--relic-card-border"]).toBe("var(--relic-border)");
    expect(root["--relic-specular"]).toBe("rgba(237, 242, 250, 0.04)");
    expect(root["--relic-card-shadow"]).toContain("0 6px 20px rgba(0, 0, 0, 0.28)");
    expect(root["--relic-card-blur"]).toBe("0px");
    expect(root["--relic-kpi-bg"]).toBe(
      "linear-gradient(180deg, var(--relic-elevated) 0%, var(--relic-panel) 100%)"
    );
    expect(root["--relic-kpi-shadow"]).toContain("0 4px 14px rgba(0, 0, 0, 0.25)");
    expect(root["--relic-inset-bg"]).toBe("var(--relic-inset)");
    expect(root["--relic-inset-border"]).toBe("rgba(38, 45, 61, 0.85)");
    expect(root["--relic-chrome-blur"]).toBe("0px");
    expect(root["--relic-header-grad"]).toBe("none");
    expect(root["--relic-canvas-grad"]).toBe("none");
    expect(root["--relic-accent-glow"]).toBe("none");
    expect(root["--surface-selected"]).toBe("var(--relic-elevated)");
    expect(root["--surface-popover"]).toBe("var(--relic-elevated)");
    expect(root["--text-tertiary"]).toBe("var(--text-hint)");
    expect(
      contrast(resolveVar("--relic-action-text", [root]), resolveVar("--relic-action-bg", [root]))
    ).toBeGreaterThanOrEqual(7.0);
  });

  it("M65.2 & D9: enforces all numeric contrast and surface-step minimums on every experimental theme", () => {
    const requiredTokens = [
      "--relic-void",
      "--relic-panel",
      "--relic-elevated",
      "--surface-hover",
      "--surface-selected",
      "--surface-popover",
      "--relic-border",
      "--relic-border-strong",
      "--relic-accent",
      "--relic-accent-hi",
      "--relic-accent-rgb",
      "--relic-action-bg",
      "--relic-action-text",
      "--text-primary",
      "--text-secondary",
      "--text-tertiary",
      "--text-hint",
      "--text-disabled",
    ];

    for (const theme of UI_EXPERIMENTAL_THEMES) {
      const block = blockVars(tokensCss, 'html[data-relic-theme="' + theme.id + '"]');
      for (const tok of requiredTokens) {
        expect(block[tok], `${theme.id} missing ${tok}`).toBeDefined();
      }
      const layers = experimentalLayers(theme.id);
      const canvas = resolveVar("--surface-canvas", layers);
      const panel = resolveVar("--surface-panel", layers);
      const elevated = resolveVar("--surface-elevated", layers);
      const popover = resolveVar("--surface-popover", layers);
      const primary = resolveVar("--text-primary", layers);
      const secondary = resolveVar("--text-secondary", layers);
      const tertiary = resolveVar("--text-tertiary", layers);
      const hint = resolveVar("--text-hint", layers);
      const disabled = resolveVar("--text-disabled", layers);
      const actionBg = resolveVar("--relic-action-bg", layers);
      const actionText = resolveVar("--relic-action-text", layers);
      const accent = resolveVar("--relic-accent", layers);
      const chromeBg = resolveVar("--relic-chrome-bg", layers);

      // Strict monotonic luminance ladder: canvas < panel < elevated <= popover
      expect(luminance(canvas), `${theme.id} L(canvas) < L(panel)`).toBeLessThan(luminance(panel));
      expect(luminance(panel), `${theme.id} L(panel) < L(elevated)`).toBeLessThan(luminance(elevated));
      expect(luminance(elevated), `${theme.id} L(elevated) <= L(popover)`).toBeLessThanOrEqual(luminance(popover));

      // Surface-step minimums (D9)
      expect(contrast(canvas, panel), `${theme.id} CR(canvas, panel)`).toBeGreaterThanOrEqual(1.055);
      expect(contrast(panel, elevated), `${theme.id} CR(panel, elevated)`).toBeGreaterThanOrEqual(1.07);
      expect(contrast(canvas, elevated), `${theme.id} CR(canvas, elevated)`).toBeGreaterThanOrEqual(1.135);

      // Primary text >= 12.0:1 across all surfaces
      for (const [label, bg] of [
        ["canvas", canvas],
        ["panel", panel],
        ["elevated", elevated],
        ["popover", popover],
      ] as const) {
        expect(contrast(primary, bg), `${theme.id} primary on ${label}`).toBeGreaterThanOrEqual(12.0);
      }

      // Secondary >= 7.0:1, Tertiary & Hint >= 4.5:1, Accent >= 3.0:1 on canvas/panel/elevated
      for (const [label, bg] of [
        ["canvas", canvas],
        ["panel", panel],
        ["elevated", elevated],
      ] as const) {
        expect(contrast(secondary, bg), `${theme.id} secondary on ${label}`).toBeGreaterThanOrEqual(7.0);
        expect(contrast(tertiary, bg), `${theme.id} tertiary on ${label}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(hint, bg), `${theme.id} hint on ${label}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(accent, bg), `${theme.id} accent on ${label}`).toBeGreaterThanOrEqual(3.0);
      }

      // Composited translucent chrome contrast (e.g., obsidian-glass)
      if (chromeBg.startsWith("rgba(")) {
        const composited = parseRgbColor(chromeBg, canvas);
        expect(contrastRgb(parseRgbColor(primary), composited), `${theme.id} primary on chrome`).toBeGreaterThanOrEqual(12.0);
        expect(contrastRgb(parseRgbColor(secondary), composited), `${theme.id} secondary on chrome`).toBeGreaterThanOrEqual(7.0);
        expect(contrastRgb(parseRgbColor(tertiary), composited), `${theme.id} tertiary on chrome`).toBeGreaterThanOrEqual(4.5);
      }

      // Strict text tier hierarchy on elevated surface
      expect(contrast(disabled, elevated), `${theme.id} disabled < tertiary`).toBeLessThan(contrast(tertiary, elevated));
      expect(contrast(tertiary, elevated), `${theme.id} tertiary < secondary`).toBeLessThan(contrast(secondary, elevated));
      expect(contrast(secondary, elevated), `${theme.id} secondary < primary`).toBeLessThan(contrast(primary, elevated));

      // Primary action tier >= 7.0:1
      expect(contrast(actionText, actionBg), `${theme.id} action text on action bg`).toBeGreaterThanOrEqual(7.0);
    }
  });

  it("M65.3: enforces reduced-transparency & more-contrast solid fallbacks and GPU-safe blur budget", () => {
    expect(tokensCss).toContain("@media (prefers-reduced-transparency: reduce), (prefers-contrast: more)");
    expect(tokensCss).toMatch(/prefers-reduced-transparency[\s\S]*--relic-chrome-bg:\s*var\(--relic-panel\)/);
    expect(tokensCss).toMatch(/prefers-reduced-transparency[\s\S]*--relic-chrome-blur:\s*0px/);
    expect(tokensCss).toMatch(/prefers-reduced-transparency[\s\S]*backdrop-filter:\s*none\s*!important/);
    // Every experimental theme's chrome blur stays <= 12px and card blur is 0px
    for (const theme of UI_EXPERIMENTAL_THEMES) {
      const block = blockVars(tokensCss, 'html[data-relic-theme="' + theme.id + '"]');
      const chromeBlurPx = parseFloat(block["--relic-chrome-blur"] ?? "0");
      const cardBlurPx = parseFloat(block["--relic-card-blur"] ?? "0");
      expect(chromeBlurPx, `${theme.id} chrome blur <= 12px`).toBeLessThanOrEqual(12);
      expect(cardBlurPx, `${theme.id} card blur === 0px`).toBe(0);
    }
  });

  describe("D8 palette suspension & restoration in uiPrefs", () => {
    const store = new Map<string, string>();
    beforeEach(() => {
      store.clear();
      (globalThis as any).window = {
        localStorage: {
          getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
          setItem: (k: string, v: string) => void store.set(k, v),
        },
      };
      const attrs = new Map<string, string>();
      const props = new Map<string, string>();
      (globalThis as any).document = {
        documentElement: {
          style: {
            setProperty: (k: string, v: string) => void props.set(k, v),
            removeProperty: (k: string) => {
              props.delete(k);
              if (k === "accent-color") (globalThis as any).document.documentElement.style.accentColor = "";
            },
            accentColor: "",
            props,
          },
          setAttribute: (k: string, v: string) => void attrs.set(k, v),
          removeAttribute: (k: string) => void attrs.delete(k),
          attrs,
        },
      };
    });

    it("loads legacy prefs without experimentalTheme as null and falls back to null on unknown ids", () => {
      store.set("ai-relic:ui-prefs:v1:cmdr", JSON.stringify({ palette: "amber", hiddenWorkspaces: ["mining"] }));
      expect(loadAccountUiPrefs("cmdr")).toEqual({
        palette: "amber",
        hiddenWorkspaces: ["mining"],
        experimentalTheme: null,
        glowIntensity: DEFAULT_GLOW_INTENSITY,
        scanlineIntensity: DEFAULT_SCANLINE_INTENSITY,
        hudFrame: DEFAULT_HUD_FRAME,
        motion: DEFAULT_MOTION_MODE,
        customAccentHex: null,
        cursorStyle: "os",
      });
      store.set(
        "ai-relic:ui-prefs:v1:cmdr",
        JSON.stringify({ palette: "emerald", hiddenWorkspaces: [], experimentalTheme: "not-a-theme" })
      );
      expect(loadAccountUiPrefs("cmdr").experimentalTheme).toBeNull();
      expect(loadAccountUiPrefs("cmdr").palette).toBe("emerald");
    });

    it("suspends data-ui-palette and inline accent vars when an experimental theme is active, and restores saved palette on exit", () => {
      const el = (globalThis as any).document.documentElement;
      saveAccountUiPrefs("cmdr", { palette: "amber", hiddenWorkspaces: [], experimentalTheme: null });
      expect(el.attrs.get("data-ui-palette")).toBe("amber");
      expect(el.attrs.has("data-relic-theme")).toBe(false);
      expect(el.style.props.get("--relic-accent")).toBe("#D99B38");

      // Activate experimental theme while preserving saved amber palette
      saveAccountUiPrefs("cmdr", { palette: "amber", hiddenWorkspaces: [], experimentalTheme: "obsidian-glass" });
      expect(el.attrs.get("data-relic-theme")).toBe("obsidian-glass");
      expect(el.attrs.has("data-ui-palette")).toBe(false);
      expect(el.style.props.has("--relic-accent")).toBe(false);
      expect(el.style.props.has("--relic-accent-hi")).toBe(false);
      expect(el.style.props.has("--relic-accent-rgb")).toBe(false);
      expect(el.style.accentColor).toBe("");
      expect(loadAccountUiPrefs("cmdr")).toEqual({
        palette: "amber",
        hiddenWorkspaces: [],
        experimentalTheme: "obsidian-glass",
        glowIntensity: DEFAULT_GLOW_INTENSITY,
        scanlineIntensity: DEFAULT_SCANLINE_INTENSITY,
        hudFrame: DEFAULT_HUD_FRAME,
        motion: DEFAULT_MOTION_MODE,
        customAccentHex: null,
        cursorStyle: "os",
      });

      // Leave experimental theme -> saved amber palette restored verbatim
      const saved = loadAccountUiPrefs("cmdr");
      saveAccountUiPrefs("cmdr", { ...saved, experimentalTheme: null });
      expect(el.attrs.has("data-relic-theme")).toBe(false);
      expect(el.attrs.get("data-ui-palette")).toBe("amber");
      expect(el.style.props.get("--relic-accent")).toBe("#D99B38");
      expect(el.style.props.get("--relic-accent-hi")).toBe("#F5C97B");
      expect(el.style.props.get("--relic-accent-rgb")).toBe("217, 155, 56");
      expect(el.style.accentColor).toBe("#D99B38");
    });
  });
});

describe("Plan 74 M74.2: validateAccentContrast & HUD visual prefs", () => {
  it("preserves already-compliant accents and clamps dark/low-contrast hex inputs to D9 floors", () => {
    const good = validateAccentContrast("#2de2e6", "#0e1320");
    expect(good.valid).toBe(true);
    expect(good.wasClamped).toBe(false);
    expect(good.contrastOnSurface).toBeGreaterThanOrEqual(3.0);
    expect(good.actionContrast).toBeGreaterThanOrEqual(7.0);

    for (const badHex of ["#0a0a0a", "#1c2030", "#664422", "#777777"]) {
      const res = validateAccentContrast(badHex, "#101218");
      expect(res.valid, badHex).toBe(true);
      expect(res.wasClamped, badHex).toBe(true);
      expect(res.contrastOnSurface, `${badHex} clamped surface CR`).toBeGreaterThanOrEqual(3.0);
      expect(res.actionContrast, `${badHex} clamped action CR`).toBeGreaterThanOrEqual(7.0);
    }

    const malformed = validateAccentContrast("not-a-hex", "#101218");
    expect(malformed.valid).toBe(false);
    expect(malformed.wasClamped).toBe(true);
  });

  it("applies HUD framing, glow scale, scanline opacity, reduced motion, and custom accent to documentElement", () => {
    const attrs = new Map<string, string>();
    const props = new Map<string, string>();
    (globalThis as any).document = {
      documentElement: {
        style: {
          setProperty: (k: string, v: string) => void props.set(k, v),
          removeProperty: (k: string) => void props.delete(k),
          accentColor: "",
        },
        setAttribute: (k: string, v: string) => void attrs.set(k, v),
        removeAttribute: (k: string) => void attrs.delete(k),
      },
    };

    applyAccountUiPrefsToDocument({
      palette: "fusion",
      hiddenWorkspaces: [],
      experimentalTheme: "neon-overdrive",
      glowIntensity: 80,
      scanlineIntensity: 50,
      hudFrame: "tactical",
      motion: "reduced",
      customAccentHex: "#111122",
    });

    expect(attrs.get("data-relic-theme")).toBe("neon-overdrive");
    expect(attrs.has("data-ui-palette")).toBe(false);
    expect(attrs.get("data-hud-frame")).toBe("tactical");
    expect(attrs.get("data-reduced-motion")).toBe("true");
    expect(props.get("--relic-glow-scale")).toBe("0.80");
    expect(props.get("--relic-scanline-opacity")).toBe("0.0400");
    expect(props.get("--relic-accent")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(props.get("--relic-accent")).not.toBe("#111122");
  });
});

describe("Plan 85 M85.1 & M85.3: Chromatic Separation Contract & new signature themes", () => {
  it("flags colliding accents and passes well-separated accents", () => {
    const clean = auditThemeChromaticSeparation("#38d9f5");
    expect(clean.ok).toBe(true);
    expect(clean.minDistance).toBeGreaterThanOrEqual(CHROMATIC_SEPARATION_FLOOR);

    const redCollision = auditThemeChromaticSeparation("#ff4d5e");
    expect(redCollision.ok).toBe(false);
    expect(redCollision.collisions.map((c) => c.channel)).toContain("critical");

    const greenCollision = auditThemeChromaticSeparation("#4fb39a");
    expect(greenCollision.ok).toBe(false);
    expect(greenCollision.collisions.map((c) => c.channel)).toContain("complete");
  });

  it("enforces Chromatic Separation Contract across all signature/experimental themes and default/contrast/emerald palettes", () => {
    for (const theme of UI_EXPERIMENTAL_THEMES) {
      const layers = experimentalLayers(theme.id);
      const res = auditThemeChromaticSeparation(resolveVar("--relic-accent", layers), {
        complete: resolveVar("--status-complete", layers),
        active: resolveVar("--status-active", layers),
        warning: resolveVar("--status-warning", layers),
        critical: resolveVar("--status-critical", layers),
      });
      expect(
        res.ok,
        `${theme.id} chromatic collision: ${res.collisions.map((c) => `${c.channel}=${c.distance}`).join(", ")}`
      ).toBe(true);
    }

    for (const paletteId of ["fusion", "contrast", "emerald"] as const) {
      const layers = presetLayers(paletteId);
      const spec = UI_ACCENT_PALETTES.find((p) => p.id === paletteId)!;
      const res = auditThemeChromaticSeparation(spec.hex, {
        complete: resolveVar("--status-complete", layers),
        active: resolveVar("--status-active", layers),
        warning: resolveVar("--status-warning", layers),
        critical: resolveVar("--status-critical", layers),
      });
      expect(
        res.ok,
        `${paletteId} chromatic collision: ${res.collisions.map((c) => `${c.channel}=${c.distance}`).join(", ")}`
      ).toBe(true);
    }
  });
});
