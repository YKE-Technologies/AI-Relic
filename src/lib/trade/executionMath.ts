/**
 * Plan 82 (M82.2): Institutional Execution Microstructure & Risk Math.
 *
 * Implements real FinTech execution primitives mapped 1:1 to Elite Dangerous:
 * - Bulk Sales Tax safe-lot ceiling (Q_safe <= 0.25 * Demand) & slippage risk
 * - Fleet Carrier Smart Order Routing (SOR) multi-station split-unload solver
 * - Exponential Quote Staleness Decay: exp(-0.04 * ageHours)
 * - Daily BGS Tick Horizon (~19:00 UTC) warning
 * - Rebuy + Cargo Value-at-Risk (VaR)
 * - MeanPrice Z-Score anomaly tagging & Stock Drain Velocity (dStock/dt)
 */

import type { MarketTickRecord, TradeMarketQuote } from "../types";

export const BULK_TAX_SAFE_RATIO = 0.25;
export const STALENESS_DECAY_LAMBDA = 0.04;

export type BulkTaxRisk = "safe" | "caution" | "cliff";

export interface BulkTaxAssessment {
  safeLotTons: number;
  demandRatio: number;
  risk: BulkTaxRisk;
  /** Conservative effective sell price factor (1.0 when <= 25% demand). */
  effectivePriceMultiplier: number;
  effectiveSellPrice: number;
}

export interface SorUnloadTranche {
  marketId: number;
  stationName: string;
  systemName: string;
  padSize: string;
  demand: number;
  allocatedTons: number;
  sellPrice: number;
  grossRevenueCredits: number;
  netProfitCredits: number;
  confidence: number;
}

export interface SorUnloadPlan {
  commodityName: string;
  requestedTons: number;
  allocatedTons: number;
  unallocatedTons: number;
  weightedSellPrice: number;
  totalGrossCredits: number;
  totalNetProfitCredits: number;
  tranches: SorUnloadTranche[];
}

export interface DrainVelocityEstimate {
  tonsPerHour: number;
  hoursToDepletion: number | null;
  sampleCount: number;
}

export type MispricingSignal = "buy_zone" | "sell_spike" | "fair";

export function assessBulkSalesTax(
  cargoTons: number,
  demand: number,
  headlineSellPrice: number
): BulkTaxAssessment {
  const q = Math.max(0, cargoTons);
  const d = Math.max(0, demand);
  if (d <= 0) {
    return {
      safeLotTons: 0,
      demandRatio: q > 0 ? 1 : 0,
      risk: q > 0 ? "cliff" : "safe",
      effectivePriceMultiplier: q > 0 ? 0.72 : 1,
      effectiveSellPrice: Math.round(headlineSellPrice * (q > 0 ? 0.72 : 1)),
    };
  }

  const safeLotTons = Math.floor(d * BULK_TAX_SAFE_RATIO);
  const demandRatio = q / d;

  let risk: BulkTaxRisk = "safe";
  let effectivePriceMultiplier = 1.0;
  if (demandRatio > BULK_TAX_SAFE_RATIO) {
    risk = "cliff";
    // Conservative monotonic slippage penalty above the 25% bulk-tax cliff
    const excess = Math.min(1.0, (demandRatio - BULK_TAX_SAFE_RATIO) / 0.75);
    effectivePriceMultiplier = Math.max(0.65, 1.0 - 0.35 * excess);
  } else if (demandRatio > 0.18) {
    risk = "caution";
    effectivePriceMultiplier = 0.98;
  }

  return {
    safeLotTons,
    demandRatio,
    risk,
    effectivePriceMultiplier,
    effectiveSellPrice: Math.round(headlineSellPrice * effectivePriceMultiplier),
  };
}

