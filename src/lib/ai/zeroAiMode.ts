import type { NavSection } from "../types";

/**
 * Plan 35 M35.1 — Zero-AI Mode contract helpers (pure, framework-free so Vitest can cover them).
 *
 * The master switch is the existing per-account opt-in `aiCoreStatus.enabled`
 * (fallback `snapshot.aiCoreEnabled`), persisted by the backend `setAiCoreEnabled`
 * command and OFF by default. There is deliberately no second flag.
 */

/** View shown instead of the Nadir (`relic`) tab while Zero-AI Mode is active. */
export const ZERO_AI_FALLBACK_VIEW: NavSection = "map3d";

export interface AiFlagSource {
  aiCoreStatus?: { enabled: boolean } | null;
  snapshot?: { aiCoreEnabled?: boolean } | null;
}

/** Resolves the master Nadir opt-in flag. Unknown state counts as OFF (Zero-AI Mode). */
export function resolveAiEnabled(source: AiFlagSource): boolean {
  return source.aiCoreStatus?.enabled ?? source.snapshot?.aiCoreEnabled ?? false;
}

/** True when the shell is in Zero-AI Mode (Nadir disabled). */
export function isZeroAiMode(source: AiFlagSource): boolean {
  return !resolveAiEnabled(source);
}

/** Redirects the Nadir tab to a non-AI view while Zero-AI Mode is active; other views pass through. */
export function redirectViewForAiState(view: NavSection, aiEnabled: boolean): NavSection {
  return view === "relic" && !aiEnabled ? ZERO_AI_FALLBACK_VIEW : view;
}

/**
 * Settings > AI Core (Nadir) is listed in every build, release included, because it holds the
 * master Zero-AI Mode switch. It is the single place AI is mentioned while Nadir is off.
 */
export function shouldListAiCoreSettingsTab(): boolean {
  return true;
}
