import baselineFallback from "../../../data/hip_88323_baseline.json";
import catalogFallback from "../../../data/trailblazers_catalog.json";
import type { ConstructionPlanItem, TrailblazersCatalog } from "../trailblazers/planner";
import type {
  ColonizationTimeline,
  CommoditySourceResult,
  CommodityTreasurySnapshot,
  DataLayer,
  HaulerClaimItem,
  JournalStatus,
  MultiCommodityQueryItem,
  MultiCommoditySourceResult,
  PublicAssetsSyncSummary,
  SystemBody,
  SystemSnapshot,
  TradeMarketBook,
  UserProfile,
  UserProfilePatch,
} from "../types";
import { invoke, isTauriRuntime } from "./client";
export async function getSystemSnapshot(
  layer?: DataLayer
): Promise<SystemSnapshot> {
  if (isTauriRuntime()) {
    return invoke<SystemSnapshot>("get_system_snapshot", {
      layer: layer ?? null,
    });
  }

  return {
    systemName: baselineFallback.systemName,
    systemAddress: baselineFallback.systemAddress,
    starPosLy: baselineFallback.starPosLy as [number, number, number],
    physicalBodyCount: baselineFallback.bodyCount,
    activeLayer: layer ?? "local",
    aiCoreEnabled: false,
    localOnlyMode: false,
    dbLocationLabel: "browser-preview (bundled baseline)",
    bodies: baselineFallback.bodies.map((b) => ({
      ...b,
      source: "baseline",
    })) as SystemBody[],
    stations: baselineFallback.stations,
    signals: [],
    surfacePois: [],
    depots: [],
    carriers: [],
    plans: [],
    claims: [],
    pilot: {
      cmdrName: null,
      shipType: null,
      shipName: null,
      shipIdent: null,
      currentSystem: null,
      currentSystemAddress: null,
      currentBodyId: null,
      currentBodyName: null,
      docked: false,
      dockedStation: null,
      dockedMarketId: null,
      cargoCount: 0,
      cargo: [],
      updatedAt: null,
    },
    activeProfile: {
      userId: "local:default",
      authProvider: "local",
      cmdrName: "YTEC Pilot",
      handle: "ytec_pilot",
      squadronTitle: "YKE Technologies Pilot",
      timezone: null,
      bio: "",
      avatarDataUrl: null,
      encryptionPubkey: null,
      discordHandle: null,
      role: "architect",
      approved: true,
      shipCargoCapacity: 720,
      defaultPadSize: "L",
      defaultSourcingLy: 50,
      homeCarrierMarketId: null,
      pinnedCommodities: [],
      totalDeliveredTons: 0,
      updatedAt: new Date().toISOString(),
    },
    roster: [],
    systemBgs: null,
    bgsHistory: [],
  };
}

export async function updateUserProfile(
  patch: UserProfilePatch
): Promise<UserProfile> {
  if (isTauriRuntime()) {
    return invoke<UserProfile>("update_user_profile", { patch });
  }
  return {
    userId: "local:default",
    authProvider: "local",
    cmdrName: patch.cmdrName ?? "YTEC Pilot",
    handle: patch.handle ?? null,
    squadronTitle: patch.squadronTitle ?? null,
    timezone: patch.timezone ?? null,
    bio: patch.bio ?? "",
    avatarDataUrl: patch.avatarDataUrl ?? null,
    encryptionPubkey: null,
    discordHandle: null,
    role: "architect",
    approved: true,
    shipCargoCapacity: patch.shipCargoCapacity ?? 720,
    defaultPadSize: patch.defaultPadSize ?? "L",
    defaultSourcingLy: patch.defaultSourcingLy ?? 50,
    homeCarrierMarketId: patch.homeCarrierMarketId ?? null,
    pinnedCommodities: patch.pinnedCommodities ?? [],
    totalDeliveredTons: 0,
    updatedAt: new Date().toISOString(),
  };
}

export async function persistActiveLayer(layer: DataLayer): Promise<DataLayer> {
  if (isTauriRuntime()) {
    return invoke<DataLayer>("set_active_layer", { layer });
  }
  return layer;
}

export async function setLocalOnlyMode(enabled: boolean): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("set_local_only_mode", { enabled });
  }
  return enabled;
}

export async function getJournalStatus(): Promise<JournalStatus> {
  if (isTauriRuntime()) {
    return invoke<JournalStatus>("get_journal_status");
  }
  return {
    watching: false,
    directoryExists: false,
    journalPathLabel: "browser-preview (no filesystem watcher)",
    filesTracked: 0,
    lastEventAt: null,
    lastError: null,
  };
}

export async function importLocalJournals(
  fullReset = false
): Promise<JournalStatus> {
  if (isTauriRuntime()) {
    return invoke<JournalStatus>("import_local_journals", { fullReset });
  }
  return getJournalStatus();
}

export async function setJournalPath(path: string): Promise<JournalStatus> {
  if (isTauriRuntime()) {
    return invoke<JournalStatus>("set_journal_path", { path });
  }
  return getJournalStatus();
}

