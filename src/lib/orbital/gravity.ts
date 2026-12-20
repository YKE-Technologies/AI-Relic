import type { SystemBody } from "../types";
import type { Vec3 } from "./kepler";

export const SOLAR_MASS_KG = 1.98847e30;
export const EARTH_MASS_KG = 5.9722e24;

export function bodyMassKg(body: SystemBody): number {
  if (!body.mass || body.mass <= 0) return 0;
  const unit = (body.massUnit ?? "").toLowerCase();
  if (unit.includes("solar") || body.bodyType === "Star") {
    return body.mass * SOLAR_MASS_KG;
  }
  return body.mass * EARTH_MASS_KG;
}

/**
 * Computes a body's physical gravitational Hill sphere radius in meters
 * (`a * (m / (3 * M_parent))^(1/3)`), or stellar supercruise braking halo for stars.
 */
export function hillSphereRadiusM(
  body: SystemBody,
  parentMassKg: number
): number {
  const m = bodyMassKg(body);
  if (body.bodyType === "Star") {
    return (body.radiusM ?? 695_700_000) * 14;
  }
  const a = body.semiMajorAxisM ?? 0;
  if (m <= 0 || parentMassKg <= 0 || a <= 0) {
    return (body.radiusM ?? 1_500_000) * 6;
  }
  return a * Math.cbrt(m / (3 * parentMassKg));
}

export interface LagrangePointResult {
  id: "L1" | "L2" | "L3" | "L4" | "L5";
  stable: boolean;
  pos: Vec3;
}

/**
 * Exact f64 Newton-Raphson solver for the 3 collinear Lagrange points (L1, L2, L3)
 * in normalized barycentric coordinates where m1 sits at `-mu` and m2 sits at `1 - mu`.
 */
export function solveCollinearLagrangeNormalized(mu: number): {
  xL1: number;
  xL2: number;
  xL3: number;
} {
  const clampedMu = Math.max(1e-12, Math.min(0.5, mu));
  const oneMinusMu = 1 - clampedMu;

  const solve = (
    x0: number,
    fn: (x: number) => number,
    dfn: (x: number) => number
  ): number => {
    let x = x0;
    for (let i = 0; i < 40; i++) {
      const fx = fn(x);
      const dfx = dfn(x);
      if (Math.abs(dfx) < 1e-18) break;
      const step = fx / dfx;
      x -= step;
      if (Math.abs(step) < 1e-12) break;
    }
    return x;
  };

  const hill = Math.cbrt(clampedMu / 3);

  // L1 lies between -mu and (1 - mu)
  const xL1 = solve(
    oneMinusMu - Math.min(0.45, hill),
    (x) =>
      x -
      oneMinusMu / ((x + clampedMu) * (x + clampedMu)) +
      clampedMu / ((x - oneMinusMu) * (x - oneMinusMu)),
    (x) =>
      1 +
      (2 * oneMinusMu) / Math.pow(x + clampedMu, 3) -
      (2 * clampedMu) / Math.pow(x - oneMinusMu, 3)
  );

  // L2 lies beyond (1 - mu)
  const xL2 = solve(
    oneMinusMu + Math.max(1e-4, hill),
    (x) =>
      x -
      oneMinusMu / ((x + clampedMu) * (x + clampedMu)) -
      clampedMu / ((x - oneMinusMu) * (x - oneMinusMu)),
    (x) =>
      1 +
      (2 * oneMinusMu) / Math.pow(x + clampedMu, 3) +
      (2 * clampedMu) / Math.pow(x - oneMinusMu, 3)
  );

  // L3 lies beyond -mu on the opposite side of m1
  const xL3 = solve(
    -1 - (5 / 12) * clampedMu,
    (x) =>
      x +
      oneMinusMu / ((x + clampedMu) * (x + clampedMu)) +
      clampedMu / ((x - oneMinusMu) * (x - oneMinusMu)),
    (x) =>
      1 -
      (2 * oneMinusMu) / Math.pow(x + clampedMu, 3) -
      (2 * clampedMu) / Math.pow(x - oneMinusMu, 3)
  );

  return { xL1, xL2, xL3 };
}

/**
 * Computes all 5 restricted three-body Lagrange points (L1..L5) in the display
 * coordinate frame of `primaryPos` and `secondaryPos` using exact f64 mass ratios.
 */
