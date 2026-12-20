import {
  CATEGORY_PRIORITY_ORDER,
  ED_COMMODITY_CATALOG,
  classifyCommodity,
  type EdCommodityMeta,
} from "../commodities/catalog";
import type { ActiveDepot, FleetCarrier } from "../types";

export const TRAILBLAZER_COMMODITIES: readonly EdCommodityMeta[] =
  ED_COMMODITY_CATALOG.commodities.filter((c) => c.trailblazersUsed);

export const TRAILBLAZER_CATEGORIES: readonly string[] = (() => {
  const present = new Set(TRAILBLAZER_COMMODITIES.map((c) => c.category));
  return CATEGORY_PRIORITY_ORDER.filter((cat) => present.has(cat));
})();

/** Quick economy presets for assigning categories to a carrier based on supply station type. */
export const CARRIER_ECONOMY_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  categories: readonly string[];
}> = [
  {
    id: "refinery",
    label: "Refinery",
    categories: ["Metals", "Industrial Materials"],
  },
  {
    id: "industrial",
    label: "Industrial",
    categories: ["Industrial Materials", "Machinery", "Chemicals"],
  },
  {
    id: "hightech",
    label: "High Tech",
    categories: ["Technology", "Medicines", "Consumer Items"],
  },
  {
    id: "agri_support",
    label: "Agri / Support",
    categories: ["Foods", "Textiles", "Chemicals", "Weapons"],
  },
];

/**
 * Relative Trailblazers haulage weights (sum ≈ 25,000 t for Standard 25k Reserve preset).
 * Derived from typical Coriolis / Surface Port / Hub build manifests so standing backfill
 * mirrors real HIP 88323 consumption ratios.
 */
const BASE_25K_PAR_WEIGHTS: Record<string, number> = {
  steel: 6000,
  titanium: 4500,
  aluminium: 4200,
  cmmcomposite: 3600,
  liquidoxygen: 1800,
  ceramiccomposites: 1000,
  polymers: 800,
  insulatingmembrane: 550,
  water: 600,
  semiconductors: 300,
  superconductors: 300,
  computercomponents: 250,
  powergenerators: 200,
  waterpurifiers: 200,
  copper: 400,
  fruitandvegetables: 200,
  foodcartridges: 200,
  medicaldiagnosticequipment: 150,
  nonlethalweapons: 100,
  surfacestabilisers: 350,
  structuralregulators: 300,
  buildingfabricators: 250,
  thermalcoolingunits: 150,
  microcontrollers: 150,
  emergencyPowerCells: 100,
  bioreducinglichen: 100,
  hazardousenvironmentsuits: 100,
};

/** Generates a complete Trailblazers par-level map scaled to `targetTotalTons` (e.g. 25,000 or 60,000). */
export function buildDefaultParTargets(
  targetTotalTons: 25_000 | 60_000
): Record<string, number> {
  const scale = targetTotalTons / 25_000;
  const out: Record<string, number> = {};
  for (const c of TRAILBLAZER_COMMODITIES) {
    const key = c.symbol.toLowerCase();
    const base = BASE_25K_PAR_WEIGHTS[key] ?? 50;
    // Round cleanly to nearest 25 t
    out[c.symbol] = Math.max(25, Math.round((base * scale) / 25) * 25);
  }
  return out;
}

export interface CarrierReserveCommodityRow {
  symbol: string;
  name: string;
  category: string;
  parTons: number;
  stagedOnCarrier: number;
  backfillNeeded: number;
  activeDepotNeed: number;
  immediatePullTons: number;
}

export interface CarrierBackfillReport {
  carrierMarketId: number;
  callsign: string;
  name: string;
  capacityTons: number;
  assignedCategories: string[];
  totalParTons: number;
  totalStagedRoleTons: number;
  totalBackfillNeeded: number;
  fillPct: number;
  overCapacityTons: number;
  offRoleTons: number;
  rows: CarrierReserveCommodityRow[];
}

export interface SystemBackfillSummary {
  carrierReports: CarrierBackfillReport[];
  unassignedCategories: string[];
  totalSystemPar: number;
  totalSystemStaged: number;
  totalSystemBackfill: number;
  /** How many tons of active HIP 88323 depot demand can be pulled immediately from parked carriers. */
  immediateDepotPullTons: number;
}

/**
 * Evaluates standing Trailblazers backfill reserves across all carriers by their
 * assigned ED commodity categories, even when 0 construction depots are active,
 * and cross-references immediate rotation pull against active depots.
 */
