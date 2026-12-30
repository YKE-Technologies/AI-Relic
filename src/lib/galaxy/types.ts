export type GalacticNodeKind =
  | "squadron_system"
  | "origin_anchor"
  | "colony_reach"
  | "visited_system"
  | "my_ship"
  | "mission_target"
  | "parked_asset";

export type GalaxyColorMode =
  | "default"
  | "regions"
  | "factions"
  | "economy"
  | "security"
  | "powerplay";

export type GalaxyCameraPreset =
  | "colony"
  | "all"
  | "route"
  | "ship"
  | { focusSystemAddress: number };

export interface GalaxyMapPreset {
  lockTopDown?: boolean;
  cameraPreset?: GalaxyCameraPreset;
  colorMode?: GalaxyColorMode;
  soloFactionKey?: string | null;
  showRoute?: boolean;
  showBridges?: boolean;
  showVisited?: boolean;
  showJumpTrail?: boolean;
  showMissions?: boolean;
  showParkedAssets?: boolean;
  showColonyReach?: boolean;
  showSquadron?: boolean;
  initialTab?: "selected" | "directory" | "route";
}

export interface LiveShipGalaxyPos {
  systemAddress: number;
  systemName: string;
  posLy: [number, number, number];
  shipType?: string | null;
  maxJumpRange?: number | null;
  updatedAt: string;
}

export interface VisitedSystemRecord {
  systemAddress: number;
  name: string;
  posLy: [number, number, number];
  allegiance?: string | null;
  economy?: string | null;
  secondEconomy?: string | null;
  government?: string | null;
  security?: string | null;
  population: number;
  controllingFaction?: string | null;
  controllingPower?: string | null;
  powerplayState?: string | null;
  powers: string[];
  visitCount: number;
  firstVisitedAt: string;
  lastVisitedAt: string;
}

export interface RecentJumpRecord {
  timestamp: string;
  systemAddress: number;
  systemName: string;
  posLy: [number, number, number];
  jumpDist?: number | null;
  fuelUsed?: number | null;
}

export interface GalaxyParkedAsset {
  kind: "carrier" | "ship" | string;
  label: string;
  callsign?: string | null;
  systemName: string;
  systemAddress?: number | null;
  posLy: [number, number, number];
  stationName?: string | null;
}

export interface GalaxyCarrierJumpArc {
  carrierId: number;
  label: string;
  fromSystem: string;
  fromPosLy: [number, number, number];
  toSystem: string;
  toSystemAddress?: number | null;
  toPosLy: [number, number, number];
  departureTime: string;
}

export interface GalaxyMissionTarget {
  systemName: string;
  systemAddress?: number | null;
  posLy: [number, number, number];
  missionCount: number;
  sampleTitles: string[];
  factions: string[];
}

export interface GalaxyJournalContext {
  liveShip: LiveShipGalaxyPos | null;
  visitedSystems: VisitedSystemRecord[];
  recentJumps: RecentJumpRecord[];
  parkedAssets: GalaxyParkedAsset[];
  carrierJumpArcs: GalaxyCarrierJumpArc[];
  activeMissionTargets: GalaxyMissionTarget[];
}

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
  /** Plan 50 Colony Reach real-data candidate fields (only on kind === "colony_reach"). */
  distanceFromAnchorLy?: number;
  isColonised?: boolean;
  isBeingColonised?: boolean;
  readinessScore?: number;
  starClass?: string | null;
  /** Plan 79 real journal cartography enrichment (all local SQLite). */
  allegiance?: string | null;
  security?: string | null;
  controllingPower?: string | null;
  powerplayState?: string | null;
  visitCount?: number;
  lastVisitedAt?: string | null;
  hasLiveShip?: boolean;
  missionCount?: number;
  missionTitles?: string[];
  assetLabels?: string[];
  /** Plan 80: live opted-in squadron CMDR names currently in this system. */
  squadronPilotNames?: string[];
}

export interface ColonyReachCandidate {
  systemAddress: number;
  name: string;
  posLy: [number, number, number];
  distanceLy: number;
  bodyCount: number;
  population: number;
  primaryEconomy?: string | null;
  controllingFaction?: string | null;
  starClass?: string | null;
  isColonised: boolean;
  isBeingColonised: boolean;
  readinessScore: number;
}

export interface ColonyReachResult {
  anchorName: string;
  anchorPosLy: [number, number, number];
  radiusLy: number;
  onlinePaused: boolean;
  source: string;
  candidates: ColonyReachCandidate[];
}

export interface GalacticLink {
  id: string;
  fromPosLy: [number, number, number];
  toPosLy: [number, number, number];
  kind: "origin_axis" | "bridge_15ly" | "route" | "colony_reach";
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
  /** Plan 50: real-data neighboring systems inside the Colony Reach bubble. */
  colonyReach?: ColonyReachResult | null;
  colonyReachUncolonizedOnly?: boolean;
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