export async function getTrailblazersCatalog(): Promise<TrailblazersCatalog> {
  if (isTauriRuntime()) {
    return invoke<TrailblazersCatalog>("get_trailblazers_catalog");
  }
  return catalogFallback as TrailblazersCatalog;
}

export async function upsertPlanItem(
  item: ConstructionPlanItem,
  linkMarketId?: number | null
): Promise<ConstructionPlanItem> {
  if (isTauriRuntime()) {
    return invoke<ConstructionPlanItem>("upsert_plan_item", {
      item,
      linkMarketId: linkMarketId ?? null,
    });
  }
  return item;
}

export async function deletePlanItem(id: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("delete_plan_item", { id });
  }
}

export async function updateBodySlots(
  bodyId: number,
  orbitalSlots: number | null,
  surfaceSlots: number | null
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("update_body_slots", {
      bodyId,
      orbitalSlots,
      surfaceSlots,
    });
  }
}

export async function setDepotBuildType(
  marketId: number,
  buildType: string | null
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_depot_build_type", {
      marketId,
      buildType,
    });
  }
}

export async function setDepotPlanLink(
  marketId: number,
  planId: string | null
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_depot_plan_link", {
      marketId,
      planId,
    });
  }
}

export async function bindStationToBody(
  marketId: number,
  bodyId: number | null
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("bind_station_to_body", {
      marketId,
      bodyId,
    });
  }
}

export async function bindSignalToBody(
  signalKey: string,
  bodyId: number | null
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("bind_signal_to_body", {
      signalKey,
      bodyId,
    });
  }
}

export async function syncHip88323PublicAssets(): Promise<PublicAssetsSyncSummary> {
  if (isTauriRuntime()) {
    return invoke<PublicAssetsSyncSummary>("sync_hip_88323_public_assets");
  }
  return {
    spanshStations: 0,
    ardentStations: 0,
    stationsUpserted: 0,
    bodiesMatched: 0,
    syncedAt: new Date().toISOString(),
    warnings: ["Browser preview mode: live Spansh/Ardent sync requires desktop runtime."],
  };
}

export async function claimHaulingTask(
  depotMarketId: number,
  commoditySymbol: string,
  tons: number
): Promise<HaulerClaimItem> {
  if (isTauriRuntime()) {
    return invoke<HaulerClaimItem>("claim_hauling_task", {
      depotMarketId,
      commoditySymbol,
      tons,
    });
  }
  const now = new Date().toISOString();
  return {
    claimId: `preview-${Date.now()}`,
    depotMarketId,
    commoditySymbol,
    cmdrName: "YTEC Pilot",
    claimedTons: tons,
    expiresAt: now,
    createdAt: now,
  };
}

export async function releaseHaulingTask(claimId: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("release_hauling_task", { claimId });
  }
}

export async function queryCommoditySources(
  commodity: string,
  minSupply: number,
  padSize: string,
  maxLy: number
): Promise<CommoditySourceResult[]> {
  if (isTauriRuntime()) {
    return invoke<CommoditySourceResult[]>("query_commodity_sources", {
      commodity,
      minSupply,
      padSize,
      maxLy,
    });
  }
  return [];
}

export async function queryMultiCommoditySources(
  items: MultiCommodityQueryItem[],
  padSize: string,
  maxLy: number,
  maxAgeHours: number | null,
  excludeCarriers: boolean,
  referenceSystem?: string | null
): Promise<MultiCommoditySourceResult[]> {
  if (isTauriRuntime()) {
    return invoke<MultiCommoditySourceResult[]>(
      "query_multi_commodity_sources",
      {
        items,
        padSize,
        maxLy,
        maxAgeHours,
        excludeCarriers,
        referenceSystem: referenceSystem?.trim() || null,
      }
    );
  }
  return [];
}


// --- Plan 19: Multi-System Management & Dynamic Adoption ---

export async function listManagedSystems(): Promise<import("../types").ManagedSystem[]> {
  if (isTauriRuntime()) {
    return invoke<import("../types").ManagedSystem[]>("list_managed_systems");
  }
  return [
    {
      systemAddress: 560182888811,
      name: "HIP 88323",
      starPosLy: [-253.4375, 138.15625, 47.375],
      overseenFaction: "YKE Technologies",
      isHome: true,
      bodyCount: 38,
      adoptedAt: new Date().toISOString(),
    },
  ];
}

export async function setActiveSystem(
  systemAddress: number
): Promise<SystemSnapshot> {
  if (isTauriRuntime()) {
    return invoke<SystemSnapshot>("set_active_system", { systemAddress });
  }
  return getSystemSnapshot();
}

export async function adoptManagedSystem(
  systemName: string,
  systemAddress?: number | null,
  overseenFaction?: string | null
): Promise<SystemSnapshot> {
  if (isTauriRuntime()) {
    return invoke<SystemSnapshot>("adopt_managed_system", {
      systemName,
      systemAddress: systemAddress ?? null,
      overseenFaction: overseenFaction ?? null,
    });
  }
  throw new Error("Adopting star systems requires the desktop Tauri runtime.");
}

