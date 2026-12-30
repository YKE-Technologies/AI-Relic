import { LLAMA_SERVER_B13304_SHA256, NADIR_V2_MODEL_SHA256, type RelicHistoryMessage } from "./relic/conversationMemory";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { APP_VERSION, logSilentError } from "./diagnostics/errorReporter";

export interface BuildCapabilities {
  aiCoreCompiled: boolean;
  devBridgeCompiled: boolean;
  debugBuild: boolean;
  buildProfile: "main" | "dev" | "lab";
}

export async function getBuildCapabilities(): Promise<BuildCapabilities> {
  if (!isTauriRuntime()) {
    return {
      aiCoreCompiled: false,
      devBridgeCompiled: Boolean(import.meta.env.DEV),
      debugBuild: Boolean(import.meta.env.DEV),
      buildProfile: import.meta.env.DEV ? "dev" : "main",
    };
  }
  return invokeTracked<BuildCapabilities>("get_build_capabilities");
}

const LOCAL_IPC_WARN_MS = 500;
const NETWORK_IPC_WARN_MS = 4000;

/**
 * Plan 88 M88.5: Network-bound sync & community lookup commands naturally take
 * 500–2500 ms depending on ISP latency; use a 4 s threshold so normal 15 s
 * presence heartbeats do not spam `app.log`.
 */
export const NETWORK_IPC_COMMANDS: ReadonlySet<string> = new Set([
  "sync_live_presence",
  "sync_global_state",
  "sync_ytec_territory",
  "sync_live_galnet",
  "sync_hip_88323_public_assets",
  "sync_npc_encounters",
  "query_commodity_sources",
  "query_multi_commodity_sources",
  "query_colony_reach_candidates",
  "probe_dynamic_system",
  "hydrate_region_systems",
  "import_all_controlled_systems",
  "refresh_active_system_astrometry",
  "refresh_frontier_carrier",
  "list_ytec_members_admin",
  "set_ytec_member_approval",
]);

export function slowIpcThresholdMs(cmd: string): number {
  return NETWORK_IPC_COMMANDS.has(cmd) ? NETWORK_IPC_WARN_MS : LOCAL_IPC_WARN_MS;
}

/**
 * Plan 52 F-13 + Plan 88 M88.5: centralized IPC wrapper measuring command latency
 * and recording slow calls (500 ms local / 4,000 ms network) or failures.
 */
export async function invokeTracked<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  try {
    const res = await tauriInvoke<T>(cmd, args);
    const elapsedMs = Math.round(
      (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
    );
    if (elapsedMs >= slowIpcThresholdMs(cmd) && cmd !== "log_frontend_diagnostic") {
      void tauriInvoke("log_frontend_diagnostic", {
        level: "WARN",
        scope: `ipc.${cmd}`,
        message: `Slow IPC call: ${cmd} (${elapsedMs} ms)`,
        elapsedMs,
      }).catch(() => {});
    }
    return res;
  } catch (err) {
    const elapsedMs = Math.round(
      (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
    );
    if (cmd !== "log_frontend_diagnostic") {
      logSilentError(`ipc.${cmd}`, err);
      void tauriInvoke("log_frontend_diagnostic", {
        level: "ERROR",
        scope: `ipc.${cmd}`,
        message: `IPC failed after ${elapsedMs} ms: ${err instanceof Error ? err.message : String(err)}`,
        elapsedMs,
      }).catch(() => {});
    }
    throw err;
  }
}

const invoke = invokeTracked;
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import baselineFallback from "../../data/hip_88323_baseline.json";
import catalogFallback from "../../data/trailblazers_catalog.json";
import type {
  ConstructionPlanItem,
  TrailblazersCatalog,
} from "./trailblazers/planner";
import {
  UNDOCKED_MARKET,
  type DockedStationMarket,
} from "./construction/dockedMarket";
import type {
  AiCoreStatus,
  NpcDossier,
  NpcEncounter,
  NpcEncounterFilter,
  NpcRegistryPrefs,
  NpcSyncResult,
  HangarShip,
  HangarStoredModule,
  HangarSummary,
  MissionLedger,
  MissionLedgerFilter,
  ColonizationTimeline,
  CareerSummary,
  CarrierJumpScheduleEntry,
  OnFootCrewLedger,
  CostOfMistakesSnapshot,
  TradeMarketBook,
  CommodityTreasurySnapshot,
  SquadronInitiative,
  UpsertSquadronInitiativeInput,
  FlightLogEntry,
  CreateFlightLogInput,
  UpdateFlightLogPatch,
  SquadronEventRecord,
  UpsertSquadronEventInput,
  SquadronRoleplayBundle,
  EngineerProgressRow,
  EngineeringHistory,
  EngineeredModules,
  StationModuleSearch,
  StationShipSearch,
  StationCatalogFilter,
  CockpitIncidentFeed,
  CockpitIncidentQuery,
  AuthStatusBundle,
  CommoditySourceResult,
  CommsAttachment,
  CommsMessageDto,
  CommsRoomBundle,
  DataLayer,
  E2eeIdentityInfo,
  HaulerClaimItem,
  JournalStatus,
  LiveTelemetrySnapshot,
  MultiCommodityQueryItem,
  MultiCommoditySourceResult,
  PublicAssetsSyncSummary,
  RelicQueryReply,
  SyncSummary,
  SystemBody,
  SystemSnapshot,
  TelemetryPrivacyMode,
  UserProfile,
  UserProfilePatch,
  YtecAuthStatus,
  YtecEmailSignUpResult,
} from "./types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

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

export async function getAuthStatus(): Promise<AuthStatusBundle> {
  if (isTauriRuntime()) {
    return invoke<AuthStatusBundle>("get_auth_status");
  }
  return {
    frontier: {
      linked: false,
      clientIdConfigured: false,
      lastRefreshAt: null,
      nextAllowedManualSecs: 0,
      nextAllowedAutoSecs: 0,
    },
    ytec: {
      signedIn: false,
      configured: false,
      approved: false,
      role: "guest",
      cmdrName: null,
      discordHandle: null,
      supabaseUrl: null,
    },
    lastGlobalSyncAt: null,
  };
}

export async function setFrontierClientId(clientId: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_frontier_client_id", { clientId });
  }
}

export async function linkFrontierCapi(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("link_frontier_capi");
  }
}

export async function unlinkFrontierCapi(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("unlink_frontier_capi");
  }
}

export async function refreshFrontierCarrier(manual: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("refresh_frontier_carrier", { manual });
  }
}

export async function setYtecSupabaseConfig(
  supabaseUrl: string,
  anonKey: string
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("set_ytec_supabase_config", { supabaseUrl, anonKey });
  }
}

export async function signInDiscordYtec(): Promise<YtecAuthStatus> {
  if (isTauriRuntime()) {
    return invoke<YtecAuthStatus>("sign_in_discord_ytec");
  }
  throw new Error("Discord OAuth requires the desktop Tauri runtime.");
}

export async function signInEmailYtec(
  email: string,
  password: string
): Promise<YtecAuthStatus> {
  if (isTauriRuntime()) {
    return invoke<YtecAuthStatus>("sign_in_email_ytec", { email, password });
  }
  throw new Error("Email sign-in requires the desktop Tauri runtime.");
}

export async function signUpEmailYtec(
  email: string,
  password: string,
  cmdrName?: string
): Promise<YtecEmailSignUpResult> {
  if (isTauriRuntime()) {
    return invoke<YtecEmailSignUpResult>("sign_up_email_ytec", {
      email,
      password,
      cmdrName: cmdrName?.trim() ? cmdrName.trim() : null,
    });
  }
  throw new Error("Account creation requires the desktop Tauri runtime.");
}

export async function verifyEmailSignupYtec(
  email: string,
  codeOrLink: string
): Promise<YtecEmailSignUpResult> {
  if (isTauriRuntime()) {
    return invoke<YtecEmailSignUpResult>("verify_email_signup_ytec", {
      email,
      codeOrLink,
    });
  }
  throw new Error("Email verification requires the desktop Tauri runtime.");
}

export async function resetPasswordYtec(email: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("reset_password_ytec", { email });
  }
  throw new Error("Password reset requires the desktop Tauri runtime.");
}

export async function completePasswordResetYtec(
  email: string,
  codeOrLink: string,
  newPassword: string
): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("complete_password_reset_ytec", {
      email,
      codeOrLink,
      newPassword,
    });
  }
  throw new Error("Password reset requires the desktop Tauri runtime.");
}

