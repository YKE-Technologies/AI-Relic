export type GalacticNodeKind = "squadron_system" | "origin_anchor";

export interface GalacticNode {
  /** Stable unique key ("origin:sol" or String(systemAddress)). */
  id: string;
  kind: GalacticNodeKind;
  /** Null for the Sol origin anchor unless Sol is explicitly adopted. */
  systemAddress: number | null;
  name: string;
  /** Elite Dangerous left-handed galactic coordinates in light-years [x, y, z]. */
  posLy: [number, number, number];
  isHome: boolean;
  hydrated: boolean;
  regionId?: string | null;
  overseenFaction?: string;
  controlStatus?: string;
  population?: number;
  primaryEconomy?: string;
  bodyCount?: number;
  /** Optional future-layer flags kept distinct per Plan 39 Section 4g. */
  isFactionOrigin?: boolean;
  isDesignatedHq?: boolean;
}

export interface GalacticLink {
  id: string;
  fromPosLy: [number, number, number];
  toPosLy: [number, number, number];
  kind: "origin_axis" | "bridge_15ly" | "route";
  colorHex?: string;
  opacity?: number;
}

export interface GalacticLayerData {
  nodes: GalacticNode[];
  links?: GalacticLink[];
  excludedUnknownCoords?: string[];
}

export interface GalacticLayerContext {
  managedSystems: readonly import("../types").ManagedSystem[];
  /** Plan 42: current plotted route from the snapshot (null when none). */
  navRoute?: import("../types").NavRouteSnapshot | null;
}

export interface GalacticLayer {
  id: string;
  label: string;
  phase: 1 | 2 | 3;
  defaultVisible: boolean;
  renderOrder: number;
  load(ctx: GalacticLayerContext): GalacticLayerData;
}

export interface GalacticBounds {
  centroidLy: [number, number, number];
  minLy: [number, number, number];
  maxLy: [number, number, number];
  radiusLy: number;
}

export interface GalaxyCameraState {
  target: [number, number, number];
  position: [number, number, number];
  topDownLocked: boolean;
}
