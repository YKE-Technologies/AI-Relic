import type { ManagedSystem } from "../types";
import type { GalacticBounds, GalacticLink, GalacticNode } from "./types";

export const HIP_88323_ADDRESS = 560182888811;
export const HIP_88323_POS_LY: [number, number, number] = [
  -253.4375,
  138.15625,
  47.375,
];

export const SOL_ORIGIN_NODE: GalacticNode = {
  id: "origin:sol",
  kind: "origin_anchor",
  systemAddress: null,
  name: "Sol",
  posLy: [0, 0, 0],
  isHome: false,
  hydrated: false,
  regionId: null,
  overseenFaction: undefined,
  population: 0,
  primaryEconomy: "Origin Reference",
  isFactionOrigin: false,
  isDesignatedHq: false,
};

/** Exact f64 Euclidean 3D distance in light-years between two galactic positions. */
export function distanceLy3d(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Converts Elite Dangerous left-handed galactic coordinates `[x, y, z]` (Sol at 0,0,0,
 * +Y galactic north, +Z toward Sagittarius A*) into right-handed Three.js scene
 * coordinates `(x, y, -z)` centered on `centroidLy` for jitter-free f32 rendering.
 */
export function eliteLyToScene(
  posLy: readonly [number, number, number],
  centroidLy: readonly [number, number, number]
): [number, number, number] {
  return [
    posLy[0] - centroidLy[0],
    posLy[1] - centroidLy[1],
    -(posLy[2] - centroidLy[2]),
  ];
}

export function isZeroCoord(posLy: readonly [number, number, number]): boolean {
  return (
    Math.abs(posLy[0]) < 1e-6 &&
    Math.abs(posLy[1]) < 1e-6 &&
    Math.abs(posLy[2]) < 1e-6
  );
}

/**
 * Builds Phase 1 squadron GalacticNodes strictly from `snapshot.managedSystems`.
 * Any non-Sol system with defaulted `(0, 0, 0)` coordinates is excluded from plotting
 * so it never collides visually with the Sol origin anchor, and is reported in
 * `excludedUnknownCoords`.
 */
export function buildSquadronNodes(
  managedSystems: readonly ManagedSystem[]
): {
  nodes: GalacticNode[];
  excludedUnknownCoords: string[];
} {
  const nodes: GalacticNode[] = [];
  const excludedUnknownCoords: string[] = [];

  for (const sys of managedSystems) {
    const isSol = sys.name.trim().toLowerCase() === "sol";
    if (!isSol && isZeroCoord(sys.starPosLy)) {
      excludedUnknownCoords.push(sys.name);
      continue;
    }
    nodes.push({
      id: String(sys.systemAddress),
      kind: "squadron_system",
      systemAddress: sys.systemAddress,
      name: sys.name,
      posLy: [sys.starPosLy[0], sys.starPosLy[1], sys.starPosLy[2]],
      isHome: sys.isHome || sys.systemAddress === HIP_88323_ADDRESS,
      hydrated: Boolean(sys.hydrated),
      regionId: sys.regionId ?? null,
      overseenFaction: sys.overseenFaction || undefined,
      controlStatus: sys.controlStatus || undefined,
      population: sys.population ?? 0,
      primaryEconomy: sys.primaryEconomy || undefined,
      bodyCount: sys.bodyCount ?? 0,
    });
  }

  return { nodes, excludedUnknownCoords };
}

export function computeGalacticBounds(
  nodes: readonly GalacticNode[]
): GalacticBounds {
  if (nodes.length === 0) {
    return {
      centroidLy: [0, 0, 0],
      minLy: [-100, -50, -100],
      maxLy: [100, 50, 100],
      radiusLy: 120,
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const n of nodes) {
    const [x, y, z] = n.posLy;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const centroidLy: [number, number, number] = [
    (minX + maxX) * 0.5,
    (minY + maxY) * 0.5,
    (minZ + maxZ) * 0.5,
  ];

  let maxR = 25;
  for (const n of nodes) {
    const d = distanceLy3d(n.posLy, centroidLy);
    if (d > maxR) maxR = d;
  }

  return {
    centroidLy,
    minLy: [minX, minY, minZ],
    maxLy: [maxX, maxY, maxZ],
    radiusLy: maxR,
  };
}

/** Optional 15 LY Trailblazers colonisation bridge links between squadron systems. */
export function compute15LyBridgeLinks(
  nodes: readonly GalacticNode[],
  maxRangeLy = 15.0
): GalacticLink[] {
  const sysNodes = nodes.filter((n) => n.kind === "squadron_system");
  const links: GalacticLink[] = [];
  for (let i = 0; i < sysNodes.length; i++) {
    for (let j = i + 1; j < sysNodes.length; j++) {
      if (distanceLy3d(sysNodes[i].posLy, sysNodes[j].posLy) <= maxRangeLy) {
        links.push({
          id: `bridge:${sysNodes[i].id}:${sysNodes[j].id}`,
          fromPosLy: sysNodes[i].posLy,
          toPosLy: sysNodes[j].posLy,
          kind: "bridge_15ly",
        });
      }
    }
  }
  return links;
}