export async function updateYtecPassword(newPassword: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("update_ytec_password", { newPassword });
  }
  throw new Error("Password update requires the desktop Tauri runtime.");
}

export async function signOutYtec(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("sign_out_ytec");
  }
}

export async function syncGlobalState(): Promise<SyncSummary> {
  if (isTauriRuntime()) {
    return invoke<SyncSummary>("sync_global_state");
  }
  throw new Error("Global sync requires the desktop Tauri runtime.");
}

export async function getAiCoreStatus(): Promise<AiCoreStatus> {
  if (isTauriRuntime()) {
    return invoke<AiCoreStatus>("get_ai_core_status");
  }
  return {
    enabled: false,
    running: false,
    starting: false,
    boundEndpoint: null,
    computeMode: "cpu",
    binaryPresent: false,
    modelPresent: false,
    vaultPresent: false,
    binaryVerified: false,
    modelVerified: false,
    lastError: null,
    accountUserId: "local:default",
    pinnedBinarySha256: LLAMA_SERVER_B13304_SHA256,
    pinnedModelSha256: NADIR_V2_MODEL_SHA256,
  };
}

export async function setAiCoreEnabled(
  enabled: boolean,
  computeMode?: "cpu" | "vulkan"
): Promise<AiCoreStatus> {
  if (isTauriRuntime()) {
    return invoke<AiCoreStatus>("set_ai_core_enabled", {
      enabled,
      computeMode: computeMode ?? null,
    });
  }
  return getAiCoreStatus();
}

export async function startAiCoreVerified(
  binarySha256: string,
  modelSha256: string
): Promise<AiCoreStatus> {
  if (isTauriRuntime()) {
    return invoke<AiCoreStatus>("start_ai_core_verified", {
      binarySha256,
      modelSha256,
    });
  }
  throw new Error("AI Core sidecar requires the desktop Tauri runtime.");
}

export async function stopAiCore(): Promise<AiCoreStatus> {
  if (isTauriRuntime()) {
    return invoke<AiCoreStatus>("stop_ai_core");
  }
  return getAiCoreStatus();
}

/** Plan 29 M29.3 — drops the in-flight sidecar request. */
export async function cancelAiCoreQuery(): Promise<AiCoreStatus> {
  if (isTauriRuntime()) {
    return invoke<AiCoreStatus>("cancel_ai_core_query");
  }
  return getAiCoreStatus();
}

/** Plan 29 — saves thread cap (null/0 = auto), idle unload minutes (0 = off), VRAM floor. */
export async function setAiResourceBudget(
  threadCap: number | null,
  idleUnloadMinutes: number | null,
  vramFloorMib: number | null
): Promise<AiCoreStatus> {
  if (isTauriRuntime()) {
    return invoke<AiCoreStatus>("set_ai_resource_budget", {
      threadCap,
      idleUnloadMinutes,
      vramFloorMib,
    });
  }
  return getAiCoreStatus();
}

export async function downloadAiCoreAsset(
  url: string,
  expectedSha256: string,
  kind: "binary" | "model"
): Promise<AiCoreStatus> {
  if (isTauriRuntime()) {
    return invoke<AiCoreStatus>("download_ai_core_asset", {
      url,
      expectedSha256,
      kind,
    });
  }
  throw new Error("AI Core downloads require the desktop Tauri runtime.");
}

export async function queryAiCore(
  prompt: string,
  systemContext: string,
  history?: RelicHistoryMessage[]
): Promise<RelicQueryReply> {
  if (isTauriRuntime()) {
    return invoke<RelicQueryReply>("query_ai_core", {
      prompt,
      systemContext,
      history: history && history.length > 0 ? history : null,
    });
  }
  throw new Error("Local LLM sidecar requires the desktop Tauri runtime.");
}

/** Plan 25 M25.3 — backend whitelist check (execute_relic_tool_check) before running a model-proposed tool. */
export async function executeRelicToolCheck(toolName: string): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("execute_relic_tool_check", { toolName });
  }
  return [
    "focus_body",
    "set_map_epoch",
    "query_depot_bottleneck",
    "simulate_slot_plan",
    "query_carrier_staging",
    // Plan 28 — read-only in-game tools.
    "get_flight_status",
    "query_depot_manifest",
    "match_hold_to_depots",
    "lookup_body_or_station",
    "search_lore",
  ].includes(toolName);
}

/**
 * Plan 28 — read-only lore vault lookup for the search_lore tool. Returns the vault block,
 * or null when nothing matches. The backend refuses while Nadir is disabled (Zero-AI Mode).
 */
export async function searchLoreVault(query: string): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>("search_lore_vault", { query });
  }
  throw new Error("Lore vault search requires the desktop Tauri runtime.");
}

/**
 * Plan 25 M25.3 — one tool-result feedback round-trip. Nadir receives the executed tool output
 * in a labeled [TOOL_RESULT] block and returns the final grounded answer (never another tool call).
 * sinceCancelEpoch carries the first pass's cancelEpoch so a Plan 29 Cancel between passes aborts.
 */
export async function queryAiCoreWithToolResult(
  prompt: string,
  systemContext: string,
  toolName: string,
  toolResult: string,
  sinceCancelEpoch?: number | null,
  history?: RelicHistoryMessage[]
): Promise<RelicQueryReply> {
  if (isTauriRuntime()) {
    return invoke<RelicQueryReply>("query_ai_core_with_tool_result", {
      prompt,
      systemContext,
      toolName,
      toolResult,
      sinceCancelEpoch: sinceCancelEpoch ?? null,
      history: history && history.length > 0 ? history : null,
    });
  }
  throw new Error("Local LLM sidecar requires the desktop Tauri runtime.");
}

export async function rateRelicTurn(
  turnId: string,
  rating: "good" | "off_voice" | "hallucination" | "bad",
  note?: string,
  idealReply?: string
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("rate_relic_turn", {
      turnId,
      rating,
      note: note?.trim() ? note.trim() : null,
      idealReply: idealReply?.trim() ? idealReply.trim() : null,
    });
  }
}

export async function getRelicTranscriptsPath(): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("get_relic_transcripts_path");
  }
  return "%APPDATA%\\YTEC\\AI-Relic\\relic_core\\transcripts";
}

// --- Phase 8: Social Comms & Native Rust E2EE IPC ---

const PREVIEW_COMMS_KEY = "relic.preview.comms.v1";
const PREVIEW_VOICE_KEY = "relic.preview.voiceWingUrl";

function loadPreviewComms(): CommsMessageDto[] {
  try {
    const raw = window.localStorage.getItem(PREVIEW_COMMS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as CommsMessageDto[];
  } catch {
    return [];
  }
}

function savePreviewComms(all: CommsMessageDto[]): void {
  try {
    window.localStorage.setItem(PREVIEW_COMMS_KEY, JSON.stringify(all.slice(-200)));
  } catch {
    // ignore storage errors
  }
}

export async function getE2eeIdentity(): Promise<E2eeIdentityInfo> {
  if (isTauriRuntime()) {
    return invoke<E2eeIdentityInfo>("get_e2ee_identity");
  }
  return {
    publicKeyB64: "PREVIEW-BROWSER-X25519-KEY-NOT-DESKTOP-KEYRING",
    fingerprint: "A4F2-9C18-7E01-44B9",
    storedInKeyring: false,
  };
}

export async function rotateE2eeIdentity(): Promise<E2eeIdentityInfo> {
  if (isTauriRuntime()) {
    return invoke<E2eeIdentityInfo>("rotate_e2ee_identity");
  }
  return getE2eeIdentity();
}

export async function rotateSquadronChannelKey(): Promise<
  import("./types").SquadronChannelKeyInfo
> {
  if (isTauriRuntime()) {
    return invoke<import("./types").SquadronChannelKeyInfo>(
      "rotate_squadron_channel_key"
    );
  }
  return {
    epoch: 1,
    fingerprint: "A4F2-9C18-7E01-44B9",
    wrappedMembers: 1,
  };
}

export async function listCommsMessages(
  roomId: string,
  peerPubkeyB64?: string | null
): Promise<CommsRoomBundle> {
  if (isTauriRuntime()) {
    return invoke<CommsRoomBundle>("list_comms_messages", {
      roomId,
      peerPubkeyB64: peerPubkeyB64 ?? null,
    });
  }
  const all = loadPreviewComms().filter((m) => m.roomId === roomId);
  const voiceWingUrl = window.localStorage.getItem(PREVIEW_VOICE_KEY) || null;
  return {
    messages: all,
    safetyNumber: roomId.startsWith("dm:") ? "A4F2-9C18-7E01-44B9-D21A" : null,
    voiceWingUrl,
  };
}

export async function sendChannelMessage(
  roomId: string,
  roomKind: "channel" | "depot",
  text: string,
  attachment?: CommsAttachment | null
): Promise<CommsMessageDto> {
  if (isTauriRuntime()) {
    return invoke<CommsMessageDto>("send_channel_message", {
      roomId,
      roomKind,
      text,
      attachment: attachment ?? null,
    });
  }
  const msg: CommsMessageDto = {
    id: `preview-${Date.now()}`,
    roomId,
    roomKind,
    senderId: "local:default",
    senderCmdr: "YTEC Pilot",
    senderHandle: "ytec_pilot",
    recipientId: null,
    text,
    encrypted: false,
    decryptionFailed: false,
    attachment: attachment ?? null,
    createdAt: new Date().toISOString(),
  };
  savePreviewComms([...loadPreviewComms(), msg]);
  return msg;
}

export async function sendEncryptedDm(
  recipientUserId: string,
  recipientPubkeyB64: string,
  text: string,
  attachment?: CommsAttachment | null
): Promise<CommsMessageDto> {
  if (isTauriRuntime()) {
    return invoke<CommsMessageDto>("send_encrypted_dm", {
      recipientUserId,
      recipientPubkeyB64,
      text,
      attachment: attachment ?? null,
    });
  }
  const ids = ["local:default", recipientUserId].sort();
  const roomId = `dm:${ids[0]}__${ids[1]}`;
  const msg: CommsMessageDto = {
    id: `preview-dm-${Date.now()}`,
    roomId,
    roomKind: "dm",
    senderId: "local:default",
    senderCmdr: "YTEC Pilot",
    senderHandle: "ytec_pilot",
    recipientId: recipientUserId,
    text,
    encrypted: true,
    decryptionFailed: false,
    attachment: attachment ?? null,
    createdAt: new Date().toISOString(),
  };
  savePreviewComms([...loadPreviewComms(), msg]);
  return msg;
}

export async function deleteCommsMessage(id: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("delete_comms_message", { id });
    return;
  }
  savePreviewComms(loadPreviewComms().filter((m) => m.id !== id));
}

