import type {
  CareerSummary,
  CockpitIncidentFeed,
  CockpitIncidentQuery,
  EngineeredModules,
  EngineeringHistory,
  EngineerProgressRow,
  HangarShip,
  HangarStoredModule,
  HangarSummary,
  MissionLedger,
  MissionLedgerFilter,
  StationCatalogFilter,
  StationModuleSearch,
  StationShipSearch,
} from "../types";
import { invoke, isTauriRuntime } from "./client";
// ---------------------------------------------------------------------------
// Plan 43: Ship Hangar & Stored Modules registry (local SQLite only)
// ---------------------------------------------------------------------------

const EMPTY_HANGAR: HangarSummary = {
  ships: [],
  storedModules: [],
  currentShipId: null,
  backfillDone: false,
};

export async function getHangarSummary(): Promise<HangarSummary> {
  if (!isTauriRuntime()) return EMPTY_HANGAR;
  return invoke<HangarSummary>("get_hangar_summary");
}

export async function getHangarShips(): Promise<HangarShip[]> {
  if (!isTauriRuntime()) return [];
  return invoke<HangarShip[]>("get_hangar_ships");
}

export async function getStoredModules(): Promise<HangarStoredModule[]> {
  if (!isTauriRuntime()) return [];
  return invoke<HangarStoredModule[]>("get_stored_modules");
}

/** Rebuilds the hangar tables from every journal on disk. Returns the ship count. */
export async function backfillHangar(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("backfill_hangar");
}

// ---------------------------------------------------------------------------
// Plan 44: BGS Mission Influence Ledger (local SQLite only)
// ---------------------------------------------------------------------------

const EMPTY_MISSION_LEDGER: MissionLedger = {
  window: "7d",
  since: null,
  influenceTallies: [],
  reputationTallies: [],
  activeMissions: [],
  recentCompletions: [],
  missions: [],
  factions: [],
  systems: [],
  totalMissions: 0,
  completedMissions: 0,
  completionsInWindow: 0,
  backfillDone: false,
  summary: {
    activeCount: 0,
    completedCount: 0,
    failedCount: 0,
    abandonedCount: 0,
    totalRewardCredits: 0,
    totalDonatedCredits: 0,
  },
  squadronVisibleMaster: false,
};

export async function getMissionLedger(filter?: MissionLedgerFilter | null): Promise<MissionLedger> {
  if (!isTauriRuntime()) return EMPTY_MISSION_LEDGER;
  return invoke<MissionLedger>("get_mission_ledger", { filter: filter ?? null });
}

/** Plan 76 M76.7: Sets local-only squadron visibility on one mission (hidden by default). */
export async function setMissionSquadronVisibility(
  missionId: string,
  visible: boolean
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("set_mission_squadron_visibility", { missionId, visible });
}

/** Plan 76 M76.7: Sets local-only master squadron visibility for missions (hidden by default). */
export async function setMissionsMasterVisibility(visible: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("set_missions_master_visibility", { visible });
}


/** Rebuilds the mission ledger from every journal on disk. Returns the mission count. */
export async function backfillBgsMissions(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("backfill_bgs_missions");
}


// ---------------------------------------------------------------------------
// Plan 46: Commander Career Dashboard (local SQLite only)
// ---------------------------------------------------------------------------

const EMPTY_CAREER_SUMMARY: CareerSummary = {
  hasData: false,
  baseline: "previous_session",
  baselineAt: null,
  latestStatisticsAt: null,
  firstStatisticsAt: null,
  sessionCount: 0,
  snapshotCounts: {},
  headline: {},
  categories: [],
  ranks: [],
  reputation: [],
  squadron: null,
  squadronBankLatest: null,
  backfillDone: false,
};

/** Career summary. 'since' (YYYY-MM-DD or RFC3339) sets the delta baseline; omit for previous session start. */
export async function getCareerSummary(since?: string | null): Promise<CareerSummary> {
  if (!isTauriRuntime()) return EMPTY_CAREER_SUMMARY;
  return invoke<CareerSummary>("get_career_summary", { since: since ?? null });
}

/** Rebuilds career snapshots from every journal on disk. Returns the snapshot count. */
export async function backfillCareer(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("backfill_career");
}

// ---------------------------------------------------------------------------
// Plan 47: Engineering Bench (local SQLite only)
// ---------------------------------------------------------------------------

/** Latest known state of every engineer (status, rank, rank progress). */
export async function getEngineerProgress(): Promise<EngineerProgressRow[]> {
  if (!isTauriRuntime()) return [];
  return invoke<EngineerProgressRow[]>("get_engineer_progress");
}

