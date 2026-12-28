import type { SystemBody } from "../types";

export interface OrreryLane {
  id: string;
  title: string;
  subtitle: string;
  anchorBody: SystemBody;
  directChildren: SystemBody[];
  layout: "standard" | "horizontal_moons";
}

export interface OrreryGroup {
  id: string;
  title: string;
  subtitle: string;
  lanes: OrreryLane[];
  /** When true, pair the first two lanes side-by-side (e.g. Star B + Circumbinary BC) on xl screens. */
  pairTopTwo?: boolean;
}

export interface OrreryTopology {
  primaryStarId: number;
  byId: Map<number, SystemBody>;
  childrenMap: Map<number, SystemBody[]>;
  items: Array<
    | { kind: "lane"; lane: OrreryLane }
    | { kind: "group"; group: OrreryGroup }
  >;
  allLaneIds: string[];
  landableCount: number;
  ringedCount: number;
  barycentreCount: number;
}

export function stripSystemPrefix(name: string, systemName: string): string {
  const escaped = systemName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const trimmed = name.replace(new RegExp(`^${escaped}\\s*`, "i"), "").trim();
  return trimmed || name;
}

function collectSubtreePhysical(
  rootId: number,
  childrenMap: Map<number, SystemBody[]>,
  byId: Map<number, SystemBody>,
  visited = new Set<number>()
): SystemBody[] {
  if (visited.has(rootId)) return [];
  visited.add(rootId);
  const out: SystemBody[] = [];
  const root = byId.get(rootId);
  if (root && root.bodyType !== "Barycentre") {
    out.push(root);
  }
  for (const child of childrenMap.get(rootId) ?? []) {
    out.push(...collectSubtreePhysical(child.bodyId, childrenMap, byId, visited));
  }
  return out;
}

function subtreeHasStars(
  nodeId: number,
  childrenMap: Map<number, SystemBody[]>,
  byId: Map<number, SystemBody>,
  visited = new Set<number>()
): boolean {
  if (visited.has(nodeId)) return false;
  visited.add(nodeId);
  const node = byId.get(nodeId);
  if (node?.bodyType === "Star") return true;
  for (const ch of childrenMap.get(nodeId) ?? []) {
    if (subtreeHasStars(ch.bodyId, childrenMap, byId, visited)) return true;
  }
  return false;
}

function formatLsSpan(bodies: readonly SystemBody[]): string {
  const dists = bodies
    .map((b) => b.distanceToArrivalLs)
    .filter((d): d is number => d != null && Number.isFinite(d));
  if (dists.length === 0) return "";
  const min = Math.round(Math.min(...dists));
  const max = Math.round(Math.max(...dists));
  if (max - min < 5) return `~${min.toLocaleString()} LS`;
  return `${min.toLocaleString()} – ${max.toLocaleString()} LS`;
}

function shouldUseHorizontalMoons(
  directChildren: readonly SystemBody[],
  childrenMap: Map<number, SystemBody[]>
): boolean {
  if (directChildren.length === 0 || directChildren.length > 4) return false;
  let maxMoons = 0;
  for (const ch of directChildren) {
    if (ch.bodyType === "Barycentre") continue;
    const moons = childrenMap.get(ch.bodyId) ?? [];
    if (moons.length > maxMoons) maxMoons = moons.length;
  }
  return maxMoons >= 4;
}

function buildStarLane(
  star: SystemBody,
  systemName: string,
  childrenMap: Map<number, SystemBody[]>,
  byId: Map<number, SystemBody>
): OrreryLane {
  const directChildren = (childrenMap.get(star.bodyId) ?? []).filter(
    (c) => !subtreeHasStars(c.bodyId, childrenMap, byId)
  );
  const subtree = collectSubtreePhysical(star.bodyId, childrenMap, byId);
  const landables = subtree.filter((b) => b.landable).length;
  const span = formatLsSpan(subtree);
  const shortStar = stripSystemPrefix(star.name, systemName);
  const starClass = star.subType ? ` (${star.subType})` : "";
  const parts = [
    span,
    `${Math.max(0, subtree.length - 1)} bodies`,
    landables > 0 ? `${landables} landable` : null,
  ].filter(Boolean);

  return {
    id: `star_${star.bodyId}`,
    title:
      shortStar === star.name
        ? `${star.name}${starClass}`
        : `Star ${shortStar}${starClass}`,
    subtitle: parts.join(" · "),
    anchorBody: star,
    directChildren,
    layout: shouldUseHorizontalMoons(directChildren, childrenMap)
      ? "horizontal_moons"
      : "standard",
  };
}

