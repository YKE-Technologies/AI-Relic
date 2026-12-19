import { classifyCommodity } from "../commodities/catalog";
import { aggregateActiveDepots } from "../trailblazers/planner";
import type { ActiveDepot, FleetCarrier, SystemBody } from "../types";
import { distanceBetweenBodiesLs, propagateSystemAtEpoch } from "./kepler";

export interface TransitSamplePoint {
  epochS: number;
  offsetDays: number;
  distanceLs: number;
}

export interface TransitWindowAnalysis {
  fromBodyId: number;
  toBodyId: number;
  startEpochS: number;
  spanDays: number;
  currentLs: number;
  minLs: number;
  minEpochS: number;
  minOffsetDays: number;
  maxLs: number;
  maxEpochS: number;
  maxOffsetDays: number;
  meanLs: number;
  savingsLs: number;
  points: TransitSamplePoint[];
}

/**
 * Samples exact f64 Keplerian separation (in Light-Seconds) between two HIP 88323 bodies
 * over `spanDays` starting at `startEpochS` to surface optimal low-supercruise hauling windows.
 */
export function computeTransitWindowCurve(
  bodies: readonly SystemBody[],
  fromBodyId: number,
  toBodyId: number,
  startEpochS: number,
  spanDays = 14,
  samples = 72
): TransitWindowAnalysis | null {
  if (bodies.length === 0 || fromBodyId === toBodyId) return null;
  const count = Math.max(8, Math.min(240, Math.floor(samples)));
  const totalSec = Math.max(1, spanDays) * 86_400;

  const points: TransitSamplePoint[] = [];
  let minLs = Infinity;
  let minEpochS = startEpochS;
  let minOffsetDays = 0;
  let maxLs = -Infinity;
  let maxEpochS = startEpochS;
  let maxOffsetDays = 0;
  let sumLs = 0;

  for (let i = 0; i <= count; i++) {
    const frac = i / count;
    const epochS = startEpochS + frac * totalSec;
    const offsetDays = frac * spanDays;
    const positions = propagateSystemAtEpoch(bodies, epochS);
    const ls = distanceBetweenBodiesLs(positions, fromBodyId, toBodyId);
    if (ls === null) return null;

    points.push({ epochS, offsetDays, distanceLs: ls });
    sumLs += ls;
    if (ls < minLs) {
      minLs = ls;
      minEpochS = epochS;
      minOffsetDays = offsetDays;
    }
    if (ls > maxLs) {
      maxLs = ls;
      maxEpochS = epochS;
      maxOffsetDays = offsetDays;
    }
  }

  const currentLs = points[0]?.distanceLs ?? 0;
  const meanLs = sumLs / points.length;

  return {
    fromBodyId,
    toBodyId,
    startEpochS,
    spanDays,
    currentLs,
    minLs,
    minEpochS,
    minOffsetDays,
    maxLs,
    maxEpochS,
    maxOffsetDays,
    meanLs,
    savingsLs: Math.max(0, currentLs - minLs),
    points,
  };
}

export interface CarrierLoadoutLine {
  symbol: string;
  name: string;
  buyTons: number;
  netDeficit: number;
  haulerTrips: number;
  primaryEconomy: string;
}

export interface CarrierEconomyGroup {
  economy: string;
  totalTons: number;
  haulerTrips: number;
  items: CarrierLoadoutLine[];
}

export interface CarrierLoadoutPlan {
  maxCapacityTons: number;
  totalPackedTons: number;
  totalNetDeficitTons: number;
  overflowTons: number;
  totalHaulerTrips: number;
  shipCargoCapacity: number;
  groups: CarrierEconomyGroup[];
}

/**
 * Packs active HIP 88323 net deficits (minus staged carrier stock) into a Fleet Carrier
 * shopping manifest up to `maxCapacityTons` (default 25,000 t), grouped by producing economy
 * so haulers can park at minimal large-pad stations.
 */
export function buildCarrierLoadoutPlan(
  depots: readonly ActiveDepot[],
  carriers: readonly FleetCarrier[],
  shipCargoCapacity = 720,
  maxCapacityTons = 25_000
): CarrierLoadoutPlan {
  const safeCap = Math.max(16, Math.floor(shipCargoCapacity));
  const safeMax = Math.max(500, Math.floor(maxCapacityTons));

  const aggregated = aggregateActiveDepots(depots, carriers, new Map());
  const totalNetDeficitTons = aggregated.reduce((s, r) => s + r.netDeficit, 0);

  let remainingSpace = safeMax;
  const byEconomy = new Map<string, CarrierLoadoutLine[]>();
  let totalPackedTons = 0;

  for (const row of aggregated) {
    if (row.netDeficit <= 0 || remainingSpace <= 0) continue;
    const buyTons = Math.min(row.netDeficit, remainingSpace);
    remainingSpace -= buyTons;
    totalPackedTons += buyTons;

    const meta = classifyCommodity(row.symbol, row.name);
    const primaryEconomy = meta?.producedBy?.[0] ?? "General Market";

    const list = byEconomy.get(primaryEconomy) ?? [];
    list.push({
      symbol: row.symbol,
      name: row.name,
      buyTons,
      netDeficit: row.netDeficit,
      haulerTrips: Math.ceil(buyTons / safeCap),
      primaryEconomy,
    });
    byEconomy.set(primaryEconomy, list);
  }

  const groups: CarrierEconomyGroup[] = [...byEconomy.entries()]
    .map(([economy, items]) => {
      const totalTons = items.reduce((s, i) => s + i.buyTons, 0);
      return {
        economy,
        totalTons,
        haulerTrips: Math.ceil(totalTons / safeCap),
        items: items.sort((a, b) => b.buyTons - a.buyTons),
      };
    })
    .sort((a, b) => b.totalTons - a.totalTons);

  return {
    maxCapacityTons: safeMax,
    totalPackedTons,
    totalNetDeficitTons,
    overflowTons: Math.max(0, totalNetDeficitTons - totalPackedTons),
    totalHaulerTrips: Math.ceil(totalPackedTons / safeCap),
    shipCargoCapacity: safeCap,
    groups,
  };
}