export async function setVoiceWingUrl(
  url: string | null
): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>("set_voice_wing_url", { url });
  }
  const clean = url?.trim() || null;
  if (clean) window.localStorage.setItem(PREVIEW_VOICE_KEY, clean);
  else window.localStorage.removeItem(PREVIEW_VOICE_KEY);
  return clean;
}

// --- Phase 10A: Live Ship & Multi-Commander System Map Tracking ---

export async function getLiveTelemetry(): Promise<LiveTelemetrySnapshot> {
  if (isTauriRuntime()) {
    return invoke<LiveTelemetrySnapshot>("get_live_telemetry");
  }
  const nowS = Date.now() / 1000;
  return {
    selfAnchor: {
      userId: "local:default",
      cmdrName: "YTEC Pilot",
      handle: "ytec_pilot",
      shipType: "Mandalay",
      isSelf: true,
      inHip88323: true,
      mode: "supercruise_transit",
      confidence: "estimated",
      originBodyId: 1,
      originStationName: null,
      destBodyId: 23,
      destName: "HIP 88323 B 3",
      departedAtUtc: nowS - 42,
      scoActive: false,
      fuelBurnRateTps: 0.0008,
      latLonAlt: null,
      paceFactor: 1.0,
      privacyMode: "live_telemetry",
      updatedAt: new Date().toISOString(),
    },
    remoteAnchors: [],
    privacyMode: "live_telemetry",
    paceFactor: 1.0,
  };
}

export async function setTelemetryPrivacy(
  mode: TelemetryPrivacyMode
): Promise<LiveTelemetrySnapshot> {
  if (isTauriRuntime()) {
    return invoke<LiveTelemetrySnapshot>("set_telemetry_privacy", { mode });
  }
  const snap = await getLiveTelemetry();
  return { ...snap, privacyMode: mode };
}

export async function updateScPaceFactor(paceFactor: number): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>("update_sc_pace_factor", { paceFactor });
  }
  return paceFactor;
}

export async function syncLivePresence(): Promise<LiveTelemetrySnapshot> {
  if (isTauriRuntime()) {
    return invoke<LiveTelemetrySnapshot>("sync_live_presence");
  }
  return getLiveTelemetry();
}

export async function subscribeTelemetryPushEvents(
  onTelemetry: (snap: LiveTelemetrySnapshot) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<LiveTelemetrySnapshot>(
    "telemetry://updated",
    (ev) => {
      if (ev.payload) onTelemetry(ev.payload);
    }
  );
  return () => unlisten();
}

export async function subscribeAiCoreStatusEvents(
  onStatus: (status: AiCoreStatus) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<AiCoreStatus>("ai-core://status", (ev) => {
    if (ev.payload) onStatus(ev.payload);
  });
  return () => unlisten();
}

export async function subscribeJournalPushEvents(
  onUpdate: () => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisteners: UnlistenFn[] = await Promise.all([
    listen("journal://updated", () => onUpdate()),
    listen("depot://updated", () => onUpdate()),
    listen("carrier://updated", () => onUpdate()),
    listen("sync://status", () => onUpdate()),
  ]);
  return () => {
    for (const unlisten of unlisteners) unlisten();
  };
}

/** Docked station + buyable commodities there (live Market.json matched by MarketID, or local cache). */
export async function getDockedStationMarket(): Promise<DockedStationMarket> {
  if (isTauriRuntime()) {
    return invoke<DockedStationMarket>("get_docked_station_market");
  }
  return UNDOCKED_MARKET;
}

export interface EdScreenshotEntry {
  path: string;
  fileName: string;
  modifiedEpochS: number;
  sizeBytes: number;
}

export async function listRecentEdScreenshots(
  limit = 12
): Promise<EdScreenshotEntry[]> {
  if (isTauriRuntime()) {
    return invoke<EdScreenshotEntry[]>("list_recent_ed_screenshots", { limit });
  }
  return [];
}

export async function readEdScreenshotDataUrl(path: string): Promise<string> {
  return invoke<string>("read_ed_screenshot_data_url", { path });
}

export interface PlanetCaptureRecord {
  filePath: string;
  fileName: string;
  systemAddress?: number | null;
  bodyId: number | null;
  bodyName: string | null;
  latitudeDeg: number | null;
  longitudeDeg: number | null;
  altitudeM: number | null;
  headingDeg: number | null;
  planetRadiusM: number | null;
  capturedAt: string;
}

export async function getEdGraphicsFov(): Promise<number | null> {
  if (isTauriRuntime()) {
    return invoke<number | null>("get_ed_graphics_fov");
  }
  return null;
}

export async function listPlanetCaptures(
  bodyId?: number | null,
  limit = 32
): Promise<PlanetCaptureRecord[]> {
  if (isTauriRuntime()) {
    return invoke<PlanetCaptureRecord[]>("list_planet_captures", {
      bodyId: bodyId ?? null,
      limit,
    });
  }
  return [];
}

export interface GalleryPhotoPin {
  messageId: string;
  fileName: string;
  caption: string;
  authorCmdr: string;
  authorHandle: string | null;
  systemAddress: number | null;
  systemName: string | null;
  bodyId: number | null;
  bodyName: string | null;
  latitudeDeg: number;
  longitudeDeg: number;
  altitudeM: number | null;
  headingDeg: number | null;
  shipType: string | null;
  capturedAt: string | null;
  createdAt: string;
  dataUrl: string;
  width: number | null;
  height: number | null;
}

export async function listGalleryPhotoPins(
  systemAddress: number,
  bodyId: number
): Promise<GalleryPhotoPin[]> {
  if (isTauriRuntime()) {
    return invoke<GalleryPhotoPin[]>("list_gallery_photo_pins", {
      systemAddress,
      bodyId,
    });
  }
  return [];
}

export async function deletePlanetCapture(filePath: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("delete_planet_capture", { filePath });
  }
}

export async function deleteEdScreenshotFile(path: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("delete_ed_screenshot_file", { path });
  }
}

export async function captureUiReviewSnapshot(
  viewName: string,
  telemetryJson?: string
): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string>("capture_ui_review_snapshot", {
      viewName,
      telemetryJson: telemetryJson ?? null,
    });
  }
  return null;
}

export interface UiReviewSnapshotInfo {
  fileName: string;
  stem: string;
  viewName: string;
  modifiedMs: number;
  hasAnnotated: boolean;
  hasNotes: boolean;
  notePreview: string;
  annotationCount: number;
}

