import { describe, expect, it } from "vitest";
import type { ManagedSystem } from "../../types";
import {
  COLONY_REACH_LAYER_ID,
  filterColonyReachCandidates,
} from "../colonyReachLayer";
import {
  buildFactionLegend,
  resolveFactionColor,
  UNATTRIBUTED_FACTION_KEY,
} from "../factionsLayer";
import { HIP_88323_ADDRESS, HIP_88323_POS_LY } from "../model";
import { createDefaultGalacticLayerRegistry } from "../registry";
import type { ColonyReachResult, GalacticNode } from "../types";

const MANAGED: ManagedSystem[] = [
  {
    systemAddress: HIP_88323_ADDRESS,
    name: "HIP 88323",
    starPosLy: HIP_88323_POS_LY,
    overseenFaction: "YKE Technologies",
    isHome: true,
    bodyCount: 38,
    regionId: "hip-88323-frontier",
    controlStatus: "controlled",
    population: 105_000_000,
    primaryEconomy: "Refinery",
    hydrated: true,
    adoptedAt: "2026-12-27T00:00:00Z",
  },
  {
    systemAddress: 628902365547,
    name: "HIP 88536",
    starPosLy: [-258.0, 138.5, 46.6],
    overseenFaction: "Xenological Protection Agency",
    isHome: false,
    bodyCount: 11,
    regionId: "hip-88323-frontier",
    controlStatus: "controlled",
    population: 50_000,
    primaryEconomy: "Colony",
    hydrated: true,
    adoptedAt: "2026-12-27T00:00:00Z",
  },
];

describe("Plan 50: Galactic Map Colony Reach & Faction Distinctions", () => {
  it("assigns deterministic faction colors with pinned hues for YKE Technologies & XPA", () => {
    const yke = resolveFactionColor("YKE Technologies");
    const xpa = resolveFactionColor("Xenological Protection Agency");
    const unattr = resolveFactionColor("");
    const rival1 = resolveFactionColor("HIP 69738 Crimson Gang");
    const rival2 = resolveFactionColor("hip 69738 crimson gang");

    expect(yke.hex).toBe("#3B9EFF");
    expect(xpa.hex).toBe("#4FB39A");
    expect(yke.hex).not.toBe(xpa.hex);
    expect(unattr.key).toBe(UNATTRIBUTED_FACTION_KEY);
    expect(rival1.hex).toBe(rival2.hex);
  });

  it("builds a sorted faction legend with primary squadron factions first", () => {
    const nodes: GalacticNode[] = [
      {
        id: "1",
        kind: "squadron_system",
        systemAddress: 1,
        name: "Sys A",
        posLy: [1, 0, 0],
        isHome: true,
        hydrated: true,
        overseenFaction: "YKE Technologies",
      },
      {
        id: "2",
        kind: "squadron_system",
        systemAddress: 2,
        name: "Sys B",
        posLy: [2, 0, 0],
        isHome: false,
        hydrated: false,
        overseenFaction: "Other Faction",
      },
      {
        id: "3",
        kind: "squadron_system",
        systemAddress: 3,
        name: "Sys C",
        posLy: [3, 0, 0],
        isHome: false,
        hydrated: false,
      },
    ];

    const legend = buildFactionLegend(nodes);
    expect(legend.map((e) => e.label)).toEqual([
      "YKE Technologies",
      "Other Faction",
      "Unattributed",
    ]);
  });

  it("deduplicates Colony Reach candidates against managed systems and filters uncolonized only", () => {
    const reach: ColonyReachResult = {
      anchorName: "HIP 88323",
      anchorPosLy: HIP_88323_POS_LY,
      radiusLy: 15,
      onlinePaused: false,
      source: "spansh",
      candidates: [
        {
          systemAddress: 628902365547, // already in MANAGED
          name: "HIP 88536",
          posLy: [-258.0, 138.5, 46.6],
          distanceLy: 4.6,
          bodyCount: 11,
          population: 50_000,
          isColonised: true,
          isBeingColonised: false,
          readinessScore: 0,
        },
        {
          systemAddress: 700001,
          name: "Col 285 Claimable",
          posLy: [-250.0, 140.0, 50.0],
          distanceLy: 4.7,
          bodyCount: 28,
          population: 0,
          isColonised: false,
          isBeingColonised: false,
          readinessScore: 84,
        },
        {
          systemAddress: 700002,
          name: "Col 285 Settled",
          posLy: [-248.0, 140.0, 50.0],
          distanceLy: 6.3,
          bodyCount: 14,
          population: 120_000,
          isColonised: true,
          isBeingColonised: false,
          readinessScore: 0,
        },
      ],
    };

    const filtered = filterColonyReachCandidates(reach.candidates, {
      uncolonizedOnly: true,
      excludeAddresses: new Set([628902365547]),
    });
    expect(filtered.map((c) => c.name)).toEqual(["Col 285 Claimable"]);

    const reg = createDefaultGalacticLayerRegistry();
    // Off by default -> zero extra nodes
    const offEval = reg.evaluate({ managedSystems: MANAGED, colonyReach: reach });
    expect(offEval.nodes.filter((n) => n.kind === "colony_reach")).toHaveLength(0);

    // Enabled with uncolonizedOnly -> plots only the real uncolonized candidate
    const onEval = reg.evaluate(
      {
        managedSystems: MANAGED,
        colonyReach: reach,
        colonyReachUncolonizedOnly: true,
      },
      { [COLONY_REACH_LAYER_ID]: true }
    );
    const reachNodes = onEval.nodes.filter((n) => n.kind === "colony_reach");
    expect(reachNodes).toHaveLength(1);
    expect(reachNodes[0].name).toBe("Col 285 Claimable");
    expect(reachNodes[0].readinessScore).toBe(84);
  });
});
