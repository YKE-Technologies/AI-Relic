/**
 * Plan 86 M86.1 — Compile-time build profile isolation.
 *
 * Main release builds (`rebuild-ai-relic.bat`) exclude BOTH Nadir (`ai-core`)
 * and the loopback Control Bridge (`dev-bridge`) at compile time so Vite
 * tree-shakes their UI chunks and Rust compiles out `ai_core` & `control_bridge`.
 *
 * - Main release (`tauri build`):            AI=off, Bridge=off (`main`)
 * - Local dev (`tauri dev`):                 AI=off, Bridge=on  (`dev`)
 * - Lab build (`--lab` / `--features lab`):  AI=on,  Bridge=on  (`lab`)
 */

export type AppBuildProfile = "main" | "dev" | "lab";

export interface BuildFlagEnv {
  DEV?: boolean;
  MODE?: string;
  VITE_ENABLE_AI_CORE?: string;
  VITE_ENABLE_DEV_BRIDGE?: string;
}

export interface ResolvedBuildFlags {
  aiCoreBuild: boolean;
  devBridgeBuild: boolean;
  profile: AppBuildProfile;
}

function isTruthyFlag(value: string | undefined): boolean {
  if (!value) return false;
  const norm = value.trim().toLowerCase();
  return norm === "1" || norm === "true" || norm === "yes" || norm === "on";
}

/** Pure resolver so unit tests can assert all 3 build profiles deterministically. */
export function resolveBuildFlags(env: BuildFlagEnv): ResolvedBuildFlags {
  const aiCoreBuild = isTruthyFlag(env.VITE_ENABLE_AI_CORE);
  const devBridgeBuild =
    Boolean(env.DEV) || isTruthyFlag(env.VITE_ENABLE_DEV_BRIDGE);
  const profile: AppBuildProfile =
    aiCoreBuild && devBridgeBuild
      ? "lab"
      : devBridgeBuild
        ? "dev"
        : "main";
  return { aiCoreBuild, devBridgeBuild, profile };
}

/** True ONLY when explicitly compiled with `VITE_ENABLE_AI_CORE=true` (lab builds). */
export const IS_AI_CORE_BUILD: boolean =
  typeof __AI_CORE_ENABLED__ !== "undefined"
    ? __AI_CORE_ENABLED__
    : resolveBuildFlags(
        typeof import.meta !== "undefined" && import.meta.env
          ? (import.meta.env as unknown as BuildFlagEnv)
          : {}
      ).aiCoreBuild;

/** True in `tauri dev` (`import.meta.env.DEV`) or when `VITE_ENABLE_DEV_BRIDGE=true`. */
export const IS_DEV_BRIDGE_BUILD: boolean =
  typeof __DEV_BRIDGE_ENABLED__ !== "undefined"
    ? __DEV_BRIDGE_ENABLED__
    : resolveBuildFlags(
        typeof import.meta !== "undefined" && import.meta.env
          ? (import.meta.env as unknown as BuildFlagEnv)
          : {}
      ).devBridgeBuild;

/** Active compile-time profile (`"main"` | `"dev"` | `"lab"`). */
export const APP_BUILD_PROFILE: AppBuildProfile =
  IS_AI_CORE_BUILD && IS_DEV_BRIDGE_BUILD
    ? "lab"
    : IS_DEV_BRIDGE_BUILD
      ? "dev"
      : "main";

export const BUILD_FLAGS: ResolvedBuildFlags = {
  aiCoreBuild: IS_AI_CORE_BUILD,
  devBridgeBuild: IS_DEV_BRIDGE_BUILD,
  profile: APP_BUILD_PROFILE,
};
