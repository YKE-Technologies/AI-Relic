import { describe, expect, it } from "vitest";
import baseline from "../../../../data/hip_88323_baseline.json";
import goldenVectors from "../../../../data/orbital_golden_vectors.json";
import type { SystemBody } from "../../types";
import {
  SPEED_OF_LIGHT_MPS,
  distVec3,
  distanceBetweenBodiesLs,
  localPositionAtEpoch,
  orbitalSpeedMps,
  propagateSystemAtEpoch,
  solveEccentricAnomaly,
} from "../kepler";
import {
  buildCompressedLayout,
  floatingOriginFloat32,
  propagateCompressedPositions,
} from "../projection";
import { kelvinToHex, kelvinToRgb, thermalRampHex } from "../blackbody";

const bodies = baseline.bodies.map((b) => ({
  ...b,
  source: "baseline",
})) as SystemBody[];

describe("Phase 1 — 4D Orbital Math Engine (HIP 88323)", () => {
  it("converges Newton-Raphson Kepler solver across e = 0.00..0.20 to < 1e-12 rad", () => {
    const tau = Math.PI * 2;
    for (let ei = 0; ei <= 20; ei++) {
      const e = ei * 0.01;
      for (let deg = 0; deg < 360; deg += 15) {
        const m = (deg * Math.PI) / 180;
        const ea = solveEccentricAnomaly(m, e);
        const residual = Math.abs(ea - e * Math.sin(ea) - (m % tau));
        expect(residual).toBeLessThan(1e-12);
      }
    }
  });

  it("reproduces HIP 88323 measured DistanceFromArrivalLS on Star A and Cluster BC", () => {
    // Single-hop Star A planets: exact match (< 0.002 LS)
    for (const bodyId of [5, 6, 8, 12, 14, 15]) {
      const b = bodies.find((x) => x.bodyId === bodyId)!;
      const world = propagateSystemAtEpoch(bodies, b.epochUtc);
      const calcLs = distanceBetweenBodiesLs(world, 1, bodyId)!;
      expect(Math.abs(calcLs - b.distanceToArrivalLs!)).toBeLessThan(0.002);
    }

    // Distant Cluster BC stars & BC 1 gas giant: calibrated within < 0.2%
    for (const bodyId of [3, 4, 46]) {
      const b = bodies.find((x) => x.bodyId === bodyId)!;
      const world = propagateSystemAtEpoch(bodies, b.epochUtc);
      const calcLs = distanceBetweenBodiesLs(world, 1, bodyId)!;
      const relErr = Math.abs(calcLs - b.distanceToArrivalLs!) / b.distanceToArrivalLs!;
      expect(relErr).toBeLessThan(0.002);
    }
  });

  it("propagates 4D orbits periodically and computes physical orbital speeds", () => {
    for (const b of bodies) {
      if (!b.orbitalPeriodS) continue;
      const p0 = localPositionAtEpoch(b, b.epochUtc);
      const p1 = localPositionAtEpoch(b, b.epochUtc + b.orbitalPeriodS);
      expect(distVec3(p0, p1)).toBeLessThan(1e-2);

      const speed = orbitalSpeedMps(b, b.epochUtc);
      expect(speed).not.toBeNull();
      expect(speed!).toBeGreaterThan(0);
    }

    // Verify dynamic distance shifts across 4D epochs (e.g., B vs C over half a 355d binary orbit)
    const t0 = 1_760_000_000;
    const w0 = propagateSystemAtEpoch(bodies, t0);
    const wHalf = propagateSystemAtEpoch(bodies, t0 + 177.5 * 86_400);
    const d0 = distanceBetweenBodiesLs(w0, 1, 3)!;
    const dHalf = distanceBetweenBodiesLs(wHalf, 1, 3)!;
    expect(Math.abs(dHalf - d0)).toBeGreaterThan(50);
  });

  it("guarantees zero mesh/ring clipping in Compressed 4D Mode across extreme HIP 88323 edge cases", () => {
    const layout = buildCompressedLayout(bodies);
    const sampleEpochs = [
      1_759_120_298,
      1_759_120_298 + 3.8 * 3600, // half orbit of C 4 a (7.57 hr)
      1_759_120_298 + 8.85 * 3600, // half orbit of C 5 / C 6 (17.71 hr)
      1_759_120_298 + 180 * 86_400, // half orbit of B / C binary
      1_759_120_298 + 365 * 86_400,
    ];

    const physicalBodies = bodies.filter((b) => b.bodyType !== "Barycentre");

    for (const epoch of sampleEpochs) {
      const visPos = propagateCompressedPositions(bodies, layout, epoch);

      // Every physical body pair must remain strictly separated beyond their selfExtentVis (body + rings)
      for (let i = 0; i < physicalBodies.length; i++) {
        for (let j = i + 1; j < physicalBodies.length; j++) {
          const a = physicalBodies[i];
          const b = physicalBodies[j];
          const pA = visPos.get(a.bodyId)!;
          const pB = visPos.get(b.bodyId)!;
          const nA = layout.nodes.get(a.bodyId)!;
          const nB = layout.nodes.get(b.bodyId)!;
          const separation = distVec3(pA, pB);
          const minAllowed = nA.selfExtentVis + nB.selfExtentVis;
          expect(
            separation,
            `Collision at epoch=${epoch} between ${a.name} and ${b.name}`
          ).toBeGreaterThan(minAllowed);
        }
      }
    }

    // Verify authentic proportional visual scale hierarchy (Star A > B > C > Gas Giants > Terrestrials > Moons)
    const rVis = (id: number) => layout.nodes.get(id)!.bodyRadiusVis;
    expect(rVis(1)).toBeGreaterThan(rVis(3) * 1.5); // Star A > Star B
    expect(rVis(3)).toBeGreaterThan(rVis(4)); // Star B > Star C
    expect(rVis(4)).toBeGreaterThan(rVis(46) * 1.5); // Star C > BC 1 Gas Giant
    expect(rVis(46)).toBeGreaterThan(rVis(48) * 7.0); // BC 1 Gas Giant >> BC 1 a moon (>7x)
    expect(rVis(6)).toBeGreaterThan(rVis(7) * 1.4); // A 2 > A 2 a moon
    expect(rVis(39)).toBeGreaterThan(rVis(40) * 1.4); // C 4 > C 4 a moon
  });

  it("preserves < 0.01 m Floating Origin residual error at HIP 88323 outer edge (9.0e12 m)", () => {
    const cameraM = {
      x: 8_999_999_998_120.5,
      y: -412_345_678_901.25,
      z: 1_234_567_890_123.75,
    };
    const commanderM = {
      x: cameraM.x + 1.8,
      y: cameraM.y + 0.45,
      z: cameraM.z - 2.25,
    };

    // Raw float32 collapses completely at 9e12 m (~1,048 km ULP)
    const rawF32Dx = Math.fround(commanderM.x) - Math.fround(cameraM.x);
    expect(rawF32Dx).toBe(0);

    // Floating Origin keeps sub-millimeter accuracy
    const rel = floatingOriginFloat32(commanderM, cameraM, 1.0);
    expect(Math.abs(rel[0] - 1.8)).toBeLessThan(0.01);
    expect(Math.abs(rel[1] - 0.45)).toBeLessThan(0.01);
    expect(Math.abs(rel[2] - -2.25)).toBeLessThan(0.01);

    // Confirm BC 2 e real distance is in the ~28,600..30,000 LS regime
    const bc2e = bodies.find((b) => b.bodyId === 62)!;
    const world = propagateSystemAtEpoch(bodies, bc2e.epochUtc);
    const distLs = distVec3(world.get(1)!, world.get(62)!) / SPEED_OF_LIGHT_MPS;
    expect(distLs).toBeGreaterThan(25_000);
    expect(distLs).toBeLessThan(31_000);
  });

  it("maps blackbody Kelvin temperatures and YTEC thermal spectrum accurately", () => {
    const mStar = kelvinToRgb(2800);
    expect(mStar.r).toBeGreaterThan(mStar.g);
    expect(mStar.g).toBeGreaterThan(mStar.b);

    const fStar = kelvinToRgb(6700);
    expect(fStar.r).toBeGreaterThan(0.9);
    expect(fStar.g).toBeGreaterThan(0.9);
    expect(fStar.b).toBeGreaterThan(0.9);

    const fusionBlue = kelvinToRgb(11400);
    expect(fusionBlue.b).toBeGreaterThan(fusionBlue.g);
    expect(fusionBlue.g).toBeGreaterThan(fusionBlue.r);

    expect(kelvinToHex(6700)).toMatch(/^#[0-9a-f]{6}$/);
    expect(thermalRampHex(0)).toBe("#d93848");
    expect(thermalRampHex(1)).toBe("#3b9eff");
  });

  it("matches shared Rust/TS golden orbital parity vectors to < 0.01 m", () => {
    const world = propagateSystemAtEpoch(bodies, goldenVectors.epochUtcS);
    for (const g of goldenVectors.vectors) {
      const p = world.get(g.bodyId)!;
      expect(distVec3(p, { x: g.x, y: g.y, z: g.z })).toBeLessThan(1e-2);
    }
  });

  it("handles single-star bodyId=0 self-parenting (e.g. HIP 88536) and cyclic parent graphs without stack overflow", () => {
    const sample = bodies[0];
    const singleStarSystem: SystemBody[] = [
      {
        ...sample,
        bodyId: 0,
        name: "HIP 88536",
        bodyType: "Star",
        parentId: 0,
        parentType: "Null",
        semiMajorAxisM: null,
        orbitalPeriodS: null,
        rings: [],
      },
      {
        ...sample,
        bodyId: 1,
        name: "HIP 88536 1",
        bodyType: "Planet",
        parentId: 0,
        parentType: "Star",
        radiusM: 4_000_000,
        semiMajorAxisM: 1.5e11,
        orbitalPeriodS: 31_557_600,
        rings: [],
      },
      {
        ...sample,
        bodyId: 2,
        name: "HIP 88536 1 a",
        bodyType: "Planet",
        parentId: 1,
        parentType: "Planet",
        radiusM: 1_200_000,
        semiMajorAxisM: 3.8e8,
        orbitalPeriodS: 2_360_000,
        rings: [],
      },
    ];

    const layout = buildCompressedLayout(singleStarSystem);
    expect(layout.nodes.has(0)).toBe(true);
    expect(layout.nodes.has(1)).toBe(true);
    expect(layout.nodes.has(2)).toBe(true);
    expect(layout.rootExtentVis).toBeGreaterThan(0);

    const pos = propagateCompressedPositions(singleStarSystem, layout, 1_760_000_000);
    expect(pos.get(0)).toEqual({ x: 0, y: 0, z: 0 });
    expect(distVec3(pos.get(0)!, pos.get(1)!)).toBeGreaterThan(0);

    // Cyclic parent graph must terminate safely instead of overflowing the call stack
    const cyclic: SystemBody[] = [
      { ...singleStarSystem[1], bodyId: 10, parentId: 11 },
      { ...singleStarSystem[2], bodyId: 11, parentId: 10 },
    ];
    const cyclicLayout = buildCompressedLayout(cyclic);
    expect(cyclicLayout.nodes.has(10)).toBe(true);
    expect(cyclicLayout.nodes.has(11)).toBe(true);
  });

  it("lays out real HIP 88536 asymmetric binary and nested triple gas giants compactly with zero collisions", () => {
    const sample = bodies[0];
    const AU = 149_597_870_700;
    const DAY = 86_400;
    const deg = (d: number) => (d * Math.PI) / 180;
    const hip88536: SystemBody[] = [
      { ...sample, bodyId: 0, name: "HIP 88536", bodyType: "Star", parentId: 0, parentType: "Null", radiusM: 1.233 * 695_700_000, semiMajorAxisM: null, orbitalPeriodS: null, rings: [] },
      { ...sample, bodyId: 18, name: "HIP 88536 barycentre 18", bodyType: "Barycentre", parentId: 0, parentType: "Star", radiusM: null, semiMajorAxisM: 7.497 * AU, orbitalPeriodS: 6390.5 * DAY, eccentricity: 0.0026, inclinationRad: deg(5.3), periapsisRad: deg(102.4), ascendingNodeRad: deg(68.0), meanAnomalyRad: deg(218.2), rings: [] },
      { ...sample, bodyId: 19, name: "HIP 88536 1", bodyType: "Planet", parentId: 18, parentType: "Null", radiusM: 71_346_776, semiMajorAxisM: 0.0004763 * AU, orbitalPeriodS: 74.729 * DAY, eccentricity: 0.1978, inclinationRad: deg(0.24), periapsisRad: deg(263.58), ascendingNodeRad: deg(158.02), meanAnomalyRad: deg(229.75), rings: [{ name: "A", ringType: "Metal Rich", innerRadiusM: 109_780_000, outerRadiusM: 252_790_000, massMt: null }] },
      { ...sample, bodyId: 21, name: "HIP 88536 2", bodyType: "Planet", parentId: 18, parentType: "Null", radiusM: 15_996_383, semiMajorAxisM: 0.03606 * AU, orbitalPeriodS: 74.729 * DAY, eccentricity: 0.1978, inclinationRad: deg(0.24), periapsisRad: deg(83.58), ascendingNodeRad: deg(158.02), meanAnomalyRad: deg(229.75), rings: [{ name: "A", ringType: "Rocky", innerRadiusM: 36_475_000, outerRadiusM: 70_754_000, massMt: null }] },
      { ...sample, bodyId: 24, name: "HIP 88536 barycentre 24", bodyType: "Barycentre", parentId: 0, parentType: "Star", radiusM: null, semiMajorAxisM: 11.234 * AU, orbitalPeriodS: 11722.8 * DAY, eccentricity: 0.0012, inclinationRad: deg(-4.59), periapsisRad: deg(358.33), ascendingNodeRad: deg(122.3), meanAnomalyRad: deg(198.04), rings: [] },
      { ...sample, bodyId: 25, name: "HIP 88536 barycentre 25", bodyType: "Barycentre", parentId: 24, parentType: "Null", radiusM: null, semiMajorAxisM: 0.003028 * AU, orbitalPeriodS: 202.58 * DAY, eccentricity: 0.1126, inclinationRad: deg(-1.85), periapsisRad: deg(64.88), ascendingNodeRad: deg(-34.6), meanAnomalyRad: deg(215.2), rings: [] },
      { ...sample, bodyId: 26, name: "HIP 88536 3", bodyType: "Planet", parentId: 25, parentType: "Null", radiusM: 74_922_688, semiMajorAxisM: 0.000424 * AU, orbitalPeriodS: 70.79 * DAY, eccentricity: 0.1894, inclinationRad: deg(9.99), periapsisRad: deg(359.66), ascendingNodeRad: deg(-42.83), meanAnomalyRad: deg(323.07), rings: [{ name: "B", ringType: "Rocky", innerRadiusM: 134_430_000, outerRadiusM: 371_780_000, massMt: null }] },
      { ...sample, bodyId: 29, name: "HIP 88536 3 a", bodyType: "Planet", parentId: 26, parentType: "Planet", radiusM: 1_911_751, semiMajorAxisM: 0.003418 * AU, orbitalPeriodS: 1.2066 * DAY, eccentricity: 0.00007, inclinationRad: deg(0.48), periapsisRad: deg(313.88), ascendingNodeRad: deg(16.45), meanAnomalyRad: deg(195.11), rings: [] },
      { ...sample, bodyId: 30, name: "HIP 88536 4", bodyType: "Planet", parentId: 25, parentType: "Null", radiusM: 28_115_812, semiMajorAxisM: 0.05132 * AU, orbitalPeriodS: 70.79 * DAY, eccentricity: 0.1894, inclinationRad: deg(9.99), periapsisRad: deg(179.66), ascendingNodeRad: deg(-42.83), meanAnomalyRad: deg(323.07), rings: [{ name: "A", ringType: "Rocky", innerRadiusM: 53_914_000, outerRadiusM: 78_909_000, massMt: null }] },
      { ...sample, bodyId: 32, name: "HIP 88536 5", bodyType: "Planet", parentId: 24, parentType: "Null", radiusM: 38_136_448, semiMajorAxisM: 0.10229 * AU, orbitalPeriodS: 202.58 * DAY, eccentricity: 0.1126, inclinationRad: deg(-1.85), periapsisRad: deg(244.88), ascendingNodeRad: deg(-34.6), meanAnomalyRad: deg(215.21), rings: [{ name: "A", ringType: "Rocky", innerRadiusM: 62_925_000, outerRadiusM: 124_390_000, massMt: null }] },
      { ...sample, bodyId: 34, name: "HIP 88536 5 a", bodyType: "Planet", parentId: 32, parentType: "Planet", radiusM: 662_039, semiMajorAxisM: 0.00106 * AU, orbitalPeriodS: 1.2057 * DAY, eccentricity: 0.00007, inclinationRad: deg(-0.2), periapsisRad: deg(266.98), ascendingNodeRad: deg(-120.19), meanAnomalyRad: deg(298.39), rings: [] },
    ];

    const layout = buildCompressedLayout(hip88536);
    // Nested triple Barycentre 24 (3 ringed gas giants + 2 moons at e=0.19) must stay compact (< 9.5 scene units)
    expect(layout.nodes.get(24)!.subtreeExtentVis).toBeLessThan(9.5);
    // Zero physical collisions across 10 epochs spanning 20 years
    const physical = hip88536.filter((b) => b.bodyType !== "Barycentre");
    for (let step = 0; step < 10; step++) {
      const epoch = 1_760_000_000 + step * 60_000_000;
      const pos = propagateCompressedPositions(hip88536, layout, epoch);
      for (let i = 0; i < physical.length; i++) {
        for (let j = i + 1; j < physical.length; j++) {
          const a = physical[i];
          const b = physical[j];
          const sep = distVec3(pos.get(a.bodyId)!, pos.get(b.bodyId)!);
          const minAllowed =
            layout.nodes.get(a.bodyId)!.selfExtentVis +
            layout.nodes.get(b.bodyId)!.selfExtentVis;
          expect(sep, `Collision ${a.name} vs ${b.name}`).toBeGreaterThan(minAllowed);
        }
      }
    }
  });

  it("handles zero semiMajorAxisM bodies without Infinity or NaN", () => {
    const sample = bodies[0];
    const zeroSmaSystem: SystemBody[] = [
      { ...sample, bodyId: 0, name: "Zero Star", bodyType: "Star", parentId: 0, parentType: "Null", semiMajorAxisM: null, orbitalPeriodS: null, rings: [] },
      { ...sample, bodyId: 1, name: "Zero Planet", bodyType: "Planet", parentId: 0, parentType: "Star", semiMajorAxisM: 0, orbitalPeriodS: 86_400, eccentricity: 0, rings: [] },
    ];
    const layout = buildCompressedLayout(zeroSmaSystem);
    const node = layout.nodes.get(1)!;
    expect(Number.isFinite(node.orbitScaleFactor)).toBe(true);
    const pos = propagateCompressedPositions(zeroSmaSystem, layout, 1_760_000_000);
    const p1 = pos.get(1)!;
    expect(Number.isFinite(p1.x) && Number.isFinite(p1.y) && Number.isFinite(p1.z)).toBe(true);
  });
});
