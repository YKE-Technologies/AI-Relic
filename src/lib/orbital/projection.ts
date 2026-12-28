import type { SystemBody } from "../types";
import {
  VEC3_ZERO,
  addVec3,
  localPositionAtEccentricAnomaly,
  localPositionAtEpoch,
  scaleVec3,
  subVec3,
  type Vec3,
} from "./kepler";

export interface VisualRingSpec {
  name: string;
  ringType: string;
  innerVis: number;
  outerVis: number;
}

export interface CompressedBodyLayout {
  bodyId: number;
  parentId: number;
  /** Visual sphere radius of this body (0 for barycentres) */
  bodyRadiusVis: number;
  /** Visual rings scaled proportionally to bodyRadiusVis */
  ringsVis: VisualRingSpec[];
  /** Visual outer radius of body + rings (excluding orbiting children) */
  selfExtentVis: number;
  /** Compressed semi-major axis in scene units around parent */
  orbitSmaVis: number;
  /** Scale multiplier applied to real local meters to reach compressed visual offset */
  orbitScaleFactor: number;
  /** Bounding radius of this body plus all nested children/moons */
  subtreeExtentVis: number;
}

export interface CompressedSystemLayout {
  nodes: Map<number, CompressedBodyLayout>;
  rootExtentVis: number;
}

/**
 * Computes a proportional power-law visual sphere radius in scene units for Compressed 4D Mode.
 *
 * Preserves unmistakable astronomical hierarchy across HIP 88323's 2,490:1 body-radius span
 * (C 4 a at 638 km up to Star A at 1,588,552 km) while keeping tiny moons legible:
 *   - Small moons (~638 - 1,500 km):     0.035 - 0.052
 *   - Medium moons / dwarfs (~2,200 km): 0.062 - 0.072
 *   - Terrestrial worlds (~4,100-9,900): 0.088 - 0.140
 *   - Gas giants (~75,000 - 77,000 km):  0.420 - 0.430  (~8x larger than their moons)
 *   - M-class red dwarfs (~295k - 443k): 0.720 - 0.870
 *   - F-class primary star (~1,589k km): 1.520
 */
export function computeVisualBodyRadius(body: SystemBody): number {
  if (body.bodyType === "Barycentre") return 0;
  const rKm = Math.max(200, (body.radiusM ?? 1_000_000) / 1000);
  // Smooth monotonic power-law: r_vis = 0.0019 * (rKm ^ 0.468)
  // Checkpoints:
  //   638 km -> 0.039 | 1,500 km -> 0.058 | 5,000 km -> 0.102
  //   10,000 km -> 0.141 | 77,148 km -> 0.369 | 442,880 km -> 0.836 | 1,588,552 km -> 1.522
  return 0.0019 * Math.pow(rKm, 0.468);
}

function computeVisualRings(
  body: SystemBody,
  bodyRadiusVis: number
): VisualRingSpec[] {
  if (
    !body.rings.length ||
    !body.radiusM ||
    body.radiusM <= 0 ||
    bodyRadiusVis <= 0
  ) {
    return [];
  }
  const maxOuterRatio = Math.max(
    ...body.rings.map((ring) => ring.outerRadiusM / body.radiusM!)
  );
  // Preserve true ring proportions (e.g. BC 2 outer ring is 4.92x radius, A 8 is 5.82x) capped cleanly at 3.2x
  const ratioCap = maxOuterRatio > 3.2 ? 3.2 / maxOuterRatio : 1.0;

  return body.rings.map((ring) => ({
    name: ring.name,
    ringType: ring.ringType,
    innerVis: Math.max(
      bodyRadiusVis * 1.18,
      bodyRadiusVis * (ring.innerRadiusM / body.radiusM!) * ratioCap
    ),
    outerVis: Math.max(
      bodyRadiusVis * 1.38,
      bodyRadiusVis * (ring.outerRadiusM / body.radiusM!) * ratioCap
    ),
  }));
}

function isBinaryCoOrbitalPair(children: SystemBody[]): boolean {
  if (children.length < 2) return false;
  const a = children[0];
  const b = children[1];
  if (!a.orbitalPeriodS || !b.orbitalPeriodS) return false;
  const relDiff =
    Math.abs(a.orbitalPeriodS - b.orbitalPeriodS) /
    Math.max(a.orbitalPeriodS, b.orbitalPeriodS);
  return relDiff < 0.01;
}

/**
 * Builds a deterministic, bottom-up, non-clipping hierarchical compressed layout for HIP 88323.
 *
 * Uses size-proportional clearances so tight binaries (C 5/C 6, BC 2 b/c) and moons (C 4 a, BC 1 a..f)
 * stay compact and proportional around their parent without ever colliding or clipping rings.
 */
