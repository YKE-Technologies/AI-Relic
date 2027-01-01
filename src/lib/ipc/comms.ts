import type {
  CommsAttachment,
  CommsMessageDto,
  CommsReactionDto,
  CommsReactionKey,
  CommsRoomBundle,
  CreateFlightLogInput,
  E2eeIdentityInfo,
  E2eeKeyBackupStatus,
  FlightLogEntry,
  SquadronEventRecord,
  SquadronInitiative,
  SquadronRoleplayBundle,
  UpdateFlightLogPatch,
  UpsertSquadronEventInput,
  UpsertSquadronInitiativeInput,
  VoiceIceServerConfig,
} from "../types";
import { invoke, isTauriRuntime } from "./client";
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
  import("../types").SquadronChannelKeyInfo
> {
  if (isTauriRuntime()) {
    return invoke<import("../types").SquadronChannelKeyInfo>(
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

const PREVIEW_REACTIONS_KEY = "relic.preview.comms.reactions.v1";

function loadPreviewReactions(): CommsReactionDto[] {
  try {
    const raw = window.localStorage.getItem(PREVIEW_REACTIONS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as CommsReactionDto[];
  } catch {
    return [];
  }
}

function savePreviewReactions(rows: CommsReactionDto[]): void {
  try {
    window.localStorage.setItem(PREVIEW_REACTIONS_KEY, JSON.stringify(rows.slice(-500)));
  } catch {
    // ignore storage errors
  }
}

export async function listCommsReactions(
  messageIds: string[]
): Promise<CommsReactionDto[]> {
  if (messageIds.length === 0) return [];
  if (isTauriRuntime()) {
    return invoke<CommsReactionDto[]>("list_comms_reactions", { messageIds });
  }
  const set = new Set(messageIds);
  return loadPreviewReactions().filter((r) => set.has(r.messageId));
}

export async function toggleCommsReaction(
  messageId: string,
  reactionKey: CommsReactionKey
): Promise<CommsReactionDto[]> {
  if (isTauriRuntime()) {
    return invoke<CommsReactionDto[]>("toggle_comms_reaction", {
      messageId,
      reactionKey,
    });
  }
  const all = loadPreviewReactions();
  const exists = all.some(
    (r) =>
      r.messageId === messageId &&
      r.userId === "local:default" &&
      r.reactionKey === reactionKey
  );
  const next = exists
    ? all.filter(
        (r) =>
          !(
            r.messageId === messageId &&
            r.userId === "local:default" &&
            r.reactionKey === reactionKey
          )
      )
    : [
        ...all,
        {
          messageId,
          userId: "local:default",
          cmdrName: "YTEC Pilot",
          reactionKey,
          createdAt: new Date().toISOString(),
        },
      ];
  savePreviewReactions(next);
  return next.filter((r) => r.messageId === messageId);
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


export async function listYtecTerritory(): Promise<
  import("../types").YtecTerritorySystem[]
> {
  if (isTauriRuntime()) {
    return invoke<import("../types").YtecTerritorySystem[]>(
      "list_ytec_territory"
    );
  }
  return [];
}

export async function syncYtecTerritory(): Promise<
  import("../types").YtecTerritorySystem[]
> {
  if (isTauriRuntime()) {
    return invoke<import("../types").YtecTerritorySystem[]>(
      "sync_ytec_territory"
    );
  }
  return [];
}

export async function getSquadronOverview(): Promise<
  import("../types").SquadronOverview
> {
  if (isTauriRuntime()) {
    return invoke<import("../types").SquadronOverview>("get_squadron_overview");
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
  squadron: import("../types").SquadronProfile
): Promise<import("../types").SquadronProfile> {
  if (isTauriRuntime()) {
    return invoke<import("../types").SquadronProfile>("update_squadron_profile", {
      squadron,
    });
  }
  return squadron;
}

export async function upsertSquadronFaction(
  faction: import("../types").SquadronFaction
): Promise<import("../types").SquadronFaction[]> {
  if (isTauriRuntime()) {
    return invoke<import("../types").SquadronFaction[]>("upsert_squadron_faction", {
      faction,
    });
  }
  return [faction];
}

export async function deleteSquadronFaction(
  id: string
): Promise<import("../types").SquadronFaction[]> {
  if (isTauriRuntime()) {
    return invoke<import("../types").SquadronFaction[]>("delete_squadron_faction", {
      id,
    });
  }
  return [];
}

export async function probeDynamicSystem(
  systemName: string,
  systemAddress?: number | null
): Promise<import("../types").DynamicSystemProbeResult> {
  if (isTauriRuntime()) {
    return invoke<import("../types").DynamicSystemProbeResult>(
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

export async function syncCommsDelta(): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>("sync_comms_delta");
  }
  return 0;
}

export async function retryCommsOutbox(): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>("retry_comms_outbox");
  }
  return 0;
}

export async function distributeMissingChannelKeys(
  targetUserId?: string | null
): Promise<number> {
  if (isTauriRuntime()) {
    return invoke<number>("distribute_missing_channel_keys", {
      targetUserId: targetUserId ?? null,
    });
  }
  return 0;
}

export async function getE2eeKeyBackupStatus(): Promise<E2eeKeyBackupStatus> {
  if (isTauriRuntime()) {
    return invoke<E2eeKeyBackupStatus>("get_e2ee_key_backup_status");
  }
  return {
    hasRemoteBackup: false,
    remotePubkeyB64: null,
    remoteFingerprint: null,
    localPubkeyB64: "PREVIEW",
    localFingerprint: "A4F2-9C18-7E01-44B9",
    matchesLocal: false,
    updatedAt: null,
  };
}

export async function backupE2eeIdentity(
  passphrase: string
): Promise<E2eeKeyBackupStatus> {
  if (isTauriRuntime()) {
    return invoke<E2eeKeyBackupStatus>("backup_e2ee_identity", { passphrase });
  }
  throw new Error("E2EE key backup requires the desktop Tauri runtime.");
}

export async function restoreE2eeIdentity(
  passphrase: string
): Promise<E2eeIdentityInfo> {
  if (isTauriRuntime()) {
    return invoke<E2eeIdentityInfo>("restore_e2ee_identity", { passphrase });
  }
  throw new Error("E2EE key restore requires the desktop Tauri runtime.");
}

export async function getVoiceIceServers(): Promise<VoiceIceServerConfig[]> {
  if (isTauriRuntime()) {
    return invoke<VoiceIceServerConfig[]>("get_voice_ice_servers");
  }
  return [];
}

export async function setVoiceIceServers(
  servers: VoiceIceServerConfig[]
): Promise<VoiceIceServerConfig[]> {
  if (isTauriRuntime()) {
    return invoke<VoiceIceServerConfig[]>("set_voice_ice_servers", { servers });
  }
  return servers;
}


// ---------------------------------------------------------------------------
// Plan 78: Unified Corporation Contribution, Rewards & Promotions (local-first)
// ---------------------------------------------------------------------------

const EMPTY_CORPORATION_OVERVIEW: import("../types").CorporationOverview = {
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
  window?: import("../types").MissionLedgerWindow | null
): Promise<import("../types").CorporationOverview> {
  if (!isTauriRuntime()) return EMPTY_CORPORATION_OVERVIEW;
  return invoke<import("../types").CorporationOverview>("get_corporation_overview", {
    window: window ?? null,
  });
}

export async function setCorporationSharingSettings(
  patch: import("../types").CorporationSharingPatch
): Promise<import("../types").CorporationSharingSettings> {
  if (!isTauriRuntime()) {
    return {
      ...EMPTY_CORPORATION_OVERVIEW.sharing,
      ...patch,
    };
  }
  return invoke<import("../types").CorporationSharingSettings>(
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
}): Promise<import("../types").CorpPromotionRecord> {
  return invoke<import("../types").CorpPromotionRecord>("record_corp_promotion", {
    input,
  });
}

export async function recordCorpRecognition(input: {
  targetCmdr: string;
  title: string;
  periodLabel?: string | null;
  note?: string | null;
  recordedBy?: string | null;
}): Promise<import("../types").CorpRecognitionRecord> {
  return invoke<import("../types").CorpRecognitionRecord>("record_corp_recognition", {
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
}): Promise<import("../types").CorpObjectiveRecord> {
  return invoke<import("../types").CorpObjectiveRecord>("create_corp_objective", {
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

