import type {
  ColonyReachCandidate,
  GalacticLayer,
  GalacticLink,
  GalacticNode,
} from "./types";

export const COLONY_REACH_LAYER_ID = "colony-reach";
export const COLONY_REACH_UNCOLONISED_COLOR = "#34D399";
export const COLONY_REACH_IN_PROGRESS_COLOR = "#F5B841";
export const COLONY_REACH_COLONISED_COLOR = "#64748B";

export function filterColonyReachCandidates(
  candidates: readonly ColonyReachCandidate[],
  opts: {
    uncolonizedOnly?: boolean;
    excludeAddresses?: ReadonlySet<number>;
  } = {}
): ColonyReachCandidate[] {
  return candidates.filter((c) => {
    if (opts.excludeAddresses?.has(c.systemAddress)) return false;
    if (opts.uncolonizedOnly && (c.isColonised || c.population > 0)) return false;
    return true;
  });
}

/**
 * Plan 50 Idea 1: Real-data Colony Reach GalacticLayer.
 * Plots verified Spansh / local systems inside the chosen expansion radius (default 15 LY),
 * deduplicated against already-plotted squadron systems, with zero hallucinated stars.
 */
export const COLONY_REACH_LAYER: GalacticLayer = {
  id: COLONY_REACH_LAYER_ID,
  label: "Colony Reach (15 LY)",
  phase: 2,
  defaultVisible: false,
  renderOrder: 25,
  load(ctx) {
    const reach = ctx.colonyReach;
    if (!reach || reach.candidates.length === 0) {
      return { nodes: [], links: [] };
    }
    const existingAddresses = new Set<number>(
      ctx.managedSystems.map((s) => s.systemAddress)
    );
    const filtered = filterColonyReachCandidates(reach.candidates, {
      uncolonizedOnly: ctx.colonyReachUncolonizedOnly,
      excludeAddresses: existingAddresses,
    });

    const nodes: GalacticNode[] = [];
    const links: GalacticLink[] = [];

    for (const c of filtered) {
      const id = `reach:${c.systemAddress}`;
      nodes.push({
        id,
        kind: "colony_reach",
        systemAddress: c.systemAddress,
        name: c.name,
        posLy: c.posLy,
        isHome: false,
        hydrated: false,
        overseenFaction: c.controllingFaction ?? undefined,
        population: c.population,
        primaryEconomy: c.primaryEconomy ?? undefined,
        bodyCount: c.bodyCount,
        distanceFromAnchorLy: c.distanceLy,
        isColonised: c.isColonised,
        isBeingColonised: c.isBeingColonised,
        readinessScore: c.readinessScore,
        starClass: c.starClass ?? null,
      });

      links.push({
        id: `reach-link:${c.systemAddress}`,
        fromPosLy: reach.anchorPosLy,
        toPosLy: c.posLy,
        kind: "colony_reach",
        colorHex: c.isColonised
          ? COLONY_REACH_COLONISED_COLOR
          : c.isBeingColonised
            ? COLONY_REACH_IN_PROGRESS_COLOR
            : COLONY_REACH_UNCOLONISED_COLOR,
        opacity: c.isColonised ? 0.18 : 0.35,
      });
    }

    return { nodes, links };
  },
};
