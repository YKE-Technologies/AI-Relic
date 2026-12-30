/**
 * Plan 82 (M82.2): Regional Macroeconomics — Leontief Input-Output Matrix,
 * Herfindahl-Hirschman Index (HHI), Marginal Build Impact ("Rival Zaonce"),
 * and Fleet Carrier Tariff / Break-Even Modeler.
 */

import type { ManagedSystem } from "../types";

export const CORE_ECONOMY_TIERS = [
  "Extraction",
  "Refinery",
  "Industrial",
  "High Tech",
  "Agriculture",
  "Military",
  "Service",
] as const;

export type CoreEconomyTier = (typeof CORE_ECONOMY_TIERS)[number];

/**
 * Simplified Leontief technical coefficient matrix A[producer][consumer]:
 * represents how strongly each downstream economy depends on upstream tiers
 * in Elite Dangerous's commodity production graph.
 */
const LEONTIEF_DEMAND_WEIGHTS: Record<
  CoreEconomyTier,
  Partial<Record<CoreEconomyTier, number>>
> = {
  Extraction: { Refinery: 0.75, Industrial: 0.35, "High Tech": 0.15 },
  Refinery: { Industrial: 0.85, "High Tech": 0.45, Military: 0.3 },
  Industrial: { "High Tech": 0.65, Agriculture: 0.35, Extraction: 0.3, Military: 0.4 },
  "High Tech": { Military: 0.55, Service: 0.35, Industrial: 0.25 },
  Agriculture: { Service: 0.65, Industrial: 0.2, Extraction: 0.2, Military: 0.2 },
  Military: { Service: 0.2 },
  Service: {},
};

export interface RegionalEconomyTierRow {
  tier: CoreEconomyTier;
  systemCount: number;
  sharePct: number;
  populationSum: number;
  upstreamDemandPressure: number;
  netBalanceIndex: number; // positive = net exporter surplus, negative = import bottleneck
  status: "surplus" | "balanced" | "bottleneck";
}

export interface MarginalBuildRecommendation {
  economy: CoreEconomyTier;
  currentSharePct: number;
  projectedSelfSufficiencyDeltaPct: number;
  rationale: string;
}

export interface RegionalMacroReport {
  scopeLabel: string;
  totalSystems: number;
  classifiedSystems: number;
  totalPopulation: number;
  hhi: number;
  hhiBand: "diversified" | "moderate" | "concentrated";
  selfSufficiencyPct: number;
  tiers: RegionalEconomyTierRow[];
  topRecommendations: MarginalBuildRecommendation[];
}

export interface CarrierTariffPlan {
  unitCostBasisCr: number;
  tritiumOverheadPerTonCr: number;
  upkeepOverheadPerTonCr: number;
  breakEvenSellPriceCr: number;
  targetSellPriceCr: number;
  grossSpreadPerTonCr: number;
  haulerPayPerTonCr: number;
  squadronBankNetPerTonCr: number;
  totalCampaignNetCredits: number;
  roicPct: number;
}

export function normalizeCoreEconomy(raw: string | null | undefined): CoreEconomyTier | null {
  if (!raw) return null;
  const l = raw.trim().toLowerCase();
  if (l.includes("extract")) return "Extraction";
  if (l.includes("refin")) return "Refinery";
  if (l.includes("industr")) return "Industrial";
  if (l.includes("high tech") || l.includes("hightech")) return "High Tech";
  if (l.includes("agricult")) return "Agriculture";
  if (l.includes("militar")) return "Military";
  if (l.includes("service") || l.includes("touris")) return "Service";
  return null;
}

