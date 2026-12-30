/**
 * Plan 83 (M83.1): Pure Bidirectional Planning <-> Hauling Pipeline helpers.
 *
 * - Forward (Planning -> Hauling): derives `plan.status === "active"` blueprints
 *   that do not yet have a linked in-game `active_depots.plan_id`, with their
 *   pre-computed commodity manifest from `TrailblazersCatalog`. Once the beacon
 *   is dropped in-game and Plan 75 binds `depot.planId === plan.id`, the item
 *   automatically graduates out of the staged list so cargo is never double-counted.
 * - Reverse (Hauling -> Planning): identifies active observed depots with no
 *   `planId` link so commanders can adopt or bind them in Planning in one click.
 */

import type {
  ConstructionPlanItem,
  FacilityCommodityCost,
  TrailblazersCatalog,
} from "../trailblazers/planner";
import type { ActiveDepot, SystemBody } from "../types";

export interface StagedBlueprintAwaitingDepot {
  plan: ConstructionPlanItem;
  bodyName: string;
  facilityName: string;
  tier: 1 | 2 | 3 | null;
  economy: string | null;
  estimatedTons: number;
  topCommodities: FacilityCommodityCost[];
  allCommodities: FacilityCommodityCost[];
}

export function deriveStagedBlueprintsAwaitingDepot(
  plans: readonly ConstructionPlanItem[],
  depots: readonly ActiveDepot[],
  catalog: TrailblazersCatalog | null,
  bodies: readonly SystemBody[]
): StagedBlueprintAwaitingDepot[] {
  const linkedPlanIds = new Set<string>();
  for (const d of depots) {
    if (d.planId) linkedPlanIds.add(d.planId);
  }

  const bodyNameById = new Map<number, string>(
    bodies.map((b) => [b.bodyId, b.name])
  );
  const facByKey = new Map(
    (catalog?.facilities ?? []).map((f) => [f.key, f])
  );

  const out: StagedBlueprintAwaitingDepot[] = [];
  for (const plan of plans) {
    if (plan.status !== "active") continue;
    if (linkedPlanIds.has(plan.id)) continue;
    const fac = facByKey.get(plan.facilityKey);
    const allCommodities = [...(fac?.commodities ?? [])].sort(
      (a, b) => b.amount - a.amount
    );
    const estimatedTons =
      fac?.estimatedTons && fac.estimatedTons > 0
        ? fac.estimatedTons
        : allCommodities.reduce((sum, c) => sum + c.amount, 0);

    out.push({
      plan,
      bodyName: bodyNameById.get(plan.bodyId) ?? `Body #${plan.bodyId}`,
      facilityName: fac?.name ?? plan.facilityKey,
      tier: fac?.tier ?? null,
      economy: fac?.economy ?? null,
      estimatedTons,
      topCommodities: allCommodities.slice(0, 5),
      allCommodities,
    });
  }

  return out.sort((a, b) => {
    if (a.plan.priority !== b.plan.priority) {
      return a.plan.priority - b.plan.priority;
    }
    return a.bodyName.localeCompare(b.bodyName);
  });
}

export function findUnlinkedActiveDepots(
  depots: readonly ActiveDepot[]
): ActiveDepot[] {
  return depots.filter((d) => !d.complete && !d.failed && !d.planId);
}
