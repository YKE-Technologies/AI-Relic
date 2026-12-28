import type { NavRouteSnapshot } from "../types";
import type {
  GalacticLayer,
  GalacticLayerContext,
  GalacticLink,
} from "./types";

/**
 * Plan 42 M42.5: plotted-route overlay for Plan 39's GalacticLayer registry.
 *
 * Hops keep Elite left-handed galactic LY coordinates in `posLy`; the Galactic Map converts
 * them with `eliteLyToScene` -> (x, y, -z) relative to the scene centroid, same as stars.
 * Hops outside managed_systems still draw because StarPos comes from the game's NavRoute.json.
 */

export const PLOTTED_ROUTE_LAYER_ID = "plotted-route";
export const PLOTTED_ROUTE_COLOR = "#F0B44D";

export function buildPlottedRouteLinks(
  navRoute: NavRouteSnapshot | null | undefined
): GalacticLink[] {
  if (!navRoute || !navRoute.active) return [];
  const hops = navRoute.hops ?? [];
  const links: GalacticLink[] = [];
  for (let i = 0; i + 1 < hops.length; i++) {
    const a = hops[i];
    const b = hops[i + 1];
    if (!a?.starPos || !b?.starPos) continue;
    links.push({
      id: `route:${i}:${a.systemAddress}:${b.systemAddress}`,
      fromPosLy: [a.starPos[0], a.starPos[1], a.starPos[2]],
      toPosLy: [b.starPos[0], b.starPos[1], b.starPos[2]],
      kind: "route",
      colorHex: PLOTTED_ROUTE_COLOR,
      opacity: 0.85,
    });
  }
  return links;
}

/** Unique hop positions (Elite LY) for small route waypoint markers. */
export function plottedRouteHopPositions(
  navRoute: NavRouteSnapshot | null | undefined
): [number, number, number][] {
  if (!navRoute || !navRoute.active) return [];
  return (navRoute.hops ?? [])
    .filter((h) => Array.isArray(h.starPos) && h.starPos.length >= 3)
    .map((h) => [h.starPos[0], h.starPos[1], h.starPos[2]] as [number, number, number]);
}

export const PLOTTED_ROUTE_LAYER: GalacticLayer = {
  id: PLOTTED_ROUTE_LAYER_ID,
  label: "Plotted Route",
  phase: 2,
  defaultVisible: true,
  renderOrder: 20,
  load: (ctx: GalacticLayerContext) => ({
    nodes: [],
    links: buildPlottedRouteLinks(ctx.navRoute),
  }),
};