export interface UiReviewSnapshotDetail {
  fileName: string;
  stem: string;
  imageDataUrl: string;
  sidecarJson: string | null;
  hasAnnotated: boolean;
}

export async function listUiReviewSnapshots(): Promise<UiReviewSnapshotInfo[]> {
  if (isTauriRuntime()) {
    return invoke<UiReviewSnapshotInfo[]>("list_ui_review_snapshots");
  }
  return [];
}

export async function readUiReviewSnapshot(
  stem: string
): Promise<UiReviewSnapshotDetail | null> {
  if (isTauriRuntime()) {
    return invoke<UiReviewSnapshotDetail>("read_ui_review_snapshot", { stem });
  }
  return null;
}

export async function saveUiReviewAnnotation(
  stem: string,
  annotatedPngBase64: string,
  annotationsJson: string,
  userNotes: string
): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string>("save_ui_review_annotation", {
      stem,
      annotatedPngBase64,
      annotationsJson,
      userNotes,
    });
  }
  return null;
}

export async function deleteUiReviewSnapshot(stem: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("delete_ui_review_snapshot", { stem });
  }
}

export interface MiningYieldSummary {
  symbol: string;
  displayName: string;
  qty: number;
  lastTimestamp: string;
}

export interface ProspectorMaterial {
  name: string;
  proportion: number;
}

export interface ProspectedAsteroidEntry {
  id: number;
  timestamp: string;
  bodyName: string | null;
  motherlode: string | null;
  content: string | null;
  materials: ProspectorMaterial[];
}

export interface PilotMaterialEntry {
  category: string;
  symbol: string;
  displayName: string;
  count: number;
  updatedAt: string;
}

export interface MiningSnapshot {
  sessionStartedAt: string | null;
  activeSrv: string | null;
  activeBody: string | null;
  sessionRefined: MiningYieldSummary[];
  sessionRaw: MiningYieldSummary[];
  totalRefinedTons: number;
  totalRawCollected: number;
  coresCracked: number;
  tonsPerHour: number;
  recentProspects: ProspectedAsteroidEntry[];
  materials: PilotMaterialEntry[];
}

export interface HaulerCommodityTotal {
  symbol: string;
  displayName: string;
  tons: number;
}

export interface CommanderHaulerStat {
  cmdrName: string;
  totalTons: number;
  deliveries: number;
  builtCount: number;
  lastDeliveryAt: string | null;
}

export interface HaulerStatsSummary {
  totalColonyTons: number;
  totalDeliveries: number;
  totalBuiltSlots: number;
  commanders: CommanderHaulerStat[];
  topCommodities: HaulerCommodityTotal[];
}

export async function getMiningSnapshot(): Promise<MiningSnapshot> {
  if (isTauriRuntime()) {
    return invoke<MiningSnapshot>("get_mining_snapshot");
  }
  return {
    sessionStartedAt: null,
    activeSrv: null,
    activeBody: null,
    sessionRefined: [],
    sessionRaw: [],
    totalRefinedTons: 0,
    totalRawCollected: 0,
    coresCracked: 0,
    tonsPerHour: 0,
    recentProspects: [],
    materials: [],
  };
}

export async function resetMiningSession(): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string>("reset_mining_session");
  }
  return null;
}

export async function getHaulerStats(): Promise<HaulerStatsSummary> {
  if (isTauriRuntime()) {
    return invoke<HaulerStatsSummary>("get_hauler_stats");
  }
  return {
    totalColonyTons: 0,
    totalDeliveries: 0,
    totalBuiltSlots: 0,
    commanders: [],
    topCommodities: [],
  };
}

export interface GalnetArticle {
  uid: string;
  title: string;
  galnetDate: string;
  body: string;
  fetchedAt: string;
}

export interface GalnetSyncResult {
  fetched: number;
  newlyAdded: number;
  totalCached: number;
  skippedLocalOnly: boolean;
}

export interface FinanceEventRow {
  id: number;
  timestamp: string;
  eventKind: string;
  creditsDelta: number;
  balanceAfter: number | null;
  detail: string | null;
}

export interface SquadronBankState {
  bankCredits: number;
  weeklyUpkeep: number;
  activePerks: string;
  shipStash: string;
  notes: string;
  updatedAt: string | null;
}

export interface FinanceSnapshot {
  pilotCredits: number | null;
  netTradeProfit: number;
  tradeCount: number;
  missionIncome: number;
  voucherIncome: number;
  carrierBalance: number | null;
  carrierReserve: number | null;
  recentEvents: FinanceEventRow[];
  squadronBank: SquadronBankState;
}

export interface MultiDisciplineStats {
  colonyTons: number;
  colonyDeliveries: number;
  colonyBuiltSlots: number;
  miningRefinedTons: number;
  miningRawCollected: number;
  miningCoresCracked: number;
  tradeNetCredits: number;
  tradeTransactions: number;
  explorationScans: number;
  explorationMappings: number;
  explorationExobiology: number;
}

export async function listGalnetArticles(limit = 100): Promise<GalnetArticle[]> {
  if (isTauriRuntime()) {
    return invoke<GalnetArticle[]>("list_galnet_articles", { limit });
  }
  return [];
}

export async function syncLiveGalnet(): Promise<GalnetSyncResult> {
  if (isTauriRuntime()) {
    return invoke<GalnetSyncResult>("sync_live_galnet");
  }
  return { fetched: 0, newlyAdded: 0, totalCached: 0, skippedLocalOnly: false };
}

export async function getFinanceSnapshot(): Promise<FinanceSnapshot> {
  if (isTauriRuntime()) {
    return invoke<FinanceSnapshot>("get_finance_snapshot");
  }
  return {
    pilotCredits: null,
    netTradeProfit: 0,
    tradeCount: 0,
    missionIncome: 0,
    voucherIncome: 0,
    carrierBalance: null,
    carrierReserve: null,
    recentEvents: [],
    squadronBank: {
      bankCredits: 0,
      weeklyUpkeep: 10_000_000,
      activePerks: "",
      shipStash: "",
      notes: "",
      updatedAt: null,
    },
  };
}

export async function saveSquadronBankState(
  bank: SquadronBankState
): Promise<SquadronBankState> {
  if (isTauriRuntime()) {
    return invoke<SquadronBankState>("save_squadron_bank_state", { bank });
  }
  return bank;
}

export async function getMultiDisciplineStats(): Promise<MultiDisciplineStats> {
  if (isTauriRuntime()) {
    return invoke<MultiDisciplineStats>("get_multi_discipline_stats");
  }
  return {
    colonyTons: 0,
    colonyDeliveries: 0,
    colonyBuiltSlots: 0,
    miningRefinedTons: 0,
    miningRawCollected: 0,
    miningCoresCracked: 0,
    tradeNetCredits: 0,
    tradeTransactions: 0,
    explorationScans: 0,
    explorationMappings: 0,
    explorationExobiology: 0,
  };
}

export async function sendWindowsToast(
  title: string,
  body: string
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("send_windows_toast", { title, body }).catch(() => {});
  }
}

export interface SoundPackInfo {
  id: string;
  name: string;
  author: string | null;
  description: string | null;
  cues: string[];
}

export async function listSoundPacks(): Promise<SoundPackInfo[]> {
  if (isTauriRuntime()) {
    return invoke<SoundPackInfo[]>("list_sound_packs");
  }
  return [];
}

/** Plan 35 M35.3b — Layer 2 voice gate from Plan 29 teardown hooks. */
export interface Layer2VoiceGateState {
  enabled: boolean;
  memoryPressure: boolean;
  teardownRequested: boolean;
  allowed: boolean;
}

export async function getLayer2VoiceGate(): Promise<Layer2VoiceGateState | null> {
  if (isTauriRuntime()) {
    return invoke<Layer2VoiceGateState>("get_layer2_voice_gate");
  }
  return null;
}

export async function readSoundPackCue(
  packId: string,
  cueName: string
): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string | null>("read_sound_pack_cue", { packId, cueName });
  }
  return null;
}

export async function openSoundPacksFolder(): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string>("open_sound_packs_folder");
  }
  return null;
}

export async function subscribeScreenshotCaptured(
  onCapture: (rec: PlanetCaptureRecord) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<PlanetCaptureRecord>(
    "screenshot://captured",
    (ev) => {
      if (ev.payload) onCapture(ev.payload);
    }
  );
  return () => unlisten();
}

export async function listTouristBeacons(
  limit = 2000
): Promise<import("./types").TouristBeacon[]> {
  if (isTauriRuntime()) {
    return invoke<import("./types").TouristBeacon[]>("list_tourist_beacons", {
      limit,
    });
  }
  return [];
}