export function buildCompressedLayout(
  bodies: readonly SystemBody[]
): CompressedSystemLayout {
  const ROOT_KEY = -1;
  const byId = new Map<number, SystemBody>();
  const childrenMap = new Map<number, SystemBody[]>();

  for (const b of bodies) {
    byId.set(b.bodyId, b);
  }
  for (const b of bodies) {
    // In single-star Elite Dangerous systems (e.g. HIP 88536), the primary star has
    // bodyId === 0 and parentId === 0. Route self-parented or unparented roots to ROOT_KEY
    // so bodyId 0 never becomes a child of itself.
    const pid =
      b.parentId === b.bodyId || !byId.has(b.parentId) ? ROOT_KEY : b.parentId;
    const list = childrenMap.get(pid) ?? [];
    list.push(b);
    childrenMap.set(pid, list);
  }

  for (const list of childrenMap.values()) {
    list.sort((a, b) => (a.semiMajorAxisM ?? 0) - (b.semiMajorAxisM ?? 0));
  }

  const nodes = new Map<number, CompressedBodyLayout>();
  const visiting = new Set<number>();

  function layoutSubtree(id: number): number {
    if (visiting.has(id)) {
      return 0.06;
    }
    visiting.add(id);

    const body = id === ROOT_KEY ? undefined : byId.get(id);
    const bodyRadiusVis = body ? computeVisualBodyRadius(body) : 0;
    const ringsVis = body ? computeVisualRings(body, bodyRadiusVis) : [];
    const selfExtentVis = ringsVis.reduce(
      (max, r) => Math.max(max, r.outerVis),
      bodyRadiusVis
    );

    const children = (childrenMap.get(id) ?? []).filter(
      (child) => child.bodyId !== id && !visiting.has(child.bodyId)
    );
    const childExtents = new Map<number, number>();
    for (const child of children) {
      childExtents.set(child.bodyId, layoutSubtree(child.bodyId));
    }

    let cursor = selfExtentVis;
    let startIdx = 0;

    // Handle co-orbital binary pairs around a barycentre (A+BC, B+C, A4+A5, C5+C6, BC2b+BC2c,
    // and asymmetric gas-giant pairs/triples like HIP 88536 1/2, 3/4, and Bary 25/5).
    if (
      (!body || body.bodyType === "Barycentre") &&
      isBinaryCoOrbitalPair(children)
    ) {
      const c0 = children[0];
      const c1 = children[1];
      const ext0 = childExtents.get(c0.bodyId) ?? 0.06;
      const ext1 = childExtents.get(c1.bodyId) ?? 0.06;
      const a0Real = Math.max(1, c0.semiMajorAxisM ?? 1);
      const a1Real = Math.max(1, c1.semiMajorAxisM ?? 1);
      const ecc0 = Math.max(0, Math.min(0.95, c0.eccentricity));
      const ecc1 = Math.max(0, Math.min(0.95, c1.eccentricity));
      const eMax = Math.max(ecc0, ecc1);
      const smaRatio = Math.max(a0Real, a1Real) / Math.min(a0Real, a1Real);

      let sma0: number;
      let sma1: number;

      if (id !== ROOT_KEY && smaRatio > 6.0) {
        // Extreme mass-ratio planetary binary or nested triple (e.g. 76:1 or 121:1):
        // Keep the heavy dominant body tightly anchored near the shared barycentre without
        // distorting its rings, and place the lighter partner cleanly outside its full extent.
        const compactMargin = Math.max(0.14, Math.min(0.65, (ext0 + ext1) * 0.35));
        sma0 = Math.min(ext0 * 0.12, Math.max(0.018, ext0 * 0.08));
        const minSepAtPeriapsis = ext0 + ext1 + compactMargin;
        sma1 = Math.max(
          (minSepAtPeriapsis - sma0 * (1 - ecc0)) / Math.max(0.15, 1 - ecc1),
          ext0 + ext1 + 0.14
        );
      } else {
        // Comparable-mass binary co-orbitals (A+BC, B+C, A4+A5, C5+C6, BC2b+BC2c)
        const pairMargin =
          id === ROOT_KEY
            ? Math.max(4.0, (ext0 + ext1) * 0.85)
            : Math.max(0.18, Math.min(2.4, (ext0 + ext1) * 1.45));
        const minSepAtPeriapsis = ext0 + ext1 + pairMargin;
        const minTotalSma = minSepAtPeriapsis / Math.max(0.1, 1 - eMax);
        const frac0 = a0Real / (a0Real + a1Real);
        const frac1 = a1Real / (a0Real + a1Real);

        sma0 = Math.max(minTotalSma * frac0, ext0 * 0.35 + 0.04);
        sma1 = Math.max(minTotalSma * frac1, ext1 * 0.35 + 0.04);
      }

      const n0 = nodes.get(c0.bodyId);
      if (n0) {
        n0.orbitSmaVis = sma0;
        n0.orbitScaleFactor = sma0 / a0Real;
      }

      const n1 = nodes.get(c1.bodyId);
      if (n1) {
        n1.orbitSmaVis = sma1;
        n1.orbitScaleFactor = sma1 / a1Real;
      }

      cursor = Math.max(
        sma0 * (1 + ecc0) + ext0,
        sma1 * (1 + ecc1) + ext1
      );
      startIdx = 2;
    }

    // Place remaining hierarchical children outward in strictly non-overlapping shells
    for (let i = startIdx; i < children.length; i++) {
      const child = children[i];
      const childExt = childExtents.get(child.bodyId) ?? 0.06;
      const aReal = Math.max(1, child.semiMajorAxisM ?? 1);
      const ecc = Math.max(0, Math.min(0.95, child.eccentricity));

      // Size-proportional padding so moon orbits scale cleanly to planet size, while AU orbits breathe
      const basePad = Math.max(
        0.045,
        Math.min(0.95, Math.max(selfExtentVis * 0.26, childExt * 0.35))
      );
      const auHint =
        aReal > 1e10 ? Math.min(1.4, 0.32 * Math.log10(aReal / 1e10)) : 0;
      const minPeriapsis = cursor + childExt + basePad + auHint;
      const smaVis = minPeriapsis / Math.max(0.1, 1 - ecc);

      const node = nodes.get(child.bodyId);
      if (node) {
        node.orbitSmaVis = smaVis;
        node.orbitScaleFactor = smaVis / aReal;
      }

      cursor = smaVis * (1 + ecc) + childExt;
    }

    if (body) {
      nodes.set(body.bodyId, {
        bodyId: body.bodyId,
        parentId: body.parentId,
        bodyRadiusVis,
        ringsVis,
        selfExtentVis,
        orbitSmaVis: 0,
        orbitScaleFactor: 0,
        subtreeExtentVis: cursor,
      });
    }
    visiting.delete(id);
    return cursor;
  }

  const rootExtentVis = layoutSubtree(ROOT_KEY);
  // Ensure any disconnected cyclic component still receives a fallback layout node
  for (const b of bodies) {
    if (!nodes.has(b.bodyId)) {
      layoutSubtree(b.bodyId);
    }
  }
  return { nodes, rootExtentVis };
}

