/**
 * Plan 29 — Relic Core resource budget while Elite Dangerous is running.
 * Pure, framework-free mirrors of the Rust decisions in
 * src-tauri/src/ai_core/resource_budget.rs so the UI and Vitest share one contract.
 */

export const DEFAULT_IDLE_UNLOAD_MINUTES = 10;
export const DEFAULT_VRAM_FLOOR_MIB = 2048;
export const QUERY_CANCELLED_MESSAGE = "Nadir query cancelled by commander.";

/** Default sidecar threads: leave at least half the logical cores (minimum 2) for the game. */
export function defaultThreadCap(logicalCores: number): number {
  const cores = Math.max(1, Math.floor(logicalCores || 1));
  const reservedForGame = Math.max(2, Math.floor(cores / 2));
  return Math.max(1, cores - reservedForGame);
}

/** null / 0 / undefined override means automatic. */
export function resolveThreadCap(logicalCores: number, overrideThreads?: number | null): number {
  const cores = Math.max(1, Math.floor(logicalCores || 1));
  if (overrideThreads != null && overrideThreads >= 1) {
    return Math.max(1, Math.min(cores, Math.floor(overrideThreads)));
  }
  return defaultThreadCap(cores);
}

export type ComputeMode = "cpu" | "vulkan";

export interface ComputeDecision {
  effectiveMode: ComputeMode;
  reason: string;
}

/** Vulkan is kept unless Elite is running and free VRAM is below the floor (or unknown). */
export function decideComputeMode(
  requested: string,
  eliteRunning: boolean,
  freeVramMib: number | null,
  vramFloorMib: number = DEFAULT_VRAM_FLOOR_MIB
): ComputeDecision {
  if (requested !== "vulkan") return { effectiveMode: "cpu", reason: "CPU mode selected" };
  if (!eliteRunning) {
    return { effectiveMode: "vulkan", reason: "Vulkan offload (Elite Dangerous not running)" };
  }
  if (freeVramMib == null) {
    return {
      effectiveMode: "cpu",
      reason: "CPU fallback: free VRAM could not be sampled while Elite Dangerous is running",
    };
  }
  if (freeVramMib >= vramFloorMib) {
    return {
      effectiveMode: "vulkan",
      reason: "Vulkan offload (" + freeVramMib + " MiB VRAM free >= " + vramFloorMib + " MiB floor)",
    };
  }
  return {
    effectiveMode: "cpu",
    reason:
      "CPU fallback: only " +
      freeVramMib +
      " MiB VRAM free while Elite Dangerous is running (floor " +
      vramFloorMib +
      " MiB)",
  };
}

export interface IdleCheck {
  enabled: boolean;
  running: boolean;
  starting: boolean;
  inFlightQueries: number;
  idleUnloadMinutes: number;
  idleSeconds: number | null;
}

/** Idle unload never runs in Zero-AI Mode, during startup, mid-reply, or when set to 0 (off). */
export function shouldIdleUnload(c: IdleCheck): boolean {
  if (!c.enabled || !c.running || c.starting || c.inFlightQueries > 0) return false;
  if (c.idleUnloadMinutes <= 0 || c.idleSeconds == null) return false;
  return c.idleSeconds >= c.idleUnloadMinutes * 60;
}

/** The next query may restart an idle-unloaded sidecar only while Nadir is opted in. */
export function idleRestartAllowed(
  enabled: boolean,
  idleUnloaded: boolean,
  manuallyStopped: boolean,
  starting: boolean
): boolean {
  return enabled && idleUnloaded && !manuallyStopped && !starting;
}

export type GameActivity = "closed" | "docked" | "active" | "combat";

const FLAG_DOCKED = 1 << 0;
const FLAG_IN_DANGER = 1 << 22;

export function classifyGameActivity(
  eliteRunning: boolean,
  statusFlags: number | null,
  telemetryMode?: string | null
): GameActivity {
  if (!eliteRunning) return "closed";
  if (statusFlags != null) {
    if ((statusFlags & FLAG_IN_DANGER) !== 0) return "combat";
    if ((statusFlags & FLAG_DOCKED) !== 0) return "docked";
    return "active";
  }
  return telemetryMode === "docked" ? "docked" : "active";
}

/** Plan 34 sleep-time compute runs only when Nadir is on, memory is fine, and game is closed/docked. */
export function backgroundComputeAllowed(
  enabled: boolean,
  activity: GameActivity,
  memoryPressure: boolean
): boolean {
  return enabled && !memoryPressure && (activity === "closed" || activity === "docked");
}

export function shouldTeardownVoice(enabled: boolean, memoryPressure: boolean): boolean {
  return !enabled || memoryPressure;
}

export function voiceRestartAllowed(enabled: boolean, memoryPressure: boolean): boolean {
  return enabled && !memoryPressure;
}

export interface SidecarStateSource {
  enabled: boolean;
  running: boolean;
  starting?: boolean;
  idleUnloaded?: boolean;
  manuallyStopped?: boolean;
  runtimeState?: string;
}

export type SidecarDisplayState =
  | "off"
  | "running"
  | "starting"
  | "unloaded_idle"
  | "stopped"
  | "standby";

export function sidecarDisplayState(s: SidecarStateSource | null | undefined): SidecarDisplayState {
  if (!s || !s.enabled) return "off";
  if (s.running) return "running";
  if (s.starting) return "starting";
  if (s.manuallyStopped) return "stopped";
  if (s.idleUnloaded) return "unloaded_idle";
  return "standby";
}

export function sidecarDisplayLabel(state: SidecarDisplayState): string {
  switch (state) {
    case "running":
      return "RUNNING";
    case "starting":
      return "VERIFYING SHA-256 & STARTING...";
    case "unloaded_idle":
      return "UNLOADED (IDLE) · RESTARTS ON NEXT PROMPT";
    case "stopped":
      return "STOPPED";
    case "standby":
      return "STANDBY (0 PROCESSES)";
    default:
      return "OFF (ZERO-AI MODE)";
  }
}

/** Chat should send to the sidecar when it is running OR idle-unloaded (backend restarts it). */
export function shouldQuerySidecar(s: SidecarStateSource | null | undefined): boolean {
  if (!s || !s.enabled) return false;
  if (s.running) return true;
  return idleRestartAllowed(s.enabled, Boolean(s.idleUnloaded), Boolean(s.manuallyStopped), Boolean(s.starting));
}

export function isCancelledQueryError(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err ?? "");
  return text.includes(QUERY_CANCELLED_MESSAGE) || /query cancelled/i.test(text);
}
