import { COLONY_REACH_LAYER } from "./colonyReachLayer";
import { buildSquadronNodes, SOL_ORIGIN_NODE } from "./model";
import { PLOTTED_ROUTE_LAYER } from "./routeLayer";
import type {
  GalacticLayer,
  GalacticLayerContext,
  GalacticLink,
  GalacticNode,
} from "./types";

/**
 * Extensible GalacticLayer registry (Plan 39 Section 4b).
 * Phase 1 registers strictly two layers: `origin-anchor` (Sol at 0,0,0) and
 * `squadron-systems` (imported managed_systems). Future layers (Plan 42 plotted-route,
 * Superpower HQs, Powerplay spheres, Local Group references) plug in via `registerLayer`.
 */
export class GalacticLayerRegistry {
  private layers = new Map<string, GalacticLayer>();

  registerLayer(layer: GalacticLayer): void {
    this.layers.set(layer.id, layer);
  }

  unregisterLayer(id: string): void {
    this.layers.delete(id);
  }

  listLayers(): GalacticLayer[] {
    return Array.from(this.layers.values()).sort(
      (a, b) => a.renderOrder - b.renderOrder || a.id.localeCompare(b.id)
    );
  }

  evaluate(
    ctx: GalacticLayerContext,
    visibilityOverride?: Readonly<Record<string, boolean>>
  ): {
    nodes: GalacticNode[];
    links: GalacticLink[];
    excludedUnknownCoords: string[];
    activeLayerIds: string[];
  } {
    const nodes: GalacticNode[] = [];
    const links: GalacticLink[] = [];
    const excludedUnknownCoords: string[] = [];
    const activeLayerIds: string[] = [];

    for (const layer of this.listLayers()) {
      const visible =
        visibilityOverride && layer.id in visibilityOverride
          ? visibilityOverride[layer.id]
          : layer.defaultVisible;
      if (!visible) continue;
      activeLayerIds.push(layer.id);
      const data = layer.load(ctx);
      nodes.push(...data.nodes);
      if (data.links) links.push(...data.links);
      if (data.excludedUnknownCoords) {
        excludedUnknownCoords.push(...data.excludedUnknownCoords);
      }
    }

    return { nodes, links, excludedUnknownCoords, activeLayerIds };
  }
}

export const ORIGIN_ANCHOR_LAYER: GalacticLayer = {
  id: "origin-anchor",
  label: "Sol Origin Anchor",
  phase: 1,
  defaultVisible: true,
  renderOrder: 0,
  load: () => ({
    nodes: [SOL_ORIGIN_NODE],
  }),
};

export const SQUADRON_SYSTEMS_LAYER: GalacticLayer = {
  id: "squadron-systems",
  label: "Squadron Systems",
  phase: 1,
  defaultVisible: true,
  renderOrder: 10,
  load: (ctx) => {
    const { nodes, excludedUnknownCoords } = buildSquadronNodes(
      ctx.managedSystems
    );
    return { nodes, excludedUnknownCoords };
  },
};

export function createDefaultGalacticLayerRegistry(): GalacticLayerRegistry {
  const reg = new GalacticLayerRegistry();
  reg.registerLayer(ORIGIN_ANCHOR_LAYER);
  reg.registerLayer(SQUADRON_SYSTEMS_LAYER);
  // Plan 50: real-data Colony Reach bubble (off by default, zero hallucinated stars).
  reg.registerLayer(COLONY_REACH_LAYER);
  // Plan 42: plotted route overlay (links only; returns nothing when no route is plotted).
  reg.registerLayer(PLOTTED_ROUTE_LAYER);
  return reg;
}

export const galacticLayerRegistry = createDefaultGalacticLayerRegistry();
