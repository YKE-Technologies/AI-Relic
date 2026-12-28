import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Package,
  Search,
  Star,
} from "lucide-react";
import {
  ED_COMMODITY_CATALOG,
  getCategoryAccent,
  groupByCommodityCategory,
  type EdCommodityMeta,
} from "../../lib/commodities/catalog";
import { updateUserProfile } from "../../lib/ipc";
import { aggregateActiveDepots } from "../../lib/trailblazers/planner";
import type { ActiveDepot, FleetCarrier, UserProfile } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { findBuyable } from "../../lib/construction/dockedMarket";
import { BuyHereBadge, useDockedMarket } from "./DockedMarketContext";
import { useAppStore } from "../../store/appStore";

interface CommodityCodexTabProps {
  depots: readonly ActiveDepot[];
  carriers: readonly FleetCarrier[];
  shipCargoMap: ReadonlyMap<string, number>;
  profile: UserProfile | null;
  onRefresh: () => Promise<void>;
  onOpenSourcing: (target: { name: string; deficit: number }) => void;
}

type ScopeFilter =
  | "all"
  | "needed"
  | "trailblazers"
  | "standard"
  | "rare"
  | "pinned";

export function CommodityCodexTab({
  depots,
  carriers,
  shipCargoMap,
  profile,
  onRefresh,
  onOpenSourcing,
}: CommodityCodexTabProps) {
  const activeSystemName = useAppStore(
    (s) => s.snapshot?.systemName || "HIP 88323"
  );
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<ScopeFilter>("all");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [pinBusy, setPinBusy] = useState<string | null>(null);

  const catCollapse = useCollapsibleSet("codex.categories");

  const pinnedSet = useMemo(
    () => new Set(profile?.pinnedCommodities ?? []),
    [profile?.pinnedCommodities]
  );

  // Live HIP 88323 demand & carrier inventory index by normalized commodity symbol
  const liveDemandMap = useMemo(() => {
    const agg = aggregateActiveDepots(depots, carriers, shipCargoMap);
    return new Map(agg.map((r) => [r.symbol, r]));
  }, [depots, carriers, shipCargoMap]);

  const carrierStockMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of carriers) {
      for (const item of c.cargo) {
        const avail = Math.max(item.qty, item.forSale);
        if (avail > 0) {
          m.set(item.symbol, (m.get(item.symbol) ?? 0) + avail);
        }
      }
    }
    return m;
  }, [carriers]);

  const codexStats = useMemo(() => {
    let activeDemandItems = 0;
    let totalRemainingTons = 0;
    for (const r of liveDemandMap.values()) {
      if (r.rawRemaining > 0) {
        activeDemandItems++;
        totalRemainingTons += r.rawRemaining;
      }
    }
    const carrierDistinct = carrierStockMap.size;
    const shipDistinct = Array.from(shipCargoMap.values()).filter(
      (n) => n > 0
    ).length;
    return {
      activeDemandItems,
      totalRemainingTons,
      carrierDistinct,
      shipDistinct,
    };
  }, [liveDemandMap, carrierStockMap, shipCargoMap]);

  const { index: dockedIndex, usable: dockedUsable, buyableOnly } =
    useDockedMarket();
  const buyableFilterActive = dockedUsable && buyableOnly;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ED_COMMODITY_CATALOG.commodities.filter((c) => {
      if (scope === "needed" && (liveDemandMap.get(c.symbol)?.rawRemaining ?? 0) <= 0) {
        return false;
      }
      if (scope === "trailblazers" && !c.trailblazersUsed) return false;
      if (scope === "standard" && c.rare) return false;
      if (scope === "rare" && !c.rare) return false;
      if (scope === "pinned" && !pinnedSet.has(c.symbol)) return false;
      if (selectedCategory !== "all" && c.category !== selectedCategory) {
        return false;
      }
      if (q) {
        const hay = `${c.name} ${c.symbol} ${c.category} ${c.producedBy.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (
        buyableFilterActive &&
        !findBuyable(dockedIndex, c.symbol, c.name)
      ) {
        return false;
      }
      return true;
    });
  }, [query, scope, selectedCategory, pinnedSet, liveDemandMap, buyableFilterActive, dockedIndex]);

  const grouped = useMemo(
    () =>
      groupByCommodityCategory<EdCommodityMeta>(
        filtered,
        (c) => c.symbol,
        (c) => c.name
      ),
    [filtered]
  );

  const visibleCatIds = useMemo(() => grouped.map((g) => g.category), [grouped]);
  const allMin = catCollapse.allCollapsed(visibleCatIds);

  const handleTogglePin = async (symbol: string) => {
    if (!profile) return;
    setPinBusy(symbol);
    try {
      const next = pinnedSet.has(symbol)
        ? profile.pinnedCommodities.filter((s) => s !== symbol)
        : [...profile.pinnedCommodities, symbol];
      await updateUserProfile({ pinnedCommodities: next });
      await onRefresh();
    } finally {
      setPinBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* 4-Card Commodity Codex Command Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono-tabular">
        <div className="bg-surface-panel border border-accent/40 px-3.5 py-3 space-y-1">
          <div className="text-micro uppercase tracking-[0.16em] text-accent-hi">
            Galactic Commodity Registry
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-ink">
              {ED_COMMODITY_CATALOG.totalCount}
            </span>
            <span className="text-micro text-ink-secondary">
              {ED_COMMODITY_CATALOG.categories.length} categories
            </span>
          </div>
          <div className="text-micro text-ink-secondary">
            {ED_COMMODITY_CATALOG.standardCount} standard ·{" "}
            {ED_COMMODITY_CATALOG.rareCount} rare
          </div>
        </div>

        <div
          className={`bg-surface-panel border px-3.5 py-3 space-y-1 ${
            codexStats.activeDemandItems > 0
              ? "border-status-critical/45"
              : "border-status-complete/40"
          }`}
        >
          <div
            className={`text-micro uppercase tracking-[0.16em] ${
              codexStats.activeDemandItems > 0
                ? "text-status-warning"
                : "text-status-complete"
            }`}
          >
            Active {activeSystemName} Demand
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`text-xl font-semibold ${
                codexStats.activeDemandItems > 0
                  ? "text-status-warning"
                  : "text-status-complete"
              }`}
            >
              {codexStats.activeDemandItems}{" "}
              <span className="text-xs font-normal text-ink-secondary">items</span>
            </span>
            <span className="text-micro text-ink">
              {codexStats.totalRemainingTons.toLocaleString()} t
            </span>
          </div>
          <div className="text-micro text-ink-secondary">
            {codexStats.activeDemandItems > 0
              ? "Click Needed Now below to isolate"
              : "No open depot deficits"}
          </div>
        </div>

        <div className="bg-surface-panel border border-status-complete/40 px-3.5 py-3 space-y-1">
          <div className="text-micro uppercase tracking-[0.16em] text-status-complete">
            Stocked Across YTEC
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-accent-hi">
              {codexStats.carrierDistinct}{" "}
              <span className="text-xs font-normal text-ink-secondary">on FCs</span>
            </span>
            <span className="text-micro text-status-complete">
              {codexStats.shipDistinct} in ship
            </span>
          </div>
          <div className="text-micro text-ink-secondary">
            Live carrier holds + active ship Cargo.json
          </div>
        </div>

        <div className="bg-surface-panel border border-status-active/40 px-3.5 py-3 space-y-1">
          <div className="text-micro uppercase tracking-[0.16em] text-status-active">
            Commander Watchlist
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-ink">
              {pinnedSet.size}
            </span>
            <span className="text-micro text-ink-secondary">
              Showing {filtered.length}
            </span>
          </div>
          <div className="text-micro text-ink-secondary">
            Star any commodity to pin across Hauling
          </div>
        </div>
      </section>

      {/* Header & Filter Bar */}
      <section className="bg-surface-panel border border-hairline p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
            <Package className="w-3.5 h-3.5 text-accent" />
            <span>
              Complete ED Commodity Registry ({filtered.length} /{" "}
              {ED_COMMODITY_CATALOG.totalCount})
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono-tabular text-micro">
            <button
              type="button"
              onClick={() =>
                allMin
                  ? catCollapse.expandAll()
                  : catCollapse.collapseAll(visibleCatIds)
              }
              className="px-2 py-0.5 uppercase border border-hairline bg-surface-canvas text-accent-hi hover:border-accent cursor-pointer"
            >
              {allMin ? "Expand All" : "Minimize All"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-caption">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 412 commodities (Steel, CMM, AI Relics, Refinery)..."
            className="flex-1 min-w-[200px] bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
          />

          <div className="inline-flex border border-hairline flex-wrap">
            {(
              [
                ["all", "All"],
                ["needed", `Needed Now (${codexStats.activeDemandItems})`],
                ["trailblazers", "Trailblazers"],
                ["standard", "Standard"],
                ["rare", "Rare"],
                ["pinned", `Pinned (${pinnedSet.size})`],
              ] as const
            ).map(([id, label], idx) => (
              <button
                key={id}
                type="button"
                onClick={() => setScope(id)}
                className={`px-2.5 py-1.5 text-micro uppercase cursor-pointer ${
                  idx > 0 ? "border-l border-hairline" : ""
                } ${
                  scope === id
                    ? id === "needed"
                      ? "bg-status-critical/20 text-status-critical"
                      : "bg-accent/20 text-ink"
                    : "bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="bg-surface-canvas border border-hairline px-2.5 py-1.5 text-ink"
          >
            <option value="all">All Categories (16)</option>
            {ED_COMMODITY_CATALOG.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Collapsible Category Groups */}
      {grouped.length === 0 ? (
        <div className="bg-surface-panel border border-hairline p-6 text-xs font-mono-tabular text-ink-secondary">
          No commodities match your current filter.
        </div>
      ) : (
        <div className="space-y-2.5">
          {grouped.map((group) => {
            const min = catCollapse.isCollapsed(group.category);
            const accent = getCategoryAccent(group.category);
            const activeNeedCount = group.items.filter(
              ({ meta }) => (liveDemandMap.get(meta.symbol)?.rawRemaining ?? 0) > 0
            ).length;
            const catNeedTons = group.items.reduce(
              (acc, { meta }) =>
                acc + (liveDemandMap.get(meta.symbol)?.rawRemaining ?? 0),
              0
            );
            const catShipTons = group.items.reduce(
              (acc, { meta }) => acc + (shipCargoMap.get(meta.symbol) ?? 0),
              0
            );

            return (
              <section
                key={group.category}
                className="bg-surface-panel border border-hairline"
              >
                <button
                  type="button"
                  onClick={() => catCollapse.toggle(group.category)}
                  className="w-full px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-surface-elevated/60 cursor-pointer"
                >
                  <div className="flex items-center gap-2 font-mono-tabular text-xs uppercase tracking-[0.14em] flex-wrap">
                    {min ? (
                      <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
                    )}
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: accent }}
                    />
                    <span className="text-ink">
                      {group.category} ({group.items.length})
                    </span>
                    {activeNeedCount > 0 && (
                      <span className="px-1.5 py-0.5 text-micro bg-status-critical/15 border border-status-critical/45 text-status-critical">
                        {activeNeedCount} NEEDED · {catNeedTons.toLocaleString()} t
                      </span>
                    )}
                    {catShipTons > 0 && (
                      <span className="px-1.5 py-0.5 text-micro bg-status-complete/15 border border-status-complete/45 text-status-complete">
                        SHIP +{catShipTons.toLocaleString()} t
                      </span>
                    )}
                  </div>
                  <span className="text-micro font-mono-tabular text-ink-secondary">
                    {min ? "EXPAND" : "HIDE"}
                  </span>
                </button>

                {!min && (
                  <div className="border-t border-hairline overflow-x-auto">
                    <div className="relic-manifest-wrap">
                      <table className="relic-manifest-table w-full text-left border-collapse font-mono-tabular text-caption">
                        <thead className="text-micro text-ink-secondary uppercase border-b border-hairline bg-surface-canvas/60">
                          <tr>
                            <th className="py-1 pl-3.5 pr-2 w-10">Pin</th>
                            <th className="py-1 px-2 relic-col-commodity">Commodity</th>
                            <th className="py-1 px-2 w-48">Producing Economy</th>
                            <th className="py-1 px-2 text-right w-28 whitespace-nowrap">System Need</th>
                            <th className="py-1 px-2 text-right w-28 whitespace-nowrap">YTEC Carriers</th>
                            <th className="py-1 px-2 text-right w-24 whitespace-nowrap">Ship Hold</th>
                            <th className="py-1 pl-2 pr-3.5 text-right w-20 whitespace-nowrap">Source</th>
                          </tr>
                        </thead>
                      <tbody className="divide-y divide-hairline/40">
                        {group.items.map(({ meta }) => {
                          const live = liveDemandMap.get(meta.symbol);
                          const carrierQty = carrierStockMap.get(meta.symbol) ?? 0;
                          const shipQty = shipCargoMap.get(meta.symbol) ?? 0;
                          const isPinned = pinnedSet.has(meta.symbol);
                          const isRelic = meta.symbol === "airelics";

                          return (
                            <tr
                              key={meta.symbol}
                              className={
                                isRelic
                                  ? "bg-status-critical/10 hover:bg-status-critical/15"
                                  : dockedUsable && findBuyable(dockedIndex, meta.symbol, meta.name)
                                    ? "bg-status-complete/10 border-l-2 border-l-status-complete hover:bg-status-complete/15"
                                    : "hover:bg-surface-elevated/50"
                              }
                            >
                              <td className="py-1 pl-3.5 pr-2">
                                <button
                                  type="button"
                                  disabled={pinBusy === meta.symbol}
                                  onClick={() => void handleTogglePin(meta.symbol)}
                                  title={isPinned ? "Unpin commodity" : "Pin to your profile"}
                                  className="cursor-pointer disabled:opacity-40"
                                >
                                  <Star
                                    className={`w-3.5 h-3.5 ${
                                      isPinned
                                        ? "fill-status-active text-status-active"
                                        : "text-ink-tertiary hover:text-status-active"
                                    }`}
                                  />
                                </button>
                              </td>
                              <td className="py-1 px-2 text-ink">
                                <span className="font-medium">{meta.name}</span>
                                <BuyHereBadge symbol={meta.symbol} name={meta.name} />
                                {meta.rare && (
                                  <span className="ml-1.5 px-1 text-micro border border-status-active/45 bg-status-active/10 text-status-active">
                                    RARE
                                  </span>
                                )}
                                {meta.trailblazersUsed && (
                                  <span className="ml-1.5 px-1 text-micro border border-accent/35 bg-accent/10 text-accent-hi">
                                    COLONY
                                  </span>
                                )}
                                {isRelic && (
                                  <span className="ml-1.5 px-1 text-micro border border-status-critical/60 bg-status-critical/20 text-status-critical">
                                    CONTAINED ARTIFACT
                                  </span>
                                )}
                              </td>
                              <td className="py-1 px-2 text-ink-secondary text-micro truncate max-w-[220px]">
                                {meta.producedBy.join(" · ")}
                              </td>
                              <td className="py-1 px-2 text-right whitespace-nowrap">
                                {live && live.rawRemaining > 0 ? (
                                  <span className="text-status-warning font-semibold">
                                    {live.rawRemaining.toLocaleString()} t
                                  </span>
                                ) : (
                                  <span className="text-ink-tertiary">--</span>
                                )}
                              </td>
                              <td className="py-1 px-2 text-right whitespace-nowrap">
                                {carrierQty > 0 ? (
                                  <span className="text-accent-hi">
                                    {carrierQty.toLocaleString()} t
                                  </span>
                                ) : (
                                  <span className="text-ink-tertiary">--</span>
                                )}
                              </td>
                              <td className="py-1 px-2 text-right whitespace-nowrap">
                                {shipQty > 0 ? (
                                  <span className="text-status-complete font-semibold">
                                    +{shipQty.toLocaleString()} t
                                  </span>
                                ) : (
                                  <span className="text-ink-tertiary">--</span>
                                )}
                              </td>
                              <td className="py-1 pl-2 pr-3.5 text-right whitespace-nowrap">
                                {!meta.rare && meta.category !== "Salvage" && meta.category !== "NonMarketable" ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenSourcing({
                                        name: meta.name,
                                        deficit:
                                          live?.netDeficit ||
                                          profile?.shipCargoCapacity ||
                                          720,
                                      })
                                    }
                                    className="px-2 py-0.5 border border-accent/45 bg-accent/10 text-accent-hi hover:bg-accent/20 text-micro inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Search className="w-2.5 h-2.5" />
                                    <span>Find</span>
                                  </button>
                                ) : (
                                  <span className="text-micro text-ink-tertiary">
                                    {meta.rare ? "RARE" : "SPECIAL"}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
