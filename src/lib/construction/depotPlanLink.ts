/**
 * Plan 75 (M75.4 / M75.5 / D8) — pure depot-to-plan link badge & candidate helpers.
 *
 * For depot observed assets (`kind === "depot"` with a `marketId`):
 * - `IN PLAN` strictly reflects a real `depot.planId` pointing to an existing plan.
 * - A name-only match on an unlinked depot yields `SUGGESTED LINK` with that plan preselected.
 * For non-depot observed assets (stations, settlements, installations), keeps the
 * existing normalized name-match `IN PLAN` display.
 */

import {
  stripConstructionPrefix,
  type ConstructionPlanItem,
  type ObservedBodyAsset,
} from "../trailblazers/planner";
import type { ActiveDepot } from "../types";

export type AssetPlanBadgeState =
  | { kind: "in_plan"; plan: ConstructionPlanItem | null }
  | { kind: "suggested_link"; plan: ConstructionPlanItem }
  | { kind: "none" };

export function normalizePlanLinkName(name: string | null | undefined): string {
  if (!name) return "";
  return stripConstructionPrefix(name).trim().toLowerCase();
}

export interface DepotLinkResolution {
  badge: AssetPlanBadgeState;
  /** Eligible unlinked plans on the same body and slot kind for manual linking. */
  linkablePlans: ConstructionPlanItem[];
  /** Suggested plan id (preselected in the manual link dropdown when available). */
  suggestedPlanId: string | null;
}

export function resolveObservedAssetPlanLink(
  asset: ObservedBodyAsset,
  bodyPlans: readonly ConstructionPlanItem[],
  allDepots: readonly ActiveDepot[],
  planById: ReadonlyMap<string, ConstructionPlanItem>,
  plannedCleanNames: ReadonlySet<string>
): DepotLinkResolution {
  const isDepot = asset.kind === "depot" && asset.marketId != null;

  if (!isDepot) {
    const matched = plannedCleanNames.has(normalizePlanLinkName(asset.cleanName));
    return {
      badge: matched ? { kind: "in_plan", plan: null } : { kind: "none" },
      linkablePlans: [],
      suggestedPlanId: null,
    };
  }

  const depot = allDepots.find((d) => d.marketId === asset.marketId) ?? null;
  const linkedPlan =
    depot?.planId && planById.has(depot.planId)
      ? planById.get(depot.planId)!
      : null;

  if (linkedPlan) {
    return {
      badge: { kind: "in_plan", plan: linkedPlan },
      linkablePlans: [],
      suggestedPlanId: null,
    };
  }

  // Plans already linked to a different depot cannot be reused (D2: 1-to-1)
  const usedPlanIds = new Set<string>();
  for (const d of allDepots) {
    if (d.planId && d.marketId !== asset.marketId) {
      usedPlanIds.add(d.planId);
    }
  }

  const linkablePlans = bodyPlans.filter(
    (p) => p.slotKind === asset.slotKind && !usedPlanIds.has(p.id)
  );

  const normAsset = normalizePlanLinkName(asset.cleanName);
  const nameMatches = linkablePlans.filter(
    (p) => normAsset !== "" && normalizePlanLinkName(p.customName) === normAsset
  );
  const suggestedPlan = nameMatches.length === 1 ? nameMatches[0] : null;

  if (suggestedPlan) {
    return {
      badge: { kind: "suggested_link", plan: suggestedPlan },
      linkablePlans,
      suggestedPlanId: suggestedPlan.id,
    };
  }

  return {
    badge: { kind: "none" },
    linkablePlans,
    suggestedPlanId: null,
  };
}