export function evaluateRegionalMacroEconomy(
  systems: readonly ManagedSystem[],
  scopeLabel: string
): RegionalMacroReport {
  const counts = new Map<CoreEconomyTier, number>();
  const pops = new Map<CoreEconomyTier, number>();
  for (const t of CORE_ECONOMY_TIERS) {
    counts.set(t, 0);
    pops.set(t, 0);
  }

  let classifiedSystems = 0;
  let totalPopulation = 0;
  for (const s of systems) {
    const pop = Math.max(0, s.population ?? 0);
    totalPopulation += pop;
    const tier = normalizeCoreEconomy(s.primaryEconomy);
    if (tier) {
      classifiedSystems += 1;
      counts.set(tier, (counts.get(tier) ?? 0) + 1);
      pops.set(tier, (pops.get(tier) ?? 0) + pop);
    }
  }

  const denom = Math.max(1, classifiedSystems);
  let hhi = 0;
  for (const t of CORE_ECONOMY_TIERS) {
    const share = (counts.get(t) ?? 0) / denom;
    hhi += share * share;
  }
  const hhiBand: RegionalMacroReport["hhiBand"] =
    hhi > 0.35 ? "concentrated" : hhi > 0.24 ? "moderate" : "diversified";

  // Compute Leontief downstream demand pressure for each producer tier
  const tiers: RegionalEconomyTierRow[] = CORE_ECONOMY_TIERS.map((tier) => {
    const systemCount = counts.get(tier) ?? 0;
    const share = systemCount / denom;
    let demandPressure = 0;
    const weights = LEONTIEF_DEMAND_WEIGHTS[tier];
    for (const [consumer, weight] of Object.entries(weights) as Array<
      [CoreEconomyTier, number]
    >) {
      const cShare = (counts.get(consumer) ?? 0) / denom;
      demandPressure += cShare * weight;
    }
    // Baseline civic demand for High Tech, Agriculture, and Service scales with region size
    if (tier === "Agriculture" || tier === "High Tech" || tier === "Service") {
      demandPressure += 0.12;
    }
    const netBalanceIndex = Math.round((share - demandPressure) * 1000) / 1000;
    const status: RegionalEconomyTierRow["status"] =
      netBalanceIndex < -0.05
        ? "bottleneck"
        : netBalanceIndex > 0.08
          ? "surplus"
          : "balanced";

    return {
      tier,
      systemCount,
      sharePct: Math.round(share * 1000) / 10,
      populationSum: pops.get(tier) ?? 0,
      upstreamDemandPressure: Math.round(demandPressure * 1000) / 1000,
      netBalanceIndex,
      status,
    };
  });

  // Calibrated closed-loop self-sufficiency: fraction of regional Leontief demand met by internal production
  const computeCoveragePct = (tierShares: Map<CoreEconomyTier, number>): number => {
    let totalDemand = 0;
    let coveredDemand = 0;
    for (const tier of CORE_ECONOMY_TIERS) {
      const share = tierShares.get(tier) ?? 0;
      let demand = 0;
      const weights = LEONTIEF_DEMAND_WEIGHTS[tier];
      for (const [consumer, weight] of Object.entries(weights) as Array<
        [CoreEconomyTier, number]
      >) {
        demand += (tierShares.get(consumer) ?? 0) * weight;
      }
      if (tier === "Agriculture" || tier === "High Tech" || tier === "Service") {
        demand += 0.08;
      }
      totalDemand += demand;
      coveredDemand += Math.min(share, demand);
    }
    if (totalDemand <= 0) return 0;
    return Math.max(0, Math.min(99, Math.round((coveredDemand / totalDemand) * 100)));
  };

  const baseShares = new Map<CoreEconomyTier, number>();
  for (const t of CORE_ECONOMY_TIERS) {
    baseShares.set(t, (counts.get(t) ?? 0) / denom);
  }
  const selfSufficiencyPct =
    classifiedSystems === 0 ? 0 : computeCoveragePct(baseShares);

  // Simulate adding a focused +4% regional cluster shift (e.g. 5-6 new ports) per candidate tier
  const topRecommendations: MarginalBuildRecommendation[] = [...tiers]
    .filter((t) => t.tier !== "Service")
    .map((row) => {
      const simCounts = new Map(counts);
      const bump = Math.max(1, Math.round(denom * 0.06));
      simCounts.set(row.tier, (simCounts.get(row.tier) ?? 0) + bump);
      const simDenom = denom + bump;
      const simShares = new Map<CoreEconomyTier, number>();
      for (const t of CORE_ECONOMY_TIERS) {
        simShares.set(t, (simCounts.get(t) ?? 0) / simDenom);
      }
      const deltaPct = Math.max(1, computeCoveragePct(simShares) - selfSufficiencyPct);
      const rationale =
        row.status === "bottleneck"
          ? `${row.tier} is under-represented (${row.sharePct}%) relative to downstream regional demand; building T2/T3 ${row.tier} ports closes internal supply leakage.`
          : `Expanding ${row.tier} (${row.sharePct}% share) balances regional HHI and deepens internal bilateral trade corridors.`;
      return {
        economy: row.tier,
        currentSharePct: row.sharePct,
        projectedSelfSufficiencyDeltaPct: deltaPct,
        netBalanceIndex: row.netBalanceIndex,
        rationale,
      };
    })
    .sort((a, b) => {
      if (b.projectedSelfSufficiencyDeltaPct !== a.projectedSelfSufficiencyDeltaPct) {
        return b.projectedSelfSufficiencyDeltaPct - a.projectedSelfSufficiencyDeltaPct;
      }
      return a.netBalanceIndex - b.netBalanceIndex;
    })
    .slice(0, 3)
    .map(({ netBalanceIndex: _ignored, ...rec }) => rec);

  return {
    scopeLabel,
    totalSystems: systems.length,
    classifiedSystems,
    totalPopulation,
    hhi: Math.round(hhi * 1000) / 1000,
    hhiBand,
    selfSufficiencyPct,
    tiers,
    topRecommendations,
  };
}