export function computeLagrangePoints3D(
  primaryPos: Vec3,
  secondaryPos: Vec3,
  m1Kg: number,
  m2Kg: number
): LagrangePointResult[] {
  if (m1Kg <= 0 || m2Kg <= 0) return [];
  // Ensure p1 is the more massive primary so mu <= 0.5
  const swap = m2Kg > m1Kg;
  const p1 = swap ? secondaryPos : primaryPos;
  const p2 = swap ? primaryPos : secondaryPos;
  const bigM = swap ? m2Kg : m1Kg;
  const smallM = swap ? m1Kg : m2Kg;

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dz = p2.z - p1.z;
  const R = Math.hypot(dx, dy, dz);
  if (R <= 1e-9) return [];

  const ux = dx / R;
  const uy = dy / R;
  const uz = dz / R;

  // In-plane perpendicular vector (prograde +90° around +Y ecliptic normal)
  let vx = -uz;
  let vy = 0;
  let vz = ux;
  const vLen = Math.hypot(vx, vz);
  if (vLen < 1e-8) {
    vx = 1;
    vy = 0;
    vz = 0;
  } else {
    vx /= vLen;
    vz /= vLen;
  }

  const mu = smallM / (bigM + smallM);
  const { xL1, xL2, xL3 } = solveCollinearLagrangeNormalized(mu);

  // Barycenter B = (1 - mu) * p1 + mu * p2
  const bx = (1 - mu) * p1.x + mu * p2.x;
  const by = (1 - mu) * p1.y + mu * p2.y;
  const bz = (1 - mu) * p1.z + mu * p2.z;

  const atAxis = (xNorm: number): Vec3 => ({
    x: bx + xNorm * R * ux,
    y: by + xNorm * R * uy,
    z: bz + xNorm * R * uz,
  });

  // L4 / L5 are linearly stable iff mu < (1 - sqrt(23/27)) / 2 ≈ 0.03852
  const trojanStable = mu < 0.03852;
  const cos60 = 0.5;
  const sin60 = Math.sqrt(3) / 2;

  const l4: Vec3 = {
    x: p1.x + R * (cos60 * ux + sin60 * vx),
    y: p1.y + R * (cos60 * uy + sin60 * vy),
    z: p1.z + R * (cos60 * uz + sin60 * vz),
  };
  const l5: Vec3 = {
    x: p1.x + R * (cos60 * ux - sin60 * vx),
    y: p1.y + R * (cos60 * uy - sin60 * vy),
    z: p1.z + R * (cos60 * uz - sin60 * vz),
  };

  return [
    { id: "L1", stable: false, pos: atAxis(xL1) },
    { id: "L2", stable: false, pos: atAxis(xL2) },
    { id: "L3", stable: false, pos: atAxis(xL3) },
    { id: "L4", stable: trojanStable, pos: l4 },
    { id: "L5", stable: trojanStable, pos: l5 },
  ];
}

/** Key HIP 88323 massive pairs whose Lagrange points are highlighted when Gravity View is active. */
export const HIP_88323_LAGRANGE_PAIRS: ReadonlyArray<{
  label: string;
  primaryId: number;
  secondaryId: number;
}> = [
  { label: "B–C", primaryId: 3, secondaryId: 4 },
  { label: "A–A 2", primaryId: 1, secondaryId: 6 },
  { label: "B–B 3", primaryId: 3, secondaryId: 23 },
  { label: "BC–BC 1", primaryId: 2, secondaryId: 46 },
  { label: "BC–BC 2", primaryId: 2, secondaryId: 54 },
];

export interface GravityPotentialSource {
  x: number;
  z: number;
  /** Positive display-space gravitational strength proportional to mass/log-mass */
  weight: number;
  /** Plummer softening radius in display units to prevent infinite singularity */
  softening: number;
}

/**
 * Evaluates a softened Newtonian gravitational potential well in the XZ ecliptic
 * plane: `Phi(x, z) = -sum(weight_i / sqrt(r_i^2 + eps_i^2))`.
 *
 * Returns:
 * - `depth`: negative Y displacement for the warped spacetime fabric mesh
 * - `dragNorm`: normalized `[0, 1]` supercruise braking intensity (0 = fast open
 *   interplanetary lane, 1 = deep gravity well / heavy FSD drag)
 */
export function evaluateSpacetimeWell(
  x: number,
  z: number,
  sources: ReadonlyArray<GravityPotentialSource>,
  maxDepth: number,
  referencePhi: number
): { depth: number; dragNorm: number } {
  let phi = 0;
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    const dx = x - s.x;
    const dz = z - s.z;
    const dist = Math.sqrt(dx * dx + dz * dz + s.softening * s.softening);
    phi += s.weight / dist;
  }
  // Smooth saturating curve `1 - exp(-phi / ref)` keeps funnels deep and readable
  // across both stellar cores and terrestrial moons without clipping into infinity.
  const norm = referencePhi > 1e-12 ? 1 - Math.exp(-phi / referencePhi) : 0;
  const dragNorm = Math.max(0, Math.min(1, norm));
  return {
    depth: -dragNorm * maxDepth,
    dragNorm,
  };
}

/**
 * Maps supercruise gravitational drag `[0..1]` onto AI-Relic's thermal palette:
 * - 0.00 (fast open space): deep slate-blue
 * - 0.38 (moderate slope): Fusion Blue (#3B9EFF)
 * - 0.72 (strong supercruise braking): Amber (#D99B38)
 * - 1.00 (deep gravity well core): Containment Crimson (#F04E5E)
 */
export function spacetimeDragColorRgb(dragNorm: number): {
  r: number;
  g: number;
  b: number;
} {
  const t = Math.max(0, Math.min(1, dragNorm));
  const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
  if (t < 0.38) {
    const u = t / 0.38;
    return {
      r: lerp(0.11, 0.23, u),
      g: lerp(0.20, 0.62, u),
      b: lerp(0.36, 1.0, u),
    };
  }
  if (t < 0.72) {
    const u = (t - 0.38) / 0.34;
    return {
      r: lerp(0.23, 0.85, u),
      g: lerp(0.62, 0.61, u),
      b: lerp(1.0, 0.22, u),
    };
  }
  const u = (t - 0.72) / 0.28;
  return {
    r: lerp(0.85, 0.94, u),
    g: lerp(0.61, 0.31, u),
    b: lerp(0.22, 0.37, u),
  };
}
