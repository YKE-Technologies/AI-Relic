import { invokeTracked, isTauriRuntime } from "./client";

export interface GalacticSystemCatalogRow {
  systemAddress: number;
  name: string;
  xLy: number;
  yLy: number;
  zLy: number;
  starClass: string | null;
  allegiance: string | null;
  controllingFaction: string | null;
  anchorRoles: string[];
  primaryRole: string | null;
  visitCount: number;
  firstVisitedAt: string | null;
  lastVisitedAt: string | null;
  sourceProvenance: string;
  hydratedBodies: boolean;
}

export interface AstrometricCatalogSummary {
  totalSystems: number;
  anchorCount: number;
  visitedSystemsCount: number;
  totalJumps: number;
  lastIngestAt: string | null;
}

export interface AstrometricIngestReport {
  anchorsSeeded: number;
  managedReconciled: number;
  journalFilesScanned: number;
  systemsIngested: number;
  jumpsIngested: number;
  summary: AstrometricCatalogSummary;
}

export type BookmarkScope = "system" | "body" | "station" | "surface";
export type BookmarkCategory =
  | "colony"
  | "mining"
  | "trade"
  | "exploration"
  | "scenic"
  | "hazard"
  | "personal";

export interface PilotBookmark {
  id: string;
  layer: "local" | "global";
  ownerUserId: string;
  ownerCmdr: string;
  scope: BookmarkScope;
  title: string;
  category: BookmarkCategory;
  systemAddress: number;
  systemName: string;
  starPosX: number | null;
  starPosY: number | null;
  starPosZ: number | null;
  bodyId: number | null;
  bodyName: string | null;
  stationName: string | null;
  latitudeDeg: number | null;
  longitudeDeg: number | null;
  notes: string | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertBookmarkInput {
  id?: string | null;
  layer?: "local" | "global";
  scope: BookmarkScope;
  title: string;
  category?: BookmarkCategory;
  systemAddress: number;
  systemName: string;
  starPosX?: number | null;
  starPosY?: number | null;
  starPosZ?: number | null;
  bodyId?: number | null;
  bodyName?: string | null;
  stationName?: string | null;
  latitudeDeg?: number | null;
  longitudeDeg?: number | null;
  notes?: string | null;
  pinned?: boolean;
}

export async function runAstrometricIngest(): Promise<AstrometricIngestReport> {
  if (!isTauriRuntime()) {
    return {
      anchorsSeeded: 0,
      managedReconciled: 0,
      journalFilesScanned: 0,
      systemsIngested: 0,
      jumpsIngested: 0,
      summary: {
        totalSystems: 0,
        anchorCount: 0,
        visitedSystemsCount: 0,
        totalJumps: 0,
        lastIngestAt: null,
      },
    };
  }
  return invokeTracked<AstrometricIngestReport>("run_astrometric_ingest");
}

export async function getAstrometricCatalogSummary(): Promise<AstrometricCatalogSummary> {
  if (!isTauriRuntime()) {
    return {
      totalSystems: 0,
      anchorCount: 0,
      visitedSystemsCount: 0,
      totalJumps: 0,
      lastIngestAt: null,
    };
  }
  return invokeTracked<AstrometricCatalogSummary>("get_astrometric_catalog_summary");
}

export async function listGalacticAnchorsCatalog(
  anchorsOnly = false,
  limit = 500
): Promise<GalacticSystemCatalogRow[]> {
  if (!isTauriRuntime()) return [];
  return invokeTracked<GalacticSystemCatalogRow[]>("list_galactic_anchors_catalog", {
    anchorsOnly,
    limit,
  });
}

export async function listBookmarks(
  layer?: "local" | "global" | null,
  systemAddress?: number | null
): Promise<PilotBookmark[]> {
  if (!isTauriRuntime()) return [];
  return invokeTracked<PilotBookmark[]>("list_bookmarks", {
    layer: layer ?? null,
    systemAddress: systemAddress ?? null,
  });
}

export async function upsertBookmark(input: UpsertBookmarkInput): Promise<PilotBookmark> {
  return invokeTracked<PilotBookmark>("upsert_bookmark", { input });
}

export async function deleteBookmark(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invokeTracked<void>("delete_bookmark", { id });
}

// =============================================================================
// Plan 84: Binary RTE Star Cloud & Jump Track IPC + Epochs, Dossier & Importers
// =============================================================================

export interface EpochHistogramBin {
  month: string;
  epochStart: number;
  epochEnd: number;
  jumpCount: number;
  distLy: number;
}

export interface FlightExpeditionSummary {
  id: string;
  title: string;
  startTs: string;
  endTs: string;
  startEpoch: number;
  endEpoch: number;
  jumpCount: number;
  totalDistLy: number;
  maxDistFromSolLy: number;
  farthestSystemName: string | null;
  farthestSystemAddress: number | null;
  notes: string;
  userRenamed: boolean;
}

export interface CareerMilestone {
  id: string;
  label: string;
  detail: string;
  systemAddress: number;
  systemName: string;
  posLy: [number, number, number];
}

export interface GalaxyEpochSummary {
  minEpoch: number;
  maxEpoch: number;
  totalStars: number;
  totalJumps: number;
  totalDistanceLy: number;
  pendingHydration: number;
  histogram: EpochHistogramBin[];
  expeditions: FlightExpeditionSummary[];
  milestones: CareerMilestone[];
}

export interface DossierScreenshot {
  id: number;
  filePath: string;
  bodyName: string | null;
  capturedAt: string;
}

export interface DossierMission {
  missionId: number;
  title: string;
  faction: string | null;
  status: string;
  reward: number;
}

export interface DossierIncident {
  id: number;
  eventType: string;
  summary: string;
  timestamp: string;
}

export interface GalaxySystemDossier {
  systemAddress: number;
  name: string;
  posLy: [number, number, number];
  regionId: number;
  starClass: string | null;
  allegiance: string | null;
  controllingFaction: string | null;
  economy: string | null;
  security: string | null;
  population: number;
  visitCount: number;
  firstVisitedAt: string | null;
  lastVisitedAt: string | null;
  sourceProvenance: string;
  surveyDepth: string;
  anchorRoles: string[];
  shipsFlown: string[];
  screenshots: DossierScreenshot[];
  missions: DossierMission[];
  incidents: DossierIncident[];
  fieldNoteMd: string;
  fieldNoteTags: string[];
}

export interface GalaxySearchHit {
  systemAddress: number;
  name: string;
  posLy: [number, number, number];
  regionId: number;
  visitCount: number;
  isAnchor: boolean;
  isManaged: boolean;
  sourceProvenance: string;
}

export type FlightHistorySourceKind =
  | "archived_journals"
  | "edsm_json"
  | "csv_flight_log"
  | "visited_stars_txt";

export interface FlightHistoryImportReport {
  sourceKind: string;
  systemsAddedOrUpdated: number;
  jumpsAdded: number;
  queuedForHydration: number;
  skippedLowerProvenance: number;
  summary: AstrometricCatalogSummary;
}

export async function getGalaxyBinaryCloud(): Promise<ArrayBuffer> {
  if (!isTauriRuntime()) return new ArrayBuffer(0);
  return invokeTracked<ArrayBuffer>("get_galaxy_binary_cloud");
}

export async function getGalaxyBinaryJumps(): Promise<ArrayBuffer> {
  if (!isTauriRuntime()) return new ArrayBuffer(0);
  return invokeTracked<ArrayBuffer>("get_galaxy_binary_jumps");
}

export async function getGalaxyEpochSummary(): Promise<GalaxyEpochSummary> {
  if (!isTauriRuntime()) {
    return {
      minEpoch: 0,
      maxEpoch: 0,
      totalStars: 0,
      totalJumps: 0,
      totalDistanceLy: 0,
      pendingHydration: 0,
      histogram: [],
      expeditions: [],
      milestones: [],
    };
  }
  return invokeTracked<GalaxyEpochSummary>("get_galaxy_epoch_summary");
}

export async function getGalaxySystemDossier(
  systemAddress: number
): Promise<GalaxySystemDossier | null> {
  if (!isTauriRuntime()) return null;
  return invokeTracked<GalaxySystemDossier | null>("get_galaxy_system_dossier", {
    systemAddress,
  });
}

export async function saveSystemFieldNote(
  systemAddress: number,
  systemName: string,
  noteMd: string,
  tags: string[]
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invokeTracked<void>("save_system_field_note", {
    systemAddress,
    systemName,
    noteMd,
    tags,
  });
}

export async function renameFlightExpedition(
  id: string,
  title: string,
  notes: string
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invokeTracked<void>("rename_flight_expedition", { id, title, notes });
}

export async function searchGalaxyCatalog(
  query: string,
  limit = 25
): Promise<GalaxySearchHit[]> {
  if (!isTauriRuntime()) return [];
  return invokeTracked<GalaxySearchHit[]>("search_galaxy_catalog", {
    query,
    limit,
  });
}

export async function importFlightHistorySource(
  sourceKind: FlightHistorySourceKind,
  path: string
): Promise<FlightHistoryImportReport> {
  return invokeTracked<FlightHistoryImportReport>("import_flight_history_source", {
    sourceKind,
    path,
  });
}
