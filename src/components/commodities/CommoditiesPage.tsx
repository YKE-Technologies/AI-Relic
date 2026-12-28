import { useMemo, useState } from "react";
import { Package, Rocket, Wrench } from "lucide-react";
import { ED_COMMODITY_CATALOG } from "../../lib/commodities/catalog";
import { evaluateConstructionPlan } from "../../lib/trailblazers/planner";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import { useAppStore } from "../../store/appStore";
import { ActiveShipCargoBar } from "../construction/ActiveShipCargoBar";
import { CommodityCodexTab } from "../construction/CommodityCodexTab";
import { DockedMarketProvider } from "../construction/DockedMarketContext";
import { DockedStationBanner } from "../construction/DockedStationBanner";
import { SourcingDrawer } from "../construction/SourcingDrawer";
import { StationCatalogPanel } from "./StationCatalogPanel";

type CommoditiesSubTab = "commodities" | "modules" | "ships";
const COMMODITIES_TAB_IDS: readonly CommoditiesSubTab[] = [
  "commodities",
  "modules",
  "ships",
];

const COMMODITIES_SUB_TABS: Array<{ id: CommoditiesSubTab; label: string; icon: typeof Package }> = [
  { id: "commodities", label: "Commodities", icon: Package },
  { id: "modules", label: "Modules", icon: Wrench },
  { id: "ships", label: "Ships", icon: Rocket },
];

export function CommoditiesPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);

  const bodies = snapshot?.bodies ?? [];
  const plans = snapshot?.plans ?? [];
  const depots = snapshot?.depots ?? [];
  const carriers = snapshot?.carriers ?? [];
  const profile = snapshot?.activeProfile ?? null;

  const [subTab, setSubTab] = usePersistedSubTab<CommoditiesSubTab>(
    "commodities",
    "commodities",
    COMMODITIES_TAB_IDS
  );
  useBridgeSubTab("commodities", COMMODITIES_TAB_IDS, subTab, setSubTab);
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
      <div className="flex-1 min-h-0 flex overflow-hidden bg-surface-canvas">
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          <header className="border-b border-hairline bg-surface-panel/95 px-5 lg:px-7 py-3.5 shrink-0">
            <div className="max-w-[1680px] mx-auto w-full flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
                  <Package className="w-4 h-4 text-accent-hi shrink-0" />
                  <span>Galactic Commodities Codex</span>
                  <span className="text-xs font-mono-tabular text-ink-tertiary">
                    ({ED_COMMODITY_CATALOG.totalCount})
                  </span>
                </h1>
                <p className="text-xs text-ink-secondary mt-0.5 truncate">
                  Full commodity codex cross-referenced with HIP 88323 depot demand,
                  carrier stock, ship cargo, and docked station markets.
                </p>
              </div>
            </div>
          </header>

          <div className="px-5 lg:px-7 pt-2 shrink-0 border-b border-hairline">
            <nav className="max-w-[1680px] mx-auto w-full flex items-center gap-1 font-mono-tabular text-caption overflow-x-auto">
              {COMMODITIES_SUB_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = subTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSubTab(tab.id)}
                    className={`px-3 py-1.5 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border-b-2 ${
                      active
                        ? "border-accent bg-accent/12 text-ink"
                        : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${active ? "text-accent-hi" : "text-ink-secondary"}`} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {subTab === "commodities" && (
          <>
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
          </>
          )}

          {subTab !== "commodities" && (
            <div className="flex-1 min-h-0 overflow-y-auto relic-page-pad">
              <div className="max-w-[1680px] mx-auto w-full">
                <StationCatalogPanel kind={subTab} />
              </div>
            </div>
          )}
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
