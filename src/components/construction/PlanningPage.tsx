/**
 * Plan 83: Dedicated Trailblazers System Architecture & Planning workspace (`planning` view).
 *
 * Separates long-horizon colony slot planning, Two-Light Accord master blueprints,
 * Trailblazers points & Top-2 economy protection, ARX planned names, and observed-asset
 * reconciliation from cockpit hauling execution, with a direct pipeline to Hauling.
 */

import { useMemo } from "react";
import { ArrowUpRight, BookOpen, Compass, Truck } from "lucide-react";
import { applyPageSubTab } from "../../lib/bridge/controlBridge";
import { evaluateConstructionPlan } from "../../lib/trailblazers/planner";
import { summarizeConstructionCounts } from "../../lib/construction/constructionSummary";
import { deriveStagedBlueprintsAwaitingDepot } from "../../lib/construction/pipeline";
import { useAppStore } from "../../store/appStore";
import { DockedMarketProvider } from "./DockedMarketContext";
import { PlanningTab } from "./PlanningTab";

export function PlanningPage() {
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
  const profile = snapshot?.activeProfile ?? null;
  const publicAssetsSyncedAt = snapshot?.publicAssetsSyncedAt ?? null;
  const localOnlyMode = snapshot?.localOnlyMode ?? false;

  const ledger = useMemo(() => {
    if (!catalog) return null;
    return evaluateConstructionPlan(plans, catalog, bodies);
  }, [plans, catalog, bodies]);

  const counts = useMemo(
    () => summarizeConstructionCounts(depots, plans),
    [depots, plans]
  );

  const stagedAwaitingCount = useMemo(
    () => deriveStagedBlueprintsAwaitingDepot(plans, depots, catalog, bodies).length,
    [plans, depots, catalog, bodies]
  );

  const availableDeficits = useMemo(() => {
    const map = new Map<string, { name: string; deficit: number }>();
    for (const item of ledger?.shoppingList ?? []) {
      if (item.plannedTons > 0) {
        const key = item.name.toLowerCase();
        const prev = map.get(key);
        if (prev) prev.deficit += item.plannedTons;
        else map.set(key, { name: item.name, deficit: item.plannedTons });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.deficit - a.deficit);
  }, [ledger]);

  const handleFocusBody = (bodyId: number) => {
    requestCameraFocus("selected_body", bodyId);
    setActiveView("map3d");
  };

  return (
    <DockedMarketProvider refreshKey={snapshot}>
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
        <header className="border-b border-hairline bg-surface-panel/95 px-5 lg:px-7 py-3.5 shrink-0">
          <div className="max-w-[1680px] mx-auto w-full flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
                <Compass className="w-4 h-4 text-accent shrink-0" />
                <span>{snapshot?.systemName || "HIP 88323"} Colony Planning</span>
                <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                  · {activeLayer === "global" ? "Global YTEC" : "Local Sandbox"}
                </span>
              </h1>
              <p className="text-xs text-ink-secondary mt-0.5 truncate">
                Trailblazers slot architecture, Top-2 economy protection, points escalation, and staging pipeline into Hauling.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro">
              <button
                type="button"
                onClick={() => setActiveView("hauling")}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 uppercase cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>
                  Hauling ({counts.activeDepots}
                  {stagedAwaitingCount > 0 ? ` + ${stagedAwaitingCount} staged` : ""})
                </span>
                <ArrowUpRight className="w-3 h-3" />
              </button>

              <button
                type="button"
                onClick={() => {
                  applyPageSubTab("archive", "field_manual");
                  setActiveView("archive");
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink uppercase cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Field Manual</span>
              </button>
            </div>
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto relic-page-pad">
          <div className="max-w-[1680px] mx-auto w-full">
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
              onOpenSourcing={(target) =>
                openSourcingDrawer({
                  name: target.name,
                  deficit: target.deficit,
                  availableDeficits,
                })
              }
            />
          </div>
        </div>
      </div>
    </DockedMarketProvider>
  );
}
