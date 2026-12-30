import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assessBulkSalesTax,
  computeMeanPriceZScore,
  computeQuoteConfidence,
  computeStockDrainVelocity,
  planSmartOrderUnload,
} from "../executionMath";
import { findBestArbitrageCycles } from "../cycleRouter";
import {
  computeCarrierTariffPlan,
  evaluateRegionalMacroEconomy,
} from "../macroEconomy";
import {
  KNOWN_PAGE_SUB_TABS,
  VALID_NAV_SECTIONS,
} from "../../bridge/controlBridge";
import type {
  ManagedSystem,
  MarketTickRecord,
  TradeMarketQuote,
} from "../../types";

const REPO_ROOT = resolve(__dirname, "../../../..");

function makeQuote(overrides: Partial<TradeMarketQuote>): TradeMarketQuote {
  return {
    marketId: 1001,
    systemName: "HIP 88323",
    stationName: "YTEC Refinery",
    stationType: "Coriolis",
    padSize: "L",
    distanceLs: 450,
    posLy: [-253.4, 138.1, 47.3],
    symbol: "silver",
    name: "Silver",
    buyPrice: 28_000,
    sellPrice: 27_500,
    meanPrice: 36_000,
    stock: 15_000,
    demand: 0,
    stockBracket: 3,
    demandBracket: 0,
    producer: true,
    consumer: false,
    updatedAt: "2026-12-29T07:00:00Z",
    ...overrides,
  };
}

