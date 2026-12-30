import { listen } from "@tauri-apps/api/event";
import {
  LLAMA_SERVER_B13304_SHA256,
  NADIR_V2_MODEL_SHA256,
  type RelicHistoryMessage,
} from "../relic/conversationMemory";
import type { AiCoreStatus, RelicQueryReply } from "../types";
import { invoke, isTauriRuntime } from "./client";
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


// Dev-Only Localhost MCP Server & 3-Way Relic Forum
export async function getDevMcpStatus(): Promise<import("../types").DevMcpStatus> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<import("../types").DevMcpStatus>("get_dev_mcp_status");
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
): Promise<import("../types").DevMcpStatus> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<import("../types").DevMcpStatus>("set_dev_mcp_enabled", {
      enabled,
      port: port ?? null,
    });
  }
  throw new Error("Dev MCP Server is only available in dev builds.");
}

export async function listDevForumMessages(): Promise<import("../types").DevForumMessage[]> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<import("../types").DevForumMessage[]>("list_dev_forum_messages");
  }
  return [];
}

export async function postDevForumMessage(
  role: "user" | "relic" | "peer",
  sender: string,
  text: string,
  thinking?: string | null
): Promise<import("../types").DevForumMessage> {
  if (import.meta.env.DEV && isTauriRuntime()) {
    return invoke<import("../types").DevForumMessage>("post_dev_forum_message", {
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
  onMessage: (msg: import("../types").DevForumMessage) => void
): Promise<() => void> {
  if (!import.meta.env.DEV || !isTauriRuntime()) return () => {};
  const unlisten = await listen<import("../types").DevForumMessage>(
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


// ---------------------------------------------------------------------------
// Plan 53 — Release-Ready Local Control Bridge IPC
// ---------------------------------------------------------------------------

export interface ControlBridgeRequestPayload {
  requestId: string;
  kind: "get_ui_state" | "navigate_view" | "prepare_capture" | string;
  args: Record<string, unknown>;
}

export async function getControlBridgeStatus(): Promise<
  import("../types").ControlBridgeStatus
> {
  if (isTauriRuntime()) {
    return invoke<import("../types").ControlBridgeStatus>(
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
): Promise<import("../types").ControlBridgeStatus> {
  if (isTauriRuntime()) {
    return invoke<import("../types").ControlBridgeStatus>(
      "set_control_bridge_enabled",
      { enabled, port: port ?? null }
    );
  }
  throw new Error("Local Control Bridge requires the desktop Tauri runtime.");
}

export async function regenerateControlBridgeToken(): Promise<
  import("../types").ControlBridgeStatus
> {
  if (isTauriRuntime()) {
    return invoke<import("../types").ControlBridgeStatus>(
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
  onStatus: (status: import("../types").ControlBridgeStatus) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return listen<import("../types").ControlBridgeStatus>(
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

