import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SystemSnapshot } from "../../../lib/types";

const mockStoreState = vi.hoisted(() => ({
  snapshot: null as SystemSnapshot | null,
  journalStatus: null,
  authStatus: null,
  aiCoreStatus: null,
  activeLayer: "local" as const,
  loading: false,
  settingsTab: "general" as "general" | "baseline" | "cloud",
  autoFollowInGameSystem: false,
  autoFollowStatus: null as string | null,
  refreshJournalStatus: vi.fn(),
  triggerJournalRescan: vi.fn(),
  updateJournalPath: vi.fn(),
  setActiveView: vi.fn(),
  setSettingsOpen: vi.fn(),
  setSettingsTab: vi.fn(),
  setAiCoreStatus: vi.fn(),
  setAutoFollowInGameSystem: vi.fn(),
}));

vi.mock("../../../store/appStore", () => ({
  useAppStore: <T,>(selector: (s: typeof mockStoreState) => T): T => selector(mockStoreState),
}));

import { SettingsPage } from "../SettingsPage";

function makeSettingsSnapshot(systemName: string | null): SystemSnapshot {
  return {
    systemAddress: 628902365547,
    systemName: systemName ?? "",
    starPosLy: [-250, 140, 50],
    physicalBodyCount: 1,
    activeLayer: "local",
    aiCoreEnabled: false,
    localOnlyMode: false,
    dbLocationLabel: "relic.db",
    importWarning: null,
    bodies: [
      {
        bodyId: 1,
        name: `${systemName || "Active"} A`,
        bodyType: "Star",
        subType: "G",
        distanceToArrivalLs: 0,
        radiusM: 695700000,
        massKg: 1.989e30,
        surfaceGravityMs2: null,
        surfaceTempK: 5778,
        landable: false,
        semiMajorAxisM: null,
        eccentricity: null,
        orbitalInclinationDeg: null,
        periapsisDeg: null,
        orbitalPeriodS: null,
        ascendingNodeDeg: null,
        meanAnomalyDeg: null,
        parentBodyId: null,
        rings: [],
      },
    ],
    stations: [],
    depots: [],
    carriers: [],
    signals: [
      {
        signalKey: "sig-1",
        signalName: "Nav Beacon",
        signalType: "NavBeacon",
        isStation: false,
        bodyName: null,
        observedAt: null,
      },
    ],
    plans: [],
    claims: [],
    pilot: {
      cmdrName: "CMDR Tester",
      credits: 1000,
      shipType: "Mandalay",
      shipName: "Test Ship",
      currentSystem: systemName ?? "Sol",
      currentSystemAddress: 628902365547,
      docked: false,
      dockedStation: null,
      cargoCount: 0,
      cargo: [],
      lastJournalEventAt: null,
    },
    managedSystems: [],
    colonyRegions: [],
    activeProfile: null,
    roster: [],
  } as unknown as SystemSnapshot;
}

describe("Plan 62 M62.3 & M62.4: SettingsPage dynamic system labels and follow toggle", () => {
  it("renders dynamic active system labels on Journals & Status and Baseline tabs with zero hardcoded HIP 88323 strings", () => {
    mockStoreState.snapshot = makeSettingsSnapshot("HIP 88536");
    mockStoreState.settingsTab = "general";
    mockStoreState.loading = false;
    mockStoreState.autoFollowInGameSystem = true;
    mockStoreState.autoFollowStatus = "Current system Maia is not managed";

    const generalHtml = renderToStaticMarkup(createElement(SettingsPage));
    expect(generalHtml).toContain("HIP 88536 Data");
    expect(generalHtml).toContain("HIP 88536 System Baseline");
    expect(generalHtml).toContain("Live Pilot &amp; HIP 88536 Signal Telemetry");
    expect(generalHtml).toContain("Detected HIP 88536 Installations &amp; Signals (1)");
    expect(generalHtml).toContain("Follow my in-game system");
    expect(generalHtml).toContain("Current system Maia is not managed");
    expect(generalHtml).not.toContain("HIP 88323");

    mockStoreState.settingsTab = "baseline";
    const baselineHtml = renderToStaticMarkup(createElement(SettingsPage));
    expect(baselineHtml).toContain("HIP 88536 Verified SI Orbital Baseline Table (1 nodes)");
    expect(baselineHtml).not.toContain("HIP 88323");
  });

  it("falls back to System Data and Active System while unloaded", () => {
    mockStoreState.snapshot = null;
    mockStoreState.settingsTab = "general";
    mockStoreState.loading = true;
    mockStoreState.autoFollowInGameSystem = false;
    mockStoreState.autoFollowStatus = null;

    const generalHtml = renderToStaticMarkup(createElement(SettingsPage));
    expect(generalHtml).toContain("System Data");
    expect(generalHtml).toContain("Active System System Baseline");
    expect(generalHtml).toContain("Live Pilot &amp; Active System Signal Telemetry");
    expect(generalHtml).not.toContain("HIP 88323");
  });

  it("has zero hardcoded HIP 88323 strings in SettingsPage.tsx and uses Synced Global State toast", () => {
    const src = readFileSync(
      resolve(process.cwd(), "src/components/settings/SettingsPage.tsx"),
      "utf8"
    );
    expect(src).not.toContain("HIP 88323");
    expect(src).toContain("Synced Global State:");
  });
});
