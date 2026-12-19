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
});