function collectStarGroupLanes(
  bary: SystemBody,
  systemName: string,
  childrenMap: Map<number, SystemBody[]>,
  byId: Map<number, SystemBody>,
  visited = new Set<number>()
): OrreryLane[] {
  if (visited.has(bary.bodyId)) return [];
  visited.add(bary.bodyId);

  const children = childrenMap.get(bary.bodyId) ?? [];
  const starLikeChildren: SystemBody[] = [];
  const circumbinaryChildren: SystemBody[] = [];

  for (const ch of children) {
    if (subtreeHasStars(ch.bodyId, childrenMap, byId)) {
      starLikeChildren.push(ch);
    } else {
      circumbinaryChildren.push(ch);
    }
  }

  const memberStarLanes: OrreryLane[] = [];
  for (const ch of starLikeChildren) {
    if (ch.bodyType === "Star") {
      memberStarLanes.push(buildStarLane(ch, systemName, childrenMap, byId));
    } else if (ch.bodyType === "Barycentre") {
      memberStarLanes.push(
        ...collectStarGroupLanes(ch, systemName, childrenMap, byId, visited)
      );
    }
  }

  const circLane: OrreryLane | null =
    circumbinaryChildren.length > 0
      ? (() => {
          const allCircPhysical = circumbinaryChildren.flatMap((c) =>
            collectSubtreePhysical(c.bodyId, childrenMap, byId)
          );
          const span = formatLsSpan(allCircPhysical);
          const firstShort = stripSystemPrefix(
            circumbinaryChildren[0].name,
            systemName
          );
          const prefixMatch = /^([A-Z]{2,4})\b/.exec(firstShort);
          const clusterLabel = prefixMatch
            ? `Cluster ${prefixMatch[1]}`
            : `Barycentre #${bary.bodyId}`;
          const parts = [
            span,
            `${circumbinaryChildren.length} circumbinary ${circumbinaryChildren.length === 1 ? "body" : "bodies"}`,
            `${allCircPhysical.length} total worlds`,
          ].filter(Boolean);
          return {
            id: `circ_${bary.bodyId}`,
            title: `${clusterLabel} · Circumbinary Orbits`,
            subtitle: parts.join(" · "),
            anchorBody: bary,
            directChildren: circumbinaryChildren,
            layout: shouldUseHorizontalMoons(circumbinaryChildren, childrenMap)
              ? "horizontal_moons"
              : "standard",
          };
        })()
      : null;

  // Order cleanly: first star, circumbinary lane (if any) side-by-side, then remaining stars
  if (circLane && memberStarLanes.length >= 2) {
    return [memberStarLanes[0], circLane, ...memberStarLanes.slice(1)];
  }
  return circLane ? [...memberStarLanes, circLane] : memberStarLanes;
}

/**
 * Recursively builds a topology-agnostic 2D Orrery layout for any Elite Dangerous star system
 * (single-star, binary, trinary like HIP 88323, or arbitrary multi-barycentre trees like HIP 88536).
 */
