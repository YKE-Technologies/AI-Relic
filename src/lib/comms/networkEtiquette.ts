/**
 * Network Etiquette Helpers:
 * - Symmetric jitter on periodic polls and reconnect syncs to prevent multi-pilot
 *   thundering herds against YTEC Supabase or third-party community APIs.
 * - Offline & hidden/minimized-window throttling so idle background sessions stay quiet.
 */

export function computeJitteredDelayMs(
  baseMs: number,
  jitterFraction = 0.2,
  rng: () => number = Math.random
): number {
  const safeBase = Math.max(0, baseMs);
  const clampedFrac = Math.max(0, Math.min(0.9, jitterFraction));
  const spread = safeBase * clampedFrac;
  const offset = (rng() * 2 - 1) * spread;
  return Math.max(50, Math.round(safeBase + offset));
}

export interface BackgroundTickInput {
  online: boolean;
  visibilityState: DocumentVisibilityState | "visible" | "hidden";
  tickCount: number;
  /** Run only once every N ticks while the window is hidden/minimized (default 4). */
  hiddenMultiplier?: number;
}

export function shouldRunBackgroundNetworkTick({
  online,
  visibilityState,
  tickCount,
  hiddenMultiplier = 4,
}: BackgroundTickInput): boolean {
  if (!online) return false;
  if (visibilityState === "hidden") {
    const mult = Math.max(1, Math.floor(hiddenMultiplier));
    return tickCount % mult === 0;
  }
  return true;
}