export async function listCodexEntries(
  limit = 2000
): Promise<import("./types").CodexEntry[]> {
  if (isTauriRuntime()) {
    return invoke<import("./types").CodexEntry[]>("list_codex_entries", {
      limit,
    });
  }
  return [];
}

export async function searchLoreCrossRef(
  query: string,
  perSourceLimit = 80
): Promise<import("./types").CrossRefSearchResult> {
  if (isTauriRuntime()) {
    return invoke<import("./types").CrossRefSearchResult>(
      "search_lore_crossref",
      {
        query,
        perSourceLimit,
      }
    );
  }
  return {
    query,
    codexCount: 0,
    galnetCount: 0,
    beaconCount: 0,
    fieldLogCount: 0,
    cgCount: 0,
    registryCount: 0,
    resolvedAlias: null,
    hits: [],
  };
}

export async function listFieldLogs(): Promise<
  import("./types").FieldLogEntry[]
> {
  if (isTauriRuntime()) {
    return invoke<import("./types").FieldLogEntry[]>("list_field_logs");
  }
  return [];
}

export async function listYtecTerritory(): Promise<
  import("./types").YtecTerritorySystem[]
> {
  if (isTauriRuntime()) {
    return invoke<import("./types").YtecTerritorySystem[]>(
      "list_ytec_territory"
    );
  }
  return [];
}

export async function syncYtecTerritory(): Promise<
  import("./types").YtecTerritorySystem[]
> {
  if (isTauriRuntime()) {
    return invoke<import("./types").YtecTerritorySystem[]>(
      "sync_ytec_territory"
    );
  }
  return [];
}

export async function getSquadronOverview(): Promise<
  import("./types").SquadronOverview
> {
  if (isTauriRuntime()) {
    return invoke<import("./types").SquadronOverview>("get_squadron_overview");
  }
  const now = new Date().toISOString();
  return {
    squadron: {
      id: "ytec",
      tag: "YTEC",
      name: "YKE Technologies",
      homeSystemAddress: 560182888811,
      homeSystemName: "HIP 88323",
      allegiance: "Independent",
      description:
        "Independent, Alliance-leaning Cooperative Corporate squadron stewarding HIP 88323 and allied Trailblazers colonies.",
      updatedAt: now,
    },
    factions: [
      {
        id: "ytec-primary",
        squadronId: "ytec",
        factionName: "YKE Technologies",
        role: "primary",
        accentHex: "#3B9EFF",
        notes: "Primary squadron-affiliated minor faction anchored in HIP 88323.",
        isActive: true,
        sortOrder: 0,
        updatedAt: now,
      },
      {
        id: "ytec-xpa",
        squadronId: "ytec",
        factionName: "Xenological Protection Agency",
        role: "secondary",
        accentHex: "#4FB39A",
        notes:
          "Secondary overseen corporate faction; colonized neighboring HIP 88536 for xenological operations and regional roleplay.",
        isActive: true,
        sortOrder: 1,
        updatedAt: now,
      },
    ],
    canEdit: true,
    memberRole: "local-architect",
  };
}

export async function updateSquadronProfile(
  squadron: import("./types").SquadronProfile
): Promise<import("./types").SquadronProfile> {
  if (isTauriRuntime()) {
    return invoke<import("./types").SquadronProfile>("update_squadron_profile", {
      squadron,
    });
  }
  return squadron;
}

export async function upsertSquadronFaction(
  faction: import("./types").SquadronFaction
): Promise<import("./types").SquadronFaction[]> {
  if (isTauriRuntime()) {
    return invoke<import("./types").SquadronFaction[]>("upsert_squadron_faction", {
      faction,
    });
  }
  return [faction];
}

export async function deleteSquadronFaction(
  id: string
): Promise<import("./types").SquadronFaction[]> {
  if (isTauriRuntime()) {
    return invoke<import("./types").SquadronFaction[]>("delete_squadron_faction", {
      id,
    });
  }
  return [];
}

export async function probeDynamicSystem(
  systemName: string,
  systemAddress?: number | null
): Promise<import("./types").DynamicSystemProbeResult> {
  if (isTauriRuntime()) {
    return invoke<import("./types").DynamicSystemProbeResult>(
      "probe_dynamic_system",
      {
        systemName,
        systemAddress: systemAddress ?? null,
      }
    );
  }
  throw new Error("Dynamic system probe requires the desktop Tauri runtime.");
}

export interface RealtimeAuthTicket {
  supabaseUrl: string;
  anonKey: string;
  accessToken: string;
  userId: string;
}

export async function getRealtimeAuthTicket(): Promise<RealtimeAuthTicket | null> {
  if (isTauriRuntime()) {
    return invoke<RealtimeAuthTicket | null>("get_realtime_auth_ticket");
  }
  return null;
}

export async function listTimelineEvents(): Promise<
  import("./types").TimelineEvent[]
> {
  if (isTauriRuntime()) {
    return invoke<import("./types").TimelineEvent[]>("list_timeline_events");
  }
  return [];
}

export async function getLoreSourceRecord(
  sourceRef: string
): Promise<import("./types").CrossRefHit | null> {
  if (isTauriRuntime()) {
    return invoke<import("./types").CrossRefHit | null>(
      "get_lore_source_record",
      { sourceRef }
    );
  }
  return null;
}

// Dev-Only Localhost MCP Server & 3-Way Relic Forum
export async function getDevMcpStatus(): Promise<import("./types").DevMcpStatus> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<import("./types").DevMcpStatus>("get_dev_mcp_status");
  }
  return {
    available: false,
    enabled: false,
    running: false,
    endpoint: null,
    port: 47321,
    bearerToken: "",
    lastError: null,
    forumMessageCount: 0,
  };
}

export async function setDevMcpEnabled(
  enabled: boolean,
  port?: number
): Promise<import("./types").DevMcpStatus> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<import("./types").DevMcpStatus>("set_dev_mcp_enabled", {
      enabled,
      port: port ?? null,
    });
  }
  throw new Error("Dev MCP Server is only available in dev builds.");
}

export async function listDevForumMessages(): Promise<import("./types").DevForumMessage[]> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<import("./types").DevForumMessage[]>("list_dev_forum_messages");
  }
  return [];
}

export async function postDevForumMessage(
  role: "user" | "relic" | "peer",
  sender: string,
  text: string,
  thinking?: string | null
): Promise<import("./types").DevForumMessage> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<import("./types").DevForumMessage>("post_dev_forum_message", {
      role,
      sender,
      text,
      thinking: thinking ?? null,
    });
  }
  throw new Error("Dev Forum is only available in dev builds.");
}

export async function clearDevForumMessages(): Promise<void> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    await invoke("clear_dev_forum_messages");
  }
}

export async function subscribeDevForumMessages(
  onMessage: (msg: import("./types").DevForumMessage) => void
): Promise<() => void> {
  if (!import.meta.env.DEV || !isTauriRuntime()) return () => {};
  const unlisten = await listen<import("./types").DevForumMessage>(
    "dev-forum-message",
    (ev) => {
      if (ev.payload) onMessage(ev.payload);
    }
  );
  return () => unlisten();
}

// Dev-Only Page-Scoped Quick Notes (ui-captures/DEV_NOTES.md)
export async function appendDevNote(
  page: string,
  context: string,
  text: string
): Promise<string> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<string>("append_dev_note", { page, context, text });
  }
  return "";
}

export async function readDevNotes(): Promise<string> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<string>("read_dev_notes");
  }
  return "";
}

export async function clearDevNotes(): Promise<void> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    await invoke("clear_dev_notes");
  }
}

// --- Plan 19: Multi-System Management & Dynamic Adoption ---

