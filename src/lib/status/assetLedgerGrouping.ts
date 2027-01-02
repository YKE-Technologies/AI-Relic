/**
 * Plan 112 M112.1 — Body-Grouped Architectural Manifest & 6-Stat Rollup Engine
 * for the System Asset Ledger.
 */

export interface AssetStatProfile {
  developmentLevel: number;
  techLevel: number;
  wealth: number;
  standardOfLiving: number;
  security: number;
  population: number;
}

export interface AssetLedgerRowLike {
  key: string;
  name: string;
  bodyId: number | null;
  slotKind: "orbital" | "surface" | string;
  origin: string;
  state: string;
  facilityKey: string;
  facilityName: string;
  stats: AssetStatProfile;
}

export type AssetGroupMode = "body" | "facility" | "flat";
export type AssetStatusFilter = "all" | "built" | "active" | "planned";

export interface AssetLedgerGroup<T extends AssetLedgerRowLike> {
  groupKey: string;
  label: string;
  bodyId: number | null;
  orbitalCount: number;
  surfaceCount: number;
  builtCount: number;
  totals: AssetStatProfile;
  rows: T[];
}

export function zeroAssetStats(): AssetStatProfile {
  return {
    developmentLevel: 0,
    techLevel: 0,
    wealth: 0,
    standardOfLiving: 0,
    security: 0,
    population: 0,
  };
}

export function addAssetStats(a: AssetStatProfile, b: AssetStatProfile): AssetStatProfile {
  return {
    developmentLevel: a.developmentLevel + b.developmentLevel,
    techLevel: a.techLevel + b.techLevel,
    wealth: a.wealth + b.wealth,
    standardOfLiving: a.standardOfLiving + b.standardOfLiving,
    security: a.security + b.security,
    population: a.population + b.population,
  };
}

export function groupAssetLedger<T extends AssetLedgerRowLike>(
  rows: readonly T[],
  resolveBodyLabel: (bodyId: number | null) => string,
  mode: AssetGroupMode,
  statusFilter: AssetStatusFilter,
  query: string
): AssetLedgerGroup<T>[] {
  const q = query.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    if (statusFilter !== "all" && row.state.toLowerCase() !== statusFilter) {
      return false;
    }
    if (q) {
      const bodyLabel = resolveBodyLabel(row.bodyId).toLowerCase();
      const hay = `${row.name} ${row.facilityName} ${bodyLabel} ${row.state} ${row.slotKind}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (mode === "flat") {
    if (filtered.length === 0) return [];
    let totals = zeroAssetStats();
    let orbitalCount = 0;
    let surfaceCount = 0;
    let builtCount = 0;
    for (const r of filtered) {
      totals = addAssetStats(totals, r.stats);
      if (r.slotKind === "orbital") orbitalCount++;
      else surfaceCount++;
      if (r.state === "built") builtCount++;
    }
    return [
      {
        groupKey: "all",
        label: `All Filtered Assets (${filtered.length})`,
        bodyId: null,
        orbitalCount,
        surfaceCount,
        builtCount,
        totals,
        rows: filtered,
      },
    ];
  }

  const map = new Map<string, AssetLedgerGroup<T>>();
  const order: string[] = [];

  for (const row of filtered) {
    const groupKey =
      mode === "body"
        ? row.bodyId != null
          ? `body:${row.bodyId}`
          : "body:unlinked"
        : `fac:${row.facilityName}`;
    const label =
      mode === "body" ? resolveBodyLabel(row.bodyId) : row.facilityName;

    let grp = map.get(groupKey);
    if (!grp) {
      grp = {
        groupKey,
        label,
        bodyId: mode === "body" ? row.bodyId : null,
        orbitalCount: 0,
        surfaceCount: 0,
        builtCount: 0,
        totals: zeroAssetStats(),
        rows: [],
      };
      map.set(groupKey, grp);
      order.push(groupKey);
    }

    grp.rows.push(row);
    grp.totals = addAssetStats(grp.totals, row.stats);
    if (row.slotKind === "orbital") grp.orbitalCount++;
    else grp.surfaceCount++;
    if (row.state === "built") grp.builtCount++;
  }

  return order.map((k) => map.get(k)!);
}
