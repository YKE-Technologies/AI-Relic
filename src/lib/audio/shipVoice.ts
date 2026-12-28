/**
 * Plan 35 M35.3a — Layer 1 deterministic shell ship voice (COVAS-style).
 *
 * Strictly zero-AI: maps Status.json flag transitions and journal events to
 * pre-recorded clip names in the active sound pack (`voice/<clip>.ogg|wav|mp3`).
 * No LLM, no TTS, no model. Works fully in Zero-AI Mode. When a pack lacks a
 * clip the callout stays silent — it never falls back to speech synthesis.
 *
 * Pure mapping / cooldown logic lives here so Vitest can cover it without audio.
 */

export type ShipVoiceCueId =
  | "gear_deployed"
  | "gear_retracted"
  | "scoop_deployed"
  | "scoop_retracted"
  | "fsd_charging"
  | "supercruise_entered"
  | "supercruise_exited"
  | "glide"
  | "touchdown"
  | "docked"
  | "undocked"
  | "docking_requested"
  | "docking_granted"
  | "delivery_logged"
  | "cargo_transferred";

export type Layer1Priority = "urgent" | "routine";

export interface ShipVoiceCueDef {
  id: ShipVoiceCueId;
  /** Clip stem inside the pack's `voice/` folder. */
  clip: string;
  label: string;
  priority: Layer1Priority;
  /** Minimum gap before the same cue may speak again (dedup guard). */
  cooldownMs: number;
}

export const SHIP_VOICE_CUES: Record<ShipVoiceCueId, ShipVoiceCueDef> = {
  gear_deployed: { id: "gear_deployed", clip: "gear_deployed", label: "Landing gear deployed", priority: "urgent", cooldownMs: 2500 },
  gear_retracted: { id: "gear_retracted", clip: "gear_retracted", label: "Landing gear retracted", priority: "urgent", cooldownMs: 2500 },
  scoop_deployed: { id: "scoop_deployed", clip: "scoop_deployed", label: "Cargo scoop deployed", priority: "urgent", cooldownMs: 2500 },
  scoop_retracted: { id: "scoop_retracted", clip: "scoop_retracted", label: "Cargo scoop retracted", priority: "urgent", cooldownMs: 2500 },
  fsd_charging: { id: "fsd_charging", clip: "fsd_charging", label: "Frame shift drive charging", priority: "urgent", cooldownMs: 6000 },
  supercruise_entered: { id: "supercruise_entered", clip: "supercruise_entered", label: "Supercruise entered", priority: "urgent", cooldownMs: 4000 },
  supercruise_exited: { id: "supercruise_exited", clip: "supercruise_exited", label: "Supercruise exited", priority: "urgent", cooldownMs: 4000 },
  glide: { id: "glide", clip: "glide", label: "Glide", priority: "urgent", cooldownMs: 8000 },
  touchdown: { id: "touchdown", clip: "touchdown", label: "Touchdown", priority: "urgent", cooldownMs: 5000 },
  docked: { id: "docked", clip: "docked", label: "Docked", priority: "urgent", cooldownMs: 5000 },
  undocked: { id: "undocked", clip: "undocked", label: "Undocked", priority: "urgent", cooldownMs: 5000 },
  docking_requested: { id: "docking_requested", clip: "docking_requested", label: "Docking requested", priority: "urgent", cooldownMs: 8000 },
  docking_granted: { id: "docking_granted", clip: "docking_granted", label: "Docking granted", priority: "urgent", cooldownMs: 8000 },
  delivery_logged: { id: "delivery_logged", clip: "delivery_logged", label: "Delivery logged", priority: "routine", cooldownMs: 4000 },
  cargo_transferred: { id: "cargo_transferred", clip: "cargo_transferred", label: "Cargo transferred to carrier", priority: "routine", cooldownMs: 4000 },
};

export const SHIP_VOICE_CUE_IDS = Object.keys(SHIP_VOICE_CUES) as ShipVoiceCueId[];

/** Ship-voice flag block exposed on the live telemetry snapshot (Rust `shipVoice`). */
export interface ShipVoiceFlags {
  statusSeen: boolean;
  landingGearDown: boolean;
  cargoScoopDeployed: boolean;
  fsdCharging: boolean;
  supercruise: boolean;
  docked: boolean;
  landed: boolean;
  glide: boolean;
}

export interface ShipVoiceJournalEvent {
  seq: number;
  event: string;
  timestamp: string;
  detail?: string | null;
}

/** Deterministic journal event → Layer 1 cue mapping. Returns null for non-callout events. */
export function mapJournalEventToCue(ev: Pick<ShipVoiceJournalEvent, "event" | "detail">): ShipVoiceCueId | null {
  switch (ev.event) {
    case "DockingRequested":
      return "docking_requested";
    case "DockingGranted":
      return "docking_granted";
    case "Docked":
      return "docked";
    case "Undocked":
      return "undocked";
    case "Touchdown":
      return "touchdown";
    case "ColonisationContribution":
      return "delivery_logged";
    case "CargoTransfer":
      return (ev.detail ?? "").toLowerCase() === "tocarrier" ? "cargo_transferred" : null;
    default:
      return null;
  }
}