/** Engineering roll history (newest first) with before/after modifiers, plus the synthesis log. */
export async function getEngineeringHistory(): Promise<EngineeringHistory> {
  if (!isTauriRuntime()) return { crafts: [], synthesis: [], backfillDone: false };
  return invoke<EngineeringHistory>("get_engineering_history");
}

/** Engineered modules fitted on owned ships or held in module storage, with location. */
export async function getEngineeredModules(): Promise<EngineeredModules> {
  if (!isTauriRuntime()) return { modules: [], fittedCount: 0, storedCount: 0 };
  return invoke<EngineeredModules>("get_engineered_modules");
}

/** Rebuilds the engineering tables from every journal on disk. Returns rolls + synthesis rows. */
export async function backfillEngineering(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("backfill_engineering");
}

// ---------------------------------------------------------------------------
// Plan 48: Station Outfitting & Shipyard Catalogue (local files + SQLite only)
// ---------------------------------------------------------------------------

const EMPTY_MODULE_SEARCH: StationModuleSearch = {
  stationsCached: 0,
  totalMatches: 0,
  truncated: false,
  results: [],
};
const EMPTY_SHIP_SEARCH: StationShipSearch = {
  stationsCached: 0,
  totalMatches: 0,
  truncated: false,
  results: [],
};

function catalogArgs(filter: StationCatalogFilter) {
  return {
    query: filter.query?.trim() ? filter.query.trim() : null,
    station: filter.station?.trim() ? filter.station.trim() : null,
    system: filter.system?.trim() ? filter.system.trim() : null,
  };
}

/** Modules sold at visited stations, with station, system, price and snapshot age. */
export async function searchStationModules(
  filter: StationCatalogFilter = {},
): Promise<StationModuleSearch> {
  if (!isTauriRuntime()) return EMPTY_MODULE_SEARCH;
  return invoke<StationModuleSearch>("search_station_modules", catalogArgs(filter));
}

/** Hulls sold at visited stations' shipyards. */
export async function searchStationShips(
  filter: StationCatalogFilter = {},
): Promise<StationShipSearch> {
  if (!isTauriRuntime()) return EMPTY_SHIP_SEARCH;
  return invoke<StationShipSearch>("search_station_ships", catalogArgs(filter));
}

/** Re-reads the current Outfitting.json / Shipyard.json. Returns cached snapshot count. */
export async function refreshStationCatalog(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("refresh_station_catalog");
}

// ---------------------------------------------------------------------------
// Plan 49: Live Cockpit & Incident Log (local SQLite only)
// ---------------------------------------------------------------------------

/** Cockpit incident feed, newest first. Distance denials and shield restores are hidden unless includeLowPriority. */
export async function getCockpitIncidents(
  query: CockpitIncidentQuery = {},
): Promise<CockpitIncidentFeed> {
  if (!isTauriRuntime()) {
    return { incidents: [], totalInRange: 0, hiddenLowPriority: 0, backfillDone: false };
  }
  return invoke<CockpitIncidentFeed>("get_cockpit_incidents", {
    since: query.since ?? null,
    kind: query.kind ?? null,
    includeLowPriority: query.includeLowPriority ?? false,
    limit: query.limit ?? null,
  });
}

/** Rebuilds the incident log from every journal on disk. Returns incident row count. */
export async function backfillCockpitIncidents(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("backfill_cockpit_incidents");
}

// ---------------------------------------------------------------------------
// Plan 97: Faction Support & Donation Mission Ledger
// ---------------------------------------------------------------------------

export interface FactionDonationSummary {
  faction: string;
  creditDonationCount: number;
  totalCreditsDonated: number;
  commodityDonationCount: number;
  totalCommodityTons: number;
  topCommodities: Array<[string, number]>;
  systems: string[];
  lastDonatedAt: string | null;
}

export interface FactionDonationLedger {
  window: string;
  scope: "local" | "global";
  totalCreditsDonated: number;
  totalCreditMissions: number;
  totalCommodityTons: number;
  totalCommodityMissions: number;
  factions: FactionDonationSummary[];
}

export async function getFactionDonationLedger(
  window: string = "30d",
  includeGlobal = false
): Promise<FactionDonationLedger> {
  if (!isTauriRuntime()) {
    return {
      window,
      scope: includeGlobal ? "global" : "local",
      totalCreditsDonated: 0,
      totalCreditMissions: 0,
      totalCommodityTons: 0,
      totalCommodityMissions: 0,
      factions: [],
    };
  }
  return invoke<FactionDonationLedger>("get_faction_donation_ledger", {
    window,
    includeGlobal,
  });
}

