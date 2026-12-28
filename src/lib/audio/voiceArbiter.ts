/**
 * Plan 35 M35.3a/M35.3b — unified, shell-owned voice arbiter.
 *
 * One priority queue for both ship-voice layers:
 *   1. urgent Layer 1 flight callouts (FSD, docking, gear, scoop, ...)
 *   2. routine Layer 1 confirmations (delivery logged, cargo transferred)
 *   3. Layer 2 replies to the commander
 *   4. Layer 2 unsolicited remarks
 *
 * An urgent Layer 1 callout ducks/pauses Layer 2 speech and plays immediately;
 * the paused Layer 2 line resumes afterwards. Stale queued lines expire.
 * Layer 2 unsolicited remarks are rate-limited and suppressed during critical
 * flight phases. In Zero-AI Mode only Layer 1 items are ever accepted.
 */

export type VoiceLayer = 1 | 2;
export type VoiceKind = "layer1_urgent" | "layer1_routine" | "layer2_reply" | "layer2_remark";

export const VOICE_PRIORITY: Record<VoiceKind, number> = {
  layer1_urgent: 1,
  layer1_routine: 2,
  layer2_reply: 3,
  layer2_remark: 4,
};

export interface VoiceRequest {
  layer: VoiceLayer;
  kind: VoiceKind;
  /** Cue id (Layer 1) or short label (Layer 2). */
  id: string;
  text?: string;
  enqueuedAt: number;
  ttlMs?: number;
}

export interface ArbiterGates {
  /** Master Nadir opt-in. When false, Layer 2 requests are rejected. */
  aiEnabled: boolean;
  layer2Chatter: "off" | "brief" | "conversational";
  criticalFlight: boolean;
  /** Layer 2 blocked by Plan 29 teardown (Nadir off or memory pressure). */
  layer2TornDown: boolean;
}

export const DEFAULT_TTL_MS = 12_000;
export const LAYER2_REMARK_MIN_GAP_MS = 45_000;
export const LAYER2_DUCK_VOLUME = 0.2;

export type RejectReason =
  | "zero_ai"
  | "torn_down"
  | "chatter_off"
  | "remark_not_conversational"
  | "critical_flight"
  | "rate_limited";

export function layer2Allowed(
  req: Pick<VoiceRequest, "kind">,
  gates: ArbiterGates,
  lastRemarkAt: number | null,
  nowMs: number
): RejectReason | null {
  if (!gates.aiEnabled) return "zero_ai";
  if (gates.layer2TornDown) return "torn_down";
  if (gates.layer2Chatter === "off") return "chatter_off";
  if (req.kind === "layer2_remark") {
    if (gates.layer2Chatter !== "conversational") return "remark_not_conversational";
    if (gates.criticalFlight) return "critical_flight";
    if (lastRemarkAt !== null && nowMs - lastRemarkAt < LAYER2_REMARK_MIN_GAP_MS) return "rate_limited";
  }
  return null;
}

/** Orders queued items by priority, then FIFO. */
export function sortVoiceQueue<T extends Pick<VoiceRequest, "kind" | "enqueuedAt">>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => VOICE_PRIORITY[a.kind] - VOICE_PRIORITY[b.kind] || a.enqueuedAt - b.enqueuedAt
  );
}

export function isExpired(item: Pick<VoiceRequest, "enqueuedAt" | "ttlMs">, nowMs: number): boolean {
  return nowMs - item.enqueuedAt > (item.ttlMs ?? DEFAULT_TTL_MS);
}

/** Pure overlap decision: should the current Layer 2 speech yield to an incoming item? */
export function shouldDuckLayer2(currentLayer: VoiceLayer | null, incoming: Pick<VoiceRequest, "kind">): boolean {
  return currentLayer === 2 && incoming.kind === "layer1_urgent";
}

export interface VoicePlaybackHandle {
  stop(): void;
  pause?(): void;
  resume?(): void;
  duck?(level: number): void;
  restore?(): void;
}

export interface ArbiterHooks {
  /**
   * Starts playback and calls `onEnd` when it finishes (or cannot play).
   * Returns null when nothing could play (e.g. missing clip → silent).
   */
  play(item: VoiceRequest, onEnd: () => void): VoicePlaybackHandle | null;
  now?: () => number;
}

interface Slot {
  item: VoiceRequest;
  handle: VoicePlaybackHandle | null;
  token: number;
}

export class VoiceArbiter {
  private queue: VoiceRequest[] = [];
  private current: Slot | null = null;
  private pausedLayer2: Slot | null = null;
  private tokenSeq = 0;
  private gates: ArbiterGates = {
    aiEnabled: false,
    layer2Chatter: "brief",
    criticalFlight: false,
    layer2TornDown: false,
  };
  private lastRemarkAt: number | null = null;
  readonly log: Array<{ id: string; kind: VoiceKind; action: string }> = [];

  constructor(private hooks: ArbiterHooks) {}

  private now(): number {
    return this.hooks.now ? this.hooks.now() : Date.now();
  }

