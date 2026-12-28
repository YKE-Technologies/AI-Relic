/**
 * Plan 27 — Nadir Conversation Memory & Relic Chat Reliability.
 *
 * Pure helpers (no React, no Tauri) for:
 *  - building a bounded multi-turn history window from Relic chat / Dev Forum entries,
 *  - persisting the visible Relic chat locally so it survives a reload,
 *  - precise offline (sidecar stopped) command routing,
 *  - the shared pinned Nadir v2.1 model digest used as the start fallback.
 */

/** Pinned Nadir v2.1 GGUF SHA-256 (matches `NADIR_V2_MODEL_SHA256` in `ai_core/mod.rs`). */
export const NADIR_V2_MODEL_SHA256 =
  "5e8d147a625fc003ab3ae89f7088477bdaa71d6e98d621920590452ee45af695";

/** Pinned llama-server b13304 binary SHA-256. */
export const LLAMA_SERVER_B13304_SHA256 =
  "623d1f00c4531e2bf5f23a54131297eb614f3c832444cf978b983caaf69c5f40";

export interface RelicHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

/** Last N history messages sent to Nadir (about 3 exchanges). Kept small for CPU prompt cost. */
export const MAX_HISTORY_MESSAGES = 6;
/** Frontend character cap on the history window (Rust applies the real 4096-token budget). */
export const MAX_HISTORY_CHARS = 3600;
/** Per-message cap so one huge reply cannot crowd out the rest of the window. */
export const MAX_HISTORY_MESSAGE_CHARS = 1200;

/** Mode tags of chat bubbles that are not real conversation turns. */
const NON_CONVERSATION_MODES = new Set([
  "CONTAINMENT",
  "STANDBY",
  "VERIFYING",
  "CANCELLED",
  "LLM ERROR",
  "RESTORED",
]);

/** Removes fenced tool JSON blocks (and a reply that is itself a bare tool object). */
export function stripToolJsonFromText(raw: string): string {
  let text = raw ?? "";
  text = text.replace(/```json([\s\S]*?)(```|$)/gi, (whole, body: string) =>
    /"tool"\s*:/.test(body) ? "" : whole
  );
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}") && /"tool"\s*:/.test(trimmed)) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === "object" && "tool" in (parsed as Record<string, unknown>)) {
        return "";
      }
    } catch {
      return "";
    }
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

function clipMessage(text: string): string {
  if (text.length <= MAX_HISTORY_MESSAGE_CHARS) return text;
  return text.slice(0, MAX_HISTORY_MESSAGE_CHARS - 1).trimEnd() + "…";
}

export interface HistorySourceEntry {
  id?: string;
  role: string;
  text: string;
  modeTag?: string;
}

export interface BuildHistoryOptions {
  maxMessages?: number;
  maxChars?: number;
  /**
   * When the current prompt was already appended to the visible chat, drop that trailing
   * user entry so it is not sent twice.
   */
  excludeTrailingPrompt?: string;
}

/**
 * Builds the bounded history window: keeps only real user/assistant turns, strips tool JSON,
 * keeps the newest `maxMessages`, then drops oldest messages until under `maxChars`.
 * The window never starts with an assistant message (a dangling reply without its question).
 */
export function buildConversationHistory(
  entries: readonly HistorySourceEntry[],
  options: BuildHistoryOptions = {}
): RelicHistoryMessage[] {
  const maxMessages = Math.max(0, options.maxMessages ?? MAX_HISTORY_MESSAGES);
  const maxChars = Math.max(0, options.maxChars ?? MAX_HISTORY_CHARS);
  let source = [...entries];
  const trailing = options.excludeTrailingPrompt?.trim();
  if (trailing) {
    for (let i = source.length - 1; i >= 0; i--) {
      const e = source[i];
      if (e.role === "user" && e.text.trim() === trailing) {
        source = source.slice(0, i);
        break;
      }
      // Skip trailing non-conversation bubbles (e.g. an error bubble from a failed attempt).
      if (e.role !== "user" && e.modeTag && NON_CONVERSATION_MODES.has(e.modeTag)) continue;
      break;
    }
  }

  const cleaned: RelicHistoryMessage[] = [];
  for (const e of source) {
    if (e.id === "boot") continue;
    if (e.modeTag && NON_CONVERSATION_MODES.has(e.modeTag)) continue;
    let role: "user" | "assistant";
    if (e.role === "user") role = "user";
    else if (e.role === "relic" || e.role === "assistant") role = "assistant";
    else continue; // forum peers / system notices are not Nadir turns
    const content = clipMessage(stripToolJsonFromText(e.text));
    if (!content) continue;
    cleaned.push({ role, content });
  }

  let window = cleaned.slice(Math.max(0, cleaned.length - maxMessages));
  let total = window.reduce((n, m) => n + m.content.length, 0);
  while (window.length > 0 && total > maxChars) {
    total -= window[0].content.length;
    window = window.slice(1);
  }
  while (window.length > 0 && window[0].role === "assistant") {
    window = window.slice(1);
  }
  return window;
}