export async function listManagedSystems(): Promise<import("./types").ManagedSystem[]> {
  if (isTauriRuntime()) {
    return invoke<import("./types").ManagedSystem[]>("list_managed_systems");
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
  import("./types").BulkControlledImportSummary
> {
  if (isTauriRuntime()) {
    return invoke<import("./types").BulkControlledImportSummary>(
      "import_all_controlled_systems"
    );
  }
  throw new Error("Importing controlled systems requires the desktop Tauri runtime.");
}

export async function hydrateRegionSystems(
  regionId: string,
  maxCount = 10
): Promise<import("./types").RegionHydrationSummary> {
  if (isTauriRuntime()) {
    return invoke<import("./types").RegionHydrationSummary>(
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
): Promise<import("./types").ColonyRegion[]> {
  if (isTauriRuntime()) {
    return invoke<import("./types").ColonyRegion[]>("update_colony_region", {
      id,
      name,
      colorHex,
      description,
    });
  }
  return [];
}

export async function getCurrentDisplay(): Promise<import("./types").DisplayInfo | null> {
  if (isTauriRuntime()) {
    return invoke<import("./types").DisplayInfo | null>("get_current_display");
  }
  return null;
}

export async function listDisplays(): Promise<import("./types").DisplayInfo[]> {
  if (isTauriRuntime()) {
    return invoke<import("./types").DisplayInfo[]>("list_displays");
  }
  return [];
}

export async function setUiZoom(scale: number): Promise<number> {
  const clamped = Math.round(Math.min(2.0, Math.max(0.75, scale)) * 100) / 100;
  if (isTauriRuntime()) {
    return invoke<number>("set_ui_zoom", { scale: clamped });
  }
  return clamped;
}

export async function adaptWindowToDisplay(zoom: number): Promise<void> {
  if (isTauriRuntime()) {
    await invoke<void>("adapt_window_to_display", { zoom });
  }
}

export async function subscribeDisplayChanged(
  onChanged: (display: import("./types").DisplayInfo) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<import("./types").DisplayInfo>(
    "display://changed",
    (ev) => {
      if (ev.payload) onChanged(ev.payload);
    }
  );
  return unlisten;
}

export interface SystemImportProgressEvent {
  systemAddress: number;
  phase: "fetching_spansh" | "merging_ardent" | "persisting" | "complete" | "error" | string;
  message: string;
}

/** Plan 39 M39.4b — live progress ticks emitted by the unified Rust import pipeline. */
export async function subscribeSystemImportProgress(
  onProgress: (ev: SystemImportProgressEvent) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<SystemImportProgressEvent>(
    "system://import-progress",
    (ev) => {
      if (ev.payload) onProgress(ev.payload);
    }
  );
  return unlisten;
}

// ---------------------------------------------------------------------------
// Plan 53 — Release-Ready Local Control Bridge IPC
// ---------------------------------------------------------------------------

export interface ControlBridgeRequestPayload {
  requestId: string;
  kind: "get_ui_state" | "navigate_view" | "prepare_capture" | string;
  args: Record<string, unknown>;
}

export async function getControlBridgeStatus(): Promise<
  import("./types").ControlBridgeStatus
> {
  if (isTauriRuntime()) {
    return invoke<import("./types").ControlBridgeStatus>(
      "get_control_bridge_status"
    );
  }
  return {
    available: false,
    enabled: false,
    running: false,
    endpoint: null,
    port: 47321,
    bearerToken: "",
    lastError: null,
    accountUserId: "local:default",
    discoveryFilePath: "",
    startedAt: null,
  };
}

export async function setControlBridgeEnabled(
  enabled: boolean,
  port?: number
): Promise<import("./types").ControlBridgeStatus> {
  if (isTauriRuntime()) {
    return invoke<import("./types").ControlBridgeStatus>(
      "set_control_bridge_enabled",
      { enabled, port: port ?? null }
    );
  }
  throw new Error("Local Control Bridge requires the desktop Tauri runtime.");
}

export async function regenerateControlBridgeToken(): Promise<
  import("./types").ControlBridgeStatus
> {
  if (isTauriRuntime()) {
    return invoke<import("./types").ControlBridgeStatus>(
      "regenerate_control_bridge_token"
    );
  }
  throw new Error("Local Control Bridge requires the desktop Tauri runtime.");
}

export async function replyControlBridgeRequest(
  requestId: string,
  ok: boolean,
  payload?: unknown,
  error?: string
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("control_bridge_reply", {
    requestId,
    ok,
    payload: payload ?? null,
    error: error ?? null,
  });
}

export async function subscribeControlBridgeStatus(
  onStatus: (status: import("./types").ControlBridgeStatus) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return listen<import("./types").ControlBridgeStatus>(
    "control-bridge://status",
    (ev) => {
      if (ev.payload) onStatus(ev.payload);
    }
  );
}

export async function subscribeControlBridgeRequest(
  onRequest: (req: ControlBridgeRequestPayload) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return listen<ControlBridgeRequestPayload>(
    "control-bridge://request",
    (ev) => {
      if (ev.payload) onRequest(ev.payload);
    }
  );
}

export async function subscribeControlBridgeFinishCapture(
  onFinish: (payload?: { redraw?: boolean }) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ redraw?: boolean }>("control-bridge://finish-capture", (event) => {
    onFinish(event.payload);
  });
}

// ---------------------------------------------------------------------------
// Plan 33 — Nadir domain intelligence (episodic memory, compute tier, staged model gate)
// ---------------------------------------------------------------------------

export interface NadirMemoryEpisode {
  id: number;
  ts: string;
  kind: string;
  systemAddress: number | null;
  summary: string;
  sourceTurnId: string | null;
  salience: number;
}

export interface NadirComputeTierStatus {
  requestedTier: "reflex" | "strategic" | string;
  effectiveTier: "reflex" | "strategic" | string;
  eliteRunning: boolean;
  reason: string;
  checkYourWorkEnabled: boolean;
}

export interface NadirStagedModelStatus {
  stagedPresent: boolean;
  file: string | null;
  declaredSha256: string | null;
  actualSha256: string | null;
  checksumMatches: boolean;
  approved: boolean;
  scorecard: string | null;
  baselineScorecard: string | null;
  rollbackAvailable: boolean;
  activeModelSha256: string | null;
}

export async function listNadirMemory(): Promise<NadirMemoryEpisode[]> {
  if (!isTauriRuntime()) return [];
  return invoke<NadirMemoryEpisode[]>("list_nadir_memory");
}

export async function updateNadirMemoryEpisode(id: number, summary: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("update_nadir_memory_episode", { id, summary });
}

export async function deleteNadirMemoryEpisode(id: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_nadir_memory_episode", { id });
}

export async function clearNadirMemory(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("clear_nadir_memory");
}

export async function getNadirComputeTier(): Promise<NadirComputeTierStatus | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NadirComputeTierStatus>("get_nadir_compute_tier");
}

export async function setNadirComputeTier(tier: "reflex" | "strategic"): Promise<NadirComputeTierStatus | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NadirComputeTierStatus>("set_nadir_compute_tier", { tier });
}

export async function getNadirStagedModel(): Promise<NadirStagedModelStatus | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NadirStagedModelStatus>("get_nadir_staged_model");
}

export async function approveNadirStagedModel(): Promise<NadirStagedModelStatus | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NadirStagedModelStatus>("approve_nadir_staged_model");
}

export async function activateNadirStagedModel(): Promise<NadirStagedModelStatus | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NadirStagedModelStatus>("activate_nadir_staged_model");
}

export async function rollbackNadirModel(): Promise<NadirStagedModelStatus | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NadirStagedModelStatus>("rollback_nadir_model");
}

// ---------------------------------------------------------------------------
// Plan 34 — Nadir Moonshot (sleep briefs, associative graph memory, adapter gate, cockpit speed)
// ---------------------------------------------------------------------------

export interface NadirMoonshotPrefs {
  sleepEnabled: boolean;
  speculativeEnabled: boolean;
  specType: string;
  prefixCacheEnabled: boolean;
  loraRoutingEnabled: boolean;
  graphMemoryEnabled: boolean;
}

export interface NadirSleepBrief {
  id: number;
  ts: string;
  stateHash: string;
  topic: string;
  content: string;
  verified: boolean;
  expiresAt: string;
  source: string;
}

export interface NadirMoonshotStatus {
  prefs: NadirMoonshotPrefs;
  daemon: {
    lastTickAt: string | null;
    lastResult: string;
    passesCompleted: number;
    briefsWritten: number;
    briefsRejected: number;
    preemptions: number;
  };
  briefs: NadirSleepBrief[];
  currentStateHash: string | null;
  graph: { nodes: number; edges: number; episodeLinks: number; consolidatedAt: string | null };
  adapters: Array<{
    specialty: string;
    file: string;
    rank: number;
    approved: boolean;
    filePresent: boolean;
    checksumMatches: boolean;
    baseMatches: boolean;
    usable: boolean;
    scorecard: string | null;
    reason: string;
  }>;
  loadedAdapterSpecialties: string[];
  routerLog: Array<{ ts: string; specialty: string; intent: string; scalesJson: string; applied: boolean }>;
  sleepInFlight: boolean;
}

export interface NadirRouterDecision {
  specialty: string;
  intent: string;
  scales: Array<[string, number]>;
}

