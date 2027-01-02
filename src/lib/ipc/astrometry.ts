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
