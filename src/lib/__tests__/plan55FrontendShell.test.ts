import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { WORKSPACE_KEYBIND_TARGETS } from "../keybinds";
import {
  applyPageSubTab,
  clearSubTabRegistryForTests,
  registerPageSubTab,
} from "../bridge/controlBridge";
import {
  getPersistedSubTab,
  resetPersistedSubTabs,
  setPersistedSubTab,
} from "../shell/subTabMemory";
import { summarizeConstructionCounts } from "../construction/constructionSummary";
import { UI_ACCENT_PALETTES, type UiAccentPaletteId } from "../uiPrefs";

const tokensCss = readFileSync(
  resolve(process.cwd(), "src/styles/tokens.css"),
  "utf8"
);

type Vars = Record<string, string>;

function blockVars(css: string, selector: string): Vars {
  const start = css.indexOf(selector + " {");
  if (start === -1) throw new Error("selector not found: " + selector);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  const body = css.slice(open + 1, close);
  const out: Vars = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    out[m[1]] = m[2].trim();
  }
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
  const lin = ch.map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );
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

describe("Plan 55 — Frontend Shell, View Consistency & Error Surfacing", () => {
  beforeEach(() => {
    clearSubTabRegistryForTests();
    resetPersistedSubTabs();
  });

  it("M55.1 (F2): includes Squadron in WORKSPACE_KEYBIND_TARGETS", () => {
    expect(WORKSPACE_KEYBIND_TARGETS).toContainEqual({
      id: "squadron",
      label: "Squadron",
    });
  });

  it("M55.2 (F4): preserves a bridge sub-tab change after leaving and returning to the page", () => {
    const validTabs = ["active", "sites", "materials", "engineering"] as const;

    // First mount: default sub-tab is "active"
    let mountedTab: (typeof validTabs)[number] = getPersistedSubTab(
      "mining",
      "active",
      validTabs
    );
    expect(mountedTab).toBe("active");

    const unregister = registerPageSubTab(
      "mining",
      validTabs,
      () => mountedTab,
      (next) => {
        mountedTab = next as (typeof validTabs)[number];
        setPersistedSubTab("mining", next);
      }
    );

    // Bridge navigates to mining --tab engineering
    const res = applyPageSubTab("mining", "engineering");
    expect(res).toEqual({ ok: true, appliedImmediately: true });
    expect(mountedTab).toBe("engineering");

    // Leave page (unmount)
    unregister();

    // Return to page (remount) -> restored tab is still "engineering"
    const restoredTab = getPersistedSubTab("mining", "active", validTabs);
    expect(restoredTab).toBe("engineering");
  });

  it("M55.4 (F6): reconciles Dashboard and Construction active-depot and planned-slot counts", () => {
    const depots = [
      { complete: true, failed: false },
      { complete: false, failed: true },
    ];
    const plans = Array.from({ length: 77 }, (_, i) => ({ id: `slot-${i}` }));

    const dashboardCounts = summarizeConstructionCounts(depots, plans);
    const constructionCounts = summarizeConstructionCounts(depots, plans);

    expect(dashboardCounts).toEqual(constructionCounts);
    expect(dashboardCounts.activeDepots).toBe(0);
    expect(dashboardCounts.plannedSlots).toBe(77);
    expect(dashboardCounts.summaryLine).toBe("0 active depots · 77 planned slots");
  });

  it("M55.6 (F8): keeps hint and muted text at >= 4.5:1 WCAG AA contrast on #090A0D and #101218 across all presets", () => {
    expect(tokensCss).toContain("color: var(--text-hint);");
    for (const p of UI_ACCENT_PALETTES) {
      const layers = presetLayers(p.id);
      const hintHex = resolveVar("--text-hint", layers);
      const mutedHex = resolveVar("--text-muted", layers);
      const disabledHex = resolveVar("--text-disabled", layers);

      expect(
        contrast(hintHex, "#090a0d"),
        `${p.id} --text-hint (${hintHex}) on #090a0d`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(hintHex, "#101218"),
        `${p.id} --text-hint (${hintHex}) on #101218`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(mutedHex, "#090a0d"),
        `${p.id} --text-muted (${mutedHex}) on #090a0d`
      ).toBeGreaterThanOrEqual(4.5);
      // Truly disabled controls remain visually dimmer than readable hint text
      expect(contrast(disabledHex, "#090a0d")).toBeLessThan(
        contrast(hintHex, "#090a0d")
      );
    }
  });
});