const MOONSHOT_OFFLINE_STATUS: NadirMoonshotStatus = {
  prefs: {
    sleepEnabled: false,
    speculativeEnabled: false,
    specType: "ngram-simple",
    prefixCacheEnabled: false,
    loraRoutingEnabled: false,
    graphMemoryEnabled: true,
  },
  daemon: { lastTickAt: null, lastResult: "", passesCompleted: 0, briefsWritten: 0, briefsRejected: 0, preemptions: 0 },
  briefs: [],
  currentStateHash: null,
  graph: { nodes: 0, edges: 0, episodeLinks: 0, consolidatedAt: null },
  adapters: [],
  loadedAdapterSpecialties: [],
  routerLog: [],
  sleepInFlight: false,
};

export async function getNadirMoonshotStatus(): Promise<NadirMoonshotStatus | null> {
  if (!isTauriRuntime()) return MOONSHOT_OFFLINE_STATUS;
  return invoke<NadirMoonshotStatus>("get_nadir_moonshot_status");
}

export async function setNadirMoonshotPrefs(prefs: NadirMoonshotPrefs): Promise<NadirMoonshotStatus | null> {
  if (!isTauriRuntime()) return { ...MOONSHOT_OFFLINE_STATUS, prefs };
  return invoke<NadirMoonshotStatus>("set_nadir_moonshot_prefs", { prefs });
}

export async function clearNadirSleepBriefs(): Promise<NadirMoonshotStatus | null> {
  if (!isTauriRuntime()) return MOONSHOT_OFFLINE_STATUS;
  return invoke<NadirMoonshotStatus>("clear_nadir_sleep_briefs");
}

export async function rebuildNadirMemoryGraph(): Promise<NadirMoonshotStatus | null> {
  if (!isTauriRuntime()) return MOONSHOT_OFFLINE_STATUS;
  return invoke<NadirMoonshotStatus>("rebuild_nadir_memory_graph");
}

export async function previewNadirRouter(prompt: string): Promise<NadirRouterDecision | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NadirRouterDecision>("preview_nadir_router", { prompt });
}

export async function approveNadirAdapter(specialty: string): Promise<NadirMoonshotStatus | null> {
  if (!isTauriRuntime()) return MOONSHOT_OFFLINE_STATUS;
  return invoke<NadirMoonshotStatus>("approve_nadir_adapter", { specialty });
}

export async function rollbackNadirAdapters(): Promise<NadirMoonshotStatus | null> {
  if (!isTauriRuntime()) return MOONSHOT_OFFLINE_STATUS;
  return invoke<NadirMoonshotStatus>("rollback_nadir_adapters");
}

// ---------------------------------------------------------------------------
// Plan 41: Global NPC Ship Encounter Registry
// ---------------------------------------------------------------------------

export async function listNpcEncounters(
  filter: NpcEncounterFilter | null,
  scope: "mine" | "global",
  limit?: number,
  offset?: number
): Promise<NpcEncounter[]> {
  if (!isTauriRuntime()) return [];
  return invoke<NpcEncounter[]>("list_npc_encounters", {
    filter,
    scope,
    limit: limit ?? null,
    offset: offset ?? null,
  });
}

export async function getNpcDossier(npcKeyOrName: string): Promise<NpcDossier> {
  if (!isTauriRuntime()) {
    return {
      npcName: npcKeyOrName,
      npcKeys: [],
      sightings: 0,
      distinctCommanders: 0,
      distinctSystems: 0,
      firstSeenAt: null,
      lastSeenAt: null,
      ships: [],
      factions: [],
      timeline: [],
      killedCommanderCount: 0,
      killedCommanderAt: [],
    };
  }
  return invoke<NpcDossier>("get_npc_dossier", { npcKeyOrName });
}

export async function listRecentNpcEncounters(limit?: number): Promise<NpcEncounter[]> {
  if (!isTauriRuntime()) return [];
  return invoke<NpcEncounter[]>("list_recent_npc_encounters", { limit: limit ?? null });
}

export async function getNpcRegistryPrefs(): Promise<NpcRegistryPrefs | null> {
  if (!isTauriRuntime()) return null;
  return invoke<NpcRegistryPrefs>("get_npc_registry_prefs");
}

export async function setNpcRegistryPrefs(
  share: boolean | null,
  includeRoleNpcs: boolean | null,
  cooldownMin: number | null
): Promise<NpcRegistryPrefs> {
  return invoke<NpcRegistryPrefs>("set_npc_registry_prefs", {
    share,
    includeRoleNpcs,
    cooldownMin,
  });
}

export async function syncNpcEncounters(force = false): Promise<NpcSyncResult> {
  if (!isTauriRuntime()) {
    throw new Error("NPC registry sync requires the desktop app");
  }
  return invoke<NpcSyncResult>("sync_npc_encounters", { force });
}

export async function backfillNpcEncounters(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("backfill_npc_encounters");
}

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

// ---------------------------------------------------------------------------
// Plan 78: Unified Corporation Contribution, Rewards & Promotions (local-first)
// ---------------------------------------------------------------------------

const EMPTY_CORPORATION_OVERVIEW: import("./types").CorporationOverview = {
  window: "7d",
  since: null,
  localCmdrName: null,
  inGameSquadronName: null,
  inGameSquadronRankName: null,
  inGameSquadronRankLevel: null,
  localSummary: {
    colonyTons: 0,
    colonyDeliveries: 0,
    colonyBuiltSlots: 0,
    miningRefinedTons: 0,
    miningRawCollected: 0,
    miningCoresCracked: 0,
    missionsActive: 0,
    missionsCompleted: 0,
    missionsFailed: 0,
    missionsAbandoned: 0,
    missionsRewardCredits: 0,
    missionsDonatedCredits: 0,
    lastContributionAt: null,
  },
  sharedPreview: {
    anyShared: false,
    colonyTons: null,
    colonyDeliveries: null,
    miningRefinedTons: null,
    miningCoresCracked: null,
    missionsCompleted: null,
    missionsRewardCredits: null,
    missionsDonatedCredits: null,
  },
  sharing: {
    colonization: false,
    mining: false,
    missions: false,
    payouts: false,
    missionsMasterVisible: false,
  },
  promotions: [],
  recognitions: [],
  objectives: [],
};

export async function getCorporationOverview(
  window?: import("./types").MissionLedgerWindow | null
): Promise<import("./types").CorporationOverview> {
  if (!isTauriRuntime()) return EMPTY_CORPORATION_OVERVIEW;
  return invoke<import("./types").CorporationOverview>("get_corporation_overview", {
    window: window ?? null,
  });
}

export async function setCorporationSharingSettings(
  patch: import("./types").CorporationSharingPatch
): Promise<import("./types").CorporationSharingSettings> {
  if (!isTauriRuntime()) {
    return {
      ...EMPTY_CORPORATION_OVERVIEW.sharing,
      ...patch,
    };
  }
  return invoke<import("./types").CorporationSharingSettings>(
    "set_corporation_sharing_settings",
    { patch }
  );
}

export async function recordCorpPromotion(input: {
  targetCmdr: string;
  fromRank?: string | null;
  toRank: string;
  note?: string | null;
  recordedBy?: string | null;
}): Promise<import("./types").CorpPromotionRecord> {
  return invoke<import("./types").CorpPromotionRecord>("record_corp_promotion", {
    input,
  });
}

export async function recordCorpRecognition(input: {
  targetCmdr: string;
  title: string;
  periodLabel?: string | null;
  note?: string | null;
  recordedBy?: string | null;
}): Promise<import("./types").CorpRecognitionRecord> {
  return invoke<import("./types").CorpRecognitionRecord>("record_corp_recognition", {
    input,
  });
}

export async function createCorpObjective(input: {
  title: string;
  activity: "colonization" | "mining" | "missions";
  targetAmount: number;
  unit?: string | null;
  deadline?: string | null;
  createdBy?: string | null;
}): Promise<import("./types").CorpObjectiveRecord> {
  return invoke<import("./types").CorpObjectiveRecord>("create_corp_objective", {
    input,
  });
}

export async function toggleCorpObjectiveOptIn(
  id: string,
  optedIn: boolean
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("toggle_corp_objective_opt_in", { id, optedIn });
}

export async function deleteCorpObjective(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("delete_corp_objective", { id });
}

// ---------------------------------------------------------------------------
// Plan 50: Galactic Map Real-Data Colony Reach (15-30 LY Expansion Bubble)
// ---------------------------------------------------------------------------

