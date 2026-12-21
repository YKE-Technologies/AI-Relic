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
        <div className="bg-[#101218] border border-[#3B9EFF]/40 px-3.5 py-3 space-y-1">
          <div className="text-[9px] uppercase tracking-[0.16em] text-[#6CC6FF]">
            Galactic Commodity Registry
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-[#EDF2FA]">
              {ED_COMMODITY_CATALOG.totalCount}
            </span>
            <span className="text-[10px] text-[#8B93A7]">
              {ED_COMMODITY_CATALOG.categories.length} categories
            </span>
          </div>
          <div className="text-[10px] text-[#8B93A7]">
            {ED_COMMODITY_CATALOG.standardCount} standard ·{" "}
            {ED_COMMODITY_CATALOG.rareCount} rare
          </div>
        </div>

        <div
          className={`bg-[#101218] border px-3.5 py-3 space-y-1 ${
            codexStats.activeDemandItems > 0
              ? "border-[#D93848]/45"
              : "border-[#4FB39A]/40"
          }`}
        >
          <div
            className={`text-[9px] uppercase tracking-[0.16em] ${
              codexStats.activeDemandItems > 0
                ? "text-[#F04E5E]"
                : "text-[#4FB39A]"
            }`}
          >
            Active HIP 88323 Demand
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`text-xl font-semibold ${
                codexStats.activeDemandItems > 0
                  ? "text-[#F04E5E]"
                  : "text-[#4FB39A]"
              }`}
            >
              {codexStats.activeDemandItems}{" "}
              <span className="text-xs font-normal text-[#8B93A7]">items</span>
            </span>
            <span className="text-[10px] text-[#E6E8EE]">
              {codexStats.totalRemainingTons.toLocaleString()} t
            </span>
          </div>
          <div className="text-[10px] text-[#8B93A7]">
            {codexStats.activeDemandItems > 0
              ? "Click Needed Now below to isolate"
              : "No open depot deficits"}
          </div>
        </div>

        <div className="bg-[#101218] border border-[#4FB39A]/40 px-3.5 py-3 space-y-1">
          <div className="text-[9px] uppercase tracking-[0.16em] text-[#4FB39A]">
            Stocked Across YTEC
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-[#6CC6FF]">
              {codexStats.carrierDistinct}{" "}
              <span className="text-xs font-normal text-[#8B93A7]">on FCs</span>
            </span>
            <span className="text-[10px] text-[#4FB39A]">
              {codexStats.shipDistinct} in ship
            </span>
          </div>
          <div className="text-[10px] text-[#8B93A7]">
            Live carrier holds + active ship Cargo.json
          </div>
        </div>

        <div className="bg-[#101218] border border-[#D99B38]/40 px-3.5 py-3 space-y-1">
          <div className="text-[9px] uppercase tracking-[0.16em] text-[#F5C97B]">
            Commander Watchlist
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xl font-semibold text-[#EDF2FA]">
              {pinnedSet.size}
            </span>
            <span className="text-[10px] text-[#8B93A7]">
              Showing {filtered.length}
            </span>
          </div>
          <div className="text-[10px] text-[#8B93A7]">
            Star any commodity to pin across Hauling
          </div>
        </div>
      </section>

      {/* Header & Filter Bar */}
      <section className="bg-[#101218] border border-[#242936] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
            <Package className="w-3.5 h-3.5 text-[#3B9EFF]" />
            <span>
              Complete ED Commodity Registry ({filtered.length} /{" "}
              {ED_COMMODITY_CATALOG.totalCount})
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono-tabular text-[10px]">
            <button
              type="button"
              onClick={() =>
                allMin
                  ? catCollapse.expandAll()
                  : catCollapse.collapseAll(visibleCatIds)
              }
              className="px-2 py-0.5 uppercase border border-[#242936] bg-[#090A0D] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
            >
              {allMin ? "Expand All" : "Minimize All"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px]">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 412 commodities (Steel, CMM, AI Relics, Refinery)..."
            className="flex-1 min-w-[200px] bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
          />

          <div className="inline-flex border border-[#242936] flex-wrap">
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
                className={`px-2.5 py-1.5 text-[10px] uppercase cursor-pointer ${
                  idx > 0 ? "border-l border-[#242936]" : ""
                } ${
                  scope === id
                    ? id === "needed"
                      ? "bg-[#D93848]/20 text-[#FFD4D8]"
                      : "bg-[#3B9EFF]/20 text-[#EDF2FA]"
                    : "bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="bg-[#090A0D] border border-[#242936] px-2.5 py-1.5 text-[#E6E8EE]"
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
        <div className="bg-[#101218] border border-[#242936] p-6 text-xs font-mono-tabular text-[#8B93A7]">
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
                className="bg-[#101218] border border-[#242936]"
              >
                <button
                  type="button"
                  onClick={() => catCollapse.toggle(group.category)}
                  className="w-full px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#161922]/60 cursor-pointer"
                >
                  <div className="flex items-center gap-2 font-mono-tabular text-xs uppercase tracking-[0.14em] flex-wrap">
                    {min ? (
                      <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
                    )}
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: accent }}
                    />
                    <span className="text-[#EDF2FA]">
                      {group.category} ({group.items.length})
                    </span>
                    {activeNeedCount > 0 && (
                      <span className="px-1.5 py-0.5 text-[9px] bg-[#D93848]/15 border border-[#D93848]/45 text-[#FF8A95]">
                        {activeNeedCount} NEEDED · {catNeedTons.toLocaleString()} t
                      </span>
                    )}
                    {catShipTons > 0 && (
                      <span className="px-1.5 py-0.5 text-[9px] bg-[#4FB39A]/15 border border-[#4FB39A]/45 text-[#4FB39A]">
                        SHIP +{catShipTons.toLocaleString()} t
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
                    {min ? "EXPAND" : "HIDE"}
                  </span>
                </button>

                {!min && (
                  <div className="border-t border-[#242936] overflow-x-auto">
                    <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                      <thead className="text-[10px] text-[#8B93A7] uppercase border-b border-[#242936] bg-[#090A0D]/60">
                        <tr>
                          <th className="py-1 pl-3.5 pr-2 w-10">Pin</th>
                          <th className="py-1 px-2">Commodity</th>
                          <th className="py-1 px-2 w-56">Producing Economy</th>
                          <th className="py-1 px-2 text-right w-28">HIP 88323 Need</th>
                          <th className="py-1 px-2 text-right w-28">YTEC Carriers</th>
                          <th className="py-1 px-2 text-right w-24">Ship Hold</th>
                          <th className="py-1 pl-2 pr-3.5 text-right w-20">Source</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#242936]/40">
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
                                  ? "bg-[#D93848]/10 hover:bg-[#D93848]/15"
                                  : dockedUsable && findBuyable(dockedIndex, meta.symbol, meta.name)
                                    ? "bg-[#4FB39A]/10 border-l-2 border-l-[#4FB39A] hover:bg-[#4FB39A]/15"
                                    : "hover:bg-[#161922]/50"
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
                                        ? "fill-[#D99B38] text-[#D99B38]"
                                        : "text-[#5A6275] hover:text-[#D99B38]"
                                    }`}
                                  />
                                </button>
                              </td>
                              <td className="py-1 px-2 text-[#E6E8EE]">
                                <span className="font-medium">{meta.name}</span>
                                <BuyHereBadge symbol={meta.symbol} name={meta.name} />
                                {meta.rare && (
                                  <span className="ml-1.5 px-1 text-[9px] border border-[#D99B38]/45 bg-[#D99B38]/10 text-[#D99B38]">
                                    RARE
                                  </span>
                                )}
                                {meta.trailblazersUsed && (
                                  <span className="ml-1.5 px-1 text-[9px] border border-[#3B9EFF]/35 bg-[#3B9EFF]/10 text-[#6CC6FF]">
                                    COLONY
                                  </span>
                                )}
                                {isRelic && (
                                  <span className="ml-1.5 px-1 text-[9px] border border-[#D93848]/60 bg-[#D93848]/20 text-[#FF8A95]">
                                    CONTAINED ARTIFACT
                                  </span>
                                )}
                              </td>
                              <td className="py-1 px-2 text-[#8B93A7] text-[10px] truncate max-w-[220px]">
                                {meta.producedBy.join(" · ")}
                              </td>
                              <td className="py-1 px-2 text-right whitespace-nowrap">
                                {live && live.rawRemaining > 0 ? (
                                  <span className="text-[#F04E5E] font-semibold">
                                    {live.rawRemaining.toLocaleString()} t
                                  </span>
                                ) : (
                                  <span className="text-[#5A6275]">--</span>
                                )}
                              </td>
                              <td className="py-1 px-2 text-right whitespace-nowrap">
                                {carrierQty > 0 ? (
                                  <span className="text-[#6CC6FF]">
                                    {carrierQty.toLocaleString()} t
                                  </span>
                                ) : (
                                  <span className="text-[#5A6275]">--</span>
                                )}
                              </td>
                              <td className="py-1 px-2 text-right whitespace-nowrap">
                                {shipQty > 0 ? (
                                  <span className="text-[#4FB39A] font-semibold">
                                    +{shipQty.toLocaleString()} t
                                  </span>
                                ) : (
                                  <span className="text-[#5A6275]">--</span>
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
                                    className="px-2 py-0.5 border border-[#3B9EFF]/45 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 text-[10px] inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Search className="w-2.5 h-2.5" />
                                    <span>Find</span>
                                  </button>
                                ) : (
                                  <span className="text-[9px] text-[#5A6275]">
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
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