export function evaluateCarrierBackfill(
  carriers: readonly FleetCarrier[],
  depots: readonly ActiveDepot[],
  roleAssignments: Record<number, string[]>,
  parTargets: Record<string, number>,
  defaultCapTons = 25_000
): SystemBackfillSummary {
  // Active depot remaining demand by symbol
  const activeNeedBySym = new Map<string, number>();
  for (const d of depots) {
    if (d.complete || d.failed) continue;
    for (const r of d.resources) {
      const rem = Math.max(0, r.required - r.provided);
      if (rem > 0) {
        activeNeedBySym.set(r.symbol, (activeNeedBySym.get(r.symbol) ?? 0) + rem);
      }
    }
  }

  const claimedCategories = new Set<string>();
  const carrierReports: CarrierBackfillReport[] = [];
  let immediateDepotPullTons = 0;

  for (const c of carriers) {
    const assigned = (roleAssignments[c.marketId] ?? []).filter((cat) =>
      TRAILBLAZER_CATEGORIES.includes(cat)
    );
    const assignedSet = new Set(assigned);
    for (const cat of assigned) claimedCategories.add(cat);

    // Map carrier cargo by symbol
    const stockBySym = new Map<string, number>();
    let offRoleTons = 0;
    for (const item of c.cargo) {
      const qty = Math.max(item.qty, item.forSale);
      if (qty <= 0) continue;
      stockBySym.set(item.symbol, (stockBySym.get(item.symbol) ?? 0) + qty);
      if (assignedSet.size > 0) {
        const meta = classifyCommodity(item.symbol, item.name);
        if (!assignedSet.has(meta.category)) {
          offRoleTons += qty;
        }
      }
    }

    const rows: CarrierReserveCommodityRow[] = [];
    let totalParTons = 0;
    let totalStagedRoleTons = 0;
    let totalBackfillNeeded = 0;

    for (const meta of TRAILBLAZER_COMMODITIES) {
      if (!assignedSet.has(meta.category)) continue;
      const parTons = Math.max(0, parTargets[meta.symbol] ?? 0);
      const stagedOnCarrier = stockBySym.get(meta.symbol) ?? 0;
      const backfillNeeded = Math.max(0, parTons - stagedOnCarrier);
      const activeDepotNeed = activeNeedBySym.get(meta.symbol) ?? 0;
      const immediatePullTons = Math.min(stagedOnCarrier, activeDepotNeed);

      if (parTons === 0 && stagedOnCarrier === 0 && activeDepotNeed === 0) {
        continue;
      }

      totalParTons += parTons;
      totalStagedRoleTons += Math.min(stagedOnCarrier, parTons > 0 ? parTons : stagedOnCarrier);
      totalBackfillNeeded += backfillNeeded;
      immediateDepotPullTons += immediatePullTons;

      rows.push({
        symbol: meta.symbol,
        name: meta.name,
        category: meta.category,
        parTons,
        stagedOnCarrier,
        backfillNeeded,
        activeDepotNeed,
        immediatePullTons,
      });
    }

    rows.sort(
      (a, b) =>
        b.backfillNeeded - a.backfillNeeded ||
        b.parTons - a.parTons ||
        a.name.localeCompare(b.name)
    );

    const capacityTons = c.totalCapacity && c.totalCapacity > 0 ? c.totalCapacity : defaultCapTons;
    const fillPct =
      totalParTons > 0
        ? Math.min(100, Math.round((totalStagedRoleTons / totalParTons) * 100))
        : 0;
    const overCapacityTons = Math.max(0, totalParTons - capacityTons);

    carrierReports.push({
      carrierMarketId: c.marketId,
      callsign: c.callsign,
      name: c.name || c.callsign,
      capacityTons,
      assignedCategories: assigned,
      totalParTons,
      totalStagedRoleTons,
      totalBackfillNeeded,
      fillPct,
      overCapacityTons,
      offRoleTons,
      rows,
    });
  }

  const unassignedCategories = TRAILBLAZER_CATEGORIES.filter(
    (cat) => !claimedCategories.has(cat)
  );

  const totalSystemPar = carrierReports.reduce((a, r) => a + r.totalParTons, 0);
  const totalSystemStaged = carrierReports.reduce(
    (a, r) => a + r.totalStagedRoleTons,
    0
  );
  const totalSystemBackfill = carrierReports.reduce(
    (a, r) => a + r.totalBackfillNeeded,
    0
  );

  return {
    carrierReports,
    unassignedCategories,
    totalSystemPar,
    totalSystemStaged,
    totalSystemBackfill,
    immediateDepotPullTons,
  };
}
