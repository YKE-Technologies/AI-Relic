/**
 * Plan 38 — pure logic for the 3D map star-system switch transition.
 *
 * The store (appStore.ts) owns the `systemTransition` record and the Plan 24
 * `activeSwitchSeq` race guard; this module holds the side-effect-free rules
 * (phase changes, stale-seq rejection, overlay anti-flicker timing) so they can
 * be unit tested without React, Three.js or Tauri.
 */

export type SystemTransitionPhase =
  | "idle"
  | "switching"
  | "building-scene"
  | "settling"
  | "error";

export interface SystemTransition {
  phase: SystemTransitionPhase;
  /** Mirrors the Plan 24 `activeSwitchSeq` of the owning switch. */
  seq: number;
  fromAddress: number | null;
  toAddress: number | null;
  toName: string | null;
  startedAtMs: number;
  error: string | null;
  /** Plan 39 M39.4b: optional live import status line from `system://import-progress`. */
  statusDetail?: string | null;
  /** True while the unified Spansh/Ardent import pipeline is actively hydrating `toAddress`. */
  importing?: boolean;
}

/** Overlay never appears if the whole transition finishes before this. */
export const TRANSITION_SHOW_DELAY_MS = 120;
/** Once shown, the overlay stays visible at least this long. */
export const TRANSITION_MIN_VISIBLE_MS = 450;
/** Fade in / fade out durations (opacity only). */
export const TRANSITION_FADE_IN_MS = 160;
export const TRANSITION_FADE_OUT_MS = 240;
/** Reduced-motion crossfade duration. */
export const TRANSITION_REDUCED_FADE_MS = 120;
/** If settling is never reached, drop the overlay so it can never wedge. */
export const TRANSITION_SAFETY_TIMEOUT_MS = 8000;
/** Plan 39 M39.4b: extended safety timeout while an on-demand Spansh import is in flight. */
export const TRANSITION_IMPORT_SAFETY_TIMEOUT_MS = 30000;
/** Load errors stay readable (with Retry / Dismiss) this long before auto-dismiss. */
export const TRANSITION_ERROR_AUTO_DISMISS_MS = 6000;
/** Frames that must render after framing before the scene counts as settled. */
export const TRANSITION_SETTLE_FRAMES = 2;

export const IDLE_SYSTEM_TRANSITION: SystemTransition = {
  phase: "idle",
  seq: 0,
  fromAddress: null,
  toAddress: null,
  toName: null,
  startedAtMs: 0,
  error: null,
  statusDetail: null,
  importing: false,
};

export function fallbackSystemName(address: number | null): string {
  return address != null ? `System ${address}` : "Unknown system";
}

/**
 * Start (or restart) a transition toward `toAddress`. A newer switch always
 * takes over; `startedAtMs` restarts so the safety timeout is per switch.
 */
export function beginTransition(
  current: SystemTransition,
  seq: number,
  fromAddress: number | null,
  toAddress: number,
  toName: string | null,
  nowMs: number
): SystemTransition {
  if (current.phase !== "idle" && seq < current.seq) return current;
  return {
    phase: "switching",
    seq,
    fromAddress,
    toAddress,
    toName: toName ?? (current.toAddress === toAddress ? current.toName : null),
    startedAtMs: nowMs,
    error: null,
    statusDetail: null,
    importing: false,
  };
}

/** Plan 39 M39.4b: apply a live import-progress update for the active transition target. */
export function applyImportProgress(
  current: SystemTransition,
  systemAddress: number,
  importPhase: string,
  message: string
): SystemTransition {
  if (current.phase !== "switching") return current;
  if (current.toAddress !== systemAddress) return current;
  const importing = importPhase !== "complete" && importPhase !== "error";
  return {
    ...current,
    statusDetail: message || current.statusDetail || null,
    importing,
  };
}

/** Move to another phase. Stale seqs (older than the owning switch) are ignored. */
export function markTransitionPhase(
  current: SystemTransition,
  seq: number,
  phase: SystemTransitionPhase,
  error: string | null = null
): SystemTransition {
  if (current.phase === "idle") return current;
  if (seq !== current.seq) return current;
  if (phase === "idle") return { ...IDLE_SYSTEM_TRANSITION, seq: current.seq };
  return {
    ...current,
    phase,
    error: phase === "error" ? error : null,
    statusDetail: phase === "switching" ? current.statusDetail ?? null : null,
    importing: phase === "switching" ? Boolean(current.importing) : false,
  };
}

/** Return to idle. Stale seqs never clear a newer transition. */
export function endTransition(
  current: SystemTransition,
  seq: number
): SystemTransition {
  if (current.phase === "idle") return current;
  if (seq !== current.seq) return current;
  return { ...IDLE_SYSTEM_TRANSITION, seq: current.seq };
}

/**
 * A snapshot for a different system landed without a store-driven switch
 * (adoption, import, journal-driven change). Returns the transition to adopt,
 * or null when nothing should change.
 */