export async function queryColonyReachCandidates(
  anchorName: string,
  anchorPosLy: [number, number, number],
  radiusLy = 15.0,
  uncolonizedOnly = false
): Promise<import("./galaxy/types").ColonyReachResult> {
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
  return invoke<import("./galaxy/types").ColonyReachResult>(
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

const EMPTY_GALAXY_JOURNAL_CONTEXT: import("./galaxy/types").GalaxyJournalContext = {
  liveShip: null,
  visitedSystems: [],
  recentJumps: [],
  parkedAssets: [],
  carrierJumpArcs: [],
  activeMissionTargets: [],
};

export async function getGalaxyJournalContext(): Promise<
  import("./galaxy/types").GalaxyJournalContext
> {
  if (!isTauriRuntime()) return EMPTY_GALAXY_JOURNAL_CONTEXT;
  return invoke<import("./galaxy/types").GalaxyJournalContext>(
    "get_galaxy_journal_context"
  );
}

/** Rebuilds the mission ledger from every journal on disk. Returns the mission count. */
export async function backfillBgsMissions(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("backfill_bgs_missions");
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
// Plan 52: Unified Local-Only Diagnostics & Backfill Progress
// ---------------------------------------------------------------------------

export interface DiagnosticsSummary {
  appVersion: string;
  logsDir: string;
  dbSizeBytes: number;
  walSizeBytes: number;
  shmSizeBytes: number;
  tableCounts: Array<{ table: string; count: number }>;
  backfillFlags: Array<{ key: string; done: boolean }>;
  bootStages: Array<{ elapsedMs: number; stage: string; recordedAt: string }>;
  bootLogTail: string[];
  appLogTail: string[];
  crashLogPresent: boolean;
  crashLogTail: string[];
}

export interface BackfillProgressPayload {
  status: "running" | "done";
  modulesPending: number;
  elapsedMs?: number;
}

export async function getDiagnosticsSummary(): Promise<DiagnosticsSummary> {
  if (!isTauriRuntime()) {
    return {
      appVersion: APP_VERSION,
      logsDir: "(browser preview)",
      dbSizeBytes: 0,
      walSizeBytes: 0,
      shmSizeBytes: 0,
      tableCounts: [],
      backfillFlags: [],
      bootStages: [],
      bootLogTail: [],
      appLogTail: [],
      crashLogPresent: false,
      crashLogTail: [],
    };
  }
  return invoke<DiagnosticsSummary>("get_diagnostics_summary");
}

export async function logFrontendDiagnostic(
  level: "ERROR" | "WARN" | "INFO" | "DEBUG",
  scope: string,
  message: string,
  elapsedMs?: number,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await tauriInvoke("log_frontend_diagnostic", {
    level,
    scope,
    message,
    elapsedMs: elapsedMs ?? null,
  });
}

export async function openLogsFolder(): Promise<string> {
  if (!isTauriRuntime()) return "";
  return invoke<string>("open_logs_folder");
}

export async function subscribeBackfillProgress(
  onProgress: (payload: BackfillProgressPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<BackfillProgressPayload>("journal://backfill-progress", (ev) => {
    onProgress(ev.payload);
  });
}

/** Plan 59: Returns the latest scheduled/completed carrier jump row per carrier. */
export async function getCarrierJumpSchedule(): Promise<CarrierJumpScheduleEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<CarrierJumpScheduleEntry[]>("get_carrier_jump_schedule");
}

/** Plan 59: Subscribes to carrier://updated and journal://updated to refresh jump countdowns. */
export async function subscribeCarrierJumpUpdates(
  onUpdate: () => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisteners: UnlistenFn[] = await Promise.all([
    listen("carrier://updated", () => onUpdate()),
    listen("journal://updated", () => onUpdate()),
  ]);
  return () => {
    for (const unlisten of unlisteners) unlisten();
  };
}

/** Plan 60: Returns the local-only On-Foot Kit & Hired Crew Wages Ledger. */
export async function getOnFootCrewLedger(): Promise<OnFootCrewLedger> {
  if (!isTauriRuntime()) {
    return {
      crew: [],
      totalWagesPaid: 0,
      suitLoadouts: [],
      currentSuitLoadoutId: null,
      backpack: null,
      backfillDone: false,
    };
  }
  return invoke<OnFootCrewLedger>("get_on_foot_crew_ledger");
}
export type { CostCategoryTotal, CostEventRow, CostOfMistakesSnapshot } from "./types";

/** Plan 61: Returns the local-only Crime, Fines & Cost of Mistakes breakdown. */
export async function getCostOfMistakes(): Promise<CostOfMistakesSnapshot> {
  if (!isTauriRuntime()) {
    return {
      mistakesTotal: 0,
      finesPaidTotal: 0,
      finesPaidCount: 0,
      bountiesPaidTotal: 0,
      bountiesPaidCount: 0,
      rebuyTotal: 0,
      rebuyCount: 0,
      finesAssessedTotal: 0,
      finesAssessedCount: 0,
      serviceTotal: 0,
      refuelTotal: 0,
      refuelCount: 0,
      repairTotal: 0,
      repairCount: 0,
      ammoTotal: 0,
      ammoCount: 0,
      dronesTotal: 0,
      dronesCount: 0,
      srvRestockTotal: 0,
      srvRestockCount: 0,
      categories: [],
      recentEvents: [],
      backfillDone: false,
    };
  }
  return invoke<CostOfMistakesSnapshot>("get_cost_of_mistakes");
}

/** Plan 63 M63.2: Reads allowlisted `app_settings` preference values for the active account. */
export async function getConfigValues(
  ids?: string[]
): Promise<Record<string, unknown>> {
  if (!isTauriRuntime()) {
    return {};
  }
  return invoke<Record<string, unknown>>("get_config_values", {
    ids: ids ?? null,
  });
}

/** Plan 63 M63.2: Updates an allowlisted `app_settings` preference through backend side-effect paths. */
export async function setConfigValue(
  id: string,
  value: unknown
): Promise<unknown> {
  if (!isTauriRuntime()) {
    return value;
  }
  return invoke<unknown>("set_config_value", { id, value });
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

/** Plan 87 (M87.1): Local-first YTEC Squadron Initiatives, Flight Logs & Events bundle. */
export async function getSquadronRoleplayBundle(): Promise<SquadronRoleplayBundle> {
  if (!isTauriRuntime()) {
    return {
      initiatives: [],
      flightLogs: [],
      events: [],
      activeInitiativeCount: 0,
      pinnedLogCount: 0,
    };
  }
  return invoke<SquadronRoleplayBundle>("get_squadron_roleplay_bundle");
}

export async function upsertSquadronInitiative(
  input: UpsertSquadronInitiativeInput
): Promise<SquadronInitiative> {
  return invoke<SquadronInitiative>("upsert_squadron_initiative", { input });
}

export async function deleteSquadronInitiative(id: string): Promise<void> {
  return invoke<void>("delete_squadron_initiative", { id });
}

export async function createFlightLogEntry(
  input: CreateFlightLogInput
): Promise<FlightLogEntry> {
  return invoke<FlightLogEntry>("create_flight_log_entry", { input });
}

export async function updateFlightLogEntry(
  patch: UpdateFlightLogPatch
): Promise<void> {
  return invoke<void>("update_flight_log_entry", { patch });
}

export async function deleteFlightLogEntry(id: string): Promise<void> {
  return invoke<void>("delete_flight_log_entry", { id });
}

export async function upsertSquadronEvent(
  input: UpsertSquadronEventInput
): Promise<SquadronEventRecord> {
  return invoke<SquadronEventRecord>("upsert_squadron_event", { input });
}

export async function setSquadronEventRsvp(
  id: string,
  rsvpStatus: string
): Promise<void> {
  return invoke<void>("set_squadron_event_rsvp", { id, rsvpStatus });
}

export async function deleteSquadronEvent(id: string): Promise<void> {
  return invoke<void>("delete_squadron_event", { id });
}

/** Plan 88 M88.2: In-app Architect member approvals & role management (RLS-gated). */
export interface YtecMemberAdminRow {
  userId: string;
  discordHandle: string | null;
  cmdrName: string | null;
  role: "architect" | "hauler" | "pending" | string;
  approved: boolean;
  createdAt: string | null;
}

export async function listYtecMembersAdmin(): Promise<YtecMemberAdminRow[]> {
  if (!isTauriRuntime()) return [];
  return invoke<YtecMemberAdminRow[]>("list_ytec_members_admin");
}

export async function setYtecMemberApproval(
  userId: string,
  approved: boolean,
  role: "architect" | "hauler" | "pending"
): Promise<void> {
  return invoke<void>("set_ytec_member_approval", { userId, approved, role });
}

