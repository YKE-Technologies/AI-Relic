import { describe, expect, it } from "vitest";
import baseline from "../../../../data/hip_88323_baseline.json";
import type { PilotKinematicAnchor, SystemBody } from "../../types";
import {
  SPEED_OF_LIGHT_MPS as LIGHT_SECOND_METERS,
  propagateSystemAtEpoch,
  subVec3,
} from "../kepler";
const vec3Length = (v: { x: number; y: number; z: number }) =>
  Math.hypot(v.x, v.y, v.z);
import {
  evaluatePilotTrack,
  integrateSupercruiseLeg,
  localGravityWellSpeedCapMps,
  sphericalToLocalMeters,
} from "../kinematics";

const bodies = baseline.bodies as unknown as SystemBody[];

describe("Phase 10A: f64 Gravity-Well Supercruise Kinematics & 3-Tier Tracking", () => {
  it("converts planetary (lat, lon, alt) to exact meter-level radius", () => {
    const r = 4_120_000;
    const alt = 125_000;
    const vec = sphericalToLocalMeters(24.5, -110.2, alt, r, 0.2);
    expect(vec3Length(vec)).toBeCloseTo(r + alt, 3);
  });

  it("models realistic ED gravity-well speed caps across 5 LS to 100,000 LS", () => {
    const wells = [
      { bodyId: 1, posM: { x: 0, y: 0, z: 0 }, solarMass: 1.3, radiusM: 1.59e9 },
    ];
    const c5 =
      localGravityWellSpeedCapMps(
        { x: 5 * LIGHT_SECOND_METERS, y: 0, z: 0 },
        wells,
        false
      ) / LIGHT_SECOND_METERS;
    const c1000 =
      localGravityWellSpeedCapMps(
        { x: 1000 * LIGHT_SECOND_METERS, y: 0, z: 0 },
        wells,
        false
      ) / LIGHT_SECOND_METERS;
    const c10000 =
      localGravityWellSpeedCapMps(
        { x: 10_000 * LIGHT_SECOND_METERS, y: 0, z: 0 },
        wells,
        false
      ) / LIGHT_SECOND_METERS;
    const cSco =
      localGravityWellSpeedCapMps(
        { x: 10_000 * LIGHT_SECOND_METERS, y: 0, z: 0 },
        wells,
        true
      ) / LIGHT_SECOND_METERS;

    expect(c5).toBeGreaterThan(0.3);
    expect(c5).toBeLessThan(2.0);
    expect(c1000).toBeGreaterThan(25);
    expect(c1000).toBeLessThan(90);
    expect(c10000).toBeGreaterThan(200);
    expect(c10000).toBeLessThan(550);
    expect(cSco).toBeGreaterThan(c10000 * 3);
  });

  it("integrates Star A -> HIP 88323 B 3 (26k LS) faster under SCO and holds at ~96% approach", () => {
    const epoch = 1_765_700_000;
    const worldM = propagateSystemAtEpoch(bodies, epoch);
    const pA = worldM.get(1)!;
    const pB3 = worldM.get(23)!;
    const wells = [
      { bodyId: 1, posM: pA, solarMass: 1.3, radiusM: 1.59e9 },
      { bodyId: 3, posM: worldM.get(3)!, solarMass: 0.45, radiusM: 4.4e8 },
    ];

    const std60 = integrateSupercruiseLeg(pA, pB3, 60, wells, false, 1.0, 1.59e9);
    const std120 = integrateSupercruiseLeg(pA, pB3, 120, wells, false, 1.0, 1.59e9);
    const sco60 = integrateSupercruiseLeg(pA, pB3, 60, wells, true, 1.0, 1.59e9);
    expect(std60.progress).toBeGreaterThan(0.01);
    expect(std120.progress).toBeGreaterThan(0.12);
    expect(std120.progress).toBeLessThan(0.95);
    expect(sco60.progress).toBeGreaterThan(std60.progress * 3);

    // Long elapsed time clamps cleanly on holding approach instead of overshooting
    const late = integrateSupercruiseLeg(pA, pB3, 1800, wells, false, 1.0, 1.59e9);
    expect(late.holdingApproach).toBe(true);
    expect(late.progress).toBeCloseTo(0.96, 2);
  });

  it("evaluates Tier 1 Orbital Cruise, Tier 2 SC Transit, and Tier 3 Deep Space honestly", () => {
    const epoch = 1_765_700_000;
    const worldM = propagateSystemAtEpoch(bodies, epoch);

    const baseAnchor: PilotKinematicAnchor = {
      userId: "local:default",
      cmdrName: "Dylan Duval",
      handle: "dylan_d",
      shipType: "Mandalay",
      isSelf: true,
      inHip88323: true,
      mode: "surface_or_orbital",
      confidence: "exact",
      originBodyId: 23,
      originStationName: null,
      destBodyId: 46,
      destName: "HIP 88323 BC 1",
      departedAtUtc: epoch - 35,
      scoActive: false,
      fuelBurnRateTps: 0.0005,
      latLonAlt: {
        bodyId: 23,
        bodyName: "HIP 88323 B 3",
        latitudeDeg: 10,
        longitudeDeg: 45,
        altitudeM: 250_000,
        headingDeg: 180,
        planetRadiusM: 4_000_000,
      },
      paceFactor: 1.0,
      privacyMode: "live_telemetry",
      updatedAt: "2026-12-14T11:40:00Z",
    };

    // Tier 1 Exact Orbital Cruise
    const t1 = evaluatePilotTrack(baseAnchor, bodies, epoch, worldM)!;
    const distFromB3 = vec3Length(subVec3(t1.worldPosM, worldM.get(23)!));
    expect(distFromB3).toBeCloseTo(4_250_000, -1);
    expect(t1.statusLabel).toContain("ORBITAL");

    // Tier 2 Supercruise Transit
    const t2 = evaluatePilotTrack(
      { ...baseAnchor, mode: "supercruise_transit", confidence: "estimated", latLonAlt: null },
      bodies,
      epoch,
      worldM
    )!;
    expect(t2.corridorProgress).toBeGreaterThan(0);
    expect(t2.speedC).toBeGreaterThan(0);
    expect(t2.statusLabel).toContain("BC 1");

    // Tier 3 Deep Space SC
    const t3 = evaluatePilotTrack(
      {
        ...baseAnchor,
        mode: "deep_space_sc",
        confidence: "sector_only",
        destBodyId: null,
        destName: null,
        latLonAlt: null,
      },
      bodies,
      epoch,
      worldM
    )!;
    expect(t3.corridorProgress).toBeNull();
    expect(t3.statusLabel).toContain("DEEP SPACE SC");
  });
});
