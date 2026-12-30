import type { NavSection } from "../types";
import { IS_AI_CORE_BUILD } from "../buildFlags";

/**
 * Plan 35 M35.1 + Plan 86 M86.1 — Zero-AI Mode & compile-time isolation helpers
 * (pure, framework-free so Vitest can cover both main-release and lab profiles).
 *
 * In main release builds (`IS_AI_CORE_BUILD === false`), Nadir is compiled out
 * completely: `resolveAiEnabled` is unconditionally false and Settings > AI Core
 * is never listed. In lab builds (`VITE_ENABLE_AI_CORE=true`), the per-account
 * opt-in `aiCoreStatus.enabled` (OFF by default) governs runtime activation.
 */

/** View shown instead of the Nadir (`relic`) tab while Zero-AI Mode is active. */
export const ZERO_AI_FALLBACK_VIEW: NavSection = "map3d";

export interface AiFlagSource {
  aiCoreStatus?: { enabled: boolean } | null;
  snapshot?: { aiCoreEnabled?: boolean } | null;
}

/** Resolves the master Nadir opt-in flag. Always false when AI Core is compiled out. */
export function resolveAiEnabled(
  source: AiFlagSource,
  aiCoreCompiled: boolean = IS_AI_CORE_BUILD
): boolean {
  if (!aiCoreCompiled) return false;
  return source.aiCoreStatus?.enabled ?? source.snapshot?.aiCoreEnabled ?? false;
}

/** True when the shell is in Zero-AI Mode (Nadir disabled or compiled out). */
export function isZeroAiMode(
  source: AiFlagSource,
  aiCoreCompiled: boolean = IS_AI_CORE_BUILD
): boolean {
  return !resolveAiEnabled(source, aiCoreCompiled);
}

/** Redirects the Nadir tab to a non-AI view while Zero-AI Mode is active; other views pass through. */
export function redirectViewForAiState(view: NavSection, aiEnabled: boolean): NavSection {
  return view === "relic" && !aiEnabled ? ZERO_AI_FALLBACK_VIEW : view;
}

/**
 * Plan 86 M86.1: Settings > AI Core (Nadir) is ONLY listed when the binary/bundle
 * was explicitly compiled with AI Core (`--lab` / `VITE_ENABLE_AI_CORE=true`).
 * Default main release builds omit AI settings completely.
 */
export function shouldListAiCoreSettingsTab(
  aiCoreCompiled: boolean = IS_AI_CORE_BUILD
): boolean {
  return aiCoreCompiled;
}
