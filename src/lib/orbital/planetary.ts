import type { SystemBody } from "../types";
import { kelvinToHex } from "./blackbody";
import { propagateSystemAtEpoch, type Vec3 } from "./kepler";

const LIGHT_SECOND_METERS = 299_792_458;

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export interface SubSolarSolution {
  starBodyId: number;
  starName: string;
  starColorHex: string;
  starDistanceLs: number;
  subSolarLatDeg: number;
  subSolarLonDeg: number;
  /** Unit sun direction in the planet's body-fixed frame (Y = North Pole, +X = 0°E, -Z = +90°E). */
  sunDirBodyFixed: Vec3;
}

/**
 * Converts planetocentric (latitude, longitude) in degrees to a right-handed unit vector
 * where +Y is North Pole, +X is (0°N, 0°E), and -Z is (0°N, 90°E).
 */
export function latLonToUnitVec(latDeg: number, lonDeg: number): Vec3 {
  const lat = latDeg * DEG2RAD;
  const lon = lonDeg * DEG2RAD;
  const cosLat = Math.cos(lat);
  return {
    x: cosLat * Math.cos(lon),
    y: Math.sin(lat),
    z: -cosLat * Math.sin(lon),
  };
}

/** Inverse of `latLonToUnitVec`: converts a 3D point on/near unit sphere to (latDeg, lonDeg). */
export function unitVecToLatLon(v: Vec3): { latDeg: number; lonDeg: number } {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len <= 1e-12) return { latDeg: 0, lonDeg: 0 };
  const nx = v.x / len;
  const ny = Math.max(-1, Math.min(1, v.y / len));
  const nz = v.z / len;
  const latDeg = Math.asin(ny) * RAD2DEG;
  const lonDeg = Math.atan2(-nz, nx) * RAD2DEG;
  return { latDeg, lonDeg };
}

/**
 * Computes the live sub-solar point and body-fixed sun direction for any HIP 88323 planet
 * at `epochUtcS` in f64 using the system's Keplerian positions, axial tilt, and sidereal rotation.
 */
export function computeSubSolarPoint(
  body: SystemBody,
  bodies: readonly SystemBody[],
  epochUtcS: number
): SubSolarSolution {
  const positions = propagateSystemAtEpoch(bodies, epochUtcS);
  const bodyPos = positions.get(body.bodyId) ?? { x: 0, y: 0, z: 0 };

  // Pick the brightest star illuminating this body (flux ~ R^2 * T^4 / d^2)
  const stars = bodies.filter((b) => b.bodyType === "Star");
  let bestStar: SystemBody | null = null;
  let bestFlux = -1;
  let bestVec: Vec3 = { x: 1, y: 0, z: 0 };
  let bestDistM = LIGHT_SECOND_METERS;

  for (const star of stars) {
    const sPos = positions.get(star.bodyId);
    if (!sPos) continue;
    const dx = sPos.x - bodyPos.x;
    const dy = sPos.y - bodyPos.y;
    const dz = sPos.z - bodyPos.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 <= 1) continue;
    const r = star.radiusM ?? 695_700_000;
    const t = star.surfaceTempK ?? 5500;
    const flux = (r * r * Math.pow(t / 5778, 4)) / d2;
    if (flux > bestFlux) {
      bestFlux = flux;
      bestStar = star;
      bestDistM = Math.sqrt(d2);
      bestVec = { x: dx / bestDistM, y: dy / bestDistM, z: dz / bestDistM };
    }
  }

  // Transform world sun direction into planet equatorial frame (tilt around X by axialTiltRad)
  const tilt = body.axialTiltRad ?? 0;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const eqX = bestVec.x;
  const eqY = bestVec.y * cosT + bestVec.z * sinT;
  const eqZ = -bestVec.y * sinT + bestVec.z * cosT;

  // Rotate around planet polar axis (Y) by sidereal rotation angle since epochUtc
  const rotPeriod = body.rotationPeriodS;
  let spinRad = 0;
  if (rotPeriod && Math.abs(rotPeriod) > 1) {
    const dt = epochUtcS - body.epochUtc;
    spinRad = ((dt / rotPeriod) * Math.PI * 2) % (Math.PI * 2);
  }
  const cosS = Math.cos(-spinRad);
  const sinS = Math.sin(-spinRad);
  const bfX = eqX * cosS - eqZ * sinS;
  const bfY = eqY;
  const bfZ = eqX * sinS + eqZ * cosS;

  const sunDirBodyFixed: Vec3 = { x: bfX, y: bfY, z: bfZ };
  const { latDeg: subSolarLatDeg, lonDeg: subSolarLonDeg } =
    unitVecToLatLon(sunDirBodyFixed);

  return {
    starBodyId: bestStar?.bodyId ?? 1,
    starName: bestStar?.name ?? "HIP 88323 A",
    starColorHex: kelvinToHex(bestStar?.surfaceTempK ?? 6500),
    starDistanceLs: bestDistM / LIGHT_SECOND_METERS,
    subSolarLatDeg,
    subSolarLonDeg,
    sunDirBodyFixed,
  };
}

