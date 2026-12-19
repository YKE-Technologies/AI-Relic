import { useMemo, useState } from "react";
import { BookOpen, Compass, Hammer, Package, Truck } from "lucide-react";
import { ED_COMMODITY_CATALOG } from "../../lib/commodities/catalog";
import { evaluateConstructionPlan } from "../../lib/trailblazers/planner";
import { useAppStore } from "../../store/appStore";
import { ActiveShipCargoBar } from "./ActiveShipCargoBar";
import { CommodityCodexTab } from "./CommodityCodexTab";
import { DockedMarketProvider } from "./DockedMarketContext";
import { DockedStationBanner } from "./DockedStationBanner";
import { FieldManualTab } from "./FieldManualTab";
import { HaulingTab } from "./HaulingTab";
import { PlanningTab } from "./PlanningTab";
import { SourcingDrawer } from "./SourcingDrawer";

type ConstructionSubTab = "hauling" | "planning" | "commodities" | "manual";

export function ConstructionPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const activeLayer = useAppStore((s) => s.activeLayer);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);

  const bodies = snapshot?.bodies ?? [];
  const stations = snapshot?.stations ?? [];
  const signals = snapshot?.signals ?? [];
  const surfacePois = snapshot?.surfacePois ?? [];
  const plans = snapshot?.plans ?? [];
  const depots = snapshot?.depots ?? [];
  const carriers = snapshot?.carriers ?? [];
  const claims = snapshot?.claims ?? [];
  const profile = snapshot?.activeProfile ?? null;
  const publicAssetsSyncedAt = snapshot?.publicAssetsSyncedAt ?? null;
  const localOnlyMode = snapshot?.localOnlyMode ?? false;

  const [subTab, setSubTab] = useState<ConstructionSubTab>("hauling");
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

  const bodyById = useMemo(
    () => new Map(bodies.map((b) => [b.bodyId, b])),
    [bodies]
  );

  // Commodities still needed by active depots or planned blueprints (for docked-station banner count)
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

  const handleFocusBody = (bodyId: number) => {
    requestCameraFocus("selected_body", bodyId);
    setActiveView("map3d");
  };

  const activeDepotsCount = useMemo(
    () => depots.filter((d) => !d.complete && !d.failed).length,
    [depots]
  );

  const tabs: Array<{
    id: ConstructionSubTab;
    label: string;
    count?: number;
    icon: typeof Truck;
  }> = [
    { id: "hauling", label: "Hauling", count: depots.length, icon: Truck },
    { id: "planning", label: "Planning", count: plans.length, icon: Compass },
    {
      id: "commodities",
      label: "Commodities",
      count: ED_COMMODITY_CATALOG.totalCount,
      icon: Package,
    },
    { id: "manual", label: "Field Manual", icon: BookOpen },
  ];

  return (
    <DockedMarketProvider refreshKey={snapshot}>
    <div className="flex-1 min-h-0 flex overflow-hidden bg-[#090A0D]">
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {/* Unified Construction Command Header + Sub-Navigation */}
        <header className="border-b border-[#242936] bg-[#101218]/90 px-4 pt-2.5 shrink-0">
          <div className="max-w-[1480px] mx-auto w-full space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-sm font-mono-tabular uppercase tracking-[0.18em] text-[#EDF2FA] flex items-center gap-2">
                  <Hammer className="w-4 h-4 text-[#3B9EFF] shrink-0" />
                  <span>HIP 88323 // Colony Construction</span>
                  <span className="px-1.5 py-0.5 text-[9px] tracking-[0.12em] border border-[#242936] bg-[#090A0D] text-[#8B93A7]">
                    {activeLayer === "global" ? "GLOBAL YTEC" : "LOCAL SANDBOX"}
                  </span>
                </h1>
                <p className="text-[11px] text-[#8B93A7] mt-0.5 truncate">
                  Live Trailblazers depot manifests, architect blueprint ledger,
                  and 412-item EDCD commodity codex.
                </p>
              </div>

              {ledger && (
                <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-[10px] whitespace-nowrap">
                  <span
                    className={`px-2 py-1 border ${
                      ledger.t2Balance < 0
                        ? "border-[#D93848]/50 bg-[#D93848]/12 text-[#F04E5E]"
                        : "border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[#4FB39A]"
                    }`}
                  >
                    T2 NET{" "}
                    <strong className="font-semibold">
                      {ledger.t2Balance >= 0
                        ? `+${ledger.t2Balance}`
                        : ledger.t2Balance}
                    </strong>
                  </span>
                  <span
                    className={`px-2 py-1 border ${
                      ledger.t3Balance < 0
                        ? "border-[#D93848]/50 bg-[#D93848]/12 text-[#F04E5E]"
                        : "border-[#3B9EFF]/40 bg-[#3B9EFF]/10 text-[#6CC6FF]"
                    }`}
                  >
                    T3 NET{" "}
                    <strong className="font-semibold">
                      {ledger.t3Balance >= 0
                        ? `+${ledger.t3Balance}`
                        : ledger.t3Balance}
                    </strong>
                  </span>
                  <span className="hidden xl:inline-flex items-center gap-2 px-2 py-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7]">
                    <span>
                      POP{" "}
                      <strong className="text-[#E6E8EE]">
                        {ledger.stats.population >= 0 ? "+" : ""}
                        {ledger.stats.population}
                      </strong>
                    </span>
                    <span className="text-[#32394B]">·</span>
                    <span>
                      SEC{" "}
                      <strong className="text-[#E6E8EE]">
                        {ledger.stats.security >= 0 ? "+" : ""}
                        {ledger.stats.security}
                      </strong>
                    </span>
                    <span className="text-[#32394B]">·</span>
                    <span>
                      TEC{" "}
                      <strong className="text-[#E6E8EE]">
                        {ledger.stats.techLevel >= 0 ? "+" : ""}
                        {ledger.stats.techLevel}
                      </strong>
                    </span>
                    <span className="text-[#32394B]">·</span>
                    <span>
                      DEV{" "}
                      <strong className="text-[#E6E8EE]">
                        {ledger.stats.developmentLevel >= 0 ? "+" : ""}
                        {ledger.stats.developmentLevel}
                      </strong>
                    </span>
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <nav className="flex items-center gap-1 font-mono-tabular text-[11px] overflow-x-auto">
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = subTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSubTab(tab.id)}
                      className={`px-3 py-1.5 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border-b-2 ${
                        active
                          ? "border-[#3B9EFF] bg-[#3B9EFF]/12 text-[#EDF2FA]"
                          : "border-transparent text-[#8B93A7] hover:text-[#E6E8EE] hover:bg-[#161922]/60"
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${
                          active ? "text-[#6CC6FF]" : "text-[#8B93A7]"
                        }`}
                      />
                      <span>{tab.label}</span>
                      {tab.count != null && (
                        <span
                          className={`px-1.5 py-0.25 text-[9px] border ${
                            active
                              ? "border-[#3B9EFF]/45 bg-[#3B9EFF]/15 text-[#6CC6FF]"
                              : "border-[#242936] bg-[#090A0D] text-[#8B93A7]"
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <span className="hidden md:inline font-mono-tabular text-[10px] text-[#8B93A7] whitespace-nowrap">
                {activeDepotsCount} Active Depot
                {activeDepotsCount === 1 ? "" : "s"} · {carriers.length} Carrier
                {carriers.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>
        </header>

        {/* Docked station + buyable-here status (visible while docked) */}
        {subTab !== "manual" && <DockedStationBanner needed={neededCommodities} />}

        {/* Persistent Active Ship Cargo Hold Strip (visible across Hauling, Planning & Codex) */}
        {subTab !== "manual" && (
          <div className="px-4 pt-3 shrink-0">
            <div className="max-w-[1480px] mx-auto w-full">
              <ActiveShipCargoBar
                pilot={snapshot?.pilot ?? null}
                profile={profile}
                depots={depots}
                ledger={ledger}
                onOpenSourcing={setSourcingTarget}
              />
            </div>
          </div>
        )}

        {/* Active Sub-Tab Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
          <div className="max-w-[1480px] mx-auto w-full">
          {subTab === "hauling" && (
            <HaulingTab
              depots={depots}
              carriers={carriers}
              claims={claims}
              catalog={catalog}
              bodyById={bodyById}
              shipCargoMap={shipCargoMap}
              profile={profile}
              onRefresh={refreshJournalStatus}
              onFocusBody={handleFocusBody}
              onOpenSourcing={setSourcingTarget}
            />
          )}

          {subTab === "planning" && (
            <PlanningTab
              bodies={bodies}
              stations={stations}
              signals={signals}
              surfacePois={surfacePois}
              plans={plans}
              depots={depots}
              carriers={carriers}
              shipCargoMap={shipCargoMap}
              catalog={catalog}
              ledger={ledger}
              activeLayer={activeLayer}
              localOnlyMode={localOnlyMode}
              publicAssetsSyncedAt={publicAssetsSyncedAt}
              cmdrName={profile?.cmdrName ?? snapshot?.pilot.cmdrName ?? null}
              onRefresh={refreshJournalStatus}
              onFocusBody={handleFocusBody}
              onOpenSourcing={setSourcingTarget}
            />
          )}

          {subTab === "commodities" && (
            <CommodityCodexTab
              depots={depots}
              carriers={carriers}
              shipCargoMap={shipCargoMap}
              profile={profile}
              onRefresh={refreshJournalStatus}
              onOpenSourcing={setSourcingTarget}
            />
          )}

          {subTab === "manual" && (
            <FieldManualTab catalog={catalog} ledger={ledger} />
          )}
          </div>
        </div>
      </div>

      {/* Read-only Spansh sourcing side drawer */}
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