/** Edge-detects Status.json flag transitions; each change speaks once. */
export function diffShipVoiceFlags(
  prev: ShipVoiceFlags | null,
  next: ShipVoiceFlags | null | undefined
): ShipVoiceCueId[] {
  if (!next || !next.statusSeen) return [];
  // First observation (or first real Status.json) is a baseline, never a callout.
  if (!prev || !prev.statusSeen) return [];
  const out: ShipVoiceCueId[] = [];
  if (prev.landingGearDown !== next.landingGearDown) {
    out.push(next.landingGearDown ? "gear_deployed" : "gear_retracted");
  }
  if (prev.cargoScoopDeployed !== next.cargoScoopDeployed) {
    out.push(next.cargoScoopDeployed ? "scoop_deployed" : "scoop_retracted");
  }
  if (!prev.fsdCharging && next.fsdCharging) out.push("fsd_charging");
  if (prev.supercruise !== next.supercruise) {
    out.push(next.supercruise ? "supercruise_entered" : "supercruise_exited");
  }
  if (!prev.glide && next.glide) out.push("glide");
  return out;
}

/** Journal events newer than the last seen seq, oldest first, ignoring stale (replayed) lines. */
export function newJournalCues(
  events: ShipVoiceJournalEvent[] | null | undefined,
  lastSeq: number,
  nowMs: number,
  maxAgeMs = 30_000
): { cues: ShipVoiceCueId[]; lastSeq: number } {
  if (!events || events.length === 0) return { cues: [], lastSeq };
  let seq = lastSeq;
  const cues: ShipVoiceCueId[] = [];
  const fresh = [...events].sort((a, b) => a.seq - b.seq);
  for (const ev of fresh) {
    if (ev.seq <= lastSeq) continue;
    seq = Math.max(seq, ev.seq);
    const t = Date.parse(ev.timestamp);
    if (Number.isFinite(t) && nowMs - t > maxAgeMs) continue;
    const cue = mapJournalEventToCue(ev);
    if (cue) cues.push(cue);
  }
  return { cues, lastSeq: seq };
}

/** Per-cue cooldown / dedup guard so callouts never spam. */
export class CueCooldown {
  private last = new Map<string, number>();
  allow(cue: string, nowMs: number, cooldownMs: number): boolean {
    const prev = this.last.get(cue);
    if (prev !== undefined && nowMs - prev < cooldownMs) return false;
    this.last.set(cue, nowMs);
    return true;
  }
  reset(): void {
    this.last.clear();
  }
}

export function filterCuesByCooldown(cues: ShipVoiceCueId[], guard: CueCooldown, nowMs: number): ShipVoiceCueId[] {
  return cues.filter((c) => guard.allow(c, nowMs, SHIP_VOICE_CUES[c].cooldownMs));
}

/** Critical flight phases where Layer 2 unsolicited remarks are suppressed. */
export function isCriticalFlightPhase(flags: ShipVoiceFlags | null | undefined): boolean {
  if (!flags || !flags.statusSeen) return false;
  return flags.fsdCharging || flags.glide;
}

// ---------------------------------------------------------------------------
// Preferences (local audio prefs, independent of AI)
// ---------------------------------------------------------------------------

export const SHIP_VOICE_PREFS_KEY = "airelic.audio.shipVoice.v1";

export type Layer2ChatterLevel = "off" | "brief" | "conversational";

export interface ShipVoicePrefs {
  /** Layer 1 enabled (works in Zero-AI Mode). */
  enabled: boolean;
  muted: boolean;
  /** Layer 1 volume 0..1. */
  volume: number;
  /** Layer 2 chatter level (only meaningful while Nadir is enabled). */
  layer2Chatter: Layer2ChatterLevel;
}

export const DEFAULT_SHIP_VOICE_PREFS: ShipVoicePrefs = {
  enabled: true,
  muted: false,
  volume: 0.8,
  layer2Chatter: "brief",
};

const prefsListeners = new Set<() => void>();

export function subscribeShipVoicePrefs(fn: () => void): () => void {
  prefsListeners.add(fn);
  return () => {
    prefsListeners.delete(fn);
  };
}

function clamp01(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
}

export function normalizeShipVoicePrefs(raw: unknown): ShipVoicePrefs {
  const p = (raw && typeof raw === "object" ? raw : {}) as Partial<ShipVoicePrefs>;
  const chatter: Layer2ChatterLevel =
    p.layer2Chatter === "off" || p.layer2Chatter === "conversational" || p.layer2Chatter === "brief"
      ? p.layer2Chatter
      : DEFAULT_SHIP_VOICE_PREFS.layer2Chatter;
  return {
    enabled: typeof p.enabled === "boolean" ? p.enabled : DEFAULT_SHIP_VOICE_PREFS.enabled,
    muted: typeof p.muted === "boolean" ? p.muted : DEFAULT_SHIP_VOICE_PREFS.muted,
    volume: clamp01(p.volume, DEFAULT_SHIP_VOICE_PREFS.volume),
    layer2Chatter: chatter,
  };
}

export function loadShipVoicePrefs(): ShipVoicePrefs {
  try {
    if (typeof window === "undefined") return { ...DEFAULT_SHIP_VOICE_PREFS };
    const raw = window.localStorage.getItem(SHIP_VOICE_PREFS_KEY);
    return normalizeShipVoicePrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_SHIP_VOICE_PREFS };
  }
}

export function saveShipVoicePrefs(prefs: ShipVoicePrefs): void {
  const clean = normalizeShipVoicePrefs(prefs);
  try {
    window.localStorage.setItem(SHIP_VOICE_PREFS_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
  for (const fn of prefsListeners) fn();
}

/** Effective Layer 1 gain: ship-voice volume scaled by the master sound-pack volume. */
export function effectiveShipVoiceGain(prefs: ShipVoicePrefs, masterVolume: number, masterEnabled: boolean): number {
  if (!prefs.enabled || prefs.muted) return 0;
  const master = masterEnabled ? clamp01(masterVolume, 1) : 1;
  return Math.max(0, Math.min(1, prefs.volume * master));
}
