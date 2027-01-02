import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { UNDOCKED_MARKET, type DockedStationMarket } from "../construction/dockedMarket";
import { APP_VERSION } from "../diagnostics/errorReporter";
import type {
  AiCoreStatus,
  CarrierJumpScheduleEntry,
  CostOfMistakesSnapshot,
  LiveTelemetrySnapshot,
  OnFootCrewLedger,
  TelemetryPrivacyMode,
} from "../types";
import { invoke, isTauriRuntime } from "./client";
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


export async function getCurrentDisplay(): Promise<import("../types").DisplayInfo | null> {
  if (isTauriRuntime()) {
    return invoke<import("../types").DisplayInfo | null>("get_current_display");
  }
  return null;
}

export async function listDisplays(): Promise<import("../types").DisplayInfo[]> {
  if (isTauriRuntime()) {
    return invoke<import("../types").DisplayInfo[]>("list_displays");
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
  onChanged: (display: import("../types").DisplayInfo) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await listen<import("../types").DisplayInfo>(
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
// Plan 52: Unified Local-Only Diagnostics & Backfill Progress
// ---------------------------------------------------------------------------

export interface HostTrafficStat {
  host: string;
  category: string;
  requests: number;
  ok2xx: number;
  cacheHits: number;
  cooldownBlocks: number;
  rateLimited429: number;
  serverErrors5xx: number;
  networkErrors: number;
  cooldownRemainingSecs: number;
  lastStatus: number | null;
  lastRequestAt: string | null;
}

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
  networkEtiquette?: HostTrafficStat[];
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
      networkEtiquette: [],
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
export type { CostCategoryTotal, CostEventRow, CostOfMistakesSnapshot } from "../types";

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

// ---------------------------------------------------------------------------
// Plan 91 M91.4: Universal appearance.json & shareable .relic-theme.json packs
// ---------------------------------------------------------------------------

export interface AppearanceLoadResult {
  exists: boolean;
  path: string;
  rawJson: string | null;
  parseError: string | null;
}

export interface CustomThemeEntry {
  fileName: string;
  rawJson: string;
}

export async function loadAppearanceConfig(): Promise<AppearanceLoadResult | null> {
  if (!isTauriRuntime()) return null;
  return invoke<AppearanceLoadResult>("load_appearance_config");
}

export async function saveAppearanceConfig(rawJson: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string>("save_appearance_config", { rawJson });
}

export async function listCustomThemes(): Promise<CustomThemeEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<CustomThemeEntry[]>("list_custom_themes");
}

export async function openAppearanceFolder(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("open_appearance_folder");
}

// ---------------------------------------------------------------------------
// Plan 105: Signed In-App Auto-Updater & Release Channels
// ---------------------------------------------------------------------------

export type UpdateChannel = "stable" | "nightly";

export interface UpdateChannelState {
  channel: UpdateChannel;
  currentVersion: string;
  localOnlyMode: boolean;
  endpoint: string;
  lastCheckedAt: string | null;
}

export interface AppUpdateCheckResult {
  status: "available" | "up_to_date" | "blocked_local_only" | "skipped_cooldown" | "error";
  channel: UpdateChannel;
  currentVersion: string;
  availableVersion: string | null;
  body: string | null;
  date: string | null;
  message: string | null;
}

export interface AppUpdateProgressEvent {
  downloaded: number;
  total: number | null;
  percent: number | null;
  stage: "downloading" | "installing" | string;
}

export async function getUpdateChannelState(): Promise<UpdateChannelState | null> {
  if (!isTauriRuntime()) return null;
  return invoke<UpdateChannelState>("get_update_channel_state");
}

export async function setUpdateChannel(channel: UpdateChannel): Promise<UpdateChannelState | null> {
  if (!isTauriRuntime()) return null;
  return invoke<UpdateChannelState>("set_update_channel", { channel });
}

export async function checkForAppUpdate(manual = false): Promise<AppUpdateCheckResult | null> {
  if (!isTauriRuntime()) return null;
  return invoke<AppUpdateCheckResult>("check_for_app_update", { manual });
}

export async function installAppUpdate(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("install_app_update");
}

// ---------------------------------------------------------------------------
// Plan 92: Cockpit QoL (Always-on-Top Pin & Local Directories Status)
// ---------------------------------------------------------------------------

export interface LocalDirectoryStatus {
  key: string;
  label: string;
  path: string;
  exists: boolean;
  fileCount: number;
}

export async function setWindowAlwaysOnTop(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return enabled;
  return invoke<boolean>("set_window_always_on_top", { enabled });
}

export async function getWindowAlwaysOnTop(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("get_window_always_on_top");
}

export async function getLocalDirectoriesStatus(): Promise<LocalDirectoryStatus[]> {
  if (!isTauriRuntime()) return [];
  return invoke<LocalDirectoryStatus[]>("get_local_directories_status");
}

export async function openLocalDirectory(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("open_local_directory", { path });
}



