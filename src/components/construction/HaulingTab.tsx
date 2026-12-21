import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Layers,
  Search,
  Star,
} from "lucide-react";
import {
  formatCommodityDisplayName,
  groupByCommodityCategory,
} from "../../lib/commodities/catalog";
import {
  claimHaulingTask,
  releaseHaulingTask,
  setDepotBuildType,
  updateUserProfile,
} from "../../lib/ipc";
import {
  aggregateActiveDepots,
  computeNetDepotDeficits,
  inferDepotBuildType,
  type NetDepotCommodity,
  type TrailblazersCatalog,
} from "../../lib/trailblazers/planner";
import type {
  ActiveDepot,
  FleetCarrier,
  HaulerClaimItem,
  SystemBody,
  UserProfile,
} from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { findBuyable } from "../../lib/construction/dockedMarket";
import {
  BuyHereBadge,
  buyHereRowClass,
  useDockedMarket,
} from "./DockedMarketContext";
import {
  nextSort,
  sortCategorizedGroups,
  sortCommodityEntries,
  sortCommodityRows,
  type CommoditySort,
  type CommoditySortKey,
} from "../../lib/commodities/tableSort";
import { EdIcon } from "../shell/EdIcon";

const SORT_STORAGE_KEY = "airelic.hauling.sort";

function loadSort(): CommoditySort | null {
  try {
    const raw = window.localStorage.getItem(SORT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.key === "string" && (parsed.dir === "asc" || parsed.dir === "desc")) {
      return parsed as CommoditySort;
    }
  } catch {
    // Malformed or restricted storage: fall back to catalog order
  }
  return null;
}

interface SortableThProps {
  sortKey: CommoditySortKey;
  sort: CommoditySort | null;
  onSort: (key: CommoditySortKey) => void;
  className: string;
  align?: "left" | "right";
  children: ReactNode;
}

function SortableTh({
  sortKey,
  sort,
  onSort,
  className,
  align = "right",
  children,
}: SortableThProps) {
  const active = sort?.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      className={className}
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        title="Sort (click again to reverse, third click resets)"
        className={`inline-flex items-center gap-1 uppercase cursor-pointer hover:text-[#EDF2FA] ${
          align === "right" ? "flex-row-reverse" : ""
        } ${active ? "text-[#6CC6FF]" : ""}`}
      >
        <span>{children}</span>
        <Icon className={`w-2.5 h-2.5 ${active ? "" : "opacity-40"}`} />
      </button>
    </th>
  );
}

interface HaulingTabProps {
  depots: readonly ActiveDepot[];
  carriers: readonly FleetCarrier[];
  claims: readonly HaulerClaimItem[];
  catalog: TrailblazersCatalog | null;
  bodyById: ReadonlyMap<number, SystemBody>;
  shipCargoMap: ReadonlyMap<string, number>;
  profile: UserProfile | null;
  onRefresh: () => Promise<void>;
  onFocusBody: (bodyId: number) => void;
  onOpenSourcing: (target: { name: string; deficit: number }) => void;
}

