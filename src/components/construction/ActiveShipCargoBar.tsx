import { useMemo } from "react";
import { ChevronDown, ChevronRight, Package, Search, Ship } from "lucide-react";
import {
  formatCommodityDisplayName,
  groupByCommodityCategory,
} from "../../lib/commodities/catalog";
import type { PlanLedgerSummary } from "../../lib/trailblazers/planner";
import type {
  ActiveDepot,
  CargoItem,
  PilotState,
  UserProfile,
} from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";

interface ActiveShipCargoBarProps {
  pilot: PilotState | null;
  profile: UserProfile | null;
  depots: readonly ActiveDepot[];
  ledger: PlanLedgerSummary | null;
  onOpenSourcing: (target: { name: string; deficit: number }) => void;
}

interface EnrichedShipCargo {
  symbol: string;
  name: string;
  count: number;
  depotRemaining: number;
  planEstimated: number;
}

export function ActiveShipCargoBar({
  pilot,
  profile,
  depots,
  ledger,
  onOpenSourcing,
}: ActiveShipCargoBarProps) {
  const collapse = useCollapsibleSet("construction.ship_cargo");
  const isCollapsed = collapse.isCollapsed("hold");

  const cmdrLabel =
    profile?.cmdrName || pilot?.cmdrName || "Local Commander";
  const shipType = pilot?.shipType || "Active Ship";
  const shipIdent = [pilot?.shipName, pilot?.shipIdent]
    .filter(Boolean)
    .join(" · ");
  const shipCap = Math.max(1, profile?.shipCargoCapacity ?? 720);
  const cargoCount = pilot?.cargoCount ?? 0;
  const fillPct = Math.min(100, Math.round((cargoCount / shipCap) * 100));

  const depotNeedBySymbol = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of depots) {
      if (d.complete || d.failed) continue;
      for (const r of d.resources) {
        const rem = Math.max(0, r.required - r.provided);
        if (rem > 0) {
          m.set(r.symbol, (m.get(r.symbol) ?? 0) + rem);
        }
      }
    }
    return m;
  }, [depots]);

  const planNeedBySymbol = useMemo(() => {
    const m = new Map<string, number>();
    for (const item of ledger?.shoppingList ?? []) {
      m.set(item.symbol, (m.get(item.symbol) ?? 0) + item.plannedTons);
    }
    return m;
  }, [ledger]);

  const mergedHold = useMemo<EnrichedShipCargo[]>(() => {
    const bySym = new Map<string, CargoItem>();
    for (const item of pilot?.cargo ?? []) {
      const prev = bySym.get(item.symbol);
      if (prev) {
        bySym.set(item.symbol, { ...prev, count: prev.count + item.count });
      } else {
        bySym.set(item.symbol, { ...item });
      }
    }
    return Array.from(bySym.values())
      .filter((c) => c.count > 0)
      .map((c) => ({
        symbol: c.symbol,
        name: formatCommodityDisplayName(c.symbol, c.name),
        count: c.count,
        depotRemaining: depotNeedBySymbol.get(c.symbol) ?? 0,
        planEstimated: planNeedBySymbol.get(c.symbol) ?? 0,
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [pilot?.cargo, depotNeedBySymbol, planNeedBySymbol]);

  const groupedHold = useMemo(
    () =>
      groupByCommodityCategory<EnrichedShipCargo>(
        mergedHold,
        (c) => c.symbol,
        (c) => c.name
      ),
    [mergedHold]
  );

  const summary = useMemo(() => {
    let matchesDepot = 0;
    let matchesPlan = 0;
    for (const c of mergedHold) {
      matchesDepot += Math.min(c.count, c.depotRemaining);
      matchesPlan += Math.min(c.count, c.planEstimated);
    }
    return { matchesDepot, matchesPlan };
  }, [mergedHold]);

  const hasMatch = summary.matchesDepot > 0 || summary.matchesPlan > 0;

  return (
    <section
      className={`bg-surface-panel border border-hairline border-l-2 ${
        hasMatch
          ? "border-l-status-complete"
          : cargoCount > 0
            ? "border-l-accent"
            : "border-l-line-strong"
      }`}
    >
      <button
        type="button"
        onClick={() => collapse.toggle("hold")}
        className="w-full px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 text-left hover:bg-surface-elevated/60 transition-colors cursor-pointer"
      >
        <div className="flex flex-wrap items-center gap-2.5 font-mono-tabular text-caption min-w-0">
          {isCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
          )}
          <Ship className="w-3.5 h-3.5 text-status-complete shrink-0" />
          <span className="uppercase tracking-[0.14em] text-ink font-semibold">
            Active Ship Hold
          </span>
          <span className="text-ink-secondary">
            CMDR {cmdrLabel} · {shipType}
            {shipIdent ? ` (${shipIdent})` : ""}
          </span>
          {groupedHold.length > 0 && (
            <div className="hidden lg:flex items-center gap-1.5">
              {groupedHold.slice(0, 4).map((grp) => {
                const catTons = grp.items.reduce((a, x) => a + x.item.count, 0);
                return (
                  <span
                    key={grp.category}
                    className="px-1.5 py-0.5 text-micro bg-surface-canvas border border-hairline text-ink inline-flex items-center gap-1"
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: grp.accent }}
                    />
                    <span>
                      {grp.category}: {catTons.toLocaleString()} t
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 font-mono-tabular text-micro shrink-0">
          {summary.matchesDepot > 0 && (
            <span className="px-1.5 py-0.5 border border-status-complete/45 bg-status-complete/12 text-status-complete">
              DEPOT MATCH: {summary.matchesDepot.toLocaleString()} t
            </span>
          )}
          {summary.matchesPlan > 0 && (
            <span className="px-1.5 py-0.5 border border-accent/45 bg-accent/12 text-accent-hi">
              PLAN MATCH: {summary.matchesPlan.toLocaleString()} t
            </span>
          )}
          <div className="flex items-center gap-2">
            <div className="w-24 h-1.5 bg-surface-canvas border border-hairline overflow-hidden">
              <div
                className="h-full bg-status-complete transition-all"
                style={{ width: `${fillPct}%` }}
              />
            </div>
            <span className="text-ink font-semibold">
              {cargoCount.toLocaleString()} / {shipCap.toLocaleString()} t
            </span>
            <span className="text-ink-secondary text-micro w-8 text-right">
              {fillPct}%
            </span>
          </div>
        </div>
      </button>

      {!isCollapsed && (
        <div className="px-3.5 py-2.5 border-t border-hairline bg-surface-canvas/70">
          {mergedHold.length === 0 ? (
            <div className="flex items-center gap-2 text-xs font-mono-tabular text-ink-secondary">
              <Package className="w-3.5 h-3.5 text-ink-tertiary" />
              <span>
                Active ship hold is empty (reads live from Cargo.json and local
                ED journals).
              </span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {groupedHold.map((grp) => {
                const catHoldTons = grp.items.reduce((a, x) => a + x.item.count, 0);
                const catDepotRem = grp.items.reduce(
                  (a, x) => a + x.item.depotRemaining,
                  0
                );
                const catPlanEst = grp.items.reduce(
                  (a, x) => a + x.item.planEstimated,
                  0
                );
                return (
                  <div key={grp.category} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-micro font-mono-tabular uppercase tracking-wider">
                      <span className="inline-flex items-center gap-1.5 text-ink">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: grp.accent }}
                        />
                        <span>
                          {grp.category} ({grp.items.length})
                        </span>
                      </span>
                      <span className="text-ink-secondary">
                        In Hold:{" "}
                        <span className="text-status-complete font-semibold">
                          {catHoldTons.toLocaleString()} t
                        </span>
                        {catDepotRem > 0 && (
                          <>
                            {" "}
                            · Depot Rem:{" "}
                            <span className="text-ink">
                              {catDepotRem.toLocaleString()} t
                            </span>
                          </>
                        )}
                        {catPlanEst > 0 && (
                          <>
                            {" "}
                            · Plan Est:{" "}
                            <span className="text-accent-hi">
                              {catPlanEst.toLocaleString()} t
                            </span>
                          </>
                        )}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-1.5 font-mono-tabular text-caption">
                      {grp.items.map(({ item }) => {
                        const afterDepot = Math.max(
                          0,
                          item.depotRemaining - item.count
                        );
                        const afterPlan = Math.max(
                          0,
                          item.planEstimated - item.count
                        );
                        const largestGap = Math.max(afterDepot, afterPlan);
                        const primaryTarget =
                          item.depotRemaining > 0
                            ? item.depotRemaining
                            : item.planEstimated;
                        const coverPct =
                          primaryTarget > 0
                            ? Math.min(
                                100,
                                Math.round((item.count / primaryTarget) * 100)
                              )
                            : 0;
                        const isDepotMatch = item.depotRemaining > 0;

                        return (
                          <div
                            key={item.symbol}
                            className={`bg-surface-panel border border-hairline border-l-2 px-3 py-2 flex items-center justify-between gap-2 ${
                              isDepotMatch
                                ? "border-l-status-complete"
                                : item.planEstimated > 0
                                  ? "border-l-accent"
                                  : "border-l-line-strong"
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-ink font-medium truncate">
                                  {item.name}
                                </span>
                                <span className="px-1.5 py-0.5 text-micro bg-status-complete/15 border border-status-complete/45 text-status-complete font-semibold shrink-0">
                                  {item.count.toLocaleString()} t
                                </span>
                              </div>
                              {primaryTarget > 0 && (
                                <div className="w-full h-1 bg-surface-canvas overflow-hidden">
                                  <div
                                    className={`h-full ${
                                      isDepotMatch
                                        ? "bg-status-complete"
                                        : "bg-accent"
                                    }`}
                                    style={{ width: `${coverPct}%` }}
                                  />
                                </div>
                              )}
                              <div className="text-micro text-ink-secondary flex flex-wrap gap-x-2 gap-y-0.5">
                                {item.depotRemaining > 0 && (
                                  <span>
                                    Depot:{" "}
                                    {afterDepot === 0 ? (
                                      <span className="text-status-complete">
                                        Covered ({item.depotRemaining.toLocaleString()} t)
                                      </span>
                                    ) : (
                                      <span className="text-status-active">
                                        {afterDepot.toLocaleString()} t left of{" "}
                                        {item.depotRemaining.toLocaleString()} t
                                      </span>
                                    )}
                                  </span>
                                )}
                                {item.planEstimated > 0 && (
                                  <span>
                                    Plan:{" "}
                                    {afterPlan === 0 ? (
                                      <span className="text-status-complete">
                                        Covered ({item.planEstimated.toLocaleString()} t)
                                      </span>
                                    ) : (
                                      <span className="text-accent-hi">
                                        {afterPlan.toLocaleString()} t left of{" "}
                                        {item.planEstimated.toLocaleString()} t
                                      </span>
                                    )}
                                  </span>
                                )}
                                {item.depotRemaining === 0 &&
                                  item.planEstimated === 0 && (
                                    <span className="text-ink-tertiary">
                                      Not required by active depots or plans
                                    </span>
                                  )}
                              </div>
                            </div>

                            {largestGap > 0 && (
                              <button
                                type="button"
                                title={`Source remaining ${largestGap.toLocaleString()} t of ${item.name}`}
                                onClick={() =>
                                  onOpenSourcing({
                                    name: item.name,
                                    deficit: largestGap,
                                  })
                                }
                                className="px-1.5 py-1 border border-accent/40 text-accent-hi hover:bg-accent/15 text-micro shrink-0 cursor-pointer"
                              >
                                <Search className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