/**
 * Evaluates Compressed 4D visual positions for all bodies at UTC epoch `epochUtcS`.
 */
export function propagateCompressedPositions(
  bodies: readonly SystemBody[],
  layout: CompressedSystemLayout,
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
    const node = layout.nodes.get(id);
    if (!body || !node) return VEC3_ZERO;

    const parentPos =
      body.parentId === 0 || body.parentId === id
        ? VEC3_ZERO
        : resolve(body.parentId, depth + 1);
    const localM = localPositionAtEpoch(body, epochUtcS);
    const scale = Number.isFinite(node.orbitScaleFactor) ? node.orbitScaleFactor : 0;
    const localVis = scaleVec3(localM, scale);
    const worldVis = addVec3(parentPos, localVis);
    cache.set(id, worldVis);
    return worldVis;
  }

  for (const b of bodies) resolve(b.bodyId, 0);
  return cache;
}

/**
 * Samples a closed 3D orbital ellipse in Compressed 4D visual coordinates around the body's parent.
 */
export function sampleCompressedOrbit(
  body: SystemBody,
  layout: CompressedSystemLayout,
  segments = 96
): Vec3[] {
  const node = layout.nodes.get(body.bodyId);
  if (!node || !Number.isFinite(node.orbitScaleFactor) || node.orbitScaleFactor <= 0) return [];
  const pts: Vec3[] = [];
  const tau = Math.PI * 2;
  for (let i = 0; i <= segments; i++) {
    const localM = localPositionAtEccentricAnomaly(body, (i / segments) * tau);
    pts.push(scaleVec3(localM, node.orbitScaleFactor));
  }
  return pts;
}

/**
 * Mode B (True 1:1 Scale) Camera-Relative Floating Origin projection:
 * subtracts `cameraWorldM` in f64 before scaling and casting to float32 for WebGL/Three.js.
 */
export function floatingOriginFloat32(
  worldPosM: Vec3,
  cameraWorldM: Vec3,
  metersPerUnit = 1.0
): [number, number, number] {
  const rel = subVec3(worldPosM, cameraWorldM);
  return [
    Math.fround(rel.x / metersPerUnit),
    Math.fround(rel.y / metersPerUnit),
    Math.fround(rel.z / metersPerUnit),
  ];
}
