import type { SystemBody } from "../types";

export const SPEED_OF_LIGHT_MPS = 299_792_458.0;
export const AU_METERS = 149_597_870_700.0;
const TAU = Math.PI * 2;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const VEC3_ZERO: Vec3 = { x: 0, y: 0, z: 0 };

export function addVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function subVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scaleVec3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function lenVec3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function distVec3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function remEuclid(value: number, modulus: number): number {
  const r = value % modulus;
  return r < 0 ? r + modulus : r;
}

/**
 * Solves Kepler's equation M = E - e * sin(E) for eccentric anomaly E (radians)
 * in f64 precision via Newton-Raphson iteration.
 */
export function solveEccentricAnomaly(
  meanAnomalyRad: number,
  eccentricity: number
): number {
  const m = remEuclid(meanAnomalyRad, TAU);
  if (eccentricity <= 1e-12) return m;

  let eAnom = eccentricity < 0.8 ? m + eccentricity * Math.sin(m) : Math.PI;
  for (let i = 0; i < 16; i++) {
    const f = eAnom - eccentricity * Math.sin(eAnom) - m;
    const fp = 1 - eccentricity * Math.cos(eAnom);
    const delta = f / fp;
    eAnom -= delta;
    if (Math.abs(delta) < 1e-13) break;
  }
  return eAnom;
}

/**
 * Computes a point on a body's orbital ellipse for a given eccentric anomaly E (radians),
 * expressed in meters relative to its immediate parent in Y-up engine coordinates.
 */
export function localPositionAtEccentricAnomaly(
  body: SystemBody,
  eccentricAnomalyRad: number
): Vec3 {
  const a = body.semiMajorAxisM;
  if (a === null || a <= 0) return VEC3_ZERO;

  const ecc = Math.max(0, Math.min(0.999999, body.eccentricity));
  const r = a * (1 - ecc * Math.cos(eccentricAnomalyRad));
  const halfE = 0.5 * eccentricAnomalyRad;
  const trueAnomaly =
    2 *
    Math.atan2(
      Math.sqrt(1 + ecc) * Math.sin(halfE),
      Math.sqrt(1 - ecc) * Math.cos(halfE)
    );

  const o = body.ascendingNodeRad;
  const inc = body.inclinationRad;
  // Empirically calibrated ED convention: u = periapsis - true_anomaly
  const u = body.periapsisRad - trueAnomaly;

  const so = Math.sin(o);
  const co = Math.cos(o);
  const si = Math.sin(inc);
  const ci = Math.cos(inc);
  const su = Math.sin(u);
  const cu = Math.cos(u);

  const xEcl = r * (co * cu - so * su * ci);
  const yEcl = r * (so * cu + co * su * ci);
  const zEcl = r * (su * si);

  return { x: xEcl, y: zEcl, z: -yEcl };
}

/**
 * Computes a body's local 3D Cartesian offset (meters) relative to its immediate parent
 * at target UTC Unix timestamp `epochUtcS`.
 */
export function localPositionAtEpoch(body: SystemBody, epochUtcS: number): Vec3 {
  if (
    body.semiMajorAxisM === null ||
    body.semiMajorAxisM <= 0 ||
    body.orbitalPeriodS === null ||
    Math.abs(body.orbitalPeriodS) <= 1e-9
  ) {
    return VEC3_ZERO;
  }

  const dt = epochUtcS - body.epochUtc;
  const meanAnomaly = body.meanAnomalyRad + (TAU / body.orbitalPeriodS) * dt;
  const ecc = Math.max(0, Math.min(0.999999, body.eccentricity));
  const eAnom = solveEccentricAnomaly(meanAnomaly, ecc);
  return localPositionAtEccentricAnomaly(body, eAnom);
}

/**
 * Propagates all bodies in the system tree to f64 world meters relative to root Null 0.
 */
export function propagateSystemAtEpoch(
  bodies: readonly SystemBody[],
  epochUtcS: number
): Map<number, Vec3> {
  const byId = new Map<number, SystemBody>();
  for (const b of bodies) byId.set(b.bodyId, b);

  const cache = new Map<number, Vec3>();
  cache.set(0, VEC3_ZERO);

  function resolve(id: number, depth: number): Vec3 {
    const hit = cache.get(id);
    if (hit) return hit;
    if (depth > 16) return VEC3_ZERO;

    const body = byId.get(id);
    if (!body) return VEC3_ZERO;

    const parentPos =
      body.parentId === 0 || body.parentId === id
        ? VEC3_ZERO
        : resolve(body.parentId, depth + 1);
    const local = localPositionAtEpoch(body, epochUtcS);
    const world = addVec3(parentPos, local);
    cache.set(id, world);
    return world;
  }

  for (const b of bodies) {
    resolve(b.bodyId, 0);
  }
  return cache;
}

/**
 * Samples a closed 3D orbital ellipse (in local parent meters) for rendering orbit paths.
 */
export function sampleLocalOrbitMeters(
  body: SystemBody,
  segments = 96
): Vec3[] {
  if (body.semiMajorAxisM === null || body.semiMajorAxisM <= 0) return [];
  const pts: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const eAnom = (i / segments) * TAU;
    pts.push(localPositionAtEccentricAnomaly(body, eAnom));
  }
  return pts;
}

/**
 * Returns the exact f64 distance in light-seconds (LS) between two bodies at UTC epoch `epochUtcS`.
 */
export function distanceBetweenBodiesLs(
  positionsM: ReadonlyMap<number, Vec3>,
  bodyIdA: number,
  bodyIdB: number
): number | null {
  const a = positionsM.get(bodyIdA);
  const b = positionsM.get(bodyIdB);
  if (!a || !b) return null;
  return distVec3(a, b) / SPEED_OF_LIGHT_MPS;
}

/**
 * Computes instantaneous vis-viva orbital speed (m/s) of a body around its parent at `epochUtcS`.
 */
export function orbitalSpeedMps(body: SystemBody, epochUtcS: number): number | null {
  const a = body.semiMajorAxisM;
  const period = body.orbitalPeriodS;
  if (a === null || a <= 0 || period === null || period <= 0) return null;
  const local = localPositionAtEpoch(body, epochUtcS);
  const r = lenVec3(local);
  if (r <= 0) return null;
  // mu = 4 * pi^2 * a^3 / T^2; v = sqrt(mu * (2/r - 1/a))
  const mu = (TAU * TAU * a * a * a) / (period * period);
  const term = 2 / r - 1 / a;
  return term > 0 ? Math.sqrt(mu * term) : 0;
}