describe("Plan 82: FinTech Trade Desk, Carrier Treasury & Regional Macro Planner", () => {
  it("enforces Bulk Sales Tax safe-lot ceiling (Q <= 25% Demand) and SOR multi-station split unload", () => {
    const safe = assessBulkSalesTax(250, 1000, 50_000);
    expect(safe.risk).toBe("caution");
    expect(safe.safeLotTons).toBe(250);

    const cliff = assessBulkSalesTax(600, 1000, 50_000);
    expect(cliff.risk).toBe("cliff");
    expect(cliff.effectiveSellPrice).toBeLessThan(50_000);

    const quotes: TradeMarketQuote[] = [
      makeQuote({
        marketId: 1,
        stationName: "High Boom Hub",
        systemName: "HIP 88323",
        sellPrice: 52_000,
        demand: 4000, // safe cap = 1000t
        stock: 0,
      }),
      makeQuote({
        marketId: 2,
        stationName: "Secondary Exchange",
        systemName: "HIP 88536",
        sellPrice: 48_000,
        demand: 8000, // safe cap = 2000t
        stock: 0,
      }),
    ];

    const plan = planSmartOrderUnload({
      commoditySymbol: "silver",
      commodityName: "Silver",
      requestedTons: 2500,
      unitCostBasisCr: 30_000,
      padSize: "L",
      quotes,
      nowMs: Date.parse("2026-12-29T07:10:00Z"),
    });

    expect(plan.allocatedTons).toBe(2500);
    expect(plan.unallocatedTons).toBe(0);
    expect(plan.tranches).toHaveLength(2);
    expect(plan.tranches[0].allocatedTons).toBe(1000);
    expect(plan.tranches[1].allocatedTons).toBe(1500);
    expect(plan.totalNetProfitCredits).toBe(
      1000 * 22_000 + 1500 * 18_000
    );
  });

  it("computes staleness decay, MeanPrice Z-Score anomalies, and Stock Drain Velocity", () => {
    const now = Date.parse("2026-12-29T08:00:00Z");
    const fresh = computeQuoteConfidence("2026-12-29T07:45:00Z", now);
    const stale = computeQuoteConfidence("2026-12-27T08:00:00Z", now);
    expect(fresh.confidence).toBeGreaterThan(0.95);
    expect(stale.confidence).toBeLessThan(0.2);

    const buyAnomaly = computeMeanPriceZScore(
      makeQuote({ buyPrice: 12_000, meanPrice: 36_000, stock: 5000 })
    );
    expect(buyAnomaly.signal).toBe("buy_zone");

    // Zero-liquidity quotes must never trigger buy_zone or sell_spike anomalies
    const deadQuote = computeMeanPriceZScore(
      makeQuote({ buyPrice: 0, sellPrice: 1800, meanPrice: 500, stock: 0, demand: 0 })
    );
    expect(deadQuote.signal).toBe("fair");

    const ticks: MarketTickRecord[] = [
      {
        marketId: 1001,
        symbol: "steel",
        buyPrice: 4000,
        sellPrice: 3900,
        stock: 10_000,
        demand: 0,
        recordedAt: "2026-12-29T05:00:00Z",
      },
      {
        marketId: 1001,
        symbol: "steel",
        buyPrice: 4000,
        sellPrice: 3900,
        stock: 6_000,
        demand: 0,
        recordedAt: "2026-12-29T07:00:00Z",
      },
    ];
    const drain = computeStockDrainVelocity(ticks, 1001, "steel");
    expect(drain).not.toBeNull();
    expect(drain!.tonsPerHour).toBe(-2000);
    expect(drain!.hoursToDepletion).toBeCloseTo(3.0, 2);
  });

  it("finds physics-timed 2-hop arbitrage loops ranked by risk-adjusted Cr/hr", () => {
    const now = Date.parse("2026-12-29T07:10:00Z");
    const quotes: TradeMarketQuote[] = [
      makeQuote({
        marketId: 10,
        stationName: "Refinery A",
        systemName: "HIP 88323",
        posLy: [-253.4, 138.1, 47.3],
        symbol: "silver",
        name: "Silver",
        buyPrice: 30_000,
        stock: 12_000,
        demand: 0,
      }),
      makeQuote({
        marketId: 20,
        stationName: "High Tech B",
        systemName: "HIP 88536",
        posLy: [-249.1, 133.5, 52.0],
        symbol: "silver",
        name: "Silver",
        buyPrice: 0,
        sellPrice: 49_000,
        stock: 0,
        demand: 10_000,
      }),
      makeQuote({
        marketId: 20,
        stationName: "High Tech B",
        systemName: "HIP 88536",
        posLy: [-249.1, 133.5, 52.0],
        symbol: "resonatingseparators",
        name: "Resonating Separators",
        buyPrice: 5_000,
        stock: 8_000,
        demand: 0,
      }),
      makeQuote({
        marketId: 10,
        stationName: "Refinery A",
        systemName: "HIP 88323",
        posLy: [-253.4, 138.1, 47.3],
        symbol: "resonatingseparators",
        name: "Resonating Separators",
        buyPrice: 0,
        sellPrice: 12_000,
        stock: 0,
        demand: 10_000,
      }),
    ];

    const loops = findBestArbitrageCycles(
      quotes,
      { cargoCapacity: 784, jumpRangeLy: 35, padSize: "L" },
      { nowMs: now }
    );
    expect(loops.length).toBeGreaterThanOrEqual(1);
    expect(loops[0].hopCount).toBe(2);
    expect(loops[0].totalProfitCredits).toBe(784 * (19_000 + 7_000));
    expect(loops[0].riskAdjustedCreditsPerHour).toBeGreaterThan(50_000_000);
    expect(loops[0].capitalTurnsPerHour).toBeGreaterThan(0.5);
    expect(loops[0].capitalTurnsPerHour).toBeLessThan(20);
  });

  it("evaluates Leontief regional macro balance, HHI concentration, and Carrier Tariff break-even", () => {
    const systems: ManagedSystem[] = [
      {
        systemAddress: 1,
        name: "Refinery One",
        starPosLy: [0, 0, 0],
        overseenFaction: "YKE Technologies",
        isHome: true,
        bodyCount: 10,
        primaryEconomy: "Refinery",
        population: 1_000_000,
        adoptedAt: "2026-12-28T00:00:00Z",
      },
      {
        systemAddress: 2,
        name: "Refinery Two",
        starPosLy: [5, 0, 0],
        overseenFaction: "YKE Technologies",
        isHome: false,
        bodyCount: 8,
        primaryEconomy: "Refinery",
        population: 500_000,
        adoptedAt: "2026-12-28T00:00:00Z",
      },
      {
        systemAddress: 3,
        name: "Industrial Core",
        starPosLy: [10, 0, 0],
        overseenFaction: "YKE Technologies",
        isHome: false,
        bodyCount: 12,
        primaryEconomy: "Industrial",
        population: 2_000_000,
        adoptedAt: "2026-12-28T00:00:00Z",
      },
    ];

    const report = evaluateRegionalMacroEconomy(systems, "Test Cluster");
    expect(report.hhiBand).toBe("concentrated"); // 2/3 Refinery + 1/3 Industrial => HHI = 0.556
    expect(report.topRecommendations.length).toBe(3);

    const tariff = computeCarrierTariffPlan({
      cargoTons: 10_000,
      unitCostBasisCr: 4_000,
      targetSellPriceCr: 24_000,
      tritiumTonsUsed: 200,
      tritiumPricePerTonCr: 50_000, // 10M / 10k = 1000 Cr/t
      weeklyUpkeepCr: 14_000_000,
      campaignDays: 7, // 14M / 10k = 1400 Cr/t
      haulerSharePct: 50,
    });
    expect(tariff.breakEvenSellPriceCr).toBe(6_400);
    expect(tariff.grossSpreadPerTonCr).toBe(17_600);
    expect(tariff.haulerPayPerTonCr).toBe(8_800);
    expect(tariff.squadronBankNetPerTonCr).toBe(8_800);

    expect(VALID_NAV_SECTIONS).toContain("trade");
    expect(KNOWN_PAGE_SUB_TABS.trade).toEqual(["desk", "book", "treasury", "macro"]);

    const navSrc = readFileSync(
      resolve(REPO_ROOT, "src/components/shell/NavRail.tsx"),
      "utf8"
    );
    expect(navSrc).toContain('{ id: "trade", label: "Trade"');
  });
});
