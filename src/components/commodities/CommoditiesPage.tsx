import { useMemo, useState } from "react";
import { Package } from "lucide-react";
import { ED_COMMODITY_CATALOG } from "../../lib/commodities/catalog";
import { evaluateConstructionPlan } from "../../lib/trailblazers/planner";
import { useAppStore } from "../../store/appStore";
import { ActiveShipCargoBar } from "../construction/ActiveShipCargoBar";
import { CommodityCodexTab } from "../construction/CommodityCodexTab";
import { DockedMarketProvider } from "../construction/DockedMarketContext";
import { DockedStationBanner } from "../construction/DockedStationBanner";
import { SourcingDrawer } from "../construction/SourcingDrawer";

export function CommoditiesPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);

  const bodies = snapshot?.bodies ?? [];
  const plans = snapshot?.plans ?? [];
  const depots = snapshot?.depots ?? [];
  const carriers = snapshot?.carriers ?? [];
  const profile = snapshot?.activeProfile ?? null;

  const [sourcingTarget, setSourcingTarget] = useState<{
    name: string;
    deficit: number;
  } | null>(null);

  const shipCargoMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const item of snapshot?.pilot.cargo ?? []) {
      m.set(item.symbol, (m.get(item.symbol) ?? 0) + item.count);
    }
    return m;
  }, [snapshot?.pilot.cargo]);

  const ledger = useMemo(() => {
    if (!catalog) return null;
    return evaluateConstructionPlan(plans, catalog, bodies);
  }, [plans, catalog, bodies]);

  const neededCommodities = useMemo(() => {
    const out: Array<{ symbol: string; name: string }> = [];
    for (const d of depots) {
      if (d.complete || d.failed) continue;
      for (const r of d.resources) {
        if (r.required > r.provided) out.push({ symbol: r.symbol, name: r.name });
      }
    }
    for (const item of ledger?.shoppingList ?? []) {
      if (item.plannedTons > 0) out.push({ symbol: item.symbol, name: item.name });
    }
    return out;
  }, [depots, ledger]);

  return (
    <DockedMarketProvider refreshKey={snapshot}>
      <div className="flex-1 min-h-0 flex overflow-hidden bg-[#07080B]">
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          <header className="border-b border-[#262D3D] bg-[#11141C]/95 px-5 lg:px-7 py-3.5 shrink-0">
            <div className="max-w-[1680px] mx-auto w-full flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5">
                  <Package className="w-4 h-4 text-[#6CC6FF] shrink-0" />
                  <span>Galactic Commodities Codex</span>
                  <span className="text-xs font-mono-tabular text-[#656E85]">
                    ({ED_COMMODITY_CATALOG.totalCount})
                  </span>
                </h1>
                <p className="text-xs text-[#9AA3B8] mt-0.5 truncate">
                  Full commodity codex cross-referenced with HIP 88323 depot demand,
                  carrier stock, ship cargo, and docked station markets.
                </p>
              </div>
            </div>
          </header>

          <DockedStationBanner needed={neededCommodities} />

          <div className="px-5 lg:px-7 pt-4 shrink-0">
            <div className="max-w-[1680px] mx-auto w-full">
              <ActiveShipCargoBar
                pilot={snapshot?.pilot ?? null}
                profile={profile}
                depots={depots}
                ledger={ledger}
                onOpenSourcing={setSourcingTarget}
              />
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto relic-page-pad">
            <div className="max-w-[1680px] mx-auto w-full">
              <CommodityCodexTab
                depots={depots}
                carriers={carriers}
                shipCargoMap={shipCargoMap}
                profile={profile}
                onRefresh={refreshJournalStatus}
                onOpenSourcing={setSourcingTarget}
              />
            </div>
          </div>
        </div>

        {sourcingTarget && (
          <SourcingDrawer
            commodityName={sourcingTarget.name}
            defaultMinSupply={sourcingTarget.deficit}
            onClose={() => setSourcingTarget(null)}
          />
        )}
      </div>
    </DockedMarketProvider>
  );
}
