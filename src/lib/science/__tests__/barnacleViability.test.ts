import { describe, expect, it } from "vitest";
import {
  BARNACLE_MATRIX_ENVELOPE,
  CLASSIC_BARNACLE_ENVELOPE,
  evaluateBarnacleDepletionState,
  evaluateBodyBarnacleViability,
} from "../barnacleViability";

describe("Plan 115 — Thargoid Barnacle Habitat Envelope & Meta-Alloy Depletion", () => {
  it("flags hot inner HIP 88323 HMC worlds as too hot while validating Merope 5 c classic habitat", () => {
    const merope5c = evaluateBodyBarnacleViability(
      {
        name: "Merope 5 c",
        bodyType: "Rocky body",
        landable: true,
        surfaceTempK: 210,
        gravityG: 0.24,
        atmosphereType: null,
        volcanismType: "Major Silicate Vapour Geysers",
        distanceToNearestNebulaLy: 12,
      },
      CLASSIC_BARNACLE_ENVELOPE
    );
    expect(merope5c.viable).toBe(true);
    expect(merope5c.score).toBe(100);

    const hipHotInner = evaluateBodyBarnacleViability(
      {
        name: "HIP 88323 A 1",
        bodyType: "High metal content world",
        landable: true,
        surfaceTempK: 780,
        gravityG: 0.85,
        atmosphereType: null,
        volcanismType: null,
        distanceToNearestNebulaLy: 420,
      },
      CLASSIC_BARNACLE_ENVELOPE
    );
    expect(hipHotInner.viable).toBe(false);
    expect(hipHotInner.tooHot).toBe(true);
  });

  it("evaluates Thin CO2 HIP 88323 BC 1 b against the Canonn Barnacle Matrix envelope", () => {
    const bc1b = evaluateBodyBarnacleViability(
      {
        name: "HIP 88323 BC 1 b",
        bodyType: "Rocky body",
        landable: true,
        surfaceTempK: 245,
        gravityG: 0.32,
        atmosphereType: "Thin Carbon dioxide",
        volcanismType: null,
        distanceToNearestNebulaLy: 420,
      },
      BARNACLE_MATRIX_ENVELOPE
    );
    // Physically compatible temperature, gravity, body class & thin CO2, but outside known nebula corridor
    expect(bc1b.tooHot).toBe(false);
    expect(bc1b.tooCold).toBe(false);
    expect(bc1b.score).toBe(70);
    expect(bc1b.reasons.some((r) => r.includes("nebula"))).toBe(true);
  });

  it("tracks Meta-Alloy overharvesting depletion and 14-day recovery windows cleanly", () => {
    expect(
      evaluateBarnacleDepletionState({
        harvestedSpikes7d: 10,
        maxSustainableSpikes7d: 50,
        hoursSinceLastDepletionReport: null,
      })
    ).toBe("active");
    expect(
      evaluateBarnacleDepletionState({
        harvestedSpikes7d: 40,
        maxSustainableSpikes7d: 50,
        hoursSinceLastDepletionReport: null,
      })
    ).toBe("stressed");
    expect(
      evaluateBarnacleDepletionState({
        harvestedSpikes7d: 55,
        maxSustainableSpikes7d: 50,
        hoursSinceLastDepletionReport: null,
      })
    ).toBe("depleted");
    expect(
      evaluateBarnacleDepletionState({
        harvestedSpikes7d: 0,
        maxSustainableSpikes7d: 50,
        hoursSinceLastDepletionReport: 220,
      })
    ).toBe("recovering");
  });
});