/** Solar elevation in degrees at (latDeg, lonDeg): > 0 is day, 0 is terminator, < 0 is night. */
export function solarElevationDeg(
  latDeg: number,
  lonDeg: number,
  subSolarLatDeg: number,
  subSolarLonDeg: number
): number {
  const p = latLonToUnitVec(latDeg, lonDeg);
  const s = latLonToUnitVec(subSolarLatDeg, subSolarLonDeg);
  const dot = Math.max(-1, Math.min(1, p.x * s.x + p.y * s.y + p.z * s.z));
  return Math.asin(dot) * RAD2DEG;
}

/**
 * Samples the day/night terminator curve (latDeg for each lonDeg in [-180, 180])
 * for rendering on a 2D equirectangular projection.
 */
export function sampleTerminatorCurve(
  subSolarLatDeg: number,
  subSolarLonDeg: number,
  steps = 144
): Array<{ lonDeg: number; latDeg: number }> {
  const subLatRad = subSolarLatDeg * DEG2RAD;
  const tanSubLat = Math.tan(subLatRad);
  const pts: Array<{ lonDeg: number; latDeg: number }> = [];

  for (let i = 0; i <= steps; i++) {
    const lonDeg = -180 + (360 * i) / steps;
    const dLonRad = (lonDeg - subSolarLonDeg) * DEG2RAD;
    let latDeg: number;
    if (Math.abs(tanSubLat) < 1e-6) {
      // Equinox: vertical terminator lines at subSolarLon ± 90°
      latDeg = Math.cos(dLonRad) >= 0 ? 90 : -90;
    } else {
      latDeg = Math.atan(-Math.cos(dLonRad) / tanSubLat) * RAD2DEG;
    }
    pts.push({ lonDeg, latDeg });
  }
  return pts;
}

/** Great-circle surface distance in km between two planetocentric coordinates. */
export function greatCircleDistanceKm(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number,
  radiusM: number
): number {
  const p1 = latLonToUnitVec(lat1Deg, lon1Deg);
  const p2 = latLonToUnitVec(lat2Deg, lon2Deg);
  const dot = Math.max(-1, Math.min(1, p1.x * p2.x + p1.y * p2.y + p1.z * p2.z));
  const centralAngle = Math.acos(dot);
  return (centralAngle * radiusM) / 1000;
}

/** Initial compass bearing (0° = North, 90° = East, 180° = South, 270° = West) from p1 to p2. */
export function initialBearingDeg(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number
): number {
  const phi1 = lat1Deg * DEG2RAD;
  const phi2 = lat2Deg * DEG2RAD;
  const dLon = (lon2Deg - lon1Deg) * DEG2RAD;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * RAD2DEG) + 360) % 360;
}