/** Dev Forum messages -> history source entries (peer / SYSTEM notices are dropped later). */
export function forumMessagesToHistorySource(
  messages: readonly { id?: string; role: string; sender?: string; text: string }[]
): HistorySourceEntry[] {
  return messages
    .filter((m) => !(m.role === "peer" && (m.sender ?? "").toUpperCase() === "SYSTEM"))
    .map((m) => ({ id: m.id, role: m.role, text: m.text }));
}

// ---------------------------------------------------------------------------
// Local persistence of the visible chat (survives reload; stays on this machine)
// ---------------------------------------------------------------------------

export const RELIC_CHAT_STORAGE_KEY = "airelic.relicChat.entries.v1";
export const MAX_PERSISTED_ENTRIES = 120;

export interface PersistedChatEntry {
  id: string;
  role: "user" | "relic";
  text: string;
  thinking?: string;
  toolTag?: string;
  modeTag?: string;
  turnId?: string;
  rating?: string;
  ts: string;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
  } catch {
    // storage blocked
  }
  return null;
}

function isValidEntry(v: unknown): v is PersistedChatEntry {
  if (!v || typeof v !== "object") return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.id === "string" &&
    (e.role === "user" || e.role === "relic") &&
    typeof e.text === "string" &&
    typeof e.ts === "string"
  );
}

/** Keeps the boot greeting first, then the newest entries up to the cap. */
export function capPersistedEntries<T extends { id: string }>(entries: readonly T[]): T[] {
  if (entries.length <= MAX_PERSISTED_ENTRIES) return [...entries];
  const boot = entries.filter((e) => e.id === "boot").slice(0, 1);
  const rest = entries.filter((e) => e.id !== "boot");
  return [...boot, ...rest.slice(rest.length - (MAX_PERSISTED_ENTRIES - boot.length))];
}

export function serializeChatEntries(entries: readonly PersistedChatEntry[]): string {
  return JSON.stringify({ version: 1, entries: capPersistedEntries(entries) });
}

/** Parses stored chat JSON; returns null for missing, corrupt, or foreign data. */
export function parseChatEntries(raw: string | null | undefined): PersistedChatEntry[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { entries?: unknown }).entries)
        ? ((parsed as { entries: unknown[] }).entries)
        : null;
    if (!list) return null;
    const valid = list.filter(isValidEntry).map((e) => {
      const out: PersistedChatEntry = { id: e.id, role: e.role, text: e.text, ts: e.ts };
      if (typeof e.thinking === "string") out.thinking = e.thinking;
      if (typeof e.toolTag === "string") out.toolTag = e.toolTag;
      if (typeof e.modeTag === "string") out.modeTag = e.modeTag;
      if (typeof e.turnId === "string") out.turnId = e.turnId;
      if (typeof e.rating === "string") out.rating = e.rating;
      return out;
    });
    return valid.length > 0 ? capPersistedEntries(valid) : null;
  } catch {
    return null;
  }
}