/**
 * Models true Fleet Carrier campaign unit economics including Tritium fuel burn
 * and amortized weekly carrier upkeep, splitting net spread into Hauler Pay vs
 * Squadron Bank Reserve.
 */
export function computeCarrierTariffPlan(input: {
  cargoTons: number;
  unitCostBasisCr: number;
  targetSellPriceCr: number;
  tritiumTonsUsed: number;
  tritiumPricePerTonCr: number;
  weeklyUpkeepCr: number;
  campaignDays: number;
  haulerSharePct: number; // 0..100
}): CarrierTariffPlan {
  const tons = Math.max(1, input.cargoTons);
  const tritiumOverheadPerTonCr =
    (Math.max(0, input.tritiumTonsUsed) * Math.max(0, input.tritiumPricePerTonCr)) / tons;
  const upkeepOverheadPerTonCr =
    (Math.max(0, input.weeklyUpkeepCr) * (Math.max(0, input.campaignDays) / 7)) / tons;

  const breakEvenSellPriceCr = Math.round(
    input.unitCostBasisCr + tritiumOverheadPerTonCr + upkeepOverheadPerTonCr
  );
  const grossSpreadPerTonCr = Math.round(
    input.targetSellPriceCr - breakEvenSellPriceCr
  );

  const clampedHaulerPct = Math.max(0, Math.min(100, input.haulerSharePct));
  const haulerPayPerTonCr =
    grossSpreadPerTonCr > 0
      ? Math.round((grossSpreadPerTonCr * clampedHaulerPct) / 100)
      : 0;
  const squadronBankNetPerTonCr = grossSpreadPerTonCr - haulerPayPerTonCr;
  const totalCampaignNetCredits = Math.round(squadronBankNetPerTonCr * tons);
  const investedCapital = Math.max(1, breakEvenSellPriceCr * tons);
  const roicPct =
    Math.round(((grossSpreadPerTonCr * tons) / investedCapital) * 1000) / 10;

  return {
    unitCostBasisCr: Math.round(input.unitCostBasisCr),
    tritiumOverheadPerTonCr: Math.round(tritiumOverheadPerTonCr),
    upkeepOverheadPerTonCr: Math.round(upkeepOverheadPerTonCr),
    breakEvenSellPriceCr,
    targetSellPriceCr: Math.round(input.targetSellPriceCr),
    grossSpreadPerTonCr,
    haulerPayPerTonCr,
    squadronBankNetPerTonCr,
    totalCampaignNetCredits,
    roicPct,
  };
}
