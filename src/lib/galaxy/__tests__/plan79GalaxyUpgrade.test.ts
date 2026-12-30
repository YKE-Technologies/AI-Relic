import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GALAXY_CENTER_ON_CLICK_KEY,
  loadGalaxyCenterOnClickPref,
  saveGalaxyCenterOnClickPref,
} from "../galaxyPrefs";
import {
  buildRecentJumpTrailSegments,
  mergeJournalOverlaysIntoNodes,
} from "../journalLayers";
import { HIP_88323_ADDRESS, HIP_88323_POS_LY } from "../model";
import {
  buildFormalRouteModel,
  classifyStarFuelClass,
} from "../routeSystem";
import type { GalacticNode, GalaxyJournalContext } from "../types";

const REPO_ROOT = resolve(__dirname, "../../../..");

describe("Plan 79: Universal Galactic Map — Route System, Journal Layers & Embeddable Cards", () => {
  it("classifies KGBFOAM scoopable, neutron, white dwarf, and non-scoopable star classes", () => {
    expect(classifyStarFuelClass("G")).toBe("scoopable");
    expect(classifyStarFuelClass("k")).toBe("scoopable");
    expect(classifyStarFuelClass("N")).toBe("neutron");
    expect(classifyStarFuelClass("DA")).toBe("white_dwarf");
    expect(classifyStarFuelClass("L")).toBe("non_scoopable");
    expect(classifyStarFuelClass("T")).toBe("non_scoopable");
    expect(classifyStarFuelClass("")).toBe("unknown");
  });

  it("builds completed/active/remaining route legs, computes exact f64 distances, and flags consecutive unscoopable stars", () => {
    const navRoute = {
      active: true,
      hops: [
        { starSystem: "Origin", systemAddress: 1, starPos: [0, 0, 0] as [number, number, number], starClass: "G" },
        { starSystem: "Mid", systemAddress: 2, starPos: [10, 0, 0] as [number, number, number], starClass: "K" },
        { starSystem: "Dry 1", systemAddress: 3, starPos: [20, 0, 0] as [number, number, number], starClass: "L" },
        { starSystem: "Dry 2", systemAddress: 4, starPos: [30, 0, 0] as [number, number, number], starClass: "T" },
      ],
      nextScoopable: false,
      remainingJumps: 2,
      lastFuelUsed: 4.0,
    };

    const model = buildFormalRouteModel(navRoute, {
      systemAddress: 2,
      systemName: "Mid",
      posLy: [10, 0, 0],
      updatedAt: "2026-12-29T00:00:00Z",
    });

    expect(model.active).toBe(true);
    expect(model.currentHopIndex).toBe(1);
    expect(model.completedLegs).toHaveLength(1);
    expect(model.activeLeg?.fromSystem).toBe("Mid");
    expect(model.activeLeg?.toSystem).toBe("Dry 1");
    expect(model.remainingLegs).toHaveLength(1);
    expect(model.totalDistanceLy).toBeCloseTo(30, 4);
    expect(model.remainingDistanceLy).toBeCloseTo(20, 4);
    expect(model.unscoopableStreakAhead).toBe(2);
    expect(model.fuelWarning).toBe(true);
    expect(model.estimatedFuelTons).toBeCloseTo(8.0, 4);
  });

  it("enriches squadron nodes with real journal metadata and appends live ship / visited / mission nodes without duplicates", () => {
    const base: GalacticNode[] = [
      {
        id: String(HIP_88323_ADDRESS),
        kind: "squadron_system",
        systemAddress: HIP_88323_ADDRESS,
        name: "HIP 88323",
        posLy: HIP_88323_POS_LY,
        isHome: true,
        hydrated: true,
      },
    ];
    const ctx: GalaxyJournalContext = {
      liveShip: {
        systemAddress: 999,
        systemName: "Col 285 Sector Test",
        posLy: [-220, 135, 64],
        shipType: "Type-9",
        maxJumpRange: 38.2,
        updatedAt: "2026-12-29T00:00:00Z",
      },
      visitedSystems: [
        {
          systemAddress: HIP_88323_ADDRESS,
          name: "HIP 88323",
          posLy: HIP_88323_POS_LY,
          security: "Low",
          controllingPower: "Edmund Mahon",
          powerplayState: "Fortified",
          powers: ["Edmund Mahon"],
          population: 105_000_000,
          visitCount: 14,
          firstVisitedAt: "2026-12-12T00:00:00Z",
          lastVisitedAt: "2026-12-29T00:00:00Z",
        },
        {
          systemAddress: 777,
          name: "Visited Frontier",
          posLy: [-210, 130, 60],
          powers: [],
          population: 0,
          visitCount: 2,
          firstVisitedAt: "2026-12-20T00:00:00Z",
          lastVisitedAt: "2026-12-28T00:00:00Z",
        },
      ],
      recentJumps: [
        { timestamp: "2026-12-28T01:00:00Z", systemAddress: HIP_88323_ADDRESS, systemName: "HIP 88323", posLy: HIP_88323_POS_LY },
        { timestamp: "2026-12-28T01:05:00Z", systemAddress: 999, systemName: "Col 285 Sector Test", posLy: [-220, 135, 64] },
      ],
      parkedAssets: [],
      carrierJumpArcs: [],
      activeMissionTargets: [
        {
          systemName: "HIP 88323",
          systemAddress: HIP_88323_ADDRESS,
          posLy: HIP_88323_POS_LY,
          missionCount: 3,
          sampleTitles: ["Deliver Steel"],
          factions: ["YKE Technologies"],
        },
      ],
    };

    const merged = mergeJournalOverlaysIntoNodes(base, ctx, {
      showVisited: true,
      showShip: true,
      showMissions: true,
    });

    // HIP 88323 enriched in place (no duplicate), + my_ship node + Visited Frontier
    expect(merged).toHaveLength(3);
    const hip = merged.find((n) => n.systemAddress === HIP_88323_ADDRESS)!;
    expect(hip.security).toBe("Low");
    expect(hip.controllingPower).toBe("Edmund Mahon");
    expect(hip.visitCount).toBe(14);
    expect(hip.missionCount).toBe(3);

    expect(merged.some((n) => n.kind === "my_ship" && n.name === "Col 285 Sector Test")).toBe(true);
    expect(merged.some((n) => n.kind === "visited_system" && n.name === "Visited Frontier")).toBe(true);

    const trail = buildRecentJumpTrailSegments(ctx.recentJumps);
    expect(trail).toHaveLength(1);
  });

  it("persists Center on Click preference with default true and embeds GalaxyMapCard on Factions, Missions, and Dashboard", () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    };
    try {
      expect(loadGalaxyCenterOnClickPref()).toBe(true);
      saveGalaxyCenterOnClickPref(false);
      expect(store.get(GALAXY_CENTER_ON_CLICK_KEY)).toBe("0");
      expect(loadGalaxyCenterOnClickPref()).toBe(false);
      saveGalaxyCenterOnClickPref(true);
      expect(store.get(GALAXY_CENTER_ON_CLICK_KEY)).toBe("1");
      expect(loadGalaxyCenterOnClickPref()).toBe(true);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }

    for (const rel of [
      "src/components/status/FactionsPage.tsx",
      "src/components/status/MissionsPage.tsx",
      "src/components/dashboard/DashboardPage.tsx",
    ]) {
      const src = readFileSync(resolve(REPO_ROOT, rel), "utf8");
      expect(src, `${rel} should embed GalaxyMapCard`).toContain("<GalaxyMapCard");
    }
  });
});
