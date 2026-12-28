import { describe, expect, it } from "vitest";
import type { SystemBody } from "../../types";
import { buildOrreryTopology } from "../orreryLayout";

function makeBody(partial: Partial<SystemBody> & { bodyId: number; name: string }): SystemBody {
  return {
    bodyType: "Planet",
    subType: "Rocky body",
    parentId: 0,
    parentType: "Null",
    distanceToArrivalLs: 100,
    radiusM: 2_000_000,
    mass: 0.2,
    massUnit: "earth",
    surfaceTempK: 250,
    gravityG: 0.4,
    landable: true,
    atmosphereType: null,
    volcanismType: null,
    semiMajorAxisM: 1e10,
    eccentricity: 0,
    inclinationRad: 0,
    periapsisRad: 0,
    ascendingNodeRad: 0,
    meanAnomalyRad: 0,
    orbitalPeriodS: 86400,
    rotationPeriodS: 86400,
    axialTiltRad: 0,
    epochUtc: 1700000000,
    rings: [],
    orbitalSlots: null,
    surfaceSlots: null,
    source: "spansh_dynamic",
    ...partial,
  };
}

describe("buildOrreryTopology (Plan 20 recursive 2D orrery)", () => {
  it("builds a single-star system cleanly with planets, moons, and binary planet barycentre", () => {
    const bodies: SystemBody[] = [
      makeBody({ bodyId: 0, name: "Sol", bodyType: "Star", subType: "G Star", distanceToArrivalLs: 0, landable: false }),
      makeBody({ bodyId: 1, name: "Sol 1", parentId: 0, parentType: "Star", distanceToArrivalLs: 500, semiMajorAxisM: 1.5e11 }),
      makeBody({ bodyId: 2, name: "Sol 1 a", parentId: 1, parentType: "Planet", distanceToArrivalLs: 501, semiMajorAxisM: 3.8e8 }),
      makeBody({ bodyId: 3, name: "Sol barycentre 3", bodyType: "Barycentre", parentId: 0, parentType: "Star", landable: false, semiMajorAxisM: 4e11 }),
      makeBody({ bodyId: 4, name: "Sol 2", parentId: 3, parentType: "Null", distanceToArrivalLs: 1200, semiMajorAxisM: 1e8 }),
      makeBody({ bodyId: 5, name: "Sol 3", parentId: 3, parentType: "Null", distanceToArrivalLs: 1200, semiMajorAxisM: 2e8 }),
    ];

    const topo = buildOrreryTopology(bodies, "Sol");
    expect(topo.primaryStarId).toBe(0);
    expect(topo.items).toHaveLength(1);
    expect(topo.items[0].kind).toBe("lane");
    if (topo.items[0].kind === "lane") {
      expect(topo.items[0].lane.directChildren.map((b) => b.bodyId)).toEqual([1, 3]);
    }
    expect(topo.childrenMap.get(0)?.some((b) => b.bodyId === 0)).toBe(false);
    expect(topo.childrenMap.get(3)?.map((b) => b.bodyId)).toEqual([4, 5]);
    expect(topo.barycentreCount).toBe(1);
  });

  it("reconstructs HIP 88323 trinary Star A + Binary Sub-System BC with circumbinary gas giants", () => {
    const bodies: SystemBody[] = [
      makeBody({ bodyId: 1, name: "HIP 88323 A", bodyType: "Star", subType: "F Star", parentId: 0, distanceToArrivalLs: 0, landable: false }),
      makeBody({ bodyId: 6, name: "HIP 88323 A 2", parentId: 1, parentType: "Star", distanceToArrivalLs: 500, semiMajorAxisM: 1e11 }),
      makeBody({ bodyId: 2, name: "HIP 88323 BC", bodyType: "Barycentre", parentId: 0, parentType: "Null", distanceToArrivalLs: 26200, landable: false }),
      makeBody({ bodyId: 3, name: "HIP 88323 B", bodyType: "Star", subType: "M Star", parentId: 2, parentType: "Null", distanceToArrivalLs: 26220, semiMajorAxisM: 1e10, landable: false }),
      makeBody({ bodyId: 23, name: "HIP 88323 B 3", parentId: 3, parentType: "Star", distanceToArrivalLs: 26230, semiMajorAxisM: 5e10 }),
      makeBody({ bodyId: 4, name: "HIP 88323 C", bodyType: "Star", subType: "M Star", parentId: 2, parentType: "Null", distanceToArrivalLs: 26250, semiMajorAxisM: 2e10, landable: false }),
      makeBody({ bodyId: 37, name: "HIP 88323 C 2", parentId: 4, parentType: "Star", distanceToArrivalLs: 26260, semiMajorAxisM: 5e10 }),
      makeBody({ bodyId: 48, name: "HIP 88323 BC 1", parentId: 2, parentType: "Null", distanceToArrivalLs: 27718, semiMajorAxisM: 3e11, landable: false }),
      makeBody({ bodyId: 49, name: "HIP 88323 BC 1 a", parentId: 48, parentType: "Planet", distanceToArrivalLs: 27719, semiMajorAxisM: 1e8 }),
      makeBody({ bodyId: 50, name: "HIP 88323 BC 1 b", parentId: 48, parentType: "Planet", distanceToArrivalLs: 27720, semiMajorAxisM: 2e8 }),
      makeBody({ bodyId: 51, name: "HIP 88323 BC 1 c", parentId: 48, parentType: "Planet", distanceToArrivalLs: 27721, semiMajorAxisM: 3e8 }),
      makeBody({ bodyId: 52, name: "HIP 88323 BC 1 d", parentId: 48, parentType: "Planet", distanceToArrivalLs: 27722, semiMajorAxisM: 4e8 }),
    ];

    const topo = buildOrreryTopology(bodies, "HIP 88323");
    expect(topo.primaryStarId).toBe(1);
    expect(topo.items).toHaveLength(2);
    expect(topo.items[0].kind).toBe("lane");
    expect(topo.items[1].kind).toBe("group");
    if (topo.items[1].kind === "group") {
      expect(topo.items[1].group.pairTopTwo).toBe(true);
      expect(topo.items[1].group.lanes.map((l) => l.id)).toEqual([
        "star_3",
        "circ_2",
        "star_4",
      ]);
      expect(topo.items[1].group.lanes[1].layout).toBe("horizontal_moons");
    }
  });

  it("handles dynamically adopted HIP 88536 multi-star topology with nested sub-moons", () => {
    const bodies: SystemBody[] = [
      makeBody({ bodyId: 1, name: "HIP 88536 A", bodyType: "Star", subType: "K Star", parentId: 0, distanceToArrivalLs: 0, landable: false }),
      makeBody({ bodyId: 3, name: "HIP 88536 barycentre 3", bodyType: "Barycentre", parentId: 0, distanceToArrivalLs: 1250, landable: false }),
      makeBody({ bodyId: 2, name: "HIP 88536 B", bodyType: "Star", subType: "M Star", parentId: 3, distanceToArrivalLs: 1250, landable: false }),
      makeBody({ bodyId: 4, name: "HIP 88536 B 1", parentId: 2, distanceToArrivalLs: 1280 }),
      makeBody({ bodyId: 5, name: "HIP 88536 B 1 a", parentId: 4, distanceToArrivalLs: 1281 }),
      makeBody({ bodyId: 6, name: "HIP 88536 B 1 a a", parentId: 5, distanceToArrivalLs: 1281 }),
    ];

    const topo = buildOrreryTopology(bodies, "HIP 88536");
    expect(topo.primaryStarId).toBe(1);
    expect(topo.allLaneIds).toEqual(["star_1", "star_2"]);
    expect(topo.childrenMap.get(5)?.map((b) => b.bodyId)).toEqual([6]);
    expect(topo.landableCount).toBe(3);
  });
});
