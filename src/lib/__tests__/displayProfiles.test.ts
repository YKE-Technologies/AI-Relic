import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { DisplayInfo, DisplayProfile } from "../types";
import {
  clampUiZoom,
  DISPLAY_PROFILES_STORAGE_KEY,
  displayProfileKeysForDisplay,
  fallbackMatchedProfileKeys,
  filterCompletedManifestRows,
  loadDisplayProfiles,
  resetDisplayProfileKeys,
  resetAllDisplayProfiles,
  resetDisplayProfile,
  resolveDisplayProfile,
  saveDisplayProfile,
  stepUiZoom,
  suggestedDisplayProfile,
} from "../uiPrefs";

const PRIMARY_DISPLAY: DisplayInfo = {
  fingerprint: "\\\\.\\DISPLAY1|1920x1080@100",
  name: "\\\\.\\DISPLAY1",
  isPrimary: true,
  physicalWidth: 1920,
  physicalHeight: 1080,
  positionX: 0,
  positionY: 0,
  scaleFactor: 1.0,
  workAreaWidth: 1920,
  workAreaHeight: 1040,
};

const TABLET_DISPLAY: DisplayInfo = {
  fingerprint: "\\\\.\\DISPLAY2|1920x1080@100",
  name: "\\\\.\\DISPLAY2",
  isPrimary: false,
  physicalWidth: 1920,
  physicalHeight: 1080,
  positionX: 0,
  positionY: 1080,
  scaleFactor: 1.0,
  workAreaWidth: 1920,
  workAreaHeight: 1040,
};

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, "window", {
    value: { localStorage: mockStorage },
    configurable: true,
  });
  return store;
}

