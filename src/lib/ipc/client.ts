import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { logSilentError } from "../diagnostics/errorReporter";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
export interface BuildCapabilities {
  aiCoreCompiled: boolean;
  devBridgeCompiled: boolean;
  debugBuild: boolean;
  buildProfile: "main" | "dev" | "lab";
}

export async function getBuildCapabilities(): Promise<BuildCapabilities> {
  if (!isTauriRuntime()) {
    return {
      aiCoreCompiled: false,
      devBridgeCompiled: Boolean(import.meta.env.DEV),
      debugBuild: Boolean(import.meta.env.DEV),
      buildProfile: import.meta.env.DEV ? "dev" : "main",
    };
  }
  return invokeTracked<BuildCapabilities>("get_build_capabilities");
}

const LOCAL_IPC_WARN_MS = 500;
const NETWORK_IPC_WARN_MS = 4000;

/**
 * Plan 88 M88.5: Network-bound sync & community lookup commands naturally take
 * 500–2500 ms depending on ISP latency; use a 4 s threshold so normal 15 s
 * presence heartbeats do not spam `app.log`.
 */
export const NETWORK_IPC_COMMANDS: ReadonlySet<string> = new Set([
  "sync_live_presence",
  "sync_global_state",
  "sync_ytec_territory",
  "sync_live_galnet",
  "sync_hip_88323_public_assets",
  "sync_npc_encounters",
  "query_commodity_sources",
  "query_multi_commodity_sources",
  "query_colony_reach_candidates",
  "probe_dynamic_system",
  "hydrate_region_systems",
  "import_all_controlled_systems",
  "refresh_active_system_astrometry",
  "refresh_frontier_carrier",
  "list_ytec_members_admin",
  "set_ytec_member_approval",
]);

export function slowIpcThresholdMs(cmd: string): number {
  return NETWORK_IPC_COMMANDS.has(cmd) ? NETWORK_IPC_WARN_MS : LOCAL_IPC_WARN_MS;
}

/**
 * Plan 52 F-13 + Plan 88 M88.5: centralized IPC wrapper measuring command latency
 * and recording slow calls (500 ms local / 4,000 ms network) or failures.
 */
export async function invokeTracked<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  try {
    const res = await tauriInvoke<T>(cmd, args);
    const elapsedMs = Math.round(
      (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
    );
    if (elapsedMs >= slowIpcThresholdMs(cmd) && cmd !== "log_frontend_diagnostic") {
      void tauriInvoke("log_frontend_diagnostic", {
        level: "WARN",
        scope: `ipc.${cmd}`,
        message: `Slow IPC call: ${cmd} (${elapsedMs} ms)`,
        elapsedMs,
      }).catch(() => {});
    }
    return res;
  } catch (err) {
    const elapsedMs = Math.round(
      (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
    );
    if (cmd !== "log_frontend_diagnostic") {
      logSilentError(`ipc.${cmd}`, err);
      void tauriInvoke("log_frontend_diagnostic", {
        level: "ERROR",
        scope: `ipc.${cmd}`,
        message: `IPC failed after ${elapsedMs} ms: ${err instanceof Error ? err.message : String(err)}`,
        elapsedMs,
      }).catch(() => {});
    }
    throw err;
  }
}


export const invoke = invokeTracked;
