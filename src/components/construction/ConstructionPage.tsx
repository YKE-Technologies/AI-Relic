import { useMemo } from "react";
import { ArrowUpRight, BookOpen, Compass, Hammer, History, Truck } from "lucide-react";
import { evaluateConstructionPlan } from "../../lib/trailblazers/planner";
import { applyPageSubTab } from "../../lib/bridge/controlBridge";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import { summarizeConstructionCounts } from "../../lib/construction/constructionSummary";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import { useAppStore } from "../../store/appStore";
import { ActiveShipCargoBar } from "./ActiveShipCargoBar";
import { DockedMarketProvider } from "./DockedMarketContext";
import { DockedStationBanner } from "./DockedStationBanner";
import { ConstructionTimelineTab } from "./ConstructionTimelineTab";
import { HaulingTab } from "./HaulingTab";
import { PlanningTab } from "./PlanningTab";

type ConstructionSubTab = "hauling" | "planning" | "timeline";
const CONSTRUCTION_TABS: readonly ConstructionSubTab[] = [
  "hauling",
  "planning",
  "timeline",
];

export function ConstructionPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const activeLayer = useAppStore((s) => s.activeLayer);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const openSourcingDrawer = useAppStore((s) => s.openSourcingDrawer);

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

  const [subTab, setSubTab] = usePersistedSubTab<ConstructionSubTab>(
    "construction",
    "hauling",
    CONSTRUCTION_TABS
  );
  useBridgeSubTab("construction", CONSTRUCTION_TABS, subTab, setSubTab);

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

  const availableDeficits = useMemo(() => {
    const map = new Map<string, { name: string; deficit: number }>();
    for (const d of depots) {
      if (d.complete || d.failed) continue;
      for (const r of d.resources) {
        const rem = Math.max(0, r.required - r.provided);
        if (rem <= 0) continue;
        const key = r.name.toLowerCase();
        const prev = map.get(key);
        if (prev) prev.deficit += rem;
        else map.set(key, { name: r.name, deficit: rem });
      }
    }
    if (map.size === 0) {
      for (const item of ledger?.shoppingList ?? []) {
        if (item.plannedTons > 0) {
          const key = item.name.toLowerCase();
          const prev = map.get(key);
          if (prev) prev.deficit += item.plannedTons;
          else map.set(key, { name: item.name, deficit: item.plannedTons });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.deficit - a.deficit);
  }, [depots, ledger]);

  const handleFocusBody = (bodyId: number) => {
    requestCameraFocus("selected_body", bodyId);
    setActiveView("map3d");
  };

  const handleOpenSourcing = (target: { name: string; deficit: number }) => {
    openSourcingDrawer({
      name: target.name,
      deficit: target.deficit,
      availableDeficits,
    });
  };

  const constructionCounts = useMemo(
    () => summarizeConstructionCounts(depots, plans),
    [depots, plans]
  );
  const activeDepotsCount = constructionCounts.activeDepots;

  const tabs: Array<{
    id: ConstructionSubTab;
    label: string;
    count?: number;
    icon: typeof Truck;
  }> = [
    { id: "hauling", label: "Hauling", count: activeDepotsCount, icon: Truck },
    { id: "planning", label: "Planning", count: plans.length, icon: Compass },
    { id: "timeline", label: "Timeline", icon: History },
  ];

  return (
    <DockedMarketProvider refreshKey={snapshot}>
    <div className="flex-1 min-h-0 flex overflow-hidden bg-surface-canvas">
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {/* Unified Construction Command Header + Sub-Navigation */}
        <header className="border-b border-hairline bg-surface-panel/95 px-5 lg:px-7 pt-3.5 shrink-0">
          <div className="max-w-[1680px] mx-auto w-full space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
                  <Hammer className="w-4 h-4 text-accent shrink-0" />
                  <span>{snapshot?.systemName || "HIP 88323"} Colony Construction</span>
                  <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                    · {activeLayer === "global" ? "Global YTEC" : "Local Sandbox"}
                  </span>
                </h1>
                <p className="text-xs text-ink-secondary mt-0.5 truncate">
                  Live Trailblazers depot manifests and architect blueprint ledger.
                </p>
              </div>

              {ledger && (
                <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro whitespace-nowrap">
                  <span
                    className={`px-2 py-1 border ${
                      ledger.t2Balance < 0
                        ? "border-status-critical/50 bg-status-critical/12 text-status-warning"
                        : "border-status-complete/40 bg-status-complete/10 text-status-complete"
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
                        ? "border-status-critical/50 bg-status-critical/12 text-status-warning"
                        : "border-accent/40 bg-accent/10 text-accent-hi"
                    }`}
                  >
                    T3 NET{" "}
                    <strong className="font-semibold">
                      {ledger.t3Balance >= 0
                        ? `+${ledger.t3Balance}`
                        : ledger.t3Balance}
                    </strong>
                  </span>
                  <span className="hidden xl:inline-flex items-center gap-2 px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary">
                    <span>
                      POP{" "}
                      <strong className="text-ink">
                        {ledger.stats.population >= 0 ? "+" : ""}
                        {ledger.stats.population}
                      </strong>
                    </span>
                    <span className="text-ink-disabled">·</span>
                    <span>
                      SEC{" "}
                      <strong className="text-ink">
                        {ledger.stats.security >= 0 ? "+" : ""}
                        {ledger.stats.security}
                      </strong>
                    </span>
                    <span className="text-ink-disabled">·</span>
                    <span>
                      TEC{" "}
                      <strong className="text-ink">
                        {ledger.stats.techLevel >= 0 ? "+" : ""}
                        {ledger.stats.techLevel}
                      </strong>
                    </span>
                    <span className="text-ink-disabled">·</span>
                    <span>
                      DEV{" "}
                      <strong className="text-ink">
                        {ledger.stats.developmentLevel >= 0 ? "+" : ""}
                        {ledger.stats.developmentLevel}
                      </strong>
                    </span>
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <nav className="flex items-center gap-1 font-mono-tabular text-caption overflow-x-auto">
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
                          ? "border-accent bg-accent/12 text-ink"
                          : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                      }`}
                    >
                      <Icon
                        className={`w-3.5 h-3.5 ${
                          active ? "text-accent-hi" : "text-ink-secondary"
                        }`}
                      />
                      <span>{tab.label}</span>
                      {tab.count != null && (
                        <span
                          className={`px-1.5 py-0.25 text-micro border ${
                            active
                              ? "border-accent/45 bg-accent/15 text-accent-hi"
                              : "border-hairline bg-surface-canvas text-ink-secondary"
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  title="Open Field Manual in Lore Archive"
                  onClick={() => {
                    applyPageSubTab("archive", "field_manual");
                    setActiveView("archive");
                  }}
                  className="px-3 py-1.5 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border-b-2 border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                >
                  <BookOpen className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>Field Manual</span>
                  <ArrowUpRight className="w-3 h-3 text-ink-tertiary" />
                </button>
              </nav>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    handleOpenSourcing({
                      name: "__MULTI__",
                      deficit: profile?.shipCargoCapacity ?? 720,
                    })
                  }
                  className="px-2.5 py-1 border border-accent/60 bg-accent/15 hover:bg-accent/25 text-accent-hi font-mono-tabular text-micro uppercase tracking-wider cursor-pointer whitespace-nowrap"
                >
                  Multi-Commodity Search
                </button>
                <span className="hidden md:inline font-mono-tabular text-micro text-ink-secondary whitespace-nowrap">
                  {constructionCounts.summaryLine} · {carriers.length} Carrier
                  {carriers.length === 1 ? "" : "s"}
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* Docked station + active ship hold (only on Hauling; irrelevant to Planning/Timeline) */}
        {subTab === "hauling" && (
          <>
            <DockedStationBanner needed={neededCommodities} />
            <div className="px-5 lg:px-7 pt-4 shrink-0">
              <div className="max-w-[1680px] mx-auto w-full">
                <ActiveShipCargoBar
                  pilot={snapshot?.pilot ?? null}
                  profile={profile}
                  depots={depots}
                  ledger={ledger}
                  onOpenSourcing={handleOpenSourcing}
                />
              </div>
            </div>
          </>
        )}

        {/* Active Sub-Tab Body */}
        <div className="flex-1 min-h-0 overflow-y-auto relic-page-pad">
          <div className="max-w-[1680px] mx-auto w-full">
          {subTab === "hauling" && (
            <HaulingTab
              depots={depots}
              plannedSlotsCount={constructionCounts.plannedSlots}
              carriers={carriers}
              claims={claims}
              catalog={catalog}
              bodyById={bodyById}
              shipCargoMap={shipCargoMap}
              profile={profile}
              onRefresh={refreshJournalStatus}
              onFocusBody={handleFocusBody}
              onOpenSourcing={handleOpenSourcing}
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
              catalog={catalog}
              ledger={ledger}
              activeLayer={activeLayer}
              localOnlyMode={localOnlyMode}
              publicAssetsSyncedAt={publicAssetsSyncedAt}
              cmdrName={profile?.cmdrName ?? snapshot?.pilot.cmdrName ?? null}
              onRefresh={refreshJournalStatus}
              onFocusBody={handleFocusBody}
              onOpenSourcing={handleOpenSourcing}
            />
          )}

          {subTab === "timeline" && <ConstructionTimelineTab />}
          </div>
        </div>
      </div>
    </div>
    </DockedMarketProvider>
  );
}