export function transitionForAddressChange(
  current: SystemTransition,
  seq: number,
  previousAddress: number | null,
  nextAddress: number,
  nextName: string | null,
  nowMs: number
): SystemTransition | null {
  if (previousAddress == null || previousAddress === nextAddress) return null;
  if (current.phase === "idle") {
    const started = beginTransition(
      current,
      seq,
      previousAddress,
      nextAddress,
      nextName,
      nowMs
    );
    return { ...started, phase: "building-scene" };
  }
  if (current.toAddress === nextAddress) {
    // The owning switch delivered its snapshot.
    if (current.phase === "switching") {
      return {
        ...current,
        phase: "building-scene",
        toName: current.toName ?? nextName,
      };
    }
    return null;
  }
  if (current.phase === "error") return null;
  // Address changed to something else mid-transition (e.g. adoption raced a switch).
  const restarted = beginTransition(
    current,
    Math.max(seq, current.seq),
    previousAddress,
    nextAddress,
    nextName,
    nowMs
  );
  return { ...restarted, phase: "building-scene" };
}

export type OverlayStage = "hidden" | "visible" | "leaving";

export interface OverlayTimingInput {
  phase: SystemTransitionPhase;
  nowMs: number;
  /** When this transition (seq) began. */
  startedAtMs: number;
  /** When the overlay first became visible for this seq, or null if never shown. */
  shownAtMs: number | null;
  stage: OverlayStage;
  reducedMotion: boolean;
}

export interface OverlayTimingDecision {
  stage: OverlayStage;
  /** Milliseconds until the caller should re-evaluate, or null if nothing pending. */
  nextCheckInMs: number | null;
  /** True when the fade-out finished and the store transition should end. */
  finish: boolean;
  fadeMs: number;
}

export function fadeDurations(reducedMotion: boolean): {
  fadeInMs: number;
  fadeOutMs: number;
} {
  return reducedMotion
    ? { fadeInMs: TRANSITION_REDUCED_FADE_MS, fadeOutMs: TRANSITION_REDUCED_FADE_MS }
    : { fadeInMs: TRANSITION_FADE_IN_MS, fadeOutMs: TRANSITION_FADE_OUT_MS };
}

/**
 * Anti-flicker rules:
 * - hidden → visible only once the transition has lasted SHOW_DELAY (never for instant switches)
 * - visible → leaving only when settling/idle/error-dismissed AND min visible time elapsed
 * - leaving → finish after the fade-out duration
 * Errors are shown immediately (they need Retry / Dismiss).
 */
export function decideOverlayTiming(input: OverlayTimingInput): OverlayTimingDecision {
  const { phase, nowMs, startedAtMs, shownAtMs, stage, reducedMotion } = input;
  const { fadeInMs, fadeOutMs } = fadeDurations(reducedMotion);
  const done = phase === "settling" || phase === "idle";

  if (stage === "leaving") {
    if (phase !== "idle" && phase !== "settling" && phase !== "error") {
      // A newer switch restarted while fading out: bring the overlay back.
      return { stage: "visible", nextCheckInMs: null, finish: false, fadeMs: fadeInMs };
    }
    return { stage: "leaving", nextCheckInMs: null, finish: false, fadeMs: fadeOutMs };
  }

  if (stage === "hidden") {
    if (phase === "idle") {
      return { stage: "hidden", nextCheckInMs: null, finish: false, fadeMs: fadeInMs };
    }
    if (phase === "error") {
      return { stage: "visible", nextCheckInMs: null, finish: false, fadeMs: fadeInMs };
    }
    const elapsed = nowMs - startedAtMs;
    if (done) {
      // Finished before it was ever shown: stay hidden (instant/cached switch).
      return { stage: "hidden", nextCheckInMs: null, finish: true, fadeMs: fadeInMs };
    }
    if (elapsed >= TRANSITION_SHOW_DELAY_MS) {
      return { stage: "visible", nextCheckInMs: null, finish: false, fadeMs: fadeInMs };
    }
    return {
      stage: "hidden",
      nextCheckInMs: TRANSITION_SHOW_DELAY_MS - elapsed,
      finish: false,
      fadeMs: fadeInMs,
    };
  }

  // stage === "visible"
  if (phase === "error") {
    return { stage: "visible", nextCheckInMs: null, finish: false, fadeMs: fadeInMs };
  }
  if (!done) {
    return { stage: "visible", nextCheckInMs: null, finish: false, fadeMs: fadeInMs };
  }
  const visibleFor = shownAtMs == null ? TRANSITION_MIN_VISIBLE_MS : nowMs - shownAtMs;
  if (visibleFor >= TRANSITION_MIN_VISIBLE_MS) {
    return { stage: "leaving", nextCheckInMs: null, finish: false, fadeMs: fadeOutMs };
  }
  return {
    stage: "visible",
    nextCheckInMs: TRANSITION_MIN_VISIBLE_MS - visibleFor,
    finish: false,
    fadeMs: fadeInMs,
  };
}

export function phaseReadout(
  phase: SystemTransitionPhase,
  systemName: string,
  statusDetail?: string | null
): string {
  switch (phase) {
    case "switching":
      return statusDetail?.trim() || "Loading orbital bodies…";
    case "building-scene":
      return "Building orbits…";
    case "settling":
      return "Framing system…";
    case "error":
      return `Couldn't load ${systemName}`;
    case "idle":
    default:
      return "";
  }
}