export function buildOrreryTopology(
  bodies: readonly SystemBody[],
  systemName: string
): OrreryTopology {
  const byId = new Map<number, SystemBody>();
  for (const b of bodies) {
    byId.set(b.bodyId, b);
  }

  const ROOT_KEY = -1;
  const childrenMap = new Map<number, SystemBody[]>();
  for (const b of bodies) {
    const pid =
      b.parentId === b.bodyId || !byId.has(b.parentId) ? ROOT_KEY : b.parentId;
    const list = childrenMap.get(pid) ?? [];
    list.push(b);
    childrenMap.set(pid, list);
  }
  for (const list of childrenMap.values()) {
    list.sort((a, b) => {
      const sa = a.semiMajorAxisM ?? Number.MAX_SAFE_INTEGER;
      const sb = b.semiMajorAxisM ?? Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      const da = a.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER;
      const db = b.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER;
      if (da !== db) return da - db;
      return a.bodyId - b.bodyId;
    });
  }

  const stars = bodies.filter((b) => b.bodyType === "Star");
  const primaryStar =
    [...stars].sort(
      (a, b) =>
        (a.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER) -
          (b.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER) ||
        a.bodyId - b.bodyId
    )[0] ??
    bodies.find((b) => b.bodyType !== "Barycentre") ??
    bodies[0];
  const primaryStarId = primaryStar?.bodyId ?? 1;

  // Root nodes: parentId === 0 or whose parent is missing from byId
  const roots = bodies
    .filter((b) => b.parentId === 0 || b.parentId === b.bodyId || !byId.has(b.parentId))
    .sort((a, b) => {
      const aPrimary = a.bodyId === primaryStarId ? 0 : 1;
      const bPrimary = b.bodyId === primaryStarId ? 0 : 1;
      if (aPrimary !== bPrimary) return aPrimary - bPrimary;
      const da = a.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER;
      const db = b.distanceToArrivalLs ?? Number.MAX_SAFE_INTEGER;
      if (da !== db) return da - db;
      return a.bodyId - b.bodyId;
    });

  const items: OrreryTopology["items"] = [];
  const coveredBodyIds = new Set<number>();

  const markCovered = (lane: OrreryLane) => {
    coveredBodyIds.add(lane.anchorBody.bodyId);
    for (const ch of lane.directChildren) {
      for (const b of collectSubtreePhysical(ch.bodyId, childrenMap, byId)) {
        coveredBodyIds.add(b.bodyId);
      }
      coveredBodyIds.add(ch.bodyId);
    }
  };

  for (const root of roots) {
    if (root.bodyType === "Star") {
      const lane = buildStarLane(root, systemName, childrenMap, byId);
      markCovered(lane);
      items.push({ kind: "lane", lane });
    } else if (
      root.bodyType === "Barycentre" &&
      subtreeHasStars(root.bodyId, childrenMap, byId)
    ) {
      coveredBodyIds.add(root.bodyId);
      const lanes = collectStarGroupLanes(root, systemName, childrenMap, byId);
      if (lanes.length === 1) {
        markCovered(lanes[0]);
        items.push({ kind: "lane", lane: lanes[0] });
      } else if (lanes.length > 1) {
        const subPhysical = collectSubtreePhysical(root.bodyId, childrenMap, byId);
        const starNames = subPhysical
          .filter((b) => b.bodyType === "Star")
          .map((s) => stripSystemPrefix(s.name, systemName));
        const span = formatLsSpan(subPhysical);
        const groupLabel =
          starNames.length >= 2
            ? `Stellar Sub-System ${starNames.join("")}`
            : `Stellar Barycentre #${root.bodyId}`;
        for (const l of lanes) markCovered(l);
        items.push({
          kind: "group",
          group: {
            id: `bary_${root.bodyId}`,
            title: `${groupLabel} · Barycentre #${root.bodyId}`,
            subtitle: span ? `(${span})` : "",
            lanes,
            pairTopTwo: lanes.length >= 2 && lanes[1].id.startsWith("circ_"),
          },
        });
      }
    }
  }

  // Fallback for any orphaned non-star root bodies (e.g. rogue planets or partial Spansh dumps)
  const orphans = roots.filter(
    (r) => r.bodyType !== "Star" && !coveredBodyIds.has(r.bodyId)
  );
  if (orphans.length > 0) {
    const anchor = primaryStar ?? orphans[0];
    const orphanLane: OrreryLane = {
      id: "unparented_bodies",
      title: `${systemName} · Additional Bodies`,
      subtitle: `${orphans.length} bodies`,
      anchorBody: anchor,
      directChildren: orphans.filter((o) => o.bodyId !== anchor.bodyId),
      layout: "standard",
    };
    if (orphanLane.directChildren.length > 0 || items.length === 0) {
      items.push({ kind: "lane", lane: orphanLane });
    }
  }

  const allLaneIds: string[] = [];
  for (const item of items) {
    if (item.kind === "lane") {
      allLaneIds.push(item.lane.id);
    } else {
      for (const l of item.group.lanes) allLaneIds.push(l.id);
    }
  }

  return {
    primaryStarId,
    byId,
    childrenMap,
    items,
    allLaneIds,
    landableCount: bodies.filter((b) => b.landable).length,
    ringedCount: bodies.filter((b) => b.rings.length > 0).length,
    barycentreCount: bodies.filter((b) => b.bodyType === "Barycentre").length,
  };
}
