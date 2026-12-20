import { describe, expect, it } from "vitest";
import {
  greatCircleDistanceKm,
  initialBearingDeg,
  latLonToUnitVec,
  sampleTerminatorCurve,
  solarElevationDeg,
  unitVecToLatLon,
} from "../planetary";
import {
  computePlanetSurveyGuidance,
  projectPointToPerspectiveNadir,
} from "../sphereUnwrap";

describe("planetary f64 coordinate & terminator math", () => {
  it("round-trips lat/lon <-> unit vector accurately", () => {
    const cases = [
      { lat: 0, lon: 0 },
      { lat: 34.5, lon: -118.25 },
      { lat: -62.1, lon: 141.7 },
      { lat: 89.9, lon: 45 },
    ];
    for (const c of cases) {
      const v = latLonToUnitVec(c.lat, c.lon);
      expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(1, 10);
      const back = unitVecToLatLon(v);
      expect(back.latDeg).toBeCloseTo(c.lat, 8);
      expect(back.lonDeg).toBeCloseTo(c.lon, 8);
    }
  });

  it("computes great-circle distance and cardinal compass bearings", () => {
    const r = 1_000_000; // 1,000 km radius
    // Quarter circumference along equator = pi/2 * 1000 km
    const dist = greatCircleDistanceKm(0, 0, 0, 90, r);
    expect(dist).toBeCloseTo((Math.PI / 2) * 1000, 6);
    expect(initialBearingDeg(0, 0, 0, 90)).toBeCloseTo(90, 6); // Due East
    expect(initialBearingDeg(0, 0, 45, 0)).toBeCloseTo(0, 6); // Due North
    expect(initialBearingDeg(0, 0, -45, 0)).toBeCloseTo(180, 6); // Due South
    expect(initialBearingDeg(0, 0, 0, -90)).toBeCloseTo(270, 6); // Due West
  });

  it("evaluates solar elevation and terminator curve consistently", () => {
    expect(solarElevationDeg(20, 40, 20, 40)).toBeCloseTo(90, 5);
    expect(solarElevationDeg(-20, -140, 20, 40)).toBeCloseTo(-90, 5);
    const curve = sampleTerminatorCurve(23.4, 15, 72);
    expect(curve).toHaveLength(73);
    for (const pt of curve) {
      expect(Math.abs(solarElevationDeg(pt.latDeg, pt.lonDeg, 23.4, 15))).toBeLessThan(0.05);
    }
  });

  it("projects nadir center to image center and respects heading + horizon culling", () => {
    const base = {
      latDeg: 10,
      lonDeg: 20,
      altitudeM: 500_000, // 0.25R
      planetRadiusM: 2_000_000,
      headingDeg: 0,
      verticalFovDeg: 60,
      imageWidth: 1920,
      imageHeight: 1080,
    };

    // Sub-camera nadir point must land at exact image center
    const center = projectPointToPerspectiveNadir(10, 20, base);
    expect(center).not.toBeNull();
    expect(center!.sx).toBeCloseTo(960, 4);
    expect(center!.sy).toBeCloseTo(540, 4);
    expect(center!.cosView).toBeCloseTo(1, 6);

    // A point slightly North of camera should land ABOVE center (sy < 540) when heading = 0°
    const north = projectPointToPerspectiveNadir(12, 20, base);
    expect(north).not.toBeNull();
    expect(north!.sy).toBeLessThan(540);
    expect(north!.sx).toBeCloseTo(960, 1);

    // When heading = 90° (facing East), that same North point must land to the LEFT (sx < 960)
    const northWhenEast = projectPointToPerspectiveNadir(12, 20, {
      ...base,
      headingDeg: 90,
    });
    expect(northWhenEast).not.toBeNull();
    expect(northWhenEast!.sx).toBeLessThan(960);

    // Point on opposite hemisphere must be culled beyond horizon
    const opposite = projectPointToPerspectiveNadir(-10, -160, base);
    expect(opposite).toBeNull();
  });

  it("scales Orbital Cruise survey altitude guidance proportionally to planet radius", () => {
    const c4a = computePlanetSurveyGuidance(638_000, 60);
    const a2 = computePlanetSurveyGuidance(4_832_000, 60);
    expect(c4a.wideOcMinKm).toBeGreaterThan(100);
    expect(a2.wideOcMinKm).toBeGreaterThan(c4a.wideOcMaxKm * 3);
    expect(c4a.reconMinKm).toBe(10);
    expect(a2.reconMaxKm).toBe(80);
  });
});
