import type {
  GalacticNode,
  GalaxyJournalContext,
  RecentJumpRecord,
} from "./types";

function hexToInt(hex: string): number {
  return parseInt(hex.replace(/^#/, ""), 16);
}

const ECONOMY_HEX: Readonly<Record<string, string>> = {
  refinery: "#D99B38",
  industrial: "#E07A3F",
  extraction: "#A87C56",
  "high tech": "#3B9EFF",
  hightech: "#3B9EFF",
  military: "#F04E5E",
  agriculture: "#4FB39A",
  tourism: "#C084FC",
  service: "#6CC6FF",
  terraforming: "#2DD4BF",
  colony: "#94A3B8",
  none: "#475569",
};

const SECURITY_HEX: Readonly<Record<string, string>> = {
  high: "#4FB39A",
  medium: "#6CC6FF",
  low: "#F5B841",
  anarchy: "#F04E5E",
  "un-policed": "#F04E5E",
  lawless: "#F04E5E",
};

const POWERPLAY_HEX: Readonly<Record<string, string>> = {
  "edmund mahon": "#4FB39A",
  "nakato kaine": "#34D399",
  "aisling duval": "#6CC6FF",
  "arissa lavigny-duval": "#A78BFA",
  "denton patreus": "#38BDF8",
  "zemina torval": "#93C5FD",
  "felicia winters": "#F59E0B",
  "jerome archer": "#F04E5E",
  "li yong-rui": "#3B9EFF",
  "pranav antal": "#E879F9",
  "yuri grom": "#FB923C",
  "archon delaine": "#EF4444",
};

export function resolveEconomyColorInt(economy: string | null | undefined): number {
  const key = (economy ?? "").trim().toLowerCase();
  return hexToInt(ECONOMY_HEX[key] ?? "#64748B");
}

export function resolveSecurityColorInt(security: string | null | undefined): number {
  const raw = (security ?? "").trim().toLowerCase();
  if (!raw) return hexToInt("#64748B");
  for (const [k, hex] of Object.entries(SECURITY_HEX)) {
    if (raw.includes(k)) return hexToInt(hex);
  }
  return hexToInt("#64748B");
}

export function resolvePowerplayColorInt(
  power: string | null | undefined
): number {
  const key = (power ?? "").trim().toLowerCase();
  if (!key) return hexToInt("#475569");
  return hexToInt(POWERPLAY_HEX[key] ?? "#E879F9");
}

export interface JournalOverlayOptions {
  showVisited?: boolean;
  showShip?: boolean;
  showMissions?: boolean;
  showParkedAssets?: boolean;
}

/**
 * Enriches existing plotted nodes (squadron systems, etc.) with real local journal
 * metadata (security, allegiance, Powerplay, visit count, live ship, mission counts,
 * parked assets) and appends strictly real journal nodes for systems not already plotted.
 */
export function mergeJournalOverlaysIntoNodes(
  baseNodes: readonly GalacticNode[],
  journalCtx: GalaxyJournalContext | null | undefined,
  opts: JournalOverlayOptions = {}
): GalacticNode[] {
  if (!journalCtx) return [...baseNodes];

  const visitedByAddr = new Map(
    journalCtx.visitedSystems.map((v) => [v.systemAddress, v])
  );
  const visitedByName = new Map(
    journalCtx.visitedSystems.map((v) => [v.name.toLowerCase(), v])
  );
  const missionsByName = new Map(
    journalCtx.activeMissionTargets.map((m) => [m.systemName.toLowerCase(), m])
  );
  const assetsByName = new Map<string, string[]>();
  for (const a of journalCtx.parkedAssets) {
    const key = a.systemName.toLowerCase();
    const list = assetsByName.get(key) ?? [];
    list.push(a.kind === "carrier" ? `FC ${a.label}` : a.label);
    assetsByName.set(key, list);
  }

  const shipAddr = journalCtx.liveShip?.systemAddress ?? null;
  const shipNameLower = journalCtx.liveShip?.systemName.toLowerCase() ?? null;

  const existingAddrs = new Set<number>();
  const existingNames = new Set<string>();

  const enriched: GalacticNode[] = baseNodes.map((node) => {
    if (node.systemAddress != null) existingAddrs.add(node.systemAddress);
    existingNames.add(node.name.toLowerCase());

    const v =
      (node.systemAddress != null ? visitedByAddr.get(node.systemAddress) : undefined) ??
      visitedByName.get(node.name.toLowerCase());
    const m = missionsByName.get(node.name.toLowerCase());
    const assets = assetsByName.get(node.name.toLowerCase());
    const hasLiveShip = Boolean(
      journalCtx.liveShip &&
        ((shipAddr && node.systemAddress === shipAddr) ||
          (shipNameLower && node.name.toLowerCase() === shipNameLower))
    );

    if (!v && !m && !assets && !hasLiveShip) return node;
    return {
      ...node,
      primaryEconomy: node.primaryEconomy || v?.economy || undefined,
      allegiance: v?.allegiance ?? node.allegiance ?? null,
      security: v?.security ?? node.security ?? null,
      controllingPower: v?.controllingPower ?? node.controllingPower ?? null,
      powerplayState: v?.powerplayState ?? node.powerplayState ?? null,
      visitCount: v?.visitCount ?? node.visitCount,
      lastVisitedAt: v?.lastVisitedAt ?? node.lastVisitedAt ?? null,
      hasLiveShip,
      missionCount: m?.missionCount ?? node.missionCount,
      missionTitles: m?.sampleTitles ?? node.missionTitles,
      assetLabels: assets ?? node.assetLabels,
    };
  });

  // Live Ship node if commander is currently in a system outside existing plotted nodes
  if (opts.showShip !== false && journalCtx.liveShip) {
    const ls = journalCtx.liveShip;
    const alreadyPresent =
      (ls.systemAddress > 0 && existingAddrs.has(ls.systemAddress)) ||
      existingNames.has(ls.systemName.toLowerCase());
    if (!alreadyPresent) {
      const v = visitedByAddr.get(ls.systemAddress) ?? visitedByName.get(ls.systemName.toLowerCase());
      existingAddrs.add(ls.systemAddress);
      existingNames.add(ls.systemName.toLowerCase());
      enriched.push({
        id: `ship:${ls.systemAddress || ls.systemName}`,
        kind: "my_ship",
        systemAddress: ls.systemAddress || null,
        name: ls.systemName,
        posLy: ls.posLy,
        isHome: false,
        hydrated: false,
        overseenFaction: v?.controllingFaction ?? undefined,
        primaryEconomy: v?.economy ?? undefined,
        population: v?.population,
        allegiance: v?.allegiance ?? null,
        security: v?.security ?? null,
        controllingPower: v?.controllingPower ?? null,
        powerplayState: v?.powerplayState ?? null,
        visitCount: v?.visitCount,
        lastVisitedAt: v?.lastVisitedAt ?? ls.updatedAt,
        hasLiveShip: true,
        missionCount: missionsByName.get(ls.systemName.toLowerCase())?.missionCount,
        missionTitles: missionsByName.get(ls.systemName.toLowerCase())?.sampleTitles,
        assetLabels: assetsByName.get(ls.systemName.toLowerCase()),
      });
    }
  }

  // Active mission target systems outside already-plotted nodes
  if (opts.showMissions) {
    for (const m of journalCtx.activeMissionTargets) {
      const key = m.systemName.toLowerCase();
      if (existingNames.has(key) || (m.systemAddress != null && existingAddrs.has(m.systemAddress))) {
        continue;
      }
      if (m.systemAddress != null) existingAddrs.add(m.systemAddress);
      existingNames.add(key);
      const v = visitedByName.get(key);
      enriched.push({
        id: `mission:${m.systemAddress ?? m.systemName}`,
        kind: "mission_target",
        systemAddress: m.systemAddress ?? null,
        name: m.systemName,
        posLy: m.posLy,
        isHome: false,
        hydrated: false,
        overseenFaction: m.factions[0] ?? v?.controllingFaction ?? undefined,
        primaryEconomy: v?.economy ?? undefined,
        security: v?.security ?? null,
        controllingPower: v?.controllingPower ?? null,
        missionCount: m.missionCount,
        missionTitles: m.sampleTitles,
      });
    }
  }

  // Parked Fleet Carriers / Hangar Ships outside already-plotted nodes
  if (opts.showParkedAssets) {
    for (const a of journalCtx.parkedAssets) {
      const key = a.systemName.toLowerCase();
      if (existingNames.has(key) || (a.systemAddress != null && existingAddrs.has(a.systemAddress))) {
        continue;
      }
      if (a.systemAddress != null) existingAddrs.add(a.systemAddress);
      existingNames.add(key);
      enriched.push({
        id: `asset:${a.systemAddress ?? a.systemName}`,
        kind: "parked_asset",
        systemAddress: a.systemAddress ?? null,
        name: a.systemName,
        posLy: a.posLy,
        isHome: false,
        hydrated: false,
        assetLabels: assetsByName.get(key) ?? [a.label],
      });
    }
  }

  // Visited Systems outside already-plotted nodes
  if (opts.showVisited) {
    for (const v of journalCtx.visitedSystems) {
      const key = v.name.toLowerCase();
      if (existingAddrs.has(v.systemAddress) || existingNames.has(key)) continue;
      existingAddrs.add(v.systemAddress);
      existingNames.add(key);
      enriched.push({
        id: `visited:${v.systemAddress}`,
        kind: "visited_system",
        systemAddress: v.systemAddress,
        name: v.name,
        posLy: v.posLy,
        isHome: false,
        hydrated: false,
        overseenFaction: v.controllingFaction ?? undefined,
        primaryEconomy: v.economy ?? undefined,
        population: v.population,
        allegiance: v.allegiance ?? null,
        security: v.security ?? null,
        controllingPower: v.controllingPower ?? null,
        powerplayState: v.powerplayState ?? null,
        visitCount: v.visitCount,
        lastVisitedAt: v.lastVisitedAt,
      });
    }
  }

  return enriched;
}

/** Pairs consecutive chronological jumps with distinct coordinates into 3D trail segments. */
export function buildRecentJumpTrailSegments(
  recentJumps: readonly RecentJumpRecord[]
): Array<[[number, number, number], [number, number, number]]> {
  const segs: Array<[[number, number, number], [number, number, number]]> = [];
  for (let i = 0; i + 1 < recentJumps.length; i++) {
    const a = recentJumps[i].posLy;
    const b = recentJumps[i + 1].posLy;
    const dx = a[0] - b[0];
    const dy = a[1] - b[1];
    const dz = a[2] - b[2];
    if (dx * dx + dy * dy + dz * dz < 1e-4) continue;
    segs.push([a, b]);
  }
  return segs;
}