export async function removeManagedSystem(
  systemAddress: number
): Promise<SystemSnapshot> {
  if (isTauriRuntime()) {
    return invoke<SystemSnapshot>("remove_managed_system", { systemAddress });
  }
  return getSystemSnapshot();
}

export async function refreshActiveSystemAstrometry(): Promise<SystemSnapshot> {
  if (isTauriRuntime()) {
    return invoke<SystemSnapshot>("refresh_active_system_astrometry");
  }
  return getSystemSnapshot();
}

export async function importAllControlledSystems(): Promise<
  import("../types").BulkControlledImportSummary
> {
  if (isTauriRuntime()) {
    return invoke<import("../types").BulkControlledImportSummary>(
      "import_all_controlled_systems"
    );
  }
  throw new Error("Importing controlled systems requires the desktop Tauri runtime.");
}

export async function hydrateRegionSystems(
  regionId: string,
  maxCount = 10
): Promise<import("../types").RegionHydrationSummary> {
  if (isTauriRuntime()) {
    return invoke<import("../types").RegionHydrationSummary>(
      "hydrate_region_systems",
      { regionId, maxCount }
    );
  }
  throw new Error("Hydrating region systems requires the desktop Tauri runtime.");
}

export async function updateColonyRegion(
  id: string,
  name: string,
  colorHex: string,
  description: string
): Promise<import("../types").ColonyRegion[]> {
  if (isTauriRuntime()) {
    return invoke<import("../types").ColonyRegion[]>("update_colony_region", {
      id,
      name,
      colorHex,
      description,
    });
  }
  return [];
}


// ---------------------------------------------------------------------------
// Plan 50: Galactic Map Real-Data Colony Reach (15-30 LY Expansion Bubble)
// ---------------------------------------------------------------------------

export async function queryColonyReachCandidates(
  anchorName: string,
  anchorPosLy: [number, number, number],
  radiusLy = 15.0,
  uncolonizedOnly = false
): Promise<import("../galaxy/types").ColonyReachResult> {
  if (!isTauriRuntime()) {
    return {
      anchorName,
      anchorPosLy,
      radiusLy,
      onlinePaused: true,
      source: "local_only",
      candidates: [],
    };
  }
  return invoke<import("../galaxy/types").ColonyReachResult>(
    "query_colony_reach_candidates",
    {
      anchorName,
      anchorPosLy,
      radiusLy,
      uncolonizedOnly,
    }
  );
}

// ---------------------------------------------------------------------------
// Plan 79: Universal Galactic Map Journal Cartography (local SQLite only)
// ---------------------------------------------------------------------------

const EMPTY_GALAXY_JOURNAL_CONTEXT: import("../galaxy/types").GalaxyJournalContext = {
  liveShip: null,
  visitedSystems: [],
  recentJumps: [],
  parkedAssets: [],
  carrierJumpArcs: [],
  activeMissionTargets: [],
};

export async function getGalaxyJournalContext(): Promise<
  import("../galaxy/types").GalaxyJournalContext
> {
  if (!isTauriRuntime()) return EMPTY_GALAXY_JOURNAL_CONTEXT;
  return invoke<import("../galaxy/types").GalaxyJournalContext>(
    "get_galaxy_journal_context"
  );
}


// ---------------------------------------------------------------------------
// Plan 45: Colonization Timeline (local SQLite only)
// ---------------------------------------------------------------------------

export async function getColonizationTimeline(system?: string | null): Promise<ColonizationTimeline> {
  if (!isTauriRuntime()) {
    return { colonies: [], bankSnapshots: [], claimedSystems: [], backfillDone: false };
  }
  return invoke<ColonizationTimeline>("get_colonization_timeline", { system: system ?? null });
}

/** Rebuilds the colonization timeline from every journal on disk. Returns the milestone count. */
export async function backfillColonizationTimeline(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("backfill_colonization_timeline");
}


/** Plan 82 (M82.1): Local two-sided station market book & delta ticks. */
export async function getTradeMarketBook(): Promise<TradeMarketBook> {
  if (!isTauriRuntime()) {
    return { stationCount: 0, quotes: [], ticks: [] };
  }
  return invoke<TradeMarketBook>("get_trade_market_book");
}

/** Plan 82 (M82.1): Double-entry Weighted-Average Cost Basis & Carrier Treasury ledger. */
export async function getCommodityTreasury(): Promise<CommodityTreasurySnapshot> {
  if (!isTauriRuntime()) {
    return {
      commodities: [],
      totalBoughtCredits: 0,
      totalSoldCredits: 0,
      totalRealizedPnlCredits: 0,
      carrierWeeklyUpkeepCredits: 0,
      totalCarrierCargoTons: 0,
      tradeEventCount: 0,
    };
  }
  return invoke<CommodityTreasurySnapshot>("get_commodity_treasury");
}