export function loadPersistedChatEntries(storage: StorageLike | null = defaultStorage()): PersistedChatEntry[] | null {
  if (!storage) return null;
  try {
    return parseChatEntries(storage.getItem(RELIC_CHAT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function savePersistedChatEntries(
  entries: readonly PersistedChatEntry[],
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(RELIC_CHAT_STORAGE_KEY, serializeChatEntries(entries));
  } catch {
    // quota / blocked storage: chat simply stays in memory
  }
}

export function clearPersistedChatEntries(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(RELIC_CHAT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Offline deterministic command router (sidecar stopped / starting)
// ---------------------------------------------------------------------------

export type OfflineRelicRoute =
  | { tool: "focus_body"; args: { body: string } }
  | { tool: "set_map_epoch"; args: { offset: string } }
  | { tool: "query_carrier_staging"; args: Record<string, never> }
  | { tool: "simulate_slot_plan"; args: Record<string, never> }
  | { tool: "query_depot_bottleneck"; args: Record<string, never> }
  // Plan 28 — read-only in-game tools.
  | { tool: "get_flight_status"; args: Record<string, never> }
  | { tool: "query_depot_manifest"; args: { depotName?: string } }
  | { tool: "match_hold_to_depots"; args: Record<string, never> }
  | { tool: "lookup_body_or_station"; args: { name: string } }
  | { tool: "search_lore"; args: { query: string } };

/**
 * Routes only explicit commands: a leading command word (optionally after `/` or `!`),
 * or a bare whole-word command. Questions and prose that merely mention "plan", "need",
 * "slot", "carrier", etc. return null so the standby hint is shown instead.
 */
export function routeOfflineRelicCommand(raw: string): OfflineRelicRoute | null {
  const text = (raw ?? "").trim().replace(/^[\/!]+\s*/, "");
  if (!text) return null;
  const lower = text.toLowerCase();

  const focus = /^(?:focus|jump|go to)\b[\s:,-]*(.*)$/i.exec(text);
  if (focus) {
    const body = focus[1].trim().replace(/[?.!]+$/, "").trim();
    return body ? { tool: "focus_body", args: { body } } : null;
  }

  if (lower === "now") return { tool: "set_map_epoch", args: { offset: "now" } };
  const epoch = /^(?:epoch|time)\b[\s:,-]*(.*)$/i.exec(text);
  if (epoch) {
    const offset = epoch[1].trim();
    // Only accept epoch-like arguments (now, +30d, -2h, 3312-01-01...), never prose.
    if (!offset) return null;
    if (/^(now|[+-]?\s*\d+(\.\d+)?\s*[a-z]*|\d{4}-\d{2}-\d{2}.*)$/i.test(offset)) {
      return { tool: "set_map_epoch", args: { offset } };
    }
    return null;
  }

  const bare = lower.replace(/[?.!]+$/, "").trim();
  if (/^(carriers?|carrier staging|staging)$/.test(bare)) {
    return { tool: "query_carrier_staging", args: {} };
  }
  if (/^(plan|plans|slot plan|slots|simulate slot plan)$/.test(bare)) {
    return { tool: "simulate_slot_plan", args: {} };
  }
  if (/^plans?\s+(t[123]|tier\s*[123]|slot|slots)\b/.test(bare) && !lower.includes("?")) {
    return { tool: "simulate_slot_plan", args: {} };
  }
  if (/^(bottlenecks?|depot bottlenecks?|shortages?|depots)$/.test(bare)) {
    return { tool: "query_depot_bottleneck", args: {} };
  }
  // "bottleneck <depot>" / "carriers in system" style leading commands, but not questions.
  if (/^bottlenecks?\b/.test(lower) && !lower.includes("?") && lower.split(/\s+/).length <= 5) {
    return { tool: "query_depot_bottleneck", args: {} };
  }
  if (/^carriers?\b/.test(lower) && !lower.includes("?") && lower.split(/\s+/).length <= 4) {
    return { tool: "query_carrier_staging", args: {} };
  }
  if (/^(slot plan|simulate slot plan)\b/.test(lower) && !lower.includes("?")) {
    return { tool: "simulate_slot_plan", args: {} };
  }

  // Plan 28 — deterministic prefixes for the read-only in-game tools.
  if (/^(flight|flight status|status|where am i)$/.test(bare)) {
    return { tool: "get_flight_status", args: {} };
  }
  if (/^(cargo match|hold match|match hold|match cargo|deliveries)$/.test(bare)) {
    return { tool: "match_hold_to_depots", args: {} };
  }
  const manifest = /^(?:manifest|depot manifest)(?:\b[\s:,-]*(.*))?$/i.exec(text);
  if (manifest && !lower.includes("?")) {
    const depotName = (manifest[1] ?? "").trim().replace(/[?.!]+$/, "").trim();
    return { tool: "query_depot_manifest", args: depotName ? { depotName } : {} };
  }
  const lookup = /^(?:lookup|look up)\b[\s:,-]*(.*)$/i.exec(text);
  if (lookup) {
    const name = lookup[1].trim().replace(/[?.!]+$/, "").trim();
    return name ? { tool: "lookup_body_or_station", args: { name } } : null;
  }
  const lore = /^(?:lore|search lore|lore search)\b[\s:,-]*(.*)$/i.exec(text);
  if (lore) {
    const query = lore[1].trim().replace(/[?.!]+$/, "").trim();
    return query ? { tool: "search_lore", args: { query } } : null;
  }
  return null;
}
