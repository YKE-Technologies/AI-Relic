import { describe, expect, it } from "vitest";
import type { ManagedSystem } from "../../types";
import {
  buildSquadronNodes,
  compute15LyBridgeLinks,
  computeGalacticBounds,
  distanceLy3d,
  eliteLyToScene,
  HIP_88323_ADDRESS,
  HIP_88323_POS_LY,
  SOL_ORIGIN_NODE,
} from "../model";
import { createDefaultGalacticLayerRegistry } from "../registry";

const SAMPLE_SYSTEMS: ManagedSystem[] = [
  {
    systemAddress: HIP_88323_ADDRESS,
    name: "HIP 88323",
    starPosLy: HIP_88323_POS_LY,
    overseenFaction: "YKE Technologies",
    isHome: true,
    bodyCount: 38,
    regionId: "hip-88323-frontier",
    controlStatus: "controlled",
    population: 105_705_662,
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
  {
    systemAddress: 999000111,
    name: "Missing Coords Outpost",
    starPosLy: [0, 0, 0],
    overseenFaction: "YKE Technologies",
    isHome: false,
    bodyCount: 0,
    regionId: null,
    controlStatus: "controlled",
    population: 0,
    primaryEconomy: "",
    hydrated: false,
    adoptedAt: "2026-12-27T00:00:00Z",
  },
];

describe("Plan 39: Galactic Map data model & layer registry", () => {
  it("produces strictly Sol (origin_anchor at 0,0,0) plus valid squadron systems and excludes non-Sol (0,0,0) rows", () => {
    const reg = createDefaultGalacticLayerRegistry();
    // Plan 42 adds plotted-route; Plan 50 adds colony-reach (off by default, real data only).
    expect(reg.listLayers().map((l) => l.id)).toEqual([
      "origin-anchor",
      "squadron-systems",
      "plotted-route",
      "colony-reach",
    ]);

    const res = reg.evaluate({ managedSystems: SAMPLE_SYSTEMS });
    expect(res.nodes).toHaveLength(3); // Sol + HIP 88323 + HIP 88536
    const sol = res.nodes.find((n) => n.kind === "origin_anchor");
    expect(sol).toEqual(SOL_ORIGIN_NODE);
    expect(sol?.posLy).toEqual([0, 0, 0]);
    expect(sol?.systemAddress).toBeNull();

    const squadronNames = res.nodes
      .filter((n) => n.kind === "squadron_system")
      .map((n) => n.name);
    expect(squadronNames).toEqual(["HIP 88323", "HIP 88536"]);
    expect(res.excludedUnknownCoords).toEqual(["Missing Coords Outpost"]);
  });

  it("maps Elite left-handed (x, y, z) to right-handed Three.js (x, y, -z) and computes exact f64 LY distances", () => {
    const scenePt = eliteLyToScene([10, 20, 30], [2, 5, 10]);
    expect(scenePt).toEqual([8, 15, -20]);

    const dSolHip = distanceLy3d([0, 0, 0], HIP_88323_POS_LY);
    expect(dSolHip).toBeCloseTo(292.51, 1);

    const dNeighbor = distanceLy3d(HIP_88323_POS_LY, [-258.0, 138.5, 46.6]);
    expect(dNeighbor).toBeGreaterThan(4.5);
    expect(dNeighbor).toBeLessThan(4.8);
  });

  it("computes bounding sphere encompassing Sol + squadron systems and 15 LY bridges", () => {
    const { nodes } = buildSquadronNodes(SAMPLE_SYSTEMS);
    const all = [SOL_ORIGIN_NODE, ...nodes];
    const bounds = computeGalacticBounds(all);
    expect(bounds.radiusLy).toBeGreaterThan(140);

    const links = compute15LyBridgeLinks(all, 15.0);
    expect(links).toHaveLength(1);
    expect(links[0].kind).toBe("bridge_15ly");
  });

  it("supports registering future layers without modifying Phase 1 logic", () => {
    const reg = createDefaultGalacticLayerRegistry();
    reg.registerLayer({
      id: "plotted-route",
      label: "Plotted Route",
      phase: 2,
      defaultVisible: true,
      renderOrder: 50,
      load: () => ({
        nodes: [],
        links: [
          {
            id: "hop-1",
            fromPosLy: HIP_88323_POS_LY,
            toPosLy: [-258.0, 138.5, 46.6],
            kind: "route",
          },
        ],
      }),
    });
    const out = reg.evaluate({ managedSystems: SAMPLE_SYSTEMS });
    expect(out.activeLayerIds).toContain("plotted-route");
    expect(out.links).toHaveLength(1);
  });
});

describe("Plan 42: plotted-route GalacticLayer", () => {
  const route = {
    active: true,
    hops: [
      { starSystem: "HIP 88323", systemAddress: HIP_88323_ADDRESS, starPos: HIP_88323_POS_LY, starClass: "F" },
      { starSystem: "Col 285 Sector A", systemAddress: 11, starPos: [-240, 130, 40] as [number, number, number], starClass: "K" },
      { starSystem: "HIP 88536", systemAddress: 628902365547, starPos: [-258, 138.5, 46.6] as [number, number, number], starClass: "F" },
    ],
    nextScoopable: true,
  };

  it("returns one route link per hop pair in Elite LY and maps to (x, y, -z)", () => {
    const reg = createDefaultGalacticLayerRegistry();
    const out = reg.evaluate({ managedSystems: SAMPLE_SYSTEMS, navRoute: route });
    const links = out.links.filter((l) => l.kind === "route");
    expect(links).toHaveLength(2);
    expect(links[0].fromPosLy).toEqual(HIP_88323_POS_LY);
    expect(eliteLyToScene(links[0].toPosLy, [0, 0, 0])).toEqual([-240, 130, -40]);
    // Route layer adds no nodes, so Phase 1 node set is unchanged.
    expect(out.nodes).toHaveLength(3);
  });

  it("toggling plotted-route off removes the route links", () => {
    const reg = createDefaultGalacticLayerRegistry();
    const out = reg.evaluate(
      { managedSystems: SAMPLE_SYSTEMS, navRoute: route },
      { "plotted-route": false }
    );
    expect(out.links.filter((l) => l.kind === "route")).toHaveLength(0);
    expect(out.activeLayerIds).not.toContain("plotted-route");
  });

  it("returns no links when no route is plotted", () => {
    const reg = createDefaultGalacticLayerRegistry();
    expect(reg.evaluate({ managedSystems: SAMPLE_SYSTEMS, navRoute: null }).links).toHaveLength(0);
  });
});