describe("Plan 30: Per-Display Viewport Profiles & Proportional Zoom", () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it("clamps zoom to 0.75..2.00 and steps cleanly past 125% up to 200%", () => {
    expect(clampUiZoom(0.5)).toBe(0.75);
    expect(clampUiZoom(1.25)).toBe(1.25);
    expect(clampUiZoom(2.0)).toBe(2.0);
    expect(clampUiZoom(2.4)).toBe(2.0);
    expect(clampUiZoom(Number.NaN)).toBe(1);

    expect(stepUiZoom(1.25, 1)).toBe(1.4);
    expect(stepUiZoom(1.4, 1)).toBe(1.5);
    expect(stepUiZoom(1.5, 1)).toBe(1.75);
    expect(stepUiZoom(1.75, 1)).toBe(2);
    expect(stepUiZoom(2, 1)).toBe(2);
    expect(stepUiZoom(0.75, -1)).toBe(0.75);
  });

  it("round-trips save/load/reset profiles and clamps invalid stored zoom values", () => {
    const tabletProf: DisplayProfile = {
      zoom: 1.75,
      density: "tablet-hud",
      tableLayout: "proportional",
      hideCompletedRows: true,
      navRail: "collapsed",
      compactTitleBar: true,
    };
    saveDisplayProfile(TABLET_DISPLAY.fingerprint, tabletProf);
    const loaded = loadDisplayProfiles();
    expect(loaded[TABLET_DISPLAY.fingerprint]).toEqual(tabletProf);

    // Out-of-range zoom stored manually in localStorage is safely clamped
    window.localStorage.setItem(
      DISPLAY_PROFILES_STORAGE_KEY,
      JSON.stringify({
        [TABLET_DISPLAY.fingerprint]: { ...tabletProf, zoom: 4.5 },
      })
    );
    const sanitized = loadDisplayProfiles();
    expect(sanitized[TABLET_DISPLAY.fingerprint].zoom).toBe(2.0);

    resetDisplayProfile(TABLET_DISPLAY.fingerprint);
    expect(loadDisplayProfiles()[TABLET_DISPLAY.fingerprint]).toBeUndefined();

    saveDisplayProfile(PRIMARY_DISPLAY.fingerprint, suggestedDisplayProfile(PRIMARY_DISPLAY, 1.25));
    resetAllDisplayProfiles();
    expect(Object.keys(loadDisplayProfiles())).toHaveLength(0);
  });

  it("inherits saved global scale on primary and applies readable default on unknown secondary display", () => {
    const resPrimary = resolveDisplayProfile(PRIMARY_DISPLAY, {}, 1.25);
    expect(resPrimary.isSaved).toBe(false);
    expect(resPrimary.profile.zoom).toBe(1.25);
    expect(resPrimary.profile.density).toBe("standard");
    expect(resPrimary.profile.navRail).toBe("auto");

    const resTablet = resolveDisplayProfile(TABLET_DISPLAY, {}, 1.25);
    expect(resTablet.isSaved).toBe(false);
    expect(resTablet.profile.zoom).toBe(1.5);
    expect(resTablet.profile.density).toBe("compact");
    expect(resTablet.profile.tableLayout).toBe("proportional");
    expect(resTablet.profile.hideCompletedRows).toBe(true);
    expect(resTablet.profile.navRail).toBe("auto");
  });

  it("filters 0 t completed manifest rows when hideCompleted is enabled", () => {
    const rows = [
      { symbol: "copper", rawRemaining: 0 },
      { symbol: "steel", rawRemaining: 4200 },
      { symbol: "liquidoxygen", rawRemaining: 0 },
      { symbol: "foodcartridges", rawRemaining: 310 },
    ];
    expect(filterCompletedManifestRows(rows, false)).toHaveLength(4);
    expect(filterCompletedManifestRows(rows, true).map((r) => r.symbol)).toEqual([
      "steel",
      "foodcartridges",
    ]);
  });

  it("F1: does not leak a saved profile across identical-resolution displays", () => {
    const tabletProf: DisplayProfile = {
      zoom: 1.75,
      density: "tablet-hud",
      tableLayout: "proportional",
      hideCompletedRows: true,
      navRail: "collapsed",
      compactTitleBar: true,
    };
    const both = [PRIMARY_DISPLAY, TABLET_DISPLAY];

    // Only the tablet profile is saved: the primary must get its own suggested default.
    const onlyTablet = { [TABLET_DISPLAY.fingerprint]: tabletProf };
    const primary = resolveDisplayProfile(PRIMARY_DISPLAY, onlyTablet, 1.25, both);
    expect(primary.isSaved).toBe(false);
    expect(primary.matchedKey).toBeNull();
    expect(primary.profile.zoom).toBe(1.25);
    expect(primary.profile.density).toBe("standard");
    expect(primary.profile.hideCompletedRows).toBe(false);

    // Reverse: only the primary profile is saved: the tablet must get its own default.
    const primaryProf: DisplayProfile = {
      ...suggestedDisplayProfile(PRIMARY_DISPLAY, 1),
      zoom: 1,
    };
    const onlyPrimary = { [PRIMARY_DISPLAY.fingerprint]: primaryProf };
    const tablet = resolveDisplayProfile(TABLET_DISPLAY, onlyPrimary, 1.25, both);
    expect(tablet.isSaved).toBe(false);
    expect(tablet.matchedKey).toBeNull();
    expect(tablet.profile.zoom).toBe(1.5);

    // Without a known connected list the suffix fallback is skipped (conservative).
    const unknown = resolveDisplayProfile(PRIMARY_DISPLAY, onlyTablet, 1.25);
    expect(unknown.isSaved).toBe(false);
  });

  it("F1: still adopts a renumbered DISPLAYn key when no other connected display shares the resolution", () => {
    const renumbered: DisplayInfo = {
      ...TABLET_DISPLAY,
      fingerprint: "\\\\.\\DISPLAY3|1920x1080@100",
      name: "\\\\.\\DISPLAY3",
    };
    const oldKey = "\\\\.\\DISPLAY2|1920x1080@100";
    const saved: DisplayProfile = {
      ...suggestedDisplayProfile(TABLET_DISPLAY, 1),
      zoom: 1.75,
    };
    // Tablet alone on the desk after Windows renumbered DISPLAY2 -> DISPLAY3.
    const res = resolveDisplayProfile(renumbered, { [oldKey]: saved }, 1, [renumbered]);
    expect(res.isSaved).toBe(true);
    expect(res.matchedKey).toBe(oldKey);
    expect(res.profile.zoom).toBe(1.75);

    // But if the old name still belongs to a connected display, never adopt it.
    const stillConnected = resolveDisplayProfile(
      renumbered,
      { [oldKey]: saved },
      1,
      [renumbered, TABLET_DISPLAY]
    );
    expect(stillConnected.isSaved).toBe(false);
  });

  it("F3: reset keys include fallback-matched keys, and those are not orphans", () => {
    const dpiChanged: DisplayInfo = {
      ...PRIMARY_DISPLAY,
      fingerprint: "\\\\.\\DISPLAY1|1920x1080@125",
      scaleFactor: 1.25,
    };
    const oldKey = PRIMARY_DISPLAY.fingerprint;
    const profiles = {
      [oldKey]: { ...suggestedDisplayProfile(PRIMARY_DISPLAY, 1), zoom: 1.4 },
    };
    const connected = [dpiChanged, TABLET_DISPLAY];
    const resolved = resolveDisplayProfile(dpiChanged, profiles, 1, connected);
    expect(resolved.matchedKey).toBe(oldKey);

    saveDisplayProfile(oldKey, profiles[oldKey]);
    const keys = displayProfileKeysForDisplay(dpiChanged, profiles, connected);
    expect(keys).toContain(dpiChanged.fingerprint);
    expect(keys).toContain(oldKey);
    expect(fallbackMatchedProfileKeys(connected, profiles).has(oldKey)).toBe(true);

    expect(loadDisplayProfiles()[oldKey]).toBeDefined();
    resetDisplayProfileKeys(keys);
    const after = loadDisplayProfiles();
    expect(after[oldKey]).toBeUndefined();
    expect(resolveDisplayProfile(dpiChanged, after, 1, connected).isSaved).toBe(false);
  });
});

describe("Plan 74 §9: DISPLAY2 tablet-hud framing & scanline guard", () => {
  it("tightens spacing/chamfer tokens and auto-suppresses scanlines under html[data-density=\"tablet-hud\"]", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles/tokens.css"), "utf8");
    expect(css).toMatch(/html\[data-density="tablet-hud"\]\s*\{[^}]*--space-panel-pad:\s*0\.625rem/);
    expect(css).toMatch(/html\[data-density="tablet-hud"\]\s*\{[^}]*--hud-chamfer:\s*5px/);
    expect(css).toMatch(/html\[data-density="tablet-hud"\]\s+body::after\s*\{[^}]*display:\s*none\s*!important/);
  });
});
