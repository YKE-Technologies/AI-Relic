import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Layers,
  MessageSquareLock,
  Search,
  Star,
  Users,
} from "lucide-react";
import { buildSquadronPresenceIndex } from "../../lib/social/presenceIndex";
import { CommanderChip } from "../social/CommanderChip";
import {
  formatCommodityDisplayName,
  groupByCommodityCategory,
} from "../../lib/commodities/catalog";
import {
  claimHaulingTask,
  getHangarSummary,
  releaseHaulingTask,
  setDepotBuildType,
  updateUserProfile,
} from "../../lib/ipc";
import {
  estimateDepotTrips,
  formatDepotTripsBadge,
} from "../../lib/construction/tripEstimator";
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
import { formatConstructionCounts } from "../../lib/construction/constructionSummary";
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
import { filterCompletedManifestRows } from "../../lib/uiPrefs";
import { useAppStore } from "../../store/appStore";
import { PlannedNameSubtag } from "./PlannedNameSubtag";
import { ColonyHaulageLedgerPanel } from "./ColonyHaulageLedgerPanel";
import { DiscussWithNadirAction } from "../ai/DiscussWithNadirAction";
import { CopyNameButton } from "../ui";

const SORT_STORAGE_KEY = "airelic.hauling.sort";
const GROUP_BY_CATEGORY_STORAGE_KEY = "airelic.hauling.groupByCategory.v1";
const PINNED_ONLY_STORAGE_KEY = "airelic.hauling.pinnedOnly.v1";

function loadBoolStorage(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // Non-fatal in restricted storage contexts
  }
  return fallback;
}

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
        className={`inline-flex items-center gap-1 uppercase cursor-pointer hover:text-ink ${
          align === "right" ? "flex-row-reverse" : ""
        } ${active ? "text-accent-hi" : ""}`}
      >
        <span>{children}</span>
        <Icon className={`w-2.5 h-2.5 ${active ? "" : "opacity-40"}`} />
      </button>
    </th>
  );
}

interface HaulingTabProps {
  depots: readonly ActiveDepot[];
  plannedSlotsCount?: number;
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
  plannedSlotsCount = 0,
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

