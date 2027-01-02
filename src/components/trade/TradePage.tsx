/**
 * Plan 82 (M82.3): Dedicated FinTech Trade Desk, Commodity Treasury &
 * Regional Macro Planner (`trade` view in `Pilot Ops`).
 *
 * 4 institutional sub-tabs:
 * - Trade Desk: Physics-timed 2/3-hop arbitrage cycles (Cr/hr, Working Capital
 *   Velocity, Bulk Sales Tax safe-lot guard, Staleness Decay, BGS Tick Horizon,
 *   Rebuy VaR) + 1-click Share Trade Call via <CommsDrawer />.
 * - Market Book: Two-sided visited-station order book (Ask/Bid, MeanPrice
 *   Z-Score anomaly tags, Stock Drain Velocity / Time-to-Depletion).
 * - Carrier Treasury: Double-entry Weighted-Average Cost Basis, Tritium + Upkeep
 *   break-even & Squadron Tariff splitter, and Smart Order Routing (SOR)
 *   multi-station bulk-tax-safe carrier unload planner.
 * - Macro Planner (Zaonce Blueprint): Regional Leontief Input-Output matrix,
 *   Herfindahl-Hirschman Index (HHI), Marginal Build Impact recommender, and
 *   Economy-colored <GalaxyMapCard />.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { ActiveEventBanner } from "../social/ActiveEventBanner";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BookOpen,
  Clock,
  Coins,
  Layers,
  MessageSquareLock,
  RefreshCw,
  Search,
  Share2,
  Ship,
  TrendingUp,
} from "lucide-react";
import { formatCommodityDisplayName } from "../../lib/commodities/catalog";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import {
  getCommodityTreasury,
  getTradeMarketBook,
  isTauriRuntime,
} from "../../lib/ipc";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import { formatCreditsCompact } from "../../lib/missions/wmmReadiness";
import { findBestArbitrageCycles } from "../../lib/trade/cycleRouter";
import {
  computeBgsTickHorizon,
  computeMeanPriceZScore,
  computeQuoteConfidence,
  computeRebuyCargoVar,
  computeStockDrainVelocity,
  planSmartOrderUnload,
} from "../../lib/trade/executionMath";
import {
  computeCarrierTariffPlan,
  evaluateRegionalMacroEconomy,
} from "../../lib/trade/macroEconomy";
import type {
  CommodityTreasurySnapshot,
  TradeMarketBook,
} from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { GalaxyMapCard } from "../galaxy/GalaxyMapCard";

export type TradeSubTab = "desk" | "book" | "treasury" | "macro";
const TRADE_TABS: readonly TradeSubTab[] = ["desk", "book", "treasury", "macro"];

function formatCr(n: number): string {
  if (!Number.isFinite(n)) return "0 Cr";
  return `${Math.round(n).toLocaleString()} Cr`;
}

function formatSignedCrPerTon(n: number): string {
  if (!Number.isFinite(n) || Math.round(n) === 0) return "0 Cr/t";
  const rounded = Math.round(n);
  return `${rounded > 0 ? "+" : "-"}${Math.abs(rounded).toLocaleString()} Cr/t`;
}

function formatDurationMin(sec: number): string {
  const m = Math.max(1, Math.round(sec / 60));
  return `${m} min`;
}

export function TradePage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);
  const openSourcingDrawer = useAppStore((s) => s.openSourcingDrawer);
  const openPlanningWithFocus = useAppStore((s) => s.openPlanningWithFocus);

  const [subTab, setSubTab] = usePersistedSubTab<TradeSubTab>(
    "trade",
    "desk",
    TRADE_TABS
  );
  useBridgeSubTab("trade", TRADE_TABS, subTab, setSubTab);

  const [book, setBook] = useState<TradeMarketBook | null>(null);
  const [treasury, setTreasury] = useState<CommodityTreasurySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Trade Desk ship parameters
  const defaultCargo = snapshot?.activeProfile?.shipCargoCapacity ?? 784;
  const defaultPad: "L" | "M" =
    snapshot?.activeProfile?.defaultPadSize === "M" ? "M" : "L";
  const [cargoCap, setCargoCap] = useState<number>(defaultCargo);
  const [jumpRangeLy, setJumpRangeLy] = useState<number>(36);
  const [padSize, setPadSize] = useState<"L" | "M">(defaultPad);
  const [shipRebuyCr, setShipRebuyCr] = useState<number>(12_000_000);
  const [maxLegLy, setMaxLegLy] = useState<number>(60);

  // Market Book filters
  const [bookQuery, setBookQuery] = useState<string>("");
  const [bookSide, setBookSide] = useState<"all" | "buy_zone" | "sell_spike">("all");

  // Carrier Treasury & SOR controls
  const [sorCommoditySym, setSorCommoditySym] = useState<string>("");
  const [sorTons, setSorTons] = useState<number>(12_000);
  const [sorCostBasis, setSorCostBasis] = useState<number>(4_500);
  const [sorTargetSell, setSorTargetSell] = useState<number>(28_000);
  const [sorTritiumTons, setSorTritiumTons] = useState<number>(50);
  const [sorCampaignDays, setSorCampaignDays] = useState<number>(1);
  const [sorHaulerSharePct, setSorHaulerSharePct] = useState<number>(60);

  // Macro Planner scope
  const [macroRegionId, setMacroRegionId] = useState<string>("all");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [b, t] = await Promise.all([
        getTradeMarketBook(),
        getCommodityTreasury(),
      ]);
      setBook(b);
      setTreasury(t);
      setError(null);
      if (!sorCommoditySym && t.commodities.length > 0) {
        const first = t.commodities[0];
        setSorCommoditySym(first.symbol);
        if (first.weightedAvgBuyCr > 0) {
          setSorCostBasis(Math.round(first.weightedAvgBuyCr));
        }
        if (first.carrierStockTons > 0) {
          setSorTons(first.carrierStockTons);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [sorCommoditySym]);

  useEffect(() => {
    void loadData();
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen("journal://updated", () => {
      void loadData();
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [loadData]);

  const tickHorizon = useMemo(() => computeBgsTickHorizon(), []);

  const cycles = useMemo(
    () =>
      findBestArbitrageCycles(
        book?.quotes ?? [],
        {
          cargoCapacity: cargoCap,
          jumpRangeLy,
          padSize,
          shipRebuyCredits: shipRebuyCr,
        },
        { maxResults: 12, maxLegLy }
      ),
    [book?.quotes, cargoCap, jumpRangeLy, padSize, shipRebuyCr, maxLegLy]
  );

  const filteredBookRows = useMemo(() => {
    const q = bookQuery.trim().toLowerCase();
    const quotes = book?.quotes ?? [];
    const ticks = book?.ticks ?? [];
    return quotes
      .map((row) => {
        const z = computeMeanPriceZScore(row);
        const conf = computeQuoteConfidence(row.updatedAt);
        const drain = computeStockDrainVelocity(ticks, row.marketId, row.symbol);
        return { row, z, conf, drain };
      })
      .filter(({ row, z }) => {
        if (bookSide !== "all" && z.signal !== bookSide) return false;
        if (!q) {
          // Hide dead zero-liquidity rows unless explicitly searched
          return row.stock >= 10 || row.demand >= 10;
        }
        return (
          row.name.toLowerCase().includes(q) ||
          row.symbol.toLowerCase().includes(q) ||
          row.stationName.toLowerCase().includes(q) ||
          row.systemName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Prioritize actionable mispricings with real volume over 1-ton dust
        const aScore =
          Math.abs(a.z.pctVsMean) *
          (a.row.stock >= 50 || a.row.demand >= 50 ? 1 : 0.05);
        const bScore =
          Math.abs(b.z.pctVsMean) *
          (b.row.stock >= 50 || b.row.demand >= 50 ? 1 : 0.05);
        return bScore - aScore;
      })
      .slice(0, 120);
  }, [book?.quotes, book?.ticks, bookQuery, bookSide]);

  const activeSorRow = useMemo(
    () =>
      treasury?.commodities.find((c) => c.symbol === sorCommoditySym) ??
      treasury?.commodities[0] ??
      null,
    [treasury?.commodities, sorCommoditySym]
  );

  const sorPlan = useMemo(
    () =>
      planSmartOrderUnload({
        commoditySymbol: sorCommoditySym || activeSorRow?.symbol || "steel",
        commodityName: activeSorRow?.name || sorCommoditySym || "Commodity",
        requestedTons: sorTons,
        unitCostBasisCr: sorCostBasis,
        padSize,
        quotes: book?.quotes ?? [],
      }),
    [sorCommoditySym, activeSorRow, sorTons, sorCostBasis, padSize, book?.quotes]
  );

  const tariffPlan = useMemo(
    () =>
      computeCarrierTariffPlan({
        cargoTons: sorTons,
        unitCostBasisCr: sorCostBasis,
        targetSellPriceCr:
          sorPlan.weightedSellPrice > 0 ? sorPlan.weightedSellPrice : sorTargetSell,
        tritiumTonsUsed: sorTritiumTons,
        tritiumPricePerTonCr: 51_000,
        weeklyUpkeepCr: treasury?.carrierWeeklyUpkeepCredits ?? 0,
        campaignDays: sorCampaignDays,
        haulerSharePct: sorHaulerSharePct,
      }),
    [
      sorTons,
      sorCostBasis,
      sorPlan.weightedSellPrice,
      sorTargetSell,
      sorTritiumTons,
      treasury?.carrierWeeklyUpkeepCredits,
      sorCampaignDays,
      sorHaulerSharePct,
    ]
  );

  const managedSystems = snapshot?.managedSystems ?? [];
  const colonyRegions = snapshot?.colonyRegions ?? [];

  const macroReport = useMemo(() => {
    if (macroRegionId === "all") {
      return evaluateRegionalMacroEconomy(managedSystems, "All YTEC Territory");
    }
    const region = colonyRegions.find((r) => r.id === macroRegionId);
    const subset = managedSystems.filter((s) => s.regionId === macroRegionId);
    return evaluateRegionalMacroEconomy(
      subset,
      region ? region.name : "Selected Region"
    );
  }, [managedSystems, colonyRegions, macroRegionId]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
      <div className="max-w-[1680px] mx-auto w-full space-y-4">
        <ActiveEventBanner domain="trade" />
        {/* Header + BGS Tick Horizon + Sub-Tabs */}
        <div className="border-b border-hairline space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
                <TrendingUp className="w-4 h-4 text-accent" />
                <span>Quantitative Trade Desk &amp; Macro Planner</span>
              </h1>
              <p className="text-xs text-ink-secondary mt-0.5">
                Two-sided Market.json order book, Bulk Sales Tax safe-lot execution, Carrier Treasury accounting, and Leontief regional economics.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro">
              <span
                className={`px-2 py-1 border inline-flex items-center gap-1 ${
                  tickHorizon.imminent
                    ? "border-status-active/60 bg-status-active/15 text-status-active"
                    : "border-hairline bg-surface-panel text-ink-secondary"
                }`}
              >
                <Clock className="w-3 h-3" />
                <span>{tickHorizon.label}</span>
              </span>
              <span className="px-2 py-1 border border-hairline bg-surface-panel text-ink">
                Book: <strong>{book?.stationCount ?? 0}</strong> stations ·{" "}
                <strong>{book?.quotes.length ?? 0}</strong> quotes
              </span>
              <button
                type="button"
                onClick={() =>
                  openSourcingDrawer({ name: "__MULTI__", deficit: cargoCap })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 uppercase cursor-pointer"
              >
                <Search className="w-3 h-3" />
                <span>Spansh Sourcing</span>
              </button>
              <button
                type="button"
                onClick={() => void loadData()}
                disabled={loading}
                className="inline-flex items-center gap-1 px-2.5 py-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-ink uppercase cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <nav className="flex items-center gap-1 font-mono-tabular text-caption overflow-x-auto">
            {(
              [
                { id: "desk", label: "Trade Desk", icon: Activity },
                { id: "book", label: "Market Book", icon: BookOpen },
                { id: "treasury", label: "Carrier Treasury & SOR", icon: Ship },
                { id: "macro", label: "Macro Planner (Zaonce)", icon: BarChart3 },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`px-3 py-1.5 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border-b-2 transition-colors ${
                    active
                      ? "border-accent bg-accent/12 text-ink"
                      : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {error && (
          <div className="bg-surface-panel border border-status-critical/50 p-3 text-xs font-mono-tabular text-status-warning">
            {error}
          </div>
        )}

        {/* Plan 88 M88.4: Day-1 onboarding hint when local Market.json order book is empty */}
        {!loading && (book?.stationCount ?? 0) === 0 && (subTab === "desk" || subTab === "book") && (
          <section className="relic-panel border-accent/45 bg-accent/8 p-3.5 flex flex-wrap items-center justify-between gap-3 font-mono-tabular">
            <div className="space-y-0.5 text-caption">
              <div className="text-accent-hi uppercase tracking-[0.14em] font-semibold">
                Local Market Book Ready · Dock to Capture Quotes
              </div>
              <p className="text-xs font-sans text-ink-secondary">
                YKE Network builds your private two-sided order book directly from Elite Dangerous&apos;s local Market.json whenever you dock and open a station market. Use Spansh Sourcing above for immediate regional lookups.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openSourcingDrawer({ name: "__MULTI__", deficit: cargoCap })}
              className="px-3 py-1.5 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase cursor-pointer shrink-0"
            >
              Search Markets Now
            </button>
          </section>
        )}

        {/* TAB 1: TRADE DESK (PHYSICS-TIMED ARBITRAGE CYCLES) */}
        {subTab === "desk" && (
          <div className="space-y-4">
            <section className="bg-surface-panel border border-hairline p-3.5 grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono-tabular text-micro">
              <label className="space-y-1">
                <span className="uppercase text-ink-tertiary block">Cargo Hold (t)</span>
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={cargoCap}
                  onChange={(e) => setCargoCap(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="uppercase text-ink-tertiary block">Jump Range (LY)</span>
                <input
                  type="number"
                  min={8}
                  max={100}
                  value={jumpRangeLy}
                  onChange={(e) => setJumpRangeLy(Math.max(8, Number(e.target.value) || 20))}
                  className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="uppercase text-ink-tertiary block">Pad Size</span>
                <select
                  value={padSize}
                  onChange={(e) => setPadSize(e.target.value as "L" | "M")}
                  className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                >
                  <option value="L">Large (L)</option>
                  <option value="M">Medium (M / Outpost)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="uppercase text-ink-tertiary block">Max Hop (LY)</span>
                <input
                  type="number"
                  min={5}
                  max={250}
                  value={maxLegLy}
                  onChange={(e) => setMaxLegLy(Math.max(5, Number(e.target.value) || 50))}
                  className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                />
              </label>
              <label className="space-y-1">
                <span className="uppercase text-ink-tertiary block">Ship Rebuy (Cr)</span>
                <input
                  type="number"
                  min={0}
                  step={500000}
                  value={shipRebuyCr}
                  onChange={(e) => setShipRebuyCr(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                />
              </label>
            </section>

            <section className="bg-surface-panel border border-hairline p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2 font-mono-tabular">
                <h2 className="text-xs uppercase tracking-[0.16em] text-ink">
                  Physics-Timed Arbitrage Cycles ({cycles.length})
                </h2>
                <span className="text-micro text-ink-tertiary">
                  Ranked by risk-adjusted Cr/hr · Bulk-tax safe-lot sizing (Q &le; 25% Demand)
                </span>
              </div>

              {cycles.length === 0 ? (
                <div className="p-4 bg-surface-canvas border border-hairline text-xs text-ink-secondary space-y-1.5">
                  <div className="font-semibold text-ink">
                    Awaiting Multi-Station Local Market Book
                  </div>
                  <p>
                    Dock and open the Commodity Market at 2 or more stations in Elite Dangerous to populate your local two-sided order book (`Market.json`). Every visited port automatically records Bid, Ask, Demand, Stock, and MeanPrice for zero-latency arbitrage cycle calculation.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {cycles.map((c, idx) => {
                    const tailVar = computeRebuyCargoVar({
                      shipRebuyCredits: shipRebuyCr,
                      cargoCostCredits: c.peakCapitalCredits,
                    });
                    return (
                      <article
                        key={c.id}
                        className="bg-surface-canvas border border-hairline p-3 space-y-2 font-mono-tabular"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-1.5 py-0.5 text-micro border border-accent/55 bg-accent/15 text-accent-hi font-semibold">
                              #{idx + 1} · {c.hopCount}-HOP LOOP
                            </span>
                            <span className="text-xs font-semibold text-status-complete">
                              {formatCreditsCompact(c.riskAdjustedCreditsPerHour)}/hr (adj.)
                            </span>
                            <span className="text-micro text-ink-secondary">
                              Nominal: {formatCreditsCompact(c.creditsPerHour)}/hr ·{" "}
                              {formatCreditsCompact(c.totalProfitCredits)}/loop ·{" "}
                              {formatDurationMin(c.totalCycleSeconds)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 text-micro border border-hairline text-ink-secondary">
                              Conf {Math.round(c.minConfidence * 100)}%
                            </span>
                            <span
                              title="Capital turnover per hour: hourly profit divided by peak cargo buy-in cost"
                              className="px-1.5 py-0.5 text-micro border border-hairline text-ink-secondary"
                            >
                              {c.capitalTurnsPerHour.toFixed(1)}x/hr turnover
                            </span>
                            <span
                              title="Estimated tail risk (ship rebuy + cargo buy-in weighted by security class)"
                              className="px-1.5 py-0.5 text-micro border border-hairline text-ink-tertiary"
                            >
                              Risk {formatCreditsCompact(tailVar)}
                            </span>
                            {c.hasBulkTaxWarning && (
                              <span
                                title="One or more legs exceed 25% of destination station demand (Bulk Sales Tax slippage). Check safe lot on leg details below."
                                className="px-1.5 py-0.5 text-micro border border-status-active/55 bg-status-active/12 text-status-active inline-flex items-center gap-1"
                              >
                                <AlertTriangle className="w-3 h-3" />
                                <span>Bulk Tax Risk</span>
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const legsTxt = c.legs
                                  .map(
                                    (l) =>
                                      `${l.fromSystem} (${l.fromStation}) -> ${l.toSystem} (${l.toStation}): ${l.lotTons}t ${l.commodityName} (+${formatCreditsCompact(l.legProfitCredits)})`
                                  )
                                  .join("\n");
                                openCommsDrawer({
                                  roomId: "channel:hauling-dispatch",
                                  roomKind: "channel",
                                  title: "#hauling-dispatch · Trade Loop",
                                  subtitle: "Share verified trade loop with squadron",
                                  draft: `[TRADE LOOP] ${c.hopCount}-Hop · ${formatCreditsCompact(c.riskAdjustedCreditsPerHour)}/hr (${formatDurationMin(c.totalCycleSeconds)}/cycle)\n${legsTxt}\n[JUMP:trade]`,
                                });
                              }}
                              className="px-2 py-0.5 text-micro uppercase border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Share2 className="w-3 h-3" />
                              <span>Share</span>
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          {c.legs.map((leg, li) => (
                            <div
                              key={`${c.id}-${li}`}
                              className="px-2.5 py-1.5 bg-surface-panel border border-hairline/70 flex flex-wrap items-center justify-between gap-2 text-micro"
                            >
                              <div>
                                <span className="text-ink-tertiary">Leg {li + 1}:</span>{" "}
                                <strong className="text-ink">{leg.fromSystem}</strong>{" "}
                                <span className="text-ink-secondary">({leg.fromStation})</span>
                                {" -> "}
                                <strong className="text-ink">{leg.toSystem}</strong>{" "}
                                <span className="text-ink-secondary">({leg.toStation})</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-accent-hi font-semibold">
                                  {leg.lotTons}t {leg.commodityName}
                                </span>
                                <span className="text-ink-secondary">
                                  Buy {leg.buyPrice.toLocaleString()} / Sell{" "}
                                  {leg.effectiveSellPrice.toLocaleString()} Cr
                                </span>
                                <span className="text-status-complete font-semibold">
                                  +{formatCreditsCompact(leg.legProfitCredits)}
                                </span>
                                {leg.bulkTaxRisk === "cliff" && (
                                  <span className="px-1 text-micro border border-status-active/55 bg-status-active/10 text-status-active">
                                    Safe &le; {leg.safeLotTons.toLocaleString()}t (Dem {leg.destinationDemand.toLocaleString()})
                                  </span>
                                )}
                                <span className="text-ink-tertiary">
                                  {leg.distanceLy} LY ({leg.jumps}j ·{" "}
                                  {leg.destinationLsEstimated ? "~" : ""}
                                  {Math.round(leg.destinationLs).toLocaleString()} Ls)
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: TWO-SIDED LOCAL MARKET BOOK */}
        {subTab === "book" && (
          <section className="bg-surface-panel border border-hairline p-4 space-y-3 font-mono-tabular">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
              <h2 className="text-xs uppercase tracking-[0.16em] text-ink">
                Two-Sided Visited Market Book ({filteredBookRows.length} shown)
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-micro">
                <input
                  type="search"
                  value={bookQuery}
                  onChange={(e) => setBookQuery(e.target.value)}
                  placeholder="Filter commodity, station, system..."
                  className="px-2.5 py-1 bg-surface-canvas border border-hairline text-ink w-56"
                />
                <div className="inline-flex border border-hairline bg-surface-canvas">
                  {(
                    [
                      { id: "all", label: "All Quotes" },
                      { id: "buy_zone", label: "Below Avg (Buy)" },
                      { id: "sell_spike", label: "Above Avg (Sell)" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setBookSide(opt.id)}
                      className={`px-2 py-1 uppercase cursor-pointer ${
                        bookSide === opt.id
                          ? "bg-accent/15 text-accent-hi"
                          : "text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredBookRows.length === 0 ? (
              <div className="p-3 bg-surface-canvas border border-hairline text-xs text-ink-secondary">
                No matching two-sided market quotes cached yet. Open a station Commodity Market in-game to record live Bid/Ask quotes and ticks.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[62vh] overflow-y-auto">
                <table className="w-full text-left border-collapse text-micro">
                  <thead className="sticky top-0 z-10 bg-surface-panel">
                    <tr className="border-b border-hairline text-ink-tertiary uppercase">
                      <th className="py-1.5 pr-2">Commodity</th>
                      <th className="py-1.5 px-2">Station / System</th>
                      <th className="py-1.5 px-2 text-right">Ask (Buy)</th>
                      <th className="py-1.5 px-2 text-right">Stock</th>
                      <th className="py-1.5 px-2 text-right">Bid (Sell)</th>
                      <th className="py-1.5 px-2 text-right">Demand (Safe 25%)</th>
                      <th className="py-1.5 px-2 text-right">vs Avg</th>
                      <th className="py-1.5 pl-2 text-right">Drain / Conf</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline/50">
                    {filteredBookRows.map(({ row, z, conf, drain }) => (
                      <tr
                        key={`${row.marketId}-${row.symbol}`}
                        className="hover:bg-surface-elevated/50"
                      >
                        <td className="py-1.5 pr-2 font-semibold text-ink">
                          {row.name}
                        </td>
                        <td className="py-1.5 px-2 text-ink-secondary">
                          <span className="text-ink">{row.stationName || `#${row.marketId}`}</span>{" "}
                          · {row.systemName} ({row.padSize})
                        </td>
                        <td className="py-1.5 px-2 text-right text-ink">
                          {row.buyPrice > 0 ? row.buyPrice.toLocaleString() : "--"}
                        </td>
                        <td className="py-1.5 px-2 text-right text-ink-secondary">
                          {row.stock > 0 ? row.stock.toLocaleString() : "--"}
                        </td>
                        <td className="py-1.5 px-2 text-right text-status-complete">
                          {row.sellPrice > 0 ? row.sellPrice.toLocaleString() : "--"}
                        </td>
                        <td className="py-1.5 px-2 text-right text-ink-secondary">
                          {row.demand > 0
                            ? `${row.demand.toLocaleString()} (${Math.floor(row.demand * 0.25).toLocaleString()}t)`
                            : "--"}
                        </td>
                        <td className="py-1.5 px-2 text-right">
                          <span
                            title={`MeanPrice: ${row.meanPrice.toLocaleString()} Cr (${z.zScore >= 0 ? `+${z.zScore.toFixed(1)}` : z.zScore.toFixed(1)}σ)`}
                            className={`px-1.5 py-0.5 border ${
                              z.signal === "buy_zone"
                                ? "border-accent/55 bg-accent/15 text-accent-hi"
                                : z.signal === "sell_spike"
                                  ? "border-status-complete/55 bg-status-complete/15 text-status-complete"
                                  : "border-hairline text-ink-tertiary"
                            }`}
                          >
                            {z.pctVsMean === 0
                              ? "Avg"
                              : `${z.pctVsMean > 0 ? "+" : ""}${z.pctVsMean}%`}
                          </span>
                        </td>
                        <td className="py-1.5 pl-2 text-right text-ink-secondary">
                          {drain?.hoursToDepletion != null
                            ? `~${drain.hoursToDepletion.toFixed(1)}h left`
                            : `${Math.round(conf.confidence * 100)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: CARRIER TREASURY, COST BASIS & SMART ORDER ROUTING (SOR) */}
        {subTab === "treasury" && (
          <div className="space-y-4 font-mono-tabular">
            {/* Summary KPIs */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-surface-panel border border-hairline p-3">
                <div className="text-micro uppercase text-ink-tertiary">Realized Trade PnL</div>
                <div
                  className={`text-base font-semibold mt-0.5 ${
                    (treasury?.totalRealizedPnlCredits ?? 0) >= 0
                      ? "text-status-complete"
                      : "text-status-warning"
                  }`}
                >
                  {formatCreditsCompact(treasury?.totalRealizedPnlCredits ?? 0)}
                </div>
                <div className="text-micro text-ink-tertiary mt-0.5">
                  Across {treasury?.tradeEventCount ?? 0} MarketBuy/Sell events
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline p-3">
                <div className="text-micro uppercase text-ink-tertiary">Gross Bought</div>
                <div className="text-base font-semibold text-ink mt-0.5">
                  {formatCreditsCompact(treasury?.totalBoughtCredits ?? 0)}
                </div>
                <div className="text-micro text-ink-tertiary mt-0.5">
                  Incl. colony depot buys (not MarketSell)
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline p-3">
                <div className="text-micro uppercase text-ink-tertiary">Gross Sold</div>
                <div className="text-base font-semibold text-accent-hi mt-0.5">
                  {formatCreditsCompact(treasury?.totalSoldCredits ?? 0)}
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline p-3">
                <div className="text-micro uppercase text-ink-tertiary">Carrier Cargo Staged</div>
                <div className="text-base font-semibold text-ink mt-0.5">
                  {(treasury?.totalCarrierCargoTons ?? 0).toLocaleString()} t
                </div>
                <div className="text-micro text-ink-tertiary mt-0.5">
                  Weekly upkeep: {formatCreditsCompact(treasury?.carrierWeeklyUpkeepCredits ?? 0)}
                </div>
              </div>
            </section>

            {/* Carrier Tariff & Break-Even Modeler + SOR Unload Splitter */}
            <section className="bg-surface-panel border border-accent/45 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
                <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
                  <Coins className="w-4 h-4 text-accent-hi" />
                  <span>Carrier Break-Even, Squadron Tariff &amp; Smart Order Routing (SOR)</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openCommsDrawer({
                      roomId: "channel:carrier-traffic",
                      roomKind: "channel",
                      title: "#carrier-traffic · Carrier Order",
                      subtitle: "Broadcast verified carrier tariff & unload plan",
                      draft: `[CARRIER TARIFF] ${sorTons.toLocaleString()}t ${activeSorRow?.name || sorCommoditySym || "Commodity"} · Break-even ${tariffPlan.breakEvenSellPriceCr.toLocaleString()} Cr/t · Hauler Cut +${tariffPlan.haulerPayPerTonCr.toLocaleString()} Cr/t · Bank Net +${tariffPlan.squadronBankNetPerTonCr.toLocaleString()} Cr/t (ROIC ${tariffPlan.roicPct}%)\n[JUMP:trade]`,
                    })
                  }
                  className="px-2 py-1 text-micro uppercase border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1 cursor-pointer"
                >
                  <MessageSquareLock className="w-3 h-3" />
                  <span>Post Tariff</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-micro">
                <label className="space-y-1">
                  <span className="uppercase text-ink-tertiary block">Commodity</span>
                  <select
                    value={sorCommoditySym}
                    onChange={(e) => {
                      const sym = e.target.value;
                      setSorCommoditySym(sym);
                      const row = treasury?.commodities.find((c) => c.symbol === sym);
                      if (row && row.weightedAvgBuyCr > 0) {
                        setSorCostBasis(Math.round(row.weightedAvgBuyCr));
                      }
                      if (row && row.carrierStockTons > 0) {
                        setSorTons(row.carrierStockTons);
                      }
                    }}
                    className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                  >
                    {(treasury?.commodities ?? []).length === 0 && (
                      <option value="steel">Steel</option>
                    )}
                    {(treasury?.commodities ?? []).map((c) => (
                      <option key={c.symbol} value={c.symbol}>
                        {formatCommodityDisplayName(c.symbol, c.name)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="uppercase text-ink-tertiary block">Campaign Tons</span>
                  <input
                    type="number"
                    min={100}
                    value={sorTons}
                    onChange={(e) => setSorTons(Math.max(1, Number(e.target.value) || 1000))}
                    className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                  />
                </label>
                <label className="space-y-1">
                  <span className="uppercase text-ink-tertiary block">Cost Basis (Cr/t)</span>
                  <input
                    type="number"
                    min={0}
                    value={sorCostBasis}
                    onChange={(e) => setSorCostBasis(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                  />
                </label>
                <label className="space-y-1">
                  <span className="uppercase text-ink-tertiary block">Target Sell (Cr/t)</span>
                  <input
                    type="number"
                    min={0}
                    value={sorTargetSell}
                    onChange={(e) => setSorTargetSell(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                  />
                </label>
                <label className="space-y-1">
                  <span className="uppercase text-ink-tertiary block">Tritium (t) / Days</span>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min={0}
                      value={sorTritiumTons}
                      onChange={(e) => setSorTritiumTons(Math.max(0, Number(e.target.value) || 0))}
                      className="w-1/2 px-1.5 py-1 bg-surface-canvas border border-hairline text-ink"
                    />
                    <input
                      type="number"
                      min={1}
                      value={sorCampaignDays}
                      onChange={(e) => setSorCampaignDays(Math.max(1, Number(e.target.value) || 1))}
                      className="w-1/2 px-1.5 py-1 bg-surface-canvas border border-hairline text-ink"
                    />
                  </div>
                </label>
                <label className="space-y-1">
                  <span className="uppercase text-ink-tertiary block">Hauler Split (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={sorHaulerSharePct}
                    onChange={(e) =>
                      setSorHaulerSharePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                    }
                    className="w-full px-2 py-1 bg-surface-canvas border border-hairline text-ink"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-micro">
                <div className="p-2 bg-surface-canvas border border-hairline">
                  <div className="text-ink-tertiary uppercase">True Break-Even</div>
                  <div className="text-xs font-semibold text-ink">
                    {tariffPlan.breakEvenSellPriceCr.toLocaleString()} Cr/t
                  </div>
                  <div className="text-ink-tertiary">
                    +{tariffPlan.tritiumOverheadPerTonCr} fuel / +{tariffPlan.upkeepOverheadPerTonCr} upkeep
                  </div>
                </div>
                <div className="p-2 bg-surface-canvas border border-hairline">
                  <div className="text-ink-tertiary uppercase">Gross Spread</div>
                  <div className="text-xs font-semibold text-accent-hi">
                    {tariffPlan.grossSpreadPerTonCr.toLocaleString()} Cr/t
                  </div>
                </div>
                <div className="p-2 bg-surface-canvas border border-hairline">
                  <div className="text-ink-tertiary uppercase">Hauler Incentive</div>
                  <div className="text-xs font-semibold text-status-complete">
                    {formatSignedCrPerTon(tariffPlan.haulerPayPerTonCr)}
                  </div>
                </div>
                <div className="p-2 bg-surface-canvas border border-hairline">
                  <div className="text-ink-tertiary uppercase">Squadron Bank Net</div>
                  <div
                    className={`text-xs font-semibold ${
                      tariffPlan.squadronBankNetPerTonCr >= 0
                        ? "text-ink"
                        : "text-status-warning"
                    }`}
                  >
                    {formatSignedCrPerTon(tariffPlan.squadronBankNetPerTonCr)}
                  </div>
                  <div className="text-ink-tertiary">
                    {formatCreditsCompact(tariffPlan.totalCampaignNetCredits)} total
                  </div>
                </div>
                <div className="p-2 bg-surface-canvas border border-hairline">
                  <div className="text-ink-tertiary uppercase">Campaign ROIC</div>
                  <div
                    className={`text-xs font-semibold ${
                      tariffPlan.roicPct >= 0
                        ? "text-status-complete"
                        : "text-status-warning"
                    }`}
                  >
                    {tariffPlan.roicPct}%
                  </div>
                </div>
              </div>

              {/* SOR Multi-Station Tranche Unload Table */}
              <div className="space-y-1.5 pt-2 border-t border-hairline">
                <div className="text-micro uppercase text-ink-secondary">
                  Smart Order Routing (SOR) Split Unload — Zero Bulk-Tax Tranches ({sorPlan.allocatedTons.toLocaleString()} / {sorPlan.requestedTons.toLocaleString()} t placed)
                </div>
                {sorPlan.tranches.length === 0 ? (
                  <div className="p-2.5 bg-surface-canvas border border-hairline text-micro text-ink-tertiary">
                    No cached buyer stations above cost basis ({sorCostBasis.toLocaleString()} Cr/t) for this commodity in your local Market Book yet.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {sorPlan.tranches.map((tr) => (
                      <div
                        key={tr.marketId}
                        className="px-2.5 py-1.5 bg-surface-canvas border border-hairline flex flex-wrap items-center justify-between gap-2 text-micro"
                      >
                        <span>
                          <strong className="text-ink">{tr.stationName}</strong> · {tr.systemName} ({tr.padSize})
                        </span>
                        <span className="flex items-center gap-3">
                          <span className="text-accent-hi">
                            Drop {tr.allocatedTons.toLocaleString()}t (Demand {tr.demand.toLocaleString()})
                          </span>
                          <span className="text-ink">
                            @ {tr.sellPrice.toLocaleString()} Cr/t
                          </span>
                          <span className="text-status-complete font-semibold">
                            +{formatCreditsCompact(tr.netProfitCredits)}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Double-Entry Cost Basis Ledger */}
            <section className="bg-surface-panel border border-hairline p-4 space-y-2.5">
              <h2 className="text-xs uppercase tracking-[0.16em] text-ink border-b border-hairline pb-2">
                Double-Entry Commodity Cost-Basis Ledger ({treasury?.commodities.length ?? 0})
              </h2>
              {(treasury?.commodities.length ?? 0) === 0 ? (
                <div className="text-xs text-ink-secondary">
                  No MarketBuy or MarketSell history recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[58vh] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-micro">
                    <thead className="sticky top-0 z-10 bg-surface-panel">
                      <tr className="border-b border-hairline text-ink-tertiary uppercase">
                        <th className="py-1.5 pr-2">Commodity</th>
                        <th className="py-1.5 px-2 text-right">Carrier Stock</th>
                        <th className="py-1.5 px-2 text-right">Bought (t)</th>
                        <th className="py-1.5 px-2 text-right">Avg Buy</th>
                        <th className="py-1.5 px-2 text-right">Sold (t)</th>
                        <th className="py-1.5 px-2 text-right">Avg Sell</th>
                        <th className="py-1.5 pl-2 text-right">Realized PnL</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline/50">
                      {(treasury?.commodities ?? []).slice(0, 50).map((c) => (
                        <tr key={c.symbol} className="hover:bg-surface-elevated/50">
                          <td className="py-1.5 pr-2 font-semibold text-ink">
                            {formatCommodityDisplayName(c.symbol, c.name)}
                          </td>
                          <td className="py-1.5 px-2 text-right text-accent-hi">
                            {c.carrierStockTons > 0 ? `${c.carrierStockTons.toLocaleString()} t` : "--"}
                          </td>
                          <td className="py-1.5 px-2 text-right text-ink-secondary">
                            {c.boughtTons.toLocaleString()}
                          </td>
                          <td className="py-1.5 px-2 text-right text-ink">
                            {c.weightedAvgBuyCr > 0 ? formatCr(c.weightedAvgBuyCr) : "--"}
                          </td>
                          <td className="py-1.5 px-2 text-right text-ink-secondary">
                            {c.soldTons.toLocaleString()}
                          </td>
                          <td className="py-1.5 px-2 text-right text-ink">
                            {c.weightedAvgSellCr > 0 ? formatCr(c.weightedAvgSellCr) : "--"}
                          </td>
                          <td
                            className={`py-1.5 pl-2 text-right font-semibold ${
                              c.realizedPnlCredits >= 0
                                ? "text-status-complete"
                                : "text-status-warning"
                            }`}
                          >
                            {formatCreditsCompact(c.realizedPnlCredits)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 4: REGIONAL MACRO PLANNER (LEONTIEF INPUT-OUTPUT & ZAONCE BLUEPRINT) */}
        {subTab === "macro" && (
          <div className="space-y-4 font-mono-tabular">
            <section className="bg-surface-panel border border-hairline p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-accent-hi" />
                <span className="text-xs uppercase tracking-[0.14em] text-ink">
                  Regional Scope
                </span>
                <select
                  aria-label="Macro economy region scope"
                  value={macroRegionId}
                  onChange={(e) => setMacroRegionId(e.target.value)}
                  className="px-2.5 py-1 bg-surface-canvas border border-hairline text-xs text-ink cursor-pointer"
                >
                  <option value="all">All YTEC Territory ({managedSystems.length} systems)</option>
                  {colonyRegions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.systemCount} systems)
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => openPlanningWithFocus()}
                className="px-2.5 py-1 text-micro uppercase border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 cursor-pointer"
              >
                Open Colony Planning
              </button>
            </section>

            <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-surface-panel border border-hairline p-3">
                <div className="text-micro uppercase text-ink-tertiary">Closed-Loop Self-Sufficiency</div>
                <div
                  className={`text-lg font-semibold mt-0.5 ${
                    macroReport.selfSufficiencyPct >= 70
                      ? "text-status-complete"
                      : macroReport.selfSufficiencyPct >= 45
                        ? "text-accent-hi"
                        : "text-status-warning"
                  }`}
                >
                  {macroReport.selfSufficiencyPct}%
                </div>
                <div className="text-micro text-ink-tertiary">
                  Leontief Input-Output demand coverage
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline p-3">
                <div className="text-micro uppercase text-ink-tertiary">Concentration (HHI)</div>
                <div
                  className={`text-lg font-semibold mt-0.5 ${
                    macroReport.hhiBand === "concentrated"
                      ? "text-status-warning"
                      : macroReport.hhiBand === "moderate"
                        ? "text-status-active"
                        : "text-status-complete"
                  }`}
                >
                  {macroReport.hhi.toFixed(3)} · {macroReport.hhiBand.toUpperCase()}
                </div>
                <div className="text-micro text-ink-tertiary">
                  Target balanced hub: 0.18–0.28
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline p-3">
                <div className="text-micro uppercase text-ink-tertiary">Classified Systems</div>
                <div className="text-lg font-semibold text-ink mt-0.5">
                  {macroReport.classifiedSystems} / {macroReport.totalSystems}
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline p-3">
                <div className="text-micro uppercase text-ink-tertiary">Regional Population</div>
                <div className="text-lg font-semibold text-accent-hi mt-0.5">
                  {macroReport.totalPopulation.toLocaleString()}
                </div>
              </div>
            </section>

            {/* Leontief Tier Matrix + Marginal Build Impact */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <section className="lg:col-span-2 bg-surface-panel border border-hairline p-4 space-y-2.5">
                <h2 className="text-xs uppercase tracking-[0.16em] text-ink border-b border-hairline pb-2">
                  Leontief Supply-Chain Balance ({macroReport.scopeLabel})
                </h2>
                <div className="space-y-2">
                  {macroReport.tiers.map((row) => (
                    <div
                      key={row.tier}
                      className="p-2.5 bg-surface-canvas border border-hairline space-y-1 text-micro"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink">
                          {row.tier}{" "}
                          <span className="text-ink-secondary font-normal">
                            ({row.systemCount} systems · {row.sharePct}%)
                          </span>
                        </span>
                        <span
                          className={`px-1.5 py-0.5 uppercase border ${
                            row.status === "bottleneck"
                              ? "border-status-critical/55 bg-status-critical/12 text-status-warning"
                              : row.status === "surplus"
                                ? "border-status-complete/55 bg-status-complete/12 text-status-complete"
                                : "border-accent/45 bg-accent/10 text-accent-hi"
                          }`}
                        >
                          {row.status} ({row.netBalanceIndex >= 0 ? `+${row.netBalanceIndex}` : row.netBalanceIndex})
                        </span>
                      </div>
                      <div className="h-1.5 bg-surface-panel border border-hairline overflow-hidden">
                        <div
                          className={
                            row.status === "bottleneck"
                              ? "h-full bg-status-warning"
                              : "h-full bg-accent"
                          }
                          style={{ width: `${Math.min(100, Math.max(4, row.sharePct))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="bg-surface-panel border border-hairline p-4 space-y-2.5">
                <h2 className="text-xs uppercase tracking-[0.16em] text-ink border-b border-hairline pb-2">
                  Marginal Build Priorities (Zaonce Blueprint)
                </h2>
                <div className="space-y-2">
                  {macroReport.topRecommendations.map((rec, idx) => (
                    <div
                      key={rec.economy}
                      className="p-2.5 bg-surface-canvas border border-hairline space-y-1 text-micro"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-accent-hi">
                          #{idx + 1} Build {rec.economy}
                        </span>
                        <span className="text-status-complete">
                          +{rec.projectedSelfSufficiencyDeltaPct}% closure
                        </span>
                      </div>
                      <p className="text-ink-secondary leading-relaxed">
                        {rec.rationale}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Upstream vs Downstream Posture Summary (Balances Left 7-Tier Column) */}
                {(() => {
                  const upstreamPct = Math.round(
                    macroReport.tiers
                      .filter((t) => t.tier === "Extraction" || t.tier === "Refinery")
                      .reduce((s, t) => s + t.sharePct, 0)
                  );
                  const downstreamPct = Math.round(
                    macroReport.tiers
                      .filter(
                        (t) =>
                          t.tier === "Industrial" ||
                          t.tier === "High Tech" ||
                          t.tier === "Military"
                      )
                      .reduce((s, t) => s + t.sharePct, 0)
                  );
                  const supportPct = Math.max(0, 100 - upstreamPct - downstreamPct);
                  return (
                    <div className="pt-3 border-t border-hairline space-y-2 text-micro">
                      <div className="uppercase tracking-[0.14em] text-ink-secondary">
                        Upstream vs. Downstream Posture
                      </div>
                      <div className="h-2 bg-surface-canvas border border-hairline flex overflow-hidden">
                        <div
                          className="h-full bg-status-active"
                          style={{ width: `${upstreamPct}%` }}
                          title={`Upstream (Extraction + Refinery): ${upstreamPct}%`}
                        />
                        <div
                          className="h-full bg-accent"
                          style={{ width: `${downstreamPct}%` }}
                          title={`Downstream (Industrial + High Tech + Military): ${downstreamPct}%`}
                        />
                        <div
                          className="h-full bg-status-complete/70"
                          style={{ width: `${supportPct}%` }}
                          title={`Support (Agriculture + Service + Tourism): ${supportPct}%`}
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-center">
                        <div className="p-1.5 bg-surface-canvas border border-hairline">
                          <div className="text-ink-tertiary">UPSTREAM</div>
                          <div className="text-status-active font-semibold">{upstreamPct}%</div>
                        </div>
                        <div className="p-1.5 bg-surface-canvas border border-hairline">
                          <div className="text-ink-tertiary">DOWNSTREAM</div>
                          <div className="text-accent-hi font-semibold">{downstreamPct}%</div>
                        </div>
                        <div className="p-1.5 bg-surface-canvas border border-hairline">
                          <div className="text-ink-tertiary">SUPPORT</div>
                          <div className="text-status-complete font-semibold">{supportPct}%</div>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </section>
            </div>

            {/* Economy-Colored Regional Trade Map */}
            <GalaxyMapCard
              title="YTEC Regional Economy & Trade Gravity Map"
              subtitle="Top-down · Colored by primary system economy with active jump route"
              preset={{
                lockTopDown: true,
                cameraPreset: "colony",
                colorMode: "economy",
                showRoute: true,
                showBridges: true,
              }}
              height={260}
            />
          </div>
        )}
      </div>
    </div>
  );
}
