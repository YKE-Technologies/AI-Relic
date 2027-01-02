import * as THREE from "three";
import rawRegions from "../../../data/recovered/galactic_regions.json";
import { eliteLyToScene } from "./model";

export interface GalacticRegionEntry {
  id: number;
  name: string;
  /** Approximate centroid in Elite Dangerous galactic coordinates [x, y, z] LY. */
  centerLy: [number, number, number];
}

export const SAG_A_POS_LY: readonly [number, number, number] = [25.2, -20.9, 25899.9];

const RAW_REGION_LIST = rawRegions as Array<{ id: number; name: string }>;

/**
 * Computes canonical polar sector centroids around Sagittarius A* (25.2, -20.9, 25899.9)
 * for all 42 Elite Dangerous Galactic Regions (zero fake stars, purely cartographic framing).
 */
export const GALACTIC_REGIONS: readonly GalacticRegionEntry[] = RAW_REGION_LIST.map((r) => {
  if (r.id === 1) {
    return { id: r.id, name: r.name, centerLy: [25.2, 0, 25899.9] };
  }
  if (r.id === 18) {
    return { id: r.id, name: r.name, centerLy: [0, 0, 0] };
  }
  const idx = Math.max(0, r.id - 2);
  const ring = Math.min(2, Math.floor(idx / 13));
  const sector = idx % 13;
  const radius = ring === 0 ? 9500 : ring === 1 ? 20000 : 34000;
  const angle = -Math.PI + ((sector + 0.5) / 13) * Math.PI * 2;
  const x = SAG_A_POS_LY[0] + Math.cos(angle) * radius;
  const z = SAG_A_POS_LY[2] + Math.sin(angle) * radius;
  return {
    id: r.id,
    name: r.name,
    centerLy: [Math.round(x), 0, Math.round(z)],
  };
});

export const GALACTIC_REGION_BY_ID: ReadonlyMap<number, GalacticRegionEntry> = new Map(
  GALACTIC_REGIONS.map((r) => [r.id, r])
);

export function getGalacticRegionName(regionId: number): string {
  return GALACTIC_REGION_BY_ID.get(regionId)?.name ?? `Region ${regionId}`;
}

/** Matches Rust `classify_region_id` in `flight_history.rs` for consistent region mapping. */
export function classifyGalacticRegionId(x: number, _y: number, z: number): number {
  const dx = x - SAG_A_POS_LY[0];
  const dz = z - SAG_A_POS_LY[2];
  const r = Math.hypot(dx, dz);
  if (r < 4500) return 1; // Galactic Centre
  if (Math.abs(x) < 4000 && Math.abs(z) < 4000) return 18; // Inner Orion Spur
  const angle = Math.atan2(dz, dx);
  const norm = (angle + Math.PI) / (2 * Math.PI);
  const ring = r < 14000 ? 0 : r < 26000 ? 1 : 2;
  const sector = Math.min(12, Math.floor(norm * 13));
  return Math.min(42, 2 + ring * 13 + sector);
}

/**
 * Builds a subtle Milky Way polar reference grid anchored on Sagittarius A* (45,000 LY radius)
 * with concentric region-ring arcs and 13 radial sector spokes.
 */
export function createGalacticRegionsOverlay(
  centroidLy: readonly [number, number, number],
  colorHex = 0x263147
): THREE.Group {
  const group = new THREE.Group();
  group.name = "galactic-regions-overlay";

  const [cx, cy, cz] = eliteLyToScene(SAG_A_POS_LY, centroidLy);
  const positions: number[] = [];

  // Concentric rings at 4,500 / 14,000 / 26,000 / 42,000 LY around Sagittarius A*
  const radii = [4500, 14000, 26000, 42000];
  const segs = 96;
  for (const rad of radii) {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      positions.push(
        cx + Math.cos(a0) * rad,
        cy,
        cz - Math.sin(a0) * rad,
        cx + Math.cos(a1) * rad,
        cy,
        cz - Math.sin(a1) * rad
      );
    }
  }

  // 13 radial sector dividers from 4,500 LY to 42,000 LY
  for (let s = 0; s < 13; s++) {
    const a = -Math.PI + (s / 13) * Math.PI * 2;
    positions.push(
      cx + Math.cos(a) * 4500,
      cy,
      cz - Math.sin(a) * 4500,
      cx + Math.cos(a) * 42000,
      cy,
      cz - Math.sin(a) * 42000
    );
  }

  // Prime meridian line connecting Sol (0,0,0) through Sagittarius A* to Beagle Point
  const [sx, sy, sz] = eliteLyToScene([0, 0, 0], centroidLy);
  positions.push(sx, sy, sz, cx, cy, cz);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  group.add(lines);

  return group;
}
