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
      className={`bg-[#101218] border border-[#242936] border-l-2 ${
        hasMatch
          ? "border-l-[#4FB39A]"
          : cargoCount > 0
            ? "border-l-[#3B9EFF]"
            : "border-l-[#32394B]"
      }`}
    >
      <button
        type="button"
        onClick={() => collapse.toggle("hold")}
        className="w-full px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 text-left hover:bg-[#161922]/60 transition-colors cursor-pointer"
      >
        <div className="flex flex-wrap items-center gap-2.5 font-mono-tabular text-[11px] min-w-0">
          {isCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
          )}
          <Ship className="w-3.5 h-3.5 text-[#4FB39A] shrink-0" />
          <span className="uppercase tracking-[0.14em] text-[#EDF2FA] font-semibold">
            Active Ship Hold
          </span>
          <span className="text-[#8B93A7]">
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
                    className="px-1.5 py-0.5 text-[9px] bg-[#090A0D] border border-[#242936] text-[#E6E8EE] inline-flex items-center gap-1"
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

        <div className="flex items-center gap-2.5 font-mono-tabular text-[10px] shrink-0">
          {summary.matchesDepot > 0 && (
            <span className="px-1.5 py-0.5 border border-[#4FB39A]/45 bg-[#4FB39A]/12 text-[#4FB39A]">
              DEPOT MATCH: {summary.matchesDepot.toLocaleString()} t
            </span>
          )}
          {summary.matchesPlan > 0 && (
            <span className="px-1.5 py-0.5 border border-[#3B9EFF]/45 bg-[#3B9EFF]/12 text-[#6CC6FF]">
              PLAN MATCH: {summary.matchesPlan.toLocaleString()} t
            </span>
          )}
          <div className="flex items-center gap-2">
            <div className="w-24 h-1.5 bg-[#090A0D] border border-[#242936] overflow-hidden">
              <div
                className="h-full bg-[#4FB39A] transition-all"
                style={{ width: `${fillPct}%` }}
              />
            </div>
            <span className="text-[#EDF2FA] font-semibold">
              {cargoCount.toLocaleString()} / {shipCap.toLocaleString()} t
            </span>
            <span className="text-[#8B93A7] text-[9px] w-8 text-right">
              {fillPct}%
            </span>
          </div>
        </div>
      </button>

      {!isCollapsed && (
        <div className="px-3.5 py-2.5 border-t border-[#242936] bg-[#090A0D]/70">
          {mergedHold.length === 0 ? (
            <div className="flex items-center gap-2 text-xs font-mono-tabular text-[#8B93A7]">
              <Package className="w-3.5 h-3.5 text-[#5A6275]" />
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
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tabular uppercase tracking-wider">
                      <span className="inline-flex items-center gap-1.5 text-[#EDF2FA]">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: grp.accent }}
                        />
                        <span>
                          {grp.category} ({grp.items.length})
                        </span>
                      </span>
                      <span className="text-[#8B93A7]">
                        In Hold:{" "}
                        <span className="text-[#4FB39A] font-semibold">
                          {catHoldTons.toLocaleString()} t
                        </span>
                        {catDepotRem > 0 && (
                          <>
                            {" "}
                            · Depot Rem:{" "}
                            <span className="text-[#E6E8EE]">
                              {catDepotRem.toLocaleString()} t
                            </span>
                          </>
                        )}
                        {catPlanEst > 0 && (
                          <>
                            {" "}
                            · Plan Est:{" "}
                            <span className="text-[#6CC6FF]">
                              {catPlanEst.toLocaleString()} t
                            </span>
                          </>
                        )}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-1.5 font-mono-tabular text-[11px]">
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
                            className={`bg-[#101218] border border-[#242936] border-l-2 px-3 py-2 flex items-center justify-between gap-2 ${
                              isDepotMatch
                                ? "border-l-[#4FB39A]"
                                : item.planEstimated > 0
                                  ? "border-l-[#3B9EFF]"
                                  : "border-l-[#32394B]"
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-[#EDF2FA] font-medium truncate">
                                  {item.name}
                                </span>
                                <span className="px-1.5 py-0.5 text-[10px] bg-[#4FB39A]/15 border border-[#4FB39A]/45 text-[#4FB39A] font-semibold shrink-0">
                                  {item.count.toLocaleString()} t
                                </span>
                              </div>
                              {primaryTarget > 0 && (
                                <div className="w-full h-1 bg-[#090A0D] overflow-hidden">
                                  <div
                                    className={`h-full ${
                                      isDepotMatch
                                        ? "bg-[#4FB39A]"
                                        : "bg-[#3B9EFF]"
                                    }`}
                                    style={{ width: `${coverPct}%` }}
                                  />
                                </div>
                              )}
                              <div className="text-[10px] text-[#8B93A7] flex flex-wrap gap-x-2 gap-y-0.5">
                                {item.depotRemaining > 0 && (
                                  <span>
                                    Depot:{" "}
                                    {afterDepot === 0 ? (
                                      <span className="text-[#4FB39A]">
                                        Covered ({item.depotRemaining.toLocaleString()} t)
                                      </span>
                                    ) : (
                                      <span className="text-[#F5C97B]">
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
                                      <span className="text-[#4FB39A]">
                                        Covered ({item.planEstimated.toLocaleString()} t)
                                      </span>
                                    ) : (
                                      <span className="text-[#6CC6FF]">
                                        {afterPlan.toLocaleString()} t left of{" "}
                                        {item.planEstimated.toLocaleString()} t
                                      </span>
                                    )}
                                  </span>
                                )}
                                {item.depotRemaining === 0 &&
                                  item.planEstimated === 0 && (
                                    <span className="text-[#5A6275]">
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
                                className="px-1.5 py-1 border border-[#3B9EFF]/40 text-[#6CC6FF] hover:bg-[#3B9EFF]/15 text-[10px] shrink-0 cursor-pointer"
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