export function computeQuoteConfidence(
  updatedAtIso: string | null | undefined,
  nowMs: number = Date.now()
): { ageHours: number; confidence: number } {
  if (!updatedAtIso) return { ageHours: 72, confidence: 0.05 };
  const ts = Date.parse(updatedAtIso);
  if (!Number.isFinite(ts)) return { ageHours: 72, confidence: 0.05 };
  const ageHours = Math.max(0, (nowMs - ts) / 3_600_000);
  const confidence = Math.max(
    0.05,
    Math.min(1.0, Math.exp(-STALENESS_DECAY_LAMBDA * ageHours))
  );
  return { ageHours, confidence };
}

/**
 * Daily Elite Dangerous BGS tick typically runs around 18:00–20:00 UTC (centered 19:00 UTC).
 */
export function computeBgsTickHorizon(nowMs: number = Date.now()): {
  hoursUntilTick: number;
  label: string;
  imminent: boolean;
} {
  const d = new Date(nowMs);
  const target = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    19,
    0,
    0
  );
  const nextTickMs = target > nowMs ? target : target + 86_400_000;
  const hoursUntilTick = Math.max(0, (nextTickMs - nowMs) / 3_600_000);
  const hrs = Math.floor(hoursUntilTick);
  const mins = Math.floor((hoursUntilTick - hrs) * 60);
  return {
    hoursUntilTick,
    label: `${hrs}h ${String(mins).padStart(2, "0")}m to BGS tick (~19:00 UTC)`,
    imminent: hoursUntilTick <= 2.5,
  };
}

export function computeRebuyCargoVar(input: {
  shipRebuyCredits: number;
  cargoCostCredits: number;
  security?: string | null;
}): number {
  const exposure = Math.max(0, input.shipRebuyCredits) + Math.max(0, input.cargoCostCredits);
  const sec = (input.security ?? "medium").toLowerCase();
  const tailProb = sec.includes("anarchy")
    ? 0.04
    : sec.includes("low")
      ? 0.02
      : sec.includes("high")
        ? 0.004
        : 0.01;
  return Math.round(exposure * tailProb);
}

/**
 * MeanPrice Z-Score proxy using a normalized 18% baseline commodity volatility band.
 */
export function computeMeanPriceZScore(quote: TradeMarketQuote): {
  zScore: number;
  pctVsMean: number;
  signal: MispricingSignal;
} {
  if (quote.meanPrice <= 0) return { zScore: 0, pctVsMean: 0, signal: "fair" };
  const hasActionableAsk = quote.stock >= 50 && quote.buyPrice > 0;
  const hasActionableBid = quote.demand >= 50 && quote.sellPrice > 0;
  if (!hasActionableAsk && !hasActionableBid) {
    return { zScore: 0, pctVsMean: 0, signal: "fair" };
  }

  // Use a realistic proportional volatility floor so low-value staples (Water, Food) never explode to +25 sigma.
  const sigma = Math.max(300, quote.meanPrice * 0.25);
  const refPrice = hasActionableAsk ? quote.buyPrice : quote.sellPrice;
  const zScore = Math.max(-8, Math.min(8, (refPrice - quote.meanPrice) / sigma));
  const pctVsMean = Math.round(((refPrice - quote.meanPrice) / quote.meanPrice) * 100);

  if (hasActionableAsk && pctVsMean <= -15 && zScore <= -0.8) {
    return { zScore, pctVsMean, signal: "buy_zone" };
  }
  if (hasActionableBid && pctVsMean >= 20 && zScore >= 0.8) {
    return { zScore, pctVsMean, signal: "sell_spike" };
  }
  return { zScore, pctVsMean, signal: "fair" };
}