  const [groupByCategory, setGroupByCategory] = useState<boolean>(() =>
    loadBoolStorage(GROUP_BY_CATEGORY_STORAGE_KEY, true)
  );
  const [pinnedOnly, setPinnedOnly] = useState<boolean>(() =>
    loadBoolStorage(PINNED_ONLY_STORAGE_KEY, false)
  );
  const [sort, setSort] = useState<CommoditySort | null>(loadSort);
  const [activeShipHold, setActiveShipHold] = useState<{
    capacity: number;
    label: string;
  } | null>(null);
  const activeSystemName = useAppStore(
    (s) => s.snapshot?.systemName || "HIP 88323"
  );
  const activeSystemAddress = useAppStore(
    (s) => s.snapshot?.systemAddress ?? 560182888811
  );
  const pilotShipType = useAppStore((s) => s.snapshot?.pilot.shipType ?? null);
  const pilotShipName = useAppStore((s) => s.snapshot?.pilot.shipName ?? null);
  const roster = useAppStore((s) => s.snapshot?.roster);
  const managedSystems = useAppStore((s) => s.snapshot?.managedSystems);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);
  const openPlanningWithFocus = useAppStore((s) => s.openPlanningWithFocus);
  const hideCompletedRows = useAppStore(
    (s) => s.activeDisplayProfile.hideCompletedRows
  );
  const updateCurrentDisplayProfile = useAppStore(
    (s) => s.updateCurrentDisplayProfile
  );

  const systemPilots = useMemo(() => {
    const idx = buildSquadronPresenceIndex({
      roster,
      remoteAnchors: liveTelemetry?.remoteAnchors,
      selfAnchor: liveTelemetry?.selfAnchor,
      activeProfile: profile,
      managedSystems,
      activeWing: liveTelemetry?.activeWing,
    });
    return idx.pilotsInSystem(activeSystemAddress);
  }, [
    roster,
    liveTelemetry?.remoteAnchors,
    liveTelemetry?.selfAnchor,
    liveTelemetry?.activeWing,
    profile,
    managedSystems,
    activeSystemAddress,
  ]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        GROUP_BY_CATEGORY_STORAGE_KEY,
        String(groupByCategory)
      );
    } catch {
      // Non-fatal in restricted storage contexts
    }
  }, [groupByCategory]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PINNED_ONLY_STORAGE_KEY, String(pinnedOnly));
    } catch {
      // Non-fatal in restricted storage contexts
    }
  }, [pinnedOnly]);

  useEffect(() => {
    let cancelled = false;
    void getHangarSummary()
      .then((hangar) => {
        if (cancelled) return;
        const current =
          hangar.ships.find(
            (s) =>
              (hangar.currentShipId != null && s.shipId === hangar.currentShipId) ||
              s.state === "current"
          ) ?? null;
        if (current && typeof current.cargoCapacity === "number" && current.cargoCapacity > 0) {
          const label =
            current.shipName?.trim() ||
            current.shipTypeLocalised?.trim() ||
            current.shipType;
          setActiveShipHold({ capacity: current.cargoCapacity, label });
        } else {
          setActiveShipHold(null);
        }
      })
      .catch(() => {
        if (!cancelled) setActiveShipHold(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pilotShipType, pilotShipName]);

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

  const shipCapacity = activeShipHold?.capacity ?? profile?.shipCargoCapacity ?? 720;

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
    // Plan 30 F4: the Combined Colony Haulage Rollup honors "Hide completed (0 t)" too.
    const visible = filterCompletedManifestRows(buyableFiltered, hideCompletedRows);
    return sortCommodityRows(visible, sort);
  }, [
    depots,
    carriers,
    shipCargoMap,
    pinnedOnly,
    pinnedSet,
    sort,
    buyableFilterActive,
    dockedIndex,
    hideCompletedRows,
  ]);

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
        <td className="py-1 pr-3 text-ink">
          <div className="flex items-center gap-1.5 flex-nowrap min-w-0">
            <button
              type="button"
              onClick={() => void togglePin(r.symbol)}
              title={isPinned ? "Unpin commodity" : "Pin commodity to profile"}
              className="cursor-pointer shrink-0"
            >
              <Star
                className={`w-3 h-3 ${
                  isPinned
                    ? "fill-status-active text-status-active"
                    : "text-ink-muted hover:text-status-active"
                }`}
              />
            </button>
            <span className="truncate">{formatCommodityDisplayName(r.symbol, r.name)}</span>
            <DiscussWithNadirAction compact entity={{ kind: "hauling_row", id: r.symbol, displayName: r.name }} />
            <BuyHereBadge symbol={r.symbol} name={r.name} />
            <span className="text-micro text-ink-secondary whitespace-nowrap shrink-0">
              [{(producedBy[0] ?? "Market").replace(" (Surface)", " · Surf")}]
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
                    className={`px-1 text-caption border hover:border-status-critical hover:text-status-warning cursor-pointer ${
                      isMine
                        ? "bg-status-complete/15 border-status-complete/50 text-status-complete"
                        : "bg-accent/10 border-accent/35 text-accent-hi"
                    }`}
                  >
                    {isMine ? "YOU" : cl.cmdrName}: {cl.claimedTons}t ×
                  </button>
                );
              })}
            </div>
          )}
        </td>
        <td className="py-1 px-2 text-right text-ink-secondary whitespace-nowrap">
          {r.provided.toLocaleString()} / {r.required.toLocaleString()}
        </td>
        <td className="py-1 px-2 text-right text-ink whitespace-nowrap">
          {r.rawRemaining.toLocaleString()} t
        </td>
        <td className="py-1 px-2 text-right whitespace-nowrap">
          {r.inShipCargo > 0 ? (
            <span className="text-status-complete font-semibold">
              +{r.inShipCargo.toLocaleString()} t
            </span>
          ) : (
            <span className="text-ink-muted">--</span>
          )}
        </td>
        <td className="py-1 px-2 text-right text-accent-hi whitespace-nowrap">
          {r.stagedOnCarriers > 0 ? `${r.stagedOnCarriers.toLocaleString()} t` : "--"}
        </td>
        <td
          className={`py-1 px-2 text-right font-semibold whitespace-nowrap ${
            r.netDeficit === 0 ? "text-status-complete" : "text-status-warning"
          }`}
        >
          {r.netDeficit.toLocaleString()} t
        </td>
        <td className="py-1 px-2 text-right text-accent-hi whitespace-nowrap">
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
                className="px-1.5 py-0.5 border border-status-complete/50 bg-status-complete/10 text-status-complete hover:bg-status-complete/20 text-caption cursor-pointer"
              >
                Claim {claimAmt}t
              </button>
              <button
                type="button"
                aria-label={`Find markets supplying ${r.name}`}
                title={`Source ${r.netDeficit.toLocaleString()}t ${r.name}`}
                onClick={() =>
                  onOpenSourcing({ name: r.name, deficit: r.netDeficit })
                }
                className="p-1 border border-accent/50 bg-accent/10 text-accent-hi hover:bg-accent/25 inline-flex items-center justify-center align-middle cursor-pointer"
              >
                <Search className="w-3 h-3" />
              </button>
            </>
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-status-complete inline" />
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
      {/* Plan 80: Live Squadron Presence & Dispatch Bar */}
      <div className="bg-surface-panel border border-hairline px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 font-mono-tabular">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-micro uppercase text-ink-secondary">
            <Users className="w-3.5 h-3.5 text-status-complete" />
            <span>
              Squadron in {activeSystemName} ({systemPilots.length})
            </span>
          </span>
          {systemPilots.length > 0 ? (
            systemPilots.map((p) => (
              <CommanderChip key={p.userId} pilot={p} compact />
            ))
          ) : (
            <span className="text-micro text-ink-tertiary">
              No live squadron beacons reported in {activeSystemName}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() =>
            openCommsDrawer({
              roomId: "channel:hauling-dispatch",
              roomKind: "channel",
              title: `#hauling-dispatch · ${activeSystemName}`,
              subtitle: "Live depot hauling & shortage dispatch",
            })
          }
          className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase cursor-pointer"
        >
          <MessageSquareLock className="w-3 h-3" />
          <span>Hauling Dispatch</span>
        </button>
      </div>

      {/* 4-Card Hauling Command Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="relic-kpi border-t-2 border-t-accent px-4 py-3.5 space-y-1.5">
          <div className="text-caption font-display font-medium text-ink-secondary">
            Active {activeSystemName} Depots
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
            <span className="text-2xl font-semibold text-ink">
              {activeDepots.length}
            </span>
            {completedDepots.length > 0 && (
              <span className="text-caption text-status-complete">
                {completedDepots.length} complete
              </span>
            )}
          </div>
          <div className="text-caption text-ink-muted">
            {formatConstructionCounts(activeDepots.length, plannedSlotsCount)}
            {totals.awaitingManifestCount > 0
              ? ` · ${totals.awaitingManifestCount} awaiting manifest pulse`
              : ""}
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-status-active px-4 py-3.5 space-y-1.5">
          <div className="text-caption font-display font-medium text-ink-secondary">
            Total Remaining Haul
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
            <span className="text-2xl font-semibold text-ink">
              {totals.rawRemaining.toLocaleString()} t
            </span>
            <span className="text-caption text-ink-secondary">
              {Math.ceil(totals.rawRemaining / Math.max(1, shipCapacity))} trips
            </span>
          </div>
          <div className="text-caption text-ink-muted">
            {activeShipHold
              ? `Active ship (${activeShipHold.label}): ${shipCapacity.toLocaleString()} t hold`
              : `Ship claim preset: ${shipCapacity.toLocaleString()} t`}
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-status-complete px-4 py-3.5 space-y-1.5">
          <div className="text-caption font-display font-medium text-ink-secondary">
            Staged (Ship + Carriers)
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
            <span className="text-2xl font-semibold text-accent-hi">
              {(totals.coveredByCarriers + totals.shipBeyondCarriers).toLocaleString()}{" "}
              t
            </span>
            {totals.shipMatchTons > 0 && (
              <span className="text-caption text-status-complete">
                +{totals.shipMatchTons.toLocaleString()} t ship
              </span>
            )}
          </div>
          <div className="text-caption text-ink-muted">
            {totals.coveredByCarriers.toLocaleString()} t across{" "}
            {carriers.length} carrier{carriers.length === 1 ? "" : "s"}
          </div>
        </div>

        <div
          className={`relic-kpi border-t-2 px-4 py-3.5 space-y-1.5 ${
            totals.netDeficit === 0
              ? "border-t-status-complete"
              : "border-t-status-critical"
          }`}
        >
          <div
            className={`text-caption uppercase tracking-[0.16em] ${
              totals.netDeficit === 0 ? "text-status-complete" : "text-status-warning"
            }`}
          >
            Net Colony Deficit
          </div>
          <div className="flex items-baseline justify-between gap-2 font-mono-tabular">
            <span
              className={`text-xl font-semibold ${
                totals.netDeficit === 0 ? "text-status-complete" : "text-status-warning"
              }`}
            >
              {totals.netDeficit.toLocaleString()} t
            </span>
            {totals.totalRequired > 0 && (
              <span className="text-caption text-ink-secondary">
                {pctDelivered.toFixed(1)}% done
              </span>
            )}
          </div>
          <div className="text-caption text-ink-secondary">
            {totals.netDeficit === 0
              ? "All remaining cargo covered"
              : "Still to buy / source externally"}
          </div>
        </div>
      </section>

      {/* Stacked Colony Haulage Coverage Bar */}
      {totals.totalRequired > 0 && (
        <section className="relic-panel relic-hud-frame px-3.5 py-2.5 space-y-2 font-mono-tabular">
          <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
            <span className="uppercase tracking-[0.14em] text-ink font-semibold">
              Colony Haulage Completion &amp; Staging Pipeline
            </span>
            <span className="text-ink-secondary">
              {totals.totalProvided.toLocaleString()} /{" "}
              {totals.totalRequired.toLocaleString()} t delivered (
              {pctDelivered.toFixed(1)}%)
            </span>
          </div>

          <div className="w-full h-2.5 bg-surface-canvas border border-hairline flex overflow-hidden">
            {pctDelivered > 0 && (
              <div
                title={`Delivered: ${totals.totalProvided.toLocaleString()} t (${pctDelivered.toFixed(1)}%)`}
                className="h-full bg-accent"
                style={{ width: `${pctDelivered}%` }}
              />
            )}
            {pctShip > 0 && (
              <div
                title={`In Active Ship Hold: ${totals.shipBeyondCarriers.toLocaleString()} t (${pctShip.toFixed(1)}%)`}
                className="h-full bg-status-complete"
                style={{ width: `${pctShip}%` }}
              />
            )}
            {pctCarriers > 0 && (
              <div
                title={`Staged on YTEC Carriers: ${totals.coveredByCarriers.toLocaleString()} t (${pctCarriers.toFixed(1)}%)`}
                className="h-full bg-accent-hi/60"
                style={{ width: `${pctCarriers}%` }}
              />
            )}
            {pctUnsourced > 0 && (
              <div
                title={`Unsourced Deficit: ${totals.afterShipAndCarriers.toLocaleString()} t (${pctUnsourced.toFixed(1)}%)`}
                className="h-full bg-status-critical/35"
                style={{ width: `${pctUnsourced}%` }}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-accent" />
              <span>
                Delivered:{" "}
                <strong className="text-ink">
                  {totals.totalProvided.toLocaleString()} t
                </strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-status-complete" />
              <span>
                In Ship:{" "}
                <strong className="text-status-complete">
                  {totals.shipBeyondCarriers.toLocaleString()} t
                </strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-accent-hi/60" />
              <span>
                On Carriers:{" "}
                <strong className="text-accent-hi">
                  {totals.coveredByCarriers.toLocaleString()} t
                </strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 bg-status-critical/60" />
              <span>
                Unsourced:{" "}
                <strong
                  className={
                    totals.afterShipAndCarriers === 0
                      ? "text-status-complete"
                      : "text-status-warning"
                  }
                >
                  {totals.afterShipAndCarriers.toLocaleString()} t
                </strong>
              </span>
            </span>
          </div>
        </section>
      )}

      {/* View Controls: Group by Category + Pinned Only + Hide Completed (0 t) */}
      <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-caption">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setGroupByCategory((v) => !v)}
            className={`px-2.5 py-1 uppercase border cursor-pointer ${
              groupByCategory
                ? "border-accent/60 bg-accent/15 text-accent-hi"
                : "border-hairline bg-surface-panel text-ink-secondary"
            }`}
          >
            Group by ED Category: {groupByCategory ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            onClick={() => setPinnedOnly((v) => !v)}
            className={`px-2.5 py-1 uppercase border inline-flex items-center gap-1 cursor-pointer ${
              pinnedOnly
                ? "border-status-active/60 bg-status-active/15 text-status-active"
                : "border-hairline bg-surface-panel text-ink-secondary"
            }`}
          >
            <Star className="w-3 h-3" />
            <span>Pinned Only ({pinnedSet.size})</span>
          </button>
          <button
            type="button"
            onClick={() =>
              updateCurrentDisplayProfile({
                hideCompletedRows: !hideCompletedRows,
              })
            }
            className={`px-2.5 py-1 uppercase border inline-flex items-center gap-1 cursor-pointer ${
              hideCompletedRows
                ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                : "border-hairline bg-surface-panel text-ink-secondary"
            }`}
            title="Hide completed commodities (0 t remaining) so still-needed rows stay visible on compact displays"
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>Hide completed (0 t): {hideCompletedRows ? "ON" : "OFF"}</span>
          </button>
        </div>
        <span className="text-ink-secondary">
          CLASSIFICATION: GALACTIC MARKET CATEGORIES (16)
        </span>
      </div>

      {/* Combined Colony Shopping List (when multiple depots have manifests) */}
      {combinedRows.length > 0 &&
        depots.filter((d) => d.resources.length > 0).length >= 2 && (
          <section className="relic-panel relic-hud-frame">
            <button
              type="button"
              onClick={() => sections.toggle("combined_rollup")}
              className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-surface-hover/60 cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-accent-hi">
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
              <span className="text-caption font-mono-tabular text-ink-secondary">
                {rollupCollapsed
                  ? `${totals.netDeficit.toLocaleString()} t net deficit · EXPAND`
                  : "MINIMIZE"}
              </span>
            </button>

            {!rollupCollapsed && (
              <div className="p-3 border-t border-hairline overflow-x-auto">
                <div className="relic-manifest-wrap">
                <table className="relic-manifest-table w-full text-left border-collapse font-mono-tabular text-caption">
                  <thead className="text-caption text-ink-secondary uppercase border-b border-hairline">
                    <tr>
                      <SortableTh sortKey="name" sort={sort} onSort={onSort} align="left" className="py-1 pr-3 relic-col-commodity">Commodity</SortableTh>
                      <SortableTh sortKey="sites" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-14 whitespace-nowrap">Sites</SortableTh>
                      <SortableTh sortKey="remaining" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24 whitespace-nowrap">Remaining</SortableTh>
                      <SortableTh sortKey="ship" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24 whitespace-nowrap">In Ship</SortableTh>
                      <SortableTh sortKey="carriers" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24 whitespace-nowrap">On Carriers</SortableTh>
                      <SortableTh sortKey="net" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24 whitespace-nowrap">Net Deficit</SortableTh>
                      <th className="py-1 pl-2 text-right w-20 whitespace-nowrap">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline/50">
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
                                className="bg-surface-canvas hover:bg-surface-hover cursor-pointer"
                              >
                                <td
                                  colSpan={2}
                                  className="py-1 px-2 text-caption uppercase tracking-wider"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    {grpMin ? (
                                      <ChevronRight className="w-3 h-3 text-ink-secondary" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3 text-ink-secondary" />
                                    )}
                                    <span
                                      className="w-2 h-2 rounded-full"
                                      style={{ backgroundColor: grp.accent }}
                                    />
                                    <span className="text-ink">
                                      {grp.category} ({grp.items.length})
                                    </span>
                                    {grpMin && grpShip > 0 && (
                                      <span className="px-1 text-caption bg-status-complete/15 text-status-complete border border-status-complete/40">
                                        SHIP +{grpShip.toLocaleString()}t
                                      </span>
                                    )}
                                  </span>
                                </td>
                                <td className="py-1 px-2 text-right text-caption text-ink-secondary whitespace-nowrap">
                                  {grpRem.toLocaleString()} t
                                </td>
                                <td className="py-1 px-2 text-right text-caption text-status-complete font-semibold whitespace-nowrap">
                                  {grpShip > 0 ? `+${grpShip.toLocaleString()} t` : "--"}
                                </td>
                                <td className="py-1 px-2 text-right text-caption text-accent-hi whitespace-nowrap">
                                  {grpCarriers > 0 ? `${grpCarriers.toLocaleString()} t` : "--"}
                                </td>
                                <td
                                  className={`py-1 px-2 text-right text-caption font-semibold whitespace-nowrap ${
                                    grpNet === 0 ? "text-status-complete" : "text-status-warning"
                                  }`}
                                >
                                  {grpNet.toLocaleString()} t
                                </td>
                                <td className="py-1 pl-2 text-right text-caption text-ink-muted">
                                  {grpMin ? "EXPAND" : "HIDE"}
                                </td>
                              </tr>
                              {!grpMin &&
                                grp.items.map(({ item: r, meta }) => (
                                  <tr key={r.symbol} className={buyHereRowClass(isBuyableHere(r.symbol, r.name) ? findBuyable(dockedIndex, r.symbol, r.name) : undefined)}>
                                    <td className="py-1 pl-4 pr-3 text-ink">
                                      {r.name}{" "}<DiscussWithNadirAction compact entity={{ kind: "hauling_row", id: r.symbol, displayName: r.name }} />{" "}
                                      <BuyHereBadge symbol={r.symbol} name={r.name} />{" "}
                                      <span className="text-caption text-ink-secondary">
                                        [{meta.producedBy[0] ?? "Market"}]
                                      </span>
                                    </td>
                                    <td className="py-1 px-2 text-right text-ink-secondary">
                                      {r.depotCount ?? 1}
                                    </td>
                                    <td className="py-1 px-2 text-right text-ink whitespace-nowrap">
                                      {r.rawRemaining.toLocaleString()} t
                                    </td>
                                    <td className="py-1 px-2 text-right whitespace-nowrap">
                                      {r.inShipCargo > 0 ? (
                                        <span className="text-status-complete font-semibold">
                                          +{r.inShipCargo.toLocaleString()} t
                                        </span>
                                      ) : (
                                        <span className="text-ink-muted">--</span>
                                      )}
                                    </td>
                                    <td className="py-1 px-2 text-right text-accent-hi whitespace-nowrap">
                                      {r.stagedOnCarriers > 0
                                        ? `${r.stagedOnCarriers.toLocaleString()} t`
                                        : "--"}
                                    </td>
                                    <td
                                      className={`py-1 px-2 text-right font-semibold whitespace-nowrap ${
                                        r.netDeficit === 0
                                          ? "text-status-complete"
                                          : "text-status-warning"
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
                                          className="px-2 py-0.5 border border-accent/50 bg-accent/10 text-accent-hi hover:bg-accent/20 text-caption inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          <Search className="w-2.5 h-2.5" />
                                          <span>Find</span>
                                        </button>
                                      ) : (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-status-complete inline" />
                                      )}
                                    </td>
                                  </tr>
                                ))}
                            </Fragment>
                          );
                        })
                      : combinedRows.map((r) => (
                          <tr key={r.symbol} className={buyHereRowClass(isBuyableHere(r.symbol, r.name) ? findBuyable(dockedIndex, r.symbol, r.name) : undefined)}>
                            <td className="py-1 pr-3 text-ink">
                              {r.name}{" "}<DiscussWithNadirAction compact entity={{ kind: "hauling_row", id: r.symbol, displayName: r.name }} />
                              <BuyHereBadge symbol={r.symbol} name={r.name} />
                            </td>
                            <td className="py-1 px-2 text-right text-ink-secondary">
                              {r.depotCount ?? 1}
                            </td>
                            <td className="py-1 px-2 text-right text-ink whitespace-nowrap">
                              {r.rawRemaining.toLocaleString()} t
                            </td>
                            <td className="py-1 px-2 text-right whitespace-nowrap">
                              {r.inShipCargo > 0 ? (
                                <span className="text-status-complete font-semibold">
                                  +{r.inShipCargo.toLocaleString()} t
                                </span>
                              ) : (
                                <span className="text-ink-muted">--</span>
                              )}
                            </td>
                            <td className="py-1 px-2 text-right text-accent-hi whitespace-nowrap">
                              {r.stagedOnCarriers > 0
                                ? `${r.stagedOnCarriers.toLocaleString()} t`
                                : "--"}
                            </td>
                            <td
                              className={`py-1 px-2 text-right font-semibold whitespace-nowrap ${
                                r.netDeficit === 0
                                  ? "text-status-complete"
                                  : "text-status-warning"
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
                                  className="px-2 py-0.5 border border-accent/50 bg-accent/10 text-accent-hi hover:bg-accent/20 text-caption inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Search className="w-2.5 h-2.5" />
                                  <span>Find</span>
                                </button>
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 text-status-complete inline" />
                              )}
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
                </div>
              </div>
            )}
          </section>
        )}

      {/* Plan 67 M67.2: Relocated Colony Haulage Ledger */}
      <ColonyHaulageLedgerPanel
        systemName={activeSystemName}
        collapsed={sections.isCollapsed("haulage_ledger")}
        onToggleCollapse={() => sections.toggle("haulage_ledger")}
      />

      {/* Individual Live Active Construction Depots */}
      <section className="relic-panel relic-hud-frame">
        <div className="px-4 py-2.5 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
            <EdIcon name="hauling" size={15} />
            <span>Active Construction Depots ({activeDepots.length})</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden md:inline text-caption font-mono-tabular text-ink-secondary">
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
                className="px-2 py-0.5 text-caption font-mono-tabular uppercase border border-hairline bg-surface-canvas text-accent-hi hover:border-accent cursor-pointer"
              >
                {allDepotsMinimized ? "Expand All" : "Minimize All"}
              </button>
            )}
          </div>
        </div>

        {activeDepots.length === 0 ? (
          <div className="relic-empty m-3 p-5 text-xs font-mono-tabular">
            No construction sites in {activeSystemName} have reported live commodity needs
            yet. Dock at an active construction depot to populate progress automatically;
            {plannedSlotsCount > 0
              ? ` ${plannedSlotsCount} planned slot${plannedSlotsCount === 1 ? "" : "s"} are listed under Planning.`
              : " planned slots are listed under Planning."}
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {activeDepots.map((depot) => {
              const rawRows = computeNetDepotDeficits(
                depot,
                carriers,
                shipCargoMap
              );
              const pinnedRows = pinnedOnly
                ? rawRows.filter((r) => pinnedSet.has(r.symbol))
                : rawRows;
              const activeFilteredRows = filterCompletedManifestRows(
                pinnedRows,
                hideCompletedRows
              );
              const hiddenCompletedCount = pinnedRows.length - activeFilteredRows.length;
              const rows = buyableFilterActive
                ? activeFilteredRows.filter((r) => !!findBuyable(dockedIndex, r.symbol, r.name))
                : activeFilteredRows;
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
              const depotTrips = estimateDepotTrips(
                depotRemaining,
                depotDeficit,
                shipCapacity
              );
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
                ? "border-l-status-complete"
                : rawRows.length === 0
                  ? "border-l-status-active"
                  : "border-l-accent";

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
                      <span className="mt-0.5 text-ink-secondary group-hover:text-ink">
                        {minimized ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className="text-sm font-semibold text-ink"
                            data-copy-value={depot.stationName}
                          >
                            {depot.stationName}
                          </span>
                          <CopyNameButton
                            value={depot.stationName}
                            title={`Copy depot name "${depot.stationName}"`}
                          />
                          <PlannedNameSubtag
                              target={{
                                key: `depot:${depot.marketId}`,
                                marketId: depot.marketId,
                                bodyId: depot.bodyId,
                                realName: depot.stationName,
                                kind: "depot",
                              }}
                          />
                          <DiscussWithNadirAction compact entity={{ kind: "depot", id: String(depot.marketId), displayName: depot.stationName }} />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCommsDrawer({
                                roomId: `depot:${depot.marketId}`,
                                roomKind: "depot",
                                title: depot.stationName,
                                subtitle: `${activeSystemName} · ${(depot.progress * 100).toFixed(1)}% · ${depotDeficit.toLocaleString()}t net deficit`,
                              });
                            }}
                            aria-label="Open depot encrypted comms"
                            title="Open live encrypted comms thread for this construction depot"
                            className="p-1 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 cursor-pointer transition-colors"
                          >
                            <MessageSquareLock className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openPlanningWithFocus({
                                bodyId: depot.bodyId,
                                marketId: depot.marketId,
                                stationName: depot.stationName,
                              });
                            }}
                            aria-label={depot.planId ? "View linked blueprint slot in Planning" : "Link depot in Planning"}
                            title={
                              depot.planId
                                ? "View linked blueprint slot in Planning"
                                : "Open Planning to link or adopt this depot into the system blueprint"
                            }
                            className={`p-1 border cursor-pointer transition-colors ${
                              depot.planId
                                ? "border-status-complete/45 bg-status-complete/10 text-status-complete hover:bg-status-complete/20"
                                : "border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55"
                            }`}
                          >
                            <Compass className="w-3.5 h-3.5" />
                          </button>
                          <span
                            title={`${inferred.reason}${inferred.variants.length ? ` · Models: ${inferred.variants.join(" / ")}` : ""}`}
                            className={`px-1.5 py-0.5 text-caption font-mono-tabular border ${
                              inferred.confirmed
                                ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                                : "border-status-active/45 bg-status-active/12 text-status-active"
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
                              className="px-1.5 py-0.5 text-caption font-mono-tabular bg-surface-elevated border border-hairline text-accent-hi hover:border-accent cursor-pointer"
                            >
                              {hostBody.name}
                            </button>
                          )}
                          {depotTrips.rawTrips > 0 && (
                            <span
                              title={`Estimated landings remaining using ${activeShipHold?.label ?? `active cargo hold (${depotTrips.capacity}t)`}`}
                              className="px-1.5 py-0.5 text-caption font-mono-tabular border border-hairline bg-surface-canvas text-ink-secondary"
                            >
                              {formatDepotTripsBadge(depotTrips)}
                            </span>
                          )}
                          {minimized && rawRows.length > 0 && (
                            <span
                              className={`px-1.5 py-0.5 text-caption font-mono-tabular border ${
                                depotDeficit === 0
                                  ? "border-status-complete/40 bg-status-complete/10 text-status-complete"
                                  : "border-status-critical/40 bg-status-critical/10 text-status-warning"
                              }`}
                            >
                              {depotRemaining.toLocaleString()} t rem ·{" "}
                              {depotDeficit.toLocaleString()} t net
                            </span>
                          )}
                          {minimized && depotShipMatch > 0 && (
                            <span className="px-1.5 py-0.5 text-caption font-mono-tabular border border-status-complete/50 bg-status-complete/15 text-status-complete">
                              SHIP +{depotShipMatch.toLocaleString()}t
                            </span>
                          )}
                        </div>
                        <div className="text-caption font-mono-tabular text-ink-secondary flex items-center gap-2 flex-wrap mt-0.5">
                          <span>
                            Market #{depot.marketId} ·{" "}
                            {rawRows.length > 0 || depot.complete
                              ? `${(depot.progress * 100).toFixed(1)}% complete · ${rawRows.length} commodities${
                                  depotRemaining > 0
                                    ? ` · ~${Math.ceil(depotRemaining / Math.max(1, shipCapacity)).toLocaleString()} trips @ ${shipCapacity.toLocaleString()} t`
                                    : ""
                                }`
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
                              className="bg-surface-canvas border border-hairline px-1.5 py-0.5 text-caption text-ink cursor-pointer"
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
                      <span className="text-caption font-mono-tabular text-ink font-semibold w-10 text-right">
                        {depotDonePct.toFixed(0)}%
                      </span>
                      <div className="w-36 h-2 bg-surface-canvas border border-hairline flex overflow-hidden">
                        <div
                          className={`h-full ${
                            depot.complete ? "bg-status-complete" : "bg-accent"
                          }`}
                          style={{ width: `${depotDonePct}%` }}
                        />
                        {depotStagedPct > 0 && (
                          <div
                            title={`Staged in ship/carriers: ${depotStagedCover.toLocaleString()} t`}
                            className="h-full bg-status-complete/60"
                            style={{ width: `${depotStagedPct}%` }}
                          />
                        )}
                      </div>
                      <span className="text-caption font-mono-tabular text-ink-secondary uppercase w-12 text-right">
                        {minimized ? "Expand" : "Hide"}
                      </span>
                    </div>
                  </div>

                  {!minimized &&
                    (rawRows.length === 0 && !depot.complete ? (
                      <div className="relic-empty p-3 text-caption font-mono-tabular">
                        Detected from docking telemetry, but Elite Dangerous did
                        not emit a commodity manifest packet during that visit.
                        Re-dock or open Construction Services in-game to populate
                        required haulage.
                      </div>
                    ) : rows.length === 0 && pinnedOnly ? (
                      <div className="relic-empty p-3 text-caption font-mono-tabular">
                        No pinned commodities in this depot. Turn off Pinned Only
                        to view all {rawRows.length} items.
                      </div>
                    ) : rows.length === 0 && hideCompletedRows && hiddenCompletedCount > 0 ? (
                      <div className="p-3 bg-surface-elevated/70 border border-hairline text-caption font-mono-tabular text-status-complete flex items-center justify-between gap-2">
                        <span>
                          All {hiddenCompletedCount} commodities in this view are delivered (0 t remaining).
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateCurrentDisplayProfile({ hideCompletedRows: false })
                          }
                          className="px-2 py-0.5 border border-status-complete/50 bg-status-complete/10 text-status-complete text-caption uppercase cursor-pointer"
                        >
                          Show Completed
                        </button>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        {hiddenCompletedCount > 0 && (
                          <div className="mb-1.5 text-caption font-mono-tabular text-ink-muted">
                            Hiding {hiddenCompletedCount} completed (0 t) commodit{hiddenCompletedCount === 1 ? "y" : "ies"}
                          </div>
                        )}
                        <div className="relic-manifest-wrap">
                        <table className="relic-manifest-table w-full text-left border-collapse font-mono-tabular text-caption">
                          <thead className="text-caption text-ink-secondary uppercase border-b border-hairline">
                            <tr>
                              <SortableTh sortKey="name" sort={sort} onSort={onSort} align="left" className="py-1 pr-3 relic-col-commodity">Commodity</SortableTh>
                              <SortableTh sortKey="delivered" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-28 whitespace-nowrap">Delivered</SortableTh>
                              <SortableTh sortKey="remaining" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24 whitespace-nowrap">Remaining</SortableTh>
                              <SortableTh sortKey="ship" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24 whitespace-nowrap">In Ship</SortableTh>
                              <SortableTh sortKey="carriers" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24 whitespace-nowrap">On Carriers</SortableTh>
                              <SortableTh sortKey="net" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-24 whitespace-nowrap">Net Deficit</SortableTh>
                              <SortableTh sortKey="claimed" sort={sort} onSort={onSort} className="py-1 px-2 text-right w-20 whitespace-nowrap">Claimed</SortableTh>
                              <th className="py-1 pl-2 text-right w-36 whitespace-nowrap">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-hairline/50">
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
                                        className="bg-surface-canvas hover:bg-surface-hover cursor-pointer"
                                      >
                                        <td
                                          colSpan={2}
                                          className="py-1 px-2 text-caption uppercase tracking-wider"
                                        >
                                          <span className="inline-flex items-center gap-1.5">
                                            {catMin ? (
                                              <ChevronRight className="w-3 h-3 text-ink-secondary" />
                                            ) : (
                                              <ChevronDown className="w-3 h-3 text-ink-secondary" />
                                            )}
                                            <span
                                              className="w-2 h-2 rounded-full"
                                              style={{ backgroundColor: grp.accent }}
                                            />
                                            <span className="text-ink">
                                              {grp.category} ({grp.items.length})
                                            </span>
                                            {catMin && catShip > 0 && (
                                              <span className="px-1 text-caption bg-status-complete/15 text-status-complete border border-status-complete/40">
                                                SHIP +{catShip.toLocaleString()}t
                                              </span>
                                            )}
                                          </span>
                                        </td>
                                        <td className="py-1 px-2 text-right text-caption text-ink-secondary whitespace-nowrap">
                                          {catRem.toLocaleString()} t
                                        </td>
                                        <td className="py-1 px-2 text-right text-caption text-status-complete font-semibold whitespace-nowrap">
                                          {catShip > 0 ? `+${catShip.toLocaleString()} t` : "--"}
                                        </td>
                                        <td className="py-1 px-2 text-right text-caption text-accent-hi whitespace-nowrap">
                                          {catCarriers > 0 ? `${catCarriers.toLocaleString()} t` : "--"}
                                        </td>
                                        <td
                                          className={`py-1 px-2 text-right text-caption font-semibold whitespace-nowrap ${
                                            catNet === 0
                                              ? "text-status-complete"
                                              : "text-status-warning"
                                          }`}
                                        >
                                          {catNet.toLocaleString()} t
                                        </td>
                                        <td />
                                        <td className="py-1 pl-2 text-right text-caption text-ink-muted">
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
        <section className="relic-panel relic-hud-frame">
          <button
            type="button"
            onClick={() => sections.toggle("completed_depots")}
            className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-surface-hover/60 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
              {completedCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
              )}
              <CheckCircle2 className="w-3.5 h-3.5 text-status-complete" />
              <span>Completed Constructions ({completedDepots.length})</span>
            </span>
            <span className="text-caption font-mono-tabular text-ink-secondary">
              {completedCollapsed ? "EXPAND ARCHIVE" : "COLLAPSE ARCHIVE"}
            </span>
          </button>

          {!completedCollapsed && (
            <div className="border-t border-hairline divide-y divide-hairline">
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
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-status-complete font-mono-tabular"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="text-xs font-semibold text-ink"
                          data-copy-value={depot.stationName}
                        >
                          {depot.stationName}
                        </span>
                        <CopyNameButton
                          value={depot.stationName}
                          title={`Copy depot name "${depot.stationName}"`}
                        />
                        <PlannedNameSubtag
                            target={{
                              key: `depot:${depot.marketId}`,
                              marketId: depot.marketId,
                              bodyId: depot.bodyId,
                              realName: depot.stationName,
                              kind: "depot",
                            }}
                        />
                        <DiscussWithNadirAction entity={{ kind: "depot", id: String(depot.marketId), displayName: depot.stationName }} />
                        <span className="px-1.5 py-0.5 text-caption border border-status-complete/45 bg-status-complete/12 text-status-complete">
                          {depot.failed ? "FAILED" : "COMPLETE"}
                        </span>
                        <span className="px-1.5 py-0.5 text-caption border border-hairline bg-surface-canvas text-ink-secondary">
                          {inferred.tier ? `T${inferred.tier} ` : ""}
                          {inferred.buildType}
                        </span>
                        {hostBody && (
                          <button
                            type="button"
                            onClick={() => onFocusBody(hostBody.bodyId)}
                            className="px-1.5 py-0.5 text-caption bg-surface-elevated border border-hairline text-accent-hi hover:border-accent cursor-pointer"
                          >
                            {hostBody.name}
                          </button>
                        )}
                      </div>
                      <div className="text-caption text-ink-secondary">
                        Market #{depot.marketId}
                        {totalDelivered > 0
                          ? ` · ${totalDelivered.toLocaleString()} t delivered`
                          : ""}
                        {depot.sourceCmdr ? ` · Logged by ${depot.sourceCmdr}` : ""}
                      </div>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-status-complete shrink-0" />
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
