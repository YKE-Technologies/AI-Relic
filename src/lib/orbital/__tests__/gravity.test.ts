import { describe, expect, it } from "vitest";
import {
  computeLagrangePoints3D,
  EARTH_MASS_KG,
  evaluateSpacetimeWell,
  SOLAR_MASS_KG,
  solveCollinearLagrangeNormalized,
  spacetimeDragColorRgb,
} from "../gravity";

describe("f64 gravity wells and L1-L5 Lagrange solver", () => {
  it("places L1 at exact midpoint for an equal-mass binary (mu = 0.5)", () => {
    const { xL1, xL2, xL3 } = solveCollinearLagrangeNormalized(0.5);
    expect(xL1).toBeCloseTo(0, 8);
    expect(xL2).toBeCloseTo(-xL3, 6);
    expect(xL2).toBeGreaterThan(1.1);
  });

  it("matches Sun-Earth L1/L2 Hill-sphere distance (~0.01 AU from Earth)", () => {
    const mu = EARTH_MASS_KG / (SOLAR_MASS_KG + EARTH_MASS_KG);
    const { xL1, xL2, xL3 } = solveCollinearLagrangeNormalized(mu);
    expect(1 - mu - xL1).toBeCloseTo(0.01, 3);
    expect(xL2 - (1 - mu)).toBeCloseTo(0.01, 3);
    expect(xL3).toBeCloseTo(-1, 4);
  });

  it("computes equilateral L4/L5 stability correctly for planet vs binary pairs", () => {
    const ptsPlanet = computeLagrangePoints3D(
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
      SOLAR_MASS_KG,
      EARTH_MASS_KG
    );
    const l4 = ptsPlanet.find((p) => p.id === "L4")!;
    expect(l4.stable).toBe(true);
    expect(Math.hypot(l4.pos.x, l4.pos.y, l4.pos.z)).toBeCloseTo(10, 6);
    expect(Math.hypot(l4.pos.x - 10, l4.pos.y, l4.pos.z)).toBeCloseTo(10, 6);

    const ptsBinary = computeLagrangePoints3D(
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
      0.5 * SOLAR_MASS_KG,
      0.4 * SOLAR_MASS_KG
    );
    expect(ptsBinary.find((p) => p.id === "L4")!.stable).toBe(false);
  });

  it("evaluates deeper spacetime funnels and higher supercruise drag near massive bodies", () => {
    const sources = [
      { x: 0, z: 0, weight: 4.0, softening: 0.6 },
      { x: 12, z: 0, weight: 1.2, softening: 0.4 },
    ];
    const atStar = evaluateSpacetimeWell(0, 0, sources, 3.5, 2.5);
    const midSpace = evaluateSpacetimeWell(6, 6, sources, 3.5, 2.5);
    const farSpace = evaluateSpacetimeWell(40, 40, sources, 3.5, 2.5);

    expect(atStar.depth).toBeLessThan(midSpace.depth);
    expect(midSpace.depth).toBeLessThan(farSpace.depth);
    expect(atStar.dragNorm).toBeGreaterThan(0.8);
    expect(farSpace.dragNorm).toBeLessThan(0.15);

    const fastCol = spacetimeDragColorRgb(0);
    const deepCol = spacetimeDragColorRgb(1);
    expect(deepCol.r).toBeGreaterThan(fastCol.r);
    expect(fastCol.b).toBeGreaterThan(fastCol.r);
  });
});
