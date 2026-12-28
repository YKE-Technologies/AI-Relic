import type { ActiveDepot } from "../types";

export interface ConstructionCounts {
  activeDepots: number;
  plannedSlots: number;
  summaryLine: string;
}

export function formatConstructionCounts(
  activeDepots: number,
  plannedSlots: number
): string {
  const depotWord = activeDepots === 1 ? "active depot" : "active depots";
  const slotWord = plannedSlots === 1 ? "planned slot" : "planned slots";
  return `${activeDepots} ${depotWord} · ${plannedSlots} ${slotWord}`;
}

/**
 * Plan 55 M55.4 (D6): Shared active-depot and planned-slot counter used by both
 * Dashboard and Construction so their counts and plain-language labels never diverge.
 */
export function summarizeConstructionCounts(
  depots: readonly Pick<ActiveDepot, "complete" | "failed">[],
  plans: readonly unknown[]
): ConstructionCounts {
  const activeDepots = depots.filter((d) => !d.complete && !d.failed).length;
  const plannedSlots = plans.length;
  return {
    activeDepots,
    plannedSlots,
    summaryLine: formatConstructionCounts(activeDepots, plannedSlots),
  };
}
