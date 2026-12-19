import { describe, expect, it } from "vitest";
import {
  analyzeFactions,
  buildInfluenceSeries,
  classifyPopulationInertia,
  computeBuiltVsPlannedStats,
} from "../factionsEconomy";
import type { SystemBgsSnapshot } from "../../types";
import type { TrailblazersCatalog } from "../../trailblazers/planner";

const DAY1: SystemBgsSnapshot = {
  recordedAt: "2026-12-13T18:00:00Z",
  dayKey: "2026-12-13",
  population: 104_500_000,
  allegiance: "Independent",
  government: "Corporate",
  security: "Low Security",
  economy: "Refinery",
  secondEconomy: "Military",
  controllingFaction: "YKE Technologies",
  factions: [
    {
      name: "YKE Technologies",
      influence: 0.665,
      factionState: "Expansion",
      government: "Corporate",
      allegiance: "Independent",
      happiness: "Happy",
      activeStates: ["Expansion"],
      pendingStates: [],
      recoveringStates: [],
      isControlling: true,
      squadronFaction: true,
    },
    {
      name: "Xenological Protection Agency",
      influence: 0.235,
      factionState: "None",
      government: "Corporate",
      allegiance: "Independent",
      happiness: "Happy",
      activeStates: [],
      pendingStates: [],
      recoveringStates: [],
      isControlling: false,
      squadronFaction: false,
    },
    {
      name: "HIP 69738 Crimson Gang",
      influence: 0.02,
      factionState: "None",
      government: "Anarchy",
      allegiance: "Independent",
      happiness: "Happy",
      activeStates: [],
      pendingStates: [],
      recoveringStates: [],
      isControlling: false,
      squadronFaction: false,
    },
  ],
  conflicts: [],
};

const DAY2: SystemBgsSnapshot = {
  ...DAY1,
  recordedAt: "2026-12-14T12:00:00Z",
  dayKey: "2026-12-14",
  population: 105_705_662,
  factions: [
    { ...DAY1.factions[0], influence: 0.683 },
    { ...DAY1.factions[1], influence: 0.22 },
    { ...DAY1.factions[2], influence: 0.021 },
  ],
};

describe("Factions & Economy analytics", () => {
  it("classifies HIP 88323 population into High Inertia Major Colony band", () => {
    const band = classifyPopulationInertia(105_705_662);
    expect(band.inertia).toBe("high");
    expect(band.label).toContain("Major Colony");
  });

  it("computes daily Influence deltas, Retreat watch, and trend series", () => {
    const { factions, alerts } = analyzeFactions(DAY2, [DAY1, DAY2]);
    expect(factions[0].name).toBe("YKE Technologies");
    expect(factions[0].influencePct).toBe(68.3);
    expect(factions[0].deltaPct).toBe(1.8);
    expect(factions[1].deltaPct).toBe(-1.5);
    expect(alerts.some((a) => a.code === "RETREAT")).toBe(true);

    const series = buildInfluenceSeries([DAY1, DAY2]);
    expect(series.length).toBe(3);
    expect(series[0].points.map((p) => p.influencePct)).toEqual([66.5, 68.3]);
  });

  it("splits built vs planned Trailblazers 6-stat profile accurately", () => {
    const catalog: TrailblazersCatalog = {
      schemaVersion: 1,
      notes: "",
      facilities: [
        {
          key: "refinery_hub",
          name: "Refinery Hub",
          category: "Surface Hub",
          location: "surface",
          tier: 2,
          isPort: false,
          costT2: 0,
          costT3: 0,
          rewardT2: 0,
          rewardT3: 1,
          economy: "Refinery",
          stats: {
            population: 1,
            security: -1,
            techLevel: 3,
            wealth: 5,
            standardOfLiving: -2,
            developmentLevel: 7,
          },
          estimatedTons: 9900,
          commodities: [],
        },
      ],
    };

    const split = computeBuiltVsPlannedStats(
      [
        {
          id: "p1",
          layer: "local",
          bodyId: 7,
          slotKind: "surface",
          slotIndex: 0,
          facilityKey: "refinery_hub",
          customName: null,
          status: "built",
          priority: 1,
          notes: null,
          updatedBy: null,
          updatedAt: "2026-12-14T00:00:00Z",
        },
        {
          id: "p2",
          layer: "local",
          bodyId: 8,
          slotKind: "surface",
          slotIndex: 0,
          facilityKey: "refinery_hub",
          customName: null,
          status: "planned",
          priority: 2,
          notes: null,
          updatedBy: null,
          updatedAt: "2026-12-14T00:00:00Z",
        },
      ],
      catalog
    );

    expect(split.builtCount).toBe(1);
    expect(split.plannedCount).toBe(1);
    expect(split.built.developmentLevel).toBe(7);
    expect(split.plannedDelta.developmentLevel).toBe(7);
    expect(split.projectedTotal.developmentLevel).toBe(14);
  });
});
