import { invoke } from "@tauri-apps/api/core";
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
  item: ConstructionPlanItem
): Promise<ConstructionPlanItem> {
  if (isTauriRuntime()) {
    return invoke<ConstructionPlanItem>("upsert_plan_item", { item });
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

export async function resetPasswordYtec(email: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("reset_password_ytec", { email });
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
    pinnedBinarySha256:
      "623d1f00c4531e2bf5f23a54131297eb614f3c832444cf978b983caaf69c5f40",
    pinnedModelSha256:
      "5e8d147a625fc003ab3ae89f7088477bdaa71d6e98d621920590452ee45af695",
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
  systemContext: string
): Promise<RelicQueryReply> {
  if (isTauriRuntime()) {
    return invoke<RelicQueryReply>("query_ai_core", {
      prompt,
      systemContext,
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