  setGates(patch: Partial<ArbiterGates>): void {
    this.gates = { ...this.gates, ...patch };
    if (!this.gates.aiEnabled || this.gates.layer2TornDown || this.gates.layer2Chatter === "off") {
      this.stopLayer2();
    }
  }

  getGates(): ArbiterGates {
    return { ...this.gates };
  }

  enqueue(
    req: Omit<VoiceRequest, "enqueuedAt"> & { enqueuedAt?: number }
  ): { accepted: boolean; reason?: RejectReason } {
    const nowMs = req.enqueuedAt ?? this.now();
    const item: VoiceRequest = { ...req, enqueuedAt: nowMs };
    if (item.layer === 2) {
      const reason = layer2Allowed(item, this.gates, this.lastRemarkAt, nowMs);
      if (reason) {
        this.log.push({ id: item.id, kind: item.kind, action: `reject:${reason}` });
        return { accepted: false, reason };
      }
      if (item.kind === "layer2_remark") this.lastRemarkAt = nowMs;
    }
    this.queue.push(item);
    this.queue = sortVoiceQueue(this.queue);
    this.log.push({ id: item.id, kind: item.kind, action: "enqueue" });

    // Urgent Layer 1 preempts Layer 2 speech: pause it and play the callout now.
    if (
      this.current &&
      !this.pausedLayer2 &&
      shouldDuckLayer2(this.current.item.layer, item)
    ) {
      const slot = this.current;
      const h = slot.handle;
      if (h?.pause) h.pause();
      else h?.duck?.(LAYER2_DUCK_VOLUME);
      this.pausedLayer2 = slot;
      this.current = null;
      this.log.push({ id: slot.item.id, kind: slot.item.kind, action: "duck" });
    }
    this.pump();
    return { accepted: true };
  }

  /** Stops Layer 2 speech and drops queued Layer 2 lines; Layer 1 is untouched. */
  stopLayer2(): void {
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => q.layer !== 2);
    if (this.queue.length !== before) this.log.push({ id: "*", kind: "layer2_reply", action: "drop_queued_layer2" });
    if (this.pausedLayer2) {
      this.pausedLayer2.handle?.stop();
      this.log.push({ id: this.pausedLayer2.item.id, kind: this.pausedLayer2.item.kind, action: "stop_layer2" });
      this.pausedLayer2 = null;
    }
    if (this.current && this.current.item.layer === 2) {
      this.current.handle?.stop();
      this.log.push({ id: this.current.item.id, kind: this.current.item.kind, action: "stop_layer2" });
      this.current = null;
      this.pump();
    }
  }

  pending(): VoiceRequest[] {
    return [...this.queue];
  }

  currentItem(): VoiceRequest | null {
    return this.current?.item ?? null;
  }

  pausedItem(): VoiceRequest | null {
    return this.pausedLayer2?.item ?? null;
  }

  private start(item: VoiceRequest): void {
    const token = ++this.tokenSeq;
    const slot: Slot = { item, handle: null, token };
    this.current = slot;
    let handle: VoicePlaybackHandle | null = null;
    try {
      handle = this.hooks.play(item, () => this.onEnd(token));
    } catch {
      handle = null;
    }
    if (!handle) {
      this.log.push({ id: item.id, kind: item.kind, action: "silent" });
      if (this.current === slot) this.current = null;
      return;
    }
    slot.handle = handle;
    this.log.push({ id: item.id, kind: item.kind, action: "play" });
  }

  private onEnd(token: number): void {
    if (!this.current || this.current.token !== token) return;
    this.log.push({ id: this.current.item.id, kind: this.current.item.kind, action: "finish" });
    this.current = null;
    this.pump();
  }

  private pump(): void {
    let guard = 0;
    while (!this.current && guard++ < 64) {
      const nowMs = this.now();
      // Drop expired head items.
      while (this.queue.length > 0 && isExpired(this.queue[0], nowMs)) {
        const stale = this.queue.shift()!;
        this.log.push({ id: stale.id, kind: stale.kind, action: "expired" });
      }
      const head = this.queue[0];
      if (this.pausedLayer2) {
        // Keep Layer 1 callouts flowing while Layer 2 waits paused; resume Layer 2 after.
        if (head && head.layer === 1) {
          this.queue.shift();
          this.start(head);
          if (this.current) return;
          continue;
        }
        const paused = this.pausedLayer2;
        this.pausedLayer2 = null;
        if (!this.gates.aiEnabled || this.gates.layer2TornDown) {
          paused.handle?.stop();
          continue;
        }
        const h = paused.handle;
        if (h?.resume) h.resume();
        else h?.restore?.();
        this.current = paused;
        this.log.push({ id: paused.item.id, kind: paused.item.kind, action: "resume" });
        return;
      }
      if (!head) return;
      this.queue.shift();
      if (head.layer === 2 && (!this.gates.aiEnabled || this.gates.layer2TornDown)) {
        this.log.push({ id: head.id, kind: head.kind, action: "drop_layer2" });
        continue;
      }
      this.start(head);
      if (this.current) return;
    }
  }
}