export function HaulingTab({
  depots,
  carriers,
  claims,
  catalog,
  bodyById,
  shipCargoMap,
  profile,
  onRefresh,
  onFocusBody,
  onOpenSourcing,
}: HaulingTabProps) {
  const sections = useCollapsibleSet("hauling.sections", ["completed_depots"]);
  const depotCollapse = useCollapsibleSet("hauling.depots");
  const catCollapse = useCollapsibleSet("hauling.categories");

  const activeDepots = useMemo(
    () => depots.filter((d) => !d.complete && !d.failed),
    [depots]
  );
  const completedDepots = useMemo(
    () => depots.filter((d) => d.complete || d.failed),
    [depots]
  );

  const [groupByCategory, setGroupByCategory] = useState(true);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [sort, setSort] = useState<CommoditySort | null>(loadSort);

  useEffect(() => {
    try {
      if (sort) window.localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(sort));
      else window.localStorage.removeItem(SORT_STORAGE_KEY);
    } catch {
      // Non-fatal in restricted storage contexts
    }
  }, [sort]);

  const onSort = (key: CommoditySortKey) => setSort((cur) => nextSort(cur, key));

  const pinnedSet = useMemo(
    () => new Set(profile?.pinnedCommodities ?? []),
    [profile?.pinnedCommodities]
  );

  const shipCapacity = profile?.shipCargoCapacity ?? 720;

  const togglePin = async (symbol: string) => {
    if (!profile) return;
    const next = pinnedSet.has(symbol)
      ? profile.pinnedCommodities.filter((s) => s !== symbol)
      : [...profile.pinnedCommodities, symbol];
    await updateUserProfile({ pinnedCommodities: next });
    await onRefresh();
  };

  const { index: dockedIndex, usable: dockedUsable, buyableOnly } =
    useDockedMarket();
  const buyableFilterActive = dockedUsable && buyableOnly;
  const isBuyableHere = (symbol: string, name?: string) =>
    dockedUsable && !!findBuyable(dockedIndex, symbol, name);

  const combinedRows = useMemo(() => {
    const base = aggregateActiveDepots(depots, carriers, shipCargoMap);
    const filtered = pinnedOnly ? base.filter((r) => pinnedSet.has(r.symbol)) : base;
    const buyableFiltered = buyableFilterActive
      ? filtered.filter((r) => !!findBuyable(dockedIndex, r.symbol, r.name))
      : filtered;
    return sortCommodityRows(buyableFiltered, sort);
  }, [depots, carriers, shipCargoMap, pinnedOnly, pinnedSet, sort, buyableFilterActive, dockedIndex]);

  const combinedGrouped = useMemo(
    () =>
      sortCategorizedGroups(
        groupByCommodityCategory<NetDepotCommodity>(
          combinedRows,
          (r) => r.symbol,
          (r) => r.name
        ),
        sort
      ),
    [combinedRows, sort]
  );

  const totals = useMemo(() => {
    const allAgg = aggregateActiveDepots(depots, carriers, shipCargoMap);
    const totalRequired = allAgg.reduce((acc, r) => acc + r.required, 0);
    const totalProvided = allAgg.reduce((acc, r) => acc + r.provided, 0);
    const rawRemaining = allAgg.reduce((acc, r) => acc + r.rawRemaining, 0);
    const netDeficit = allAgg.reduce((acc, r) => acc + r.netDeficit, 0);
    const coveredByCarriers = Math.max(0, rawRemaining - netDeficit);
    const shipMatchTons = allAgg.reduce(
      (acc, r) => acc + Math.min(r.rawRemaining, r.inShipCargo),
      0
    );
    // Avoid double-counting ship tons against net deficit if carriers already cover part
    const shipBeyondCarriers = allAgg.reduce(
      (acc, r) => acc + Math.min(r.netDeficit, r.inShipCargo),
      0
    );
    const afterShipAndCarriers = Math.max(0, netDeficit - shipBeyondCarriers);
    const awaitingManifestCount = depots.filter(
      (d) => !d.complete && !d.failed && d.resources.length === 0
    ).length;
    const completedCount = depots.filter((d) => d.complete).length;
    return {
      totalRequired,
      totalProvided,
      rawRemaining,
      netDeficit,
      coveredByCarriers,
      shipMatchTons,
      shipBeyondCarriers,
      afterShipAndCarriers,
      awaitingManifestCount,
      completedCount,
    };
  }, [depots, carriers, shipCargoMap]);

  const depotIds = useMemo(
    () => activeDepots.map((d) => String(d.marketId)),
    [activeDepots]
  );
  const allDepotsMinimized = depotCollapse.allCollapsed(depotIds);
  const rollupCollapsed = sections.isCollapsed("combined_rollup");
  const completedCollapsed = sections.isCollapsed("completed_depots");

  const renderDepotRow = (
    depot: ActiveDepot,
    r: NetDepotCommodity,
    producedBy: string[]
  ) => {
    const rowClaims = claims.filter(
      (cl) =>
        cl.depotMarketId === depot.marketId && cl.commoditySymbol === r.symbol
    );
    const claimedSum = rowClaims.reduce((acc, cl) => acc + cl.claimedTons, 0);
    const isPinned = pinnedSet.has(r.symbol);
    const claimAmt = Math.min(shipCapacity, r.netDeficit);

    return (
      <tr key={r.symbol} className={buyHereRowClass(isBuyableHere(r.symbol, r.name) ? findBuyable(dockedIndex, r.symbol, r.name) : undefined)}>
        <td className="py-1 pr-3 text-[#E6E8EE]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => void togglePin(r.symbol)}
              title={isPinned ? "Unpin commodity" : "Pin commodity to profile"}
              className="cursor-pointer"
            >
              <Star
                className={`w-3 h-3 ${
                  isPinned
                    ? "fill-[#D99B38] text-[#D99B38]"
                    : "text-[#5A6275] hover:text-[#D99B38]"
                }`}
              />
            </button>
            <span>{formatCommodityDisplayName(r.symbol, r.name)}</span>
            <BuyHereBadge symbol={r.symbol} name={r.name} />
            <span className="text-[9px] text-[#8B93A7]">
              [{producedBy[0] ?? "Market"}]
            </span>
          </div>
          {rowClaims.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-0.5 pl-4">
              {rowClaims.map((cl) => {
                const isMine =
                  (profile?.userId && cl.ownerUserId === profile.userId) ||
                  cl.cmdrName === profile?.cmdrName;
                return (
                  <button
                    key={cl.claimId}
                    type="button"
                    title="Click to release hauling claim"
                    onClick={async () => {
                      await releaseHaulingTask(cl.claimId);
                      await onRefresh();
                    }}
                    className={`px-1 text-[9px] border hover:border-[#D93848] hover:text-[#F04E5E] cursor-pointer ${
                      isMine
                        ? "bg-[#4FB39A]/15 border-[#4FB39A]/50 text-[#4FB39A]"
                        : "bg-[#3B9EFF]/10 border-[#3B9EFF]/35 text-[#6CC6FF]"
                    }`}
                  >
                    {isMine ? "YOU" : cl.cmdrName}: {cl.claimedTons}t ×
                  </button>
                );
              })}
            </div>
          )}
        </td>
        <td className="py-1 px-2 text-right text-[#8B93A7] whitespace-nowrap">
          {r.provided.toLocaleString()} / {r.required.toLocaleString()}
        </td>
        <td className="py-1 px-2 text-right text-[#E6E8EE] whitespace-nowrap">
          {r.rawRemaining.toLocaleString()} t
        </td>
        <td className="py-1 px-2 text-right whitespace-nowrap">
          {r.inShipCargo > 0 ? (
            <span className="text-[#4FB39A] font-semibold">
              +{r.inShipCargo.toLocaleString()} t
            </span>
          ) : (
            <span className="text-[#5A6275]">--</span>
          )}
        </td>
        <td className="py-1 px-2 text-right text-[#6CC6FF] whitespace-nowrap">
          {r.stagedOnCarriers > 0 ? `${r.stagedOnCarriers.toLocaleString()} t` : "--"}
        </td>
        <td
          className={`py-1 px-2 text-right font-semibold whitespace-nowrap ${
            r.netDeficit === 0 ? "text-[#4FB39A]" : "text-[#F04E5E]"
          }`}
        >
          {r.netDeficit.toLocaleString()} t
        </td>
        <td className="py-1 px-2 text-right text-[#6CC6FF] whitespace-nowrap">
          {claimedSum > 0 ? `${claimedSum.toLocaleString()} t` : "--"}
        </td>
        <td className="py-1 pl-2 text-right space-x-1 whitespace-nowrap">
          {r.netDeficit > 0 ? (
            <>
              <button
                type="button"
                title={`Claim ${claimAmt}t using your profile ship capacity (${shipCapacity}t)`}
                onClick={async () => {
                  await claimHaulingTask(depot.marketId, r.symbol, claimAmt);
                  await onRefresh();
                }}
                className="px-1.5 py-0.5 border border-[#4FB39A]/50 bg-[#4FB39A]/10 text-[#4FB39A] hover:bg-[#4FB39A]/20 text-[10px] cursor-pointer"
              >
                Claim {claimAmt}t
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenSourcing({ name: r.name, deficit: r.netDeficit })
                }
                className="px-2 py-0.5 border border-[#3B9EFF]/50 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Search className="w-2.5 h-2.5" />
                <span>Find</span>
              </button>
            </>
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#4FB39A] inline" />
          )}
        </td>
      </tr>
    );
  };

  const pctDelivered =
    totals.totalRequired > 0
      ? (totals.totalProvided / totals.totalRequired) * 100
      : 0;
  const pctShip =
    totals.totalRequired > 0
      ? (totals.shipBeyondCarriers / totals.totalRequired) * 100
      : 0;
  const pctCarriers =
    totals.totalRequired > 0
      ? (totals.coveredByCarriers / totals.totalRequired) * 100
      : 0;
  const pctUnsourced = Math.max(
    0,
    100 - pctDelivered - pctShip - pctCarriers
  );

  return (
    <div className="space-y-4">
      {/* 4-Card Hauling Command Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="relic-kpi border-t-2 border-t-[#3B9EFF] px-4 py-3.5 space-y-1.5">
          <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
            Active HIP 88323 Depots
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
            <span className="text-2xl font-semibold text-[#EEF1F7]">
              {activeDepots.length}
            </span>
            {completedDepots.length > 0 && (
              <span className="text-[11px] text-[#4FB39A]">
                {completedDepots.length} complete
              </span>
            )}
          </div>
          <div className="text-[11px] text-[#656E85]">
            {totals.awaitingManifestCount > 0
              ? `${totals.awaitingManifestCount} awaiting manifest pulse`
              : "All depot manifests synced"}
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-[#D99B38] px-4 py-3.5 space-y-1.5">
          <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
            Total Remaining Haul
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
            <span className="text-2xl font-semibold text-[#EEF1F7]">
              {totals.rawRemaining.toLocaleString()} t
            </span>
            <span className="text-[11px] text-[#9AA3B8]">
              {Math.ceil(totals.rawRemaining / Math.max(1, shipCapacity))} trips
            </span>
          </div>
          <div className="text-[11px] text-[#656E85]">
            Ship claim preset: {shipCapacity.toLocaleString()} t
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-[#4FB39A] px-4 py-3.5 space-y-1.5">
          <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
            Staged (Ship + Carriers)
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
            <span className="text-2xl font-semibold text-[#6CC6FF]">
              {(totals.coveredByCarriers + totals.shipBeyondCarriers).toLocaleString()}{" "}
              t
            </span>
            {totals.shipMatchTons > 0 && (
              <span className="text-[11px] text-[#4FB39A]">
                +{totals.shipMatchTons.toLocaleString()} t ship
              </span>
            )}
          </div>
          <div className="text-[11px] text-[#656E85]">
            {totals.coveredByCarriers.toLocaleString()} t across{" "}
            {carriers.length} carrier{carriers.length === 1 ? "" : "s"}
          </div>
        </div>

        <div
          className={`relic-kpi border-t-2 px-4 py-3.5 space-y-1.5 ${
            totals.netDeficit === 0
              ? "border-t-[#4FB39A]"
              : "border-t-[#D93848]"
          }`}
        >
          <div
            className={`text-[9px] uppercase tracking-[0.16em] ${
              totals.netDeficit === 0 ? "text-[#4FB39A]" : "text-[#F04E5E]"
            }`}
          >
            Net Colony Deficit
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`text-xl font-semibold ${
                totals.netDeficit === 0 ? "text-[#4FB39A]" : "text-[#F04E5E]"
              }`}
            >
              {totals.netDeficit.toLocaleString()} t
            </span>
            {totals.totalRequired > 0 && (
              <span className="text-[10px] text-[#8B93A7]">
                {pctDelivered.toFixed(1)}% done
              </span>
            )}
          </div>
          <div className="text-[10px] text-[#8B93A7]">
            {totals.netDeficit === 0
              ? "All remaining cargo covered"
              : "Still to buy / source externally"}
          </div>
        </div>
      </section>

      {/* Stacked Colony Haulage Coverage Bar */}
      {totals.totalRequired > 0 && (
        <section className="bg-[#101218] border border-[#242936] px-3.5 py-2.5 space-y-2 font-mono-tabular">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <span className="uppercase tracking-[0.14em] text-[#EDF2FA] font-semibold">
              Colony Haulage Completion &amp; Staging Pipeline
            </span>
            <span className="text-[#8B93A7]">
              {totals.totalProvided.toLocaleString()} /{" "}
              {totals.totalRequired.toLocaleString()} t delivered (
              {pctDelivered.toFixed(1)}%)
            </span>
          </div>

          <div className="w-full h-2.5 bg-[#090A0D] border border-[#242936] flex overflow-hidden">
            {pctDelivered > 0 && (
              <div
                title={`Delivered: ${totals.totalProvided.toLocaleString()} t (${pctDelivered.toFixed(1)}%)`}
                className="h-full bg-[#3B9EFF]"
                style={{ width: `${pctDelivered}%` }}
              />
            )}
            {pctShip > 0 && (
              <div
                title={`In Active Ship Hold: ${totals.shipBeyondCarriers.toLocaleString()} t (${pctShip.toFixed(1)}%)`}
                className="h-full bg-[#4FB39A]"
                style={{ width: `${pctShip}%` }}
              />
            )}
            {pctCarriers > 0 && (
              <div
                title={`Staged on YTEC Carriers: ${totals.coveredByCarriers.toLocaleString()} t (${pctCarriers.toFixed(1)}%)`}
                className="h-full bg-[#6CC6FF]/60"
                style={{ width: `${pctCarriers}%` }}
              />
            )}
            {pctUnsourced > 0 && (
              <div
                title={`Unsourced Deficit: ${totals.afterShipAndCarriers.toLocaleString()} t (${pctUnsourced.toFixed(1)}%)`}
                className="h-full bg-[#D93848]/35"
                style={{ width: `${pctUnsourced}%` }}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-[#8B93A7]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-[#3B9EFF]" />
              <span>
                Delivered:{" "}
                <strong className="text-[#E6E8EE]">
                  {totals.totalProvided.toLocaleString()} t
                </strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-[#4FB39A]" />
              <span>
                In Ship:{" "}
                <strong className="text-[#4FB39A]">
                  {totals.shipBeyondCarriers.toLocaleString()} t
                </strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-[#6CC6FF]/60" />
              <span>
                On Carriers:{" "}
                <strong className="text-[#6CC6FF]">
                  {totals.coveredByCarriers.toLocaleString()} t
                </strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-[#D93848]/60" />
              <span>
                Unsourced:{" "}
                <strong
                  className={
                    totals.afterShipAndCarriers === 0
                      ? "text-[#4FB39A]"
                      : "text-[#F04E5E]"
                  }
                >
                  {totals.afterShipAndCarriers.toLocaleString()} t
                </strong>
              </span>
            </span>
          </div>
        </section>
      )}

      {/* View Controls: Group by Category + Pinned Only */}
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setGroupByCategory((v) => !v)}
            className={`px-2.5 py-1 uppercase border cursor-pointer ${
              groupByCategory
                ? "border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF]"
                : "border-[#242936] bg-[#101218] text-[#8B93A7]"
            }`}
          >
            Group by ED Category: {groupByCategory ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            onClick={() => setPinnedOnly((v) => !v)}
            className={`px-2.5 py-1 uppercase border inline-flex items-center gap-1 cursor-pointer ${
              pinnedOnly
                ? "border-[#D99B38]/60 bg-[#D99B38]/15 text-[#D99B38]"
                : "border-[#242936] bg-[#101218] text-[#8B93A7]"
            }`}
          >
            <Star className="w-3 h-3" />
            <span>Pinned Only ({pinnedSet.size})</span>
          </button>
        </div>
        <span className="text-[#8B93A7]">
          CLASSIFICATION: GALACTIC MARKET CATEGORIES (16)
        </span>
      </div>

      {/* Combined Colony Shopping List (when multiple depots have manifests) */}
      {combinedRows.length > 0 &&
        depots.filter((d) => d.resources.length > 0).length >= 2 && (
          <section className="bg-[#101218] border border-[#242936]">
            <button
              type="button"
              onClick={() => sections.toggle("combined_rollup")}
              className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-[#161922]/60 cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#6CC6FF]">
                {rollupCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <Layers className="w-3.5 h-3.5" />
                <span>
                  Combined Colony Haulage Rollup ({combinedRows.length}{" "}
                  Commodities)
                </span>
              </div>
              <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
                {rollupCollapsed
                  ? `${totals.netDeficit.toLocaleString()} t net deficit · EXPAND`
                  : "MINIMIZE"}
              </span>
            </button>

            {!rollupCollapsed && (
              <div className="p-3 border-t border-[#242936] overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                  <thead className="text-[10px] text-[#8B93A7] uppercase border-b border-[#242936]">
                    <tr>
                      <SortableTh sortKey="name" sort={sort} onSort={onSort} align="left" className="py-1 pr-3">Commodity</SortableTh>
                      <SortableTh sortKey="sites" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-14">Sites</SortableTh>
                      <SortableTh sortKey="remaining" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24">Remaining</SortableTh>
                      <SortableTh sortKey="ship" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24">In Ship</SortableTh>
                      <SortableTh sortKey="carriers" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24">On Carriers</SortableTh>
                      <SortableTh sortKey="net" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24">Net Deficit</SortableTh>
                      <th className="py-1 pl-2 text-right w-20">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242936]/50">
                    {groupByCategory
                      ? combinedGrouped.map((grp) => {
                          const grpKey = `rollup:${grp.category}`;
                          const grpMin = catCollapse.isCollapsed(grpKey);
                          const grpRem = grp.items.reduce(
                            (acc, x) => acc + x.item.rawRemaining,
                            0
                          );
                          const grpNet = grp.items.reduce(
                            (acc, x) => acc + x.item.netDeficit,
                            0
                          );
                          const grpShip = grp.items.reduce(
                            (acc, x) => acc + x.item.inShipCargo,
                            0
                          );
                          const grpCarriers = grp.items.reduce(
                            (acc, x) => acc + x.item.stagedOnCarriers,
                            0
                          );
                          return (
                            <Fragment key={grp.category}>
                              <tr
                                onClick={() => catCollapse.toggle(grpKey)}
                                className="bg-[#090A0D] hover:bg-[#161922] cursor-pointer"
                              >
                                <td
                                  colSpan={2}
                                  className="py-1 px-2 text-[10px] uppercase tracking-wider"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    {grpMin ? (
                                      <ChevronRight className="w-3 h-3 text-[#8B93A7]" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3 text-[#8B93A7]" />
                                    )}
                                    <span
                                      className="w-2 h-2 rounded-full"
                                      style={{ backgroundColor: grp.accent }}
                                    />
                                    <span className="text-[#EDF2FA]">
                                      {grp.category} ({grp.items.length})
                                    </span>
                                    {grpMin && grpShip > 0 && (
                                      <span className="px-1 text-[9px] bg-[#4FB39A]/15 text-[#4FB39A] border border-[#4FB39A]/40">
                                        SHIP +{grpShip.toLocaleString()}t
                                      </span>
                                    )}
                                  </span>
                                </td>
                                <td className="py-1 px-2 text-right text-[10px] text-[#8B93A7] whitespace-nowrap">
                                  {grpRem.toLocaleString()} t
                                </td>
                                <td className="py-1 px-2 text-right text-[10px] text-[#4FB39A] font-semibold whitespace-nowrap">
                                  {grpShip > 0 ? `+${grpShip.toLocaleString()} t` : "--"}
                                </td>
                                <td className="py-1 px-2 text-right text-[10px] text-[#6CC6FF] whitespace-nowrap">
                                  {grpCarriers > 0 ? `${grpCarriers.toLocaleString()} t` : "--"}
                                </td>
                                <td
                                  className={`py-1 px-2 text-right text-[10px] font-semibold whitespace-nowrap ${
                                    grpNet === 0 ? "text-[#4FB39A]" : "text-[#F04E5E]"
                                  }`}
                                >
                                  {grpNet.toLocaleString()} t
                                </td>
                                <td className="py-1 pl-2 text-right text-[9px] text-[#5A6275]">
                                  {grpMin ? "EXPAND" : "HIDE"}
                                </td>
                              </tr>
                              {!grpMin &&
                                grp.items.map(({ item: r, meta }) => (
                                  <tr key={r.symbol} className={buyHereRowClass(isBuyableHere(r.symbol, r.name) ? findBuyable(dockedIndex, r.symbol, r.name) : undefined)}>
                                    <td className="py-1 pl-4 pr-3 text-[#E6E8EE]">
                                      {r.name}{" "}
                                      <BuyHereBadge symbol={r.symbol} name={r.name} />{" "}
                                      <span className="text-[9px] text-[#8B93A7]">
                                        [{meta.producedBy[0] ?? "Market"}]
                                      </span>
                                    </td>
                                    <td className="py-1 px-2 text-right text-[#8B93A7]">
                                      {r.depotCount ?? 1}
                                    </td>
                                    <td className="py-1 px-2 text-right text-[#E6E8EE] whitespace-nowrap">
                                      {r.rawRemaining.toLocaleString()} t
                                    </td>
                                    <td className="py-1 px-2 text-right whitespace-nowrap">
                                      {r.inShipCargo > 0 ? (
                                        <span className="text-[#4FB39A] font-semibold">
                                          +{r.inShipCargo.toLocaleString()} t
                                        </span>
                                      ) : (
                                        <span className="text-[#5A6275]">--</span>
                                      )}
                                    </td>
                                    <td className="py-1 px-2 text-right text-[#6CC6FF] whitespace-nowrap">
                                      {r.stagedOnCarriers > 0
                                        ? `${r.stagedOnCarriers.toLocaleString()} t`
                                        : "--"}
                                    </td>
                                    <td
                                      className={`py-1 px-2 text-right font-semibold whitespace-nowrap ${
                                        r.netDeficit === 0
                                          ? "text-[#4FB39A]"
                                          : "text-[#F04E5E]"
                                      }`}
                                    >
                                      {r.netDeficit.toLocaleString()} t
                                    </td>
                                    <td className="py-1 pl-2 text-right">
                                      {r.netDeficit > 0 ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onOpenSourcing({
                                              name: r.name,
                                              deficit: r.netDeficit,
                                            })
                                          }
                                          className="px-2 py-0.5 border border-[#3B9EFF]/50 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 text-[10px] inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          <Search className="w-2.5 h-2.5" />
                                          <span>Find</span>
                                        </button>
                                      ) : (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-[#4FB39A] inline" />
                                      )}
                                    </td>
                                  </tr>
                                ))}
                            </Fragment>
                          );
                        })
                      : combinedRows.map((r) => (
                          <tr key={r.symbol} className={buyHereRowClass(isBuyableHere(r.symbol, r.name) ? findBuyable(dockedIndex, r.symbol, r.name) : undefined)}>
                            <td className="py-1 pr-3 text-[#E6E8EE]">
                              {r.name}
                              <BuyHereBadge symbol={r.symbol} name={r.name} />
                            </td>
                            <td className="py-1 px-2 text-right text-[#8B93A7]">
                              {r.depotCount ?? 1}
                            </td>
                            <td className="py-1 px-2 text-right text-[#E6E8EE] whitespace-nowrap">
                              {r.rawRemaining.toLocaleString()} t
                            </td>
                            <td className="py-1 px-2 text-right whitespace-nowrap">
                              {r.inShipCargo > 0 ? (
                                <span className="text-[#4FB39A] font-semibold">
                                  +{r.inShipCargo.toLocaleString()} t
                                </span>
                              ) : (
                                <span className="text-[#5A6275]">--</span>
                              )}
                            </td>
                            <td className="py-1 px-2 text-right text-[#6CC6FF] whitespace-nowrap">
                              {r.stagedOnCarriers > 0
                                ? `${r.stagedOnCarriers.toLocaleString()} t`
                                : "--"}
                            </td>
                            <td
                              className={`py-1 px-2 text-right font-semibold whitespace-nowrap ${
                                r.netDeficit === 0
                                  ? "text-[#4FB39A]"
                                  : "text-[#F04E5E]"
                              }`}
                            >
                              {r.netDeficit.toLocaleString()} t
                            </td>
                            <td className="py-1 pl-2 text-right">
                              {r.netDeficit > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenSourcing({
                                      name: r.name,
                                      deficit: r.netDeficit,
                                    })
                                  }
                                  className="px-2 py-0.5 border border-[#3B9EFF]/50 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 text-[10px] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Search className="w-2.5 h-2.5" />
                                  <span>Find</span>
                                </button>
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#4FB39A] inline" />
                              )}
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

      {/* Individual Live Active Construction Depots */}
      <section className="bg-[#101218] border border-[#242936]">
        <div className="px-4 py-2.5 border-b border-[#242936] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
            <EdIcon name="hauling" size={15} />
            <span>Active Construction Depots ({activeDepots.length})</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden md:inline text-[10px] font-mono-tabular text-[#8B93A7]">
              NET DEFICIT = REQUIRED − PROVIDED − YTEC CARRIER HOLDS
            </span>
            {activeDepots.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  allDepotsMinimized
                    ? depotCollapse.expandAll()
                    : depotCollapse.collapseAll(depotIds)
                }
                className="px-2 py-0.5 text-[10px] font-mono-tabular uppercase border border-[#242936] bg-[#090A0D] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
              >
                {allDepotsMinimized ? "Expand All" : "Minimize All"}
              </button>
            )}
          </div>
        </div>

        {activeDepots.length === 0 ? (
          <div className="p-5 text-xs font-mono-tabular text-[#8B93A7]">
            No active HIP 88323 depots detected yet. Dock at any construction site
            in HIP 88323 (or sync Global YTEC state) to populate live commodity
            progress automatically.
          </div>
        ) : (
          <div className="divide-y divide-[#242936]">
            {activeDepots.map((depot) => {
              const rawRows = computeNetDepotDeficits(
                depot,
                carriers,
                shipCargoMap
              );
              const pinnedRows = pinnedOnly
                ? rawRows.filter((r) => pinnedSet.has(r.symbol))
                : rawRows;
              const rows = buyableFilterActive
                ? pinnedRows.filter((r) => !!findBuyable(dockedIndex, r.symbol, r.name))
                : pinnedRows;
              const claimedFor = (r: NetDepotCommodity) =>
                claims
                  .filter(
                    (cl) =>
                      cl.depotMarketId === depot.marketId &&
                      cl.commoditySymbol === r.symbol
                  )
                  .reduce((acc, cl) => acc + cl.claimedTons, 0);
              const baseGroups = groupByCommodityCategory<NetDepotCommodity>(
                rows,
                (r) => r.symbol,
                (r) => r.name
              );
              const groupedRows = sortCategorizedGroups(baseGroups, sort, claimedFor);
              // Flat view sorts across all categories rather than within each one.
              const flatEntries = sortCommodityEntries(
                baseGroups.flatMap((g) => g.items),
                (x) => x.item,
                sort,
                claimedFor
              );
              const hostBody =
                depot.bodyId != null ? bodyById.get(depot.bodyId) : undefined;
              const inferred = inferDepotBuildType(depot, catalog);
              const depotKey = String(depot.marketId);
              const minimized = depotCollapse.isCollapsed(depotKey);
              const depotRemaining = rawRows.reduce(
                (a, r) => a + r.rawRemaining,
                0
              );
              const depotRequired = rawRows.reduce((a, r) => a + r.required, 0);
              const depotDeficit = rawRows.reduce((a, r) => a + r.netDeficit, 0);
              const depotShipMatch = rawRows.reduce(
                (a, r) => a + Math.min(r.rawRemaining, r.inShipCargo),
                0
              );
              const depotStagedCover = Math.max(
                0,
                depotRemaining - depotDeficit + Math.min(depotDeficit, depotShipMatch)
              );
              const depotDonePct = Math.min(
                100,
                Math.max(0, depot.progress * 100)
              );
              const depotStagedPct =
                depotRequired > 0
                  ? Math.min(
                      100 - depotDonePct,
                      (depotStagedCover / depotRequired) * 100
                    )
                  : 0;
              const depotBorderAccent = depot.complete
                ? "border-l-[#4FB39A]"
                : rawRows.length === 0
                  ? "border-l-[#D99B38]"
                  : "border-l-[#3B9EFF]";

              return (
                <div
                  key={depot.marketId}
                  className={`px-3.5 py-2.5 space-y-2 border-l-2 ${depotBorderAccent}`}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => depotCollapse.toggle(depotKey)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        depotCollapse.toggle(depotKey);
                      }
                    }}
                    className="flex flex-wrap items-center justify-between gap-2.5 cursor-pointer select-none group"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="mt-0.5 text-[#8B93A7] group-hover:text-[#EDF2FA]">
                        {minimized ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-[#EDF2FA]">
                            {depot.stationName}
                          </span>
                          <span
                            title={`${inferred.reason}${inferred.variants.length ? ` · Models: ${inferred.variants.join(" / ")}` : ""}`}
                            className={`px-1.5 py-0.5 text-[10px] font-mono-tabular border ${
                              inferred.confirmed
                                ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                                : "border-[#D99B38]/45 bg-[#D99B38]/12 text-[#F5C97B]"
                            }`}
                          >
                            {inferred.tier ? `T${inferred.tier} ` : ""}
                            {inferred.buildType}
                            {inferred.confirmed ? "" : " (Inferred)"}
                          </span>
                          {hostBody && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onFocusBody(hostBody.bodyId);
                              }}
                              className="px-1.5 py-0.5 text-[10px] font-mono-tabular bg-[#161922] border border-[#242936] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
                            >
                              {hostBody.name}
                            </button>
                          )}
                          {minimized && rawRows.length > 0 && (
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-mono-tabular border ${
                                depotDeficit === 0
                                  ? "border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[#4FB39A]"
                                  : "border-[#D93848]/40 bg-[#D93848]/10 text-[#F04E5E]"
                              }`}
                            >
                              {depotRemaining.toLocaleString()} t rem ·{" "}
                              {depotDeficit.toLocaleString()} t net
                            </span>
                          )}
                          {minimized && depotShipMatch > 0 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono-tabular border border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]">
                              SHIP +{depotShipMatch.toLocaleString()}t
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono-tabular text-[#8B93A7] flex items-center gap-2 flex-wrap mt-0.5">
                          <span>
                            Market #{depot.marketId} ·{" "}
                            {rawRows.length > 0 || depot.complete
                              ? `${(depot.progress * 100).toFixed(1)}% complete · ${rawRows.length} commodities`
                              : "Awaiting commodity manifest"}
                            {depot.sourceCmdr ? ` · Updated by ${depot.sourceCmdr}` : ""}
                          </span>
                          {!minimized && catalog && (
                            <select
                              aria-label="Override depot build type"
                              value={depot.buildType ?? ""}
                              onClick={(e) => e.stopPropagation()}
                              onChange={async (e) => {
                                e.stopPropagation();
                                const val = e.target.value || null;
                                await setDepotBuildType(depot.marketId, val);
                                await onRefresh();
                              }}
                              className="bg-[#090A0D] border border-[#242936] px-1.5 py-0.5 text-[10px] text-[#E6E8EE] cursor-pointer"
                            >
                              <option value="">
                                Auto-Detect ({inferred.buildType})
                              </option>
                              {catalog.facilities.map((f) => (
                                <option key={f.key} value={f.key}>
                                  Confirm: T{f.tier} {f.buildType ?? f.name}
                                  {f.variants && f.variants.length > 0
                                    ? ` (${f.variants.slice(0, 2).join("/")})`
                                    : ""}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-[10px] font-mono-tabular text-[#EDF2FA] font-semibold w-10 text-right">
                        {depotDonePct.toFixed(0)}%
                      </span>
                      <div className="w-36 h-2 bg-[#090A0D] border border-[#242936] flex overflow-hidden">
                        <div
                          className={`h-full ${
                            depot.complete ? "bg-[#4FB39A]" : "bg-[#3B9EFF]"
                          }`}
                          style={{ width: `${depotDonePct}%` }}
                        />
                        {depotStagedPct > 0 && (
                          <div
                            title={`Staged in ship/carriers: ${depotStagedCover.toLocaleString()} t`}
                            className="h-full bg-[#4FB39A]/60"
                            style={{ width: `${depotStagedPct}%` }}
                          />
                        )}
                      </div>
                      <span className="text-[10px] font-mono-tabular text-[#8B93A7] uppercase w-12 text-right">
                        {minimized ? "Expand" : "Hide"}
                      </span>
                    </div>
                  </div>

                  {!minimized &&
                    (rawRows.length === 0 && !depot.complete ? (
                      <div className="p-3 bg-[#161922]/70 border border-[#242936] text-[11px] font-mono-tabular text-[#8B93A7]">
                        Detected from docking telemetry, but Elite Dangerous did
                        not emit a commodity manifest packet during that visit.
                        Re-dock or open Construction Services in-game to populate
                        required haulage.
                      </div>
                    ) : rows.length === 0 && pinnedOnly ? (
                      <div className="p-3 bg-[#161922]/70 border border-[#242936] text-[11px] font-mono-tabular text-[#8B93A7]">
                        No pinned commodities in this depot. Turn off Pinned Only
                        to view all {rawRows.length} items.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                          <thead className="text-[10px] text-[#8B93A7] uppercase border-b border-[#242936]">
                            <tr>
                              <SortableTh sortKey="name" sort={sort} onSort={onSort} align="left" className="py-1 pr-3">Commodity</SortableTh>
                              <SortableTh sortKey="delivered" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-28">Delivered</SortableTh>
                              <SortableTh sortKey="remaining" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24">Remaining</SortableTh>
                              <SortableTh sortKey="ship" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24">In Ship</SortableTh>
                              <SortableTh sortKey="carriers" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24">On Carriers</SortableTh>
                              <SortableTh sortKey="net" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24">Net Deficit</SortableTh>
                              <SortableTh sortKey="claimed" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-20">Claimed</SortableTh>
                              <th className="py-1 pl-2 text-right w-36">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#242936]/50">
                            {groupByCategory
                              ? groupedRows.map((grp) => {
                                  const catKey = `${depot.marketId}:${grp.category}`;
                                  const catMin = catCollapse.isCollapsed(catKey);
                                  const catRem = grp.items.reduce(
                                    (acc, x) => acc + x.item.rawRemaining,
                                    0
                                  );
                                  const catNet = grp.items.reduce(
                                    (acc, x) => acc + x.item.netDeficit,
                                    0
                                  );
                                  const catShip = grp.items.reduce(
                                    (acc, x) => acc + x.item.inShipCargo,
                                    0
                                  );
                                  const catCarriers = grp.items.reduce(
                                    (acc, x) => acc + x.item.stagedOnCarriers,
                                    0
                                  );
                                  return (
                                    <Fragment key={grp.category}>
                                      <tr
                                        onClick={() => catCollapse.toggle(catKey)}
                                        className="bg-[#090A0D] hover:bg-[#161922] cursor-pointer"
                                      >
                                        <td
                                          colSpan={2}
                                          className="py-1 px-2 text-[10px] uppercase tracking-wider"
                                        >
                                          <span className="inline-flex items-center gap-1.5">
                                            {catMin ? (
                                              <ChevronRight className="w-3 h-3 text-[#8B93A7]" />
                                            ) : (
                                              <ChevronDown className="w-3 h-3 text-[#8B93A7]" />
                                            )}
                                            <span
                                              className="w-2 h-2 rounded-full"
                                              style={{ backgroundColor: grp.accent }}
                                            />
                                            <span className="text-[#EDF2FA]">
                                              {grp.category} ({grp.items.length})
                                            </span>
                                            {catMin && catShip > 0 && (
                                              <span className="px-1 text-[9px] bg-[#4FB39A]/15 text-[#4FB39A] border border-[#4FB39A]/40">
                                                SHIP +{catShip.toLocaleString()}t
                                              </span>
                                            )}
                                          </span>
                                        </td>
                                        <td className="py-1 px-2 text-right text-[10px] text-[#8B93A7] whitespace-nowrap">
                                          {catRem.toLocaleString()} t
                                        </td>
                                        <td className="py-1 px-2 text-right text-[10px] text-[#4FB39A] font-semibold whitespace-nowrap">
                                          {catShip > 0 ? `+${catShip.toLocaleString()} t` : "--"}
                                        </td>
                                        <td className="py-1 px-2 text-right text-[10px] text-[#6CC6FF] whitespace-nowrap">
                                          {catCarriers > 0 ? `${catCarriers.toLocaleString()} t` : "--"}
                                        </td>
                                        <td
                                          className={`py-1 px-2 text-right text-[10px] font-semibold whitespace-nowrap ${
                                            catNet === 0
                                              ? "text-[#4FB39A]"
                                              : "text-[#F04E5E]"
                                          }`}
                                        >
                                          {catNet.toLocaleString()} t
                                        </td>
                                        <td />
                                        <td className="py-1 pl-2 text-right text-[9px] text-[#5A6275]">
                                          {catMin ? "EXPAND" : "HIDE"}
                                        </td>
                                      </tr>
                                      {!catMin &&
                                        grp.items.map(({ item, meta }) =>
                                          renderDepotRow(
                                            depot,
                                            item,
                                            meta.producedBy
                                          )
                                        )}
                                    </Fragment>
                                  );
                                })
                              : flatEntries.map(({ item, meta }) =>
                                  renderDepotRow(depot, item, meta.producedBy)
                                )}
                          </tbody>
                        </table>
                      </div>
                    ))}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Completed Constructions Archive (separated from active hauling priority) */}
      {completedDepots.length > 0 && (
        <section className="bg-[#101218] border border-[#242936]">
          <button
            type="button"
            onClick={() => sections.toggle("completed_depots")}
            className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#161922]/60 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
              {completedCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
              )}
              <CheckCircle2 className="w-3.5 h-3.5 text-[#4FB39A]" />
              <span>Completed Constructions ({completedDepots.length})</span>
            </span>
            <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
              {completedCollapsed ? "EXPAND ARCHIVE" : "COLLAPSE ARCHIVE"}
            </span>
          </button>

          {!completedCollapsed && (
            <div className="border-t border-[#242936] divide-y divide-[#242936]">
              {completedDepots.map((depot) => {
                const hostBody =
                  depot.bodyId != null ? bodyById.get(depot.bodyId) : undefined;
                const inferred = inferDepotBuildType(depot, catalog);
                const totalDelivered = depot.resources.reduce(
                  (acc, r) => acc + r.provided,
                  0
                );
                return (
                  <div
                    key={depot.marketId}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-[#4FB39A] font-mono-tabular"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#EDF2FA]">
                          {depot.stationName}
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] border border-[#4FB39A]/45 bg-[#4FB39A]/12 text-[#4FB39A]">
                          {depot.failed ? "FAILED" : "COMPLETE"}
                        </span>
                        <span className="px-1.5 py-0.5 text-[10px] border border-[#242936] bg-[#090A0D] text-[#8B93A7]">
                          {inferred.tier ? `T${inferred.tier} ` : ""}
                          {inferred.buildType}
                        </span>
                        {hostBody && (
                          <button
                            type="button"
                            onClick={() => onFocusBody(hostBody.bodyId)}
                            className="px-1.5 py-0.5 text-[10px] bg-[#161922] border border-[#242936] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
                          >
                            {hostBody.name}
                          </button>
                        )}
                      </div>
                      <div className="text-[10px] text-[#8B93A7]">
                        Market #{depot.marketId}
                        {totalDelivered > 0
                          ? ` · ${totalDelivered.toLocaleString()} t delivered`
                          : ""}
                        {depot.sourceCmdr ? ` · Logged by ${depot.sourceCmdr}` : ""}
                      </div>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-[#4FB39A] shrink-0" />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
