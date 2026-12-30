/**
 * Plan 86 M86.2 — Dev/Lab-only multi-agent virtual cursor store.
 *
 * Tracks simultaneous connected agents (e.g., Antigravity, Grok, subagent
 * reviewers) with independent coordinates, labels, accents, and action badges.
 * Automatically driven by Bridge v2 actions so agents never need extra cursor
 * choreography calls.
 */

export type AgentCursorAccent = "fusion" | "amber" | "emerald" | "violet";

export interface AgentCursorRecord {
  agentId: string;
  label: string;
  accent: AgentCursorAccent;
  x: number;
  y: number;
  action: string | null;
  lastPulseAt: number;
  updatedAt: number;
}

export const AGENT_CURSOR_TTL_MS = 6500;

const ACCENT_CYCLE: readonly AgentCursorAccent[] = [
  "fusion",
  "amber",
  "emerald",
  "violet",
];

type Listener = () => void;

const cursors = new Map<string, AgentCursorRecord>();
const listeners = new Set<Listener>();
let hiddenForCapture = false;
let cachedSnapshot: readonly AgentCursorRecord[] = [];

function emitChange() {
  cachedSnapshot = Array.from(cursors.values());
  for (const fn of listeners) fn();
}

export function normalizeAgentAccent(
  raw: unknown,
  agentId: string
): AgentCursorAccent {
  if (raw === "fusion" || raw === "amber" || raw === "emerald" || raw === "violet") {
    return raw;
  }
  const norm = agentId.toLowerCase();
  if (norm.includes("antigravity")) return "fusion";
  if (norm.includes("grok")) return "amber";
  if (norm.includes("audit") || norm.includes("research")) return "emerald";
  let hash = 0;
  for (let i = 0; i < norm.length; i++) {
    hash = (hash * 31 + norm.charCodeAt(i)) >>> 0;
  }
  return ACCENT_CYCLE[hash % ACCENT_CYCLE.length];
}

export function updateAgentCursor(params: {
  agentId?: string;
  label?: string;
  accent?: unknown;
  x: number;
  y: number;
  action?: string | null;
  pulse?: boolean;
  nowMs?: number;
}): AgentCursorRecord {
  const agentId = (params.agentId || "antigravity").trim() || "antigravity";
  const now = params.nowMs ?? Date.now();
  const prev = cursors.get(agentId);
  const label =
    (params.label || prev?.label || formatAgentLabel(agentId)).trim() || "Antigravity";
  const accent =
    params.accent !== undefined
      ? normalizeAgentAccent(params.accent, agentId)
      : (prev?.accent ?? normalizeAgentAccent(undefined, agentId));

  const record: AgentCursorRecord = {
    agentId,
    label,
    accent,
    x: Math.round(params.x),
    y: Math.round(params.y),
    action: params.action ?? prev?.action ?? null,
    lastPulseAt: params.pulse ? now : (prev?.lastPulseAt ?? 0),
    updatedAt: now,
  };
  cursors.set(agentId, record);
  emitChange();
  return record;
}

export function formatAgentLabel(agentId: string): string {
  const clean = agentId.trim();
  if (!clean) return "Antigravity";
  return clean
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

export function pruneExpiredAgentCursors(nowMs = Date.now()): number {
  let removed = 0;
  for (const [id, rec] of cursors.entries()) {
    if (nowMs - rec.updatedAt > AGENT_CURSOR_TTL_MS) {
      cursors.delete(id);
      removed += 1;
    }
  }
  if (removed > 0) emitChange();
  return removed;
}

export function setAgentCursorsHiddenForCapture(hidden: boolean): void {
  if (hiddenForCapture === hidden) return;
  hiddenForCapture = hidden;
  emitChange();
}

export function areAgentCursorsHiddenForCapture(): boolean {
  return hiddenForCapture;
}

export function getActiveAgentCursors(): readonly AgentCursorRecord[] {
  return cachedSnapshot;
}

export function clearAgentCursors(): void {
  if (cursors.size === 0) return;
  cursors.clear();
  emitChange();
}

export function subscribeAgentCursors(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