export function computeStockDrainVelocity(
  ticks: readonly MarketTickRecord[],
  marketId: number,
  symbol: string
): DrainVelocityEstimate | null {
  const relevant = ticks
    .filter((t) => t.marketId === marketId && t.symbol === symbol)
    .map((t) => ({ stock: t.stock, ts: Date.parse(t.recordedAt) }))
    .filter((t) => Number.isFinite(t.ts))
    .sort((a, b) => a.ts - b.ts);

  if (relevant.length < 2) return null;
  const first = relevant[0];
  const last = relevant[relevant.length - 1];
  const dtHours = (last.ts - first.ts) / 3_600_000;
  if (dtHours < 0.02) return null;

  const deltaStock = last.stock - first.stock;
  const tonsPerHour = deltaStock / dtHours;
  const hoursToDepletion =
    tonsPerHour < -1 && last.stock > 0
      ? Math.max(0, last.stock / Math.abs(tonsPerHour))
      : null;

  return {
    tonsPerHour,
    hoursToDepletion,
    sampleCount: relevant.length,
  };
}

/**
 * Smart Order Routing (SOR) for Fleet Carrier bulk unloads:
 * Splits `requestedTons` across the highest-net-margin demand stations while
 * enforcing `allocated_i <= floor(0.25 * demand_i)` so ZERO tranches hit the
 * Bulk Sales Tax cliff.
 */
export function planSmartOrderUnload(input: {
  commoditySymbol: string;
  commodityName: string;
  requestedTons: number;
  unitCostBasisCr: number;
  padSize: "L" | "M";
  quotes: readonly TradeMarketQuote[];
  nowMs?: number;
}): SorUnloadPlan {
  const nowMs = input.nowMs ?? Date.now();
  const sym = input.commoditySymbol.trim().toLowerCase();

  const candidates = input.quotes
    .filter((q) => {
      if (q.symbol.toLowerCase() !== sym) return false;
      if (q.sellPrice <= 0 || q.demand <= 0) return false;
      if (input.padSize === "L" && q.padSize === "M") return false;
      return Math.floor(q.demand * BULK_TAX_SAFE_RATIO) > 0;
    })
    .map((q) => {
      const { confidence } = computeQuoteConfidence(q.updatedAt, nowMs);
      const safeCap = Math.floor(q.demand * BULK_TAX_SAFE_RATIO);
      const unitMargin = q.sellPrice - input.unitCostBasisCr;
      return {
        q,
        safeCap,
        confidence,
        unitMargin,
        score: unitMargin * (0.5 + 0.5 * confidence),
      };
    })
    .filter((c) => c.unitMargin > 0)
    .sort((a, b) => b.score - a.score);

  let remaining = Math.max(0, Math.round(input.requestedTons));
  const tranches: SorUnloadTranche[] = [];
  let totalGrossCredits = 0;
  let totalNetProfitCredits = 0;
  let allocatedTons = 0;

  for (const c of candidates) {
    if (remaining <= 0) break;
    const alloc = Math.min(remaining, c.safeCap);
    if (alloc <= 0) continue;
    const gross = alloc * c.q.sellPrice;
    const net = alloc * c.unitMargin;
    tranches.push({
      marketId: c.q.marketId,
      stationName: c.q.stationName || `Market #${c.q.marketId}`,
      systemName: c.q.systemName || "Unknown System",
      padSize: c.q.padSize,
      demand: c.q.demand,
      allocatedTons: alloc,
      sellPrice: c.q.sellPrice,
      grossRevenueCredits: Math.round(gross),
      netProfitCredits: Math.round(net),
      confidence: c.confidence,
    });
    allocatedTons += alloc;
    totalGrossCredits += gross;
    totalNetProfitCredits += net;
    remaining -= alloc;
  }

  return {
    commodityName: input.commodityName,
    requestedTons: Math.max(0, Math.round(input.requestedTons)),
    allocatedTons,
    unallocatedTons: remaining,
    weightedSellPrice:
      allocatedTons > 0 ? Math.round(totalGrossCredits / allocatedTons) : 0,
    totalGrossCredits: Math.round(totalGrossCredits),
    totalNetProfitCredits: Math.round(totalNetProfitCredits),
    tranches,
  };
}
