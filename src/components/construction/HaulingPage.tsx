/**
 * Plan 83: Dedicated Trailblazers Hauling Execution workspace (`hauling` view).
 *
 * Focuses strictly on completing placed construction depots and pre-staging
 * active blueprints handed forward from Planning, with a reverse link back
 * into Planning for unlinked depots and completed builds.
 */

import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Compass,
  History,
  Layers,
  Search,
  Truck,
  X,
} from "lucide-react";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import { summarizeConstructionCounts } from "../../lib/construction/constructionSummary";
import {
  deriveStagedBlueprintsAwaitingDepot,
  type StagedBlueprintAwaitingDepot,
} from "../../lib/construction/pipeline";
import { upsertPlanItem } from "../../lib/ipc";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import { evaluateConstructionPlan } from "../../lib/trailblazers/planner";
import { useAppStore } from "../../store/appStore";
import { ActiveShipCargoBar } from "./ActiveShipCargoBar";
import { ConstructionTimelineTab } from "./ConstructionTimelineTab";
import { DockedMarketProvider } from "./DockedMarketContext";
import { DockedStationBanner } from "./DockedStationBanner";
import { ActiveEventBanner } from "../social/ActiveEventBanner";
import { HaulingTab } from "./HaulingTab";

type HaulingSubTab = "depots" | "timeline";
const HAULING_TABS: readonly HaulingSubTab[] = ["depots", "timeline"];

export function HaulingPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const activeLayer = useAppStore((s) => s.activeLayer);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const openSourcingDrawer = useAppStore((s) => s.openSourcingDrawer);
  const openPlanningWithFocus = useAppStore((s) => s.openPlanningWithFocus);
  const pendingHaulingFocus = useAppStore((s) => s.pendingHaulingFocus);
  const consumeHaulingFocus = useAppStore((s) => s.consumeHaulingFocus);

  const [subTab, setSubTab] = usePersistedSubTab<HaulingSubTab>(
    "hauling",
    "depots",
    HAULING_TABS
  );
  useBridgeSubTab("hauling", HAULING_TABS, subTab, setSubTab);
  const [highlightedPlanId, setHighlightedPlanId] = useState<string | null>(null);
  const [unstagingId, setUnstagingId] = useState<string | null>(null);
  const [stagedOpenOverride, setStagedOpenOverride] = useState<boolean | null>(null);

  useEffect(() => {
    if (!pendingHaulingFocus) return;
    const focus = consumeHaulingFocus();
    if (!focus) return;
    setSubTab("depots");
    if (focus.planId) {
      setHighlightedPlanId(focus.planId);
      setStagedOpenOverride(true);
    }
  }, [pendingHaulingFocus, consumeHaulingFocus, setSubTab]);

  const bodies = snapshot?.bodies ?? [];
  const plans = snapshot?.plans ?? [];
  const depots = snapshot?.depots ?? [];
  const carriers = snapshot?.carriers ?? [];
  const claims = snapshot?.claims ?? [];
  const profile = snapshot?.activeProfile ?? null;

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

  const counts = useMemo(
    () => summarizeConstructionCounts(depots, plans),
    [depots, plans]
  );

  const stagedBlueprints = useMemo(
    () => deriveStagedBlueprintsAwaitingDepot(plans, depots, catalog, bodies),
    [plans, depots, catalog, bodies]
  );

  const neededCommodities = useMemo(() => {
    const out: Array<{ symbol: string; name: string }> = [];
    for (const d of depots) {
      if (d.complete || d.failed) continue;
      for (const r of d.resources) {
        if (r.required > r.provided) out.push({ symbol: r.symbol, name: r.name });
      }
    }
    for (const st of stagedBlueprints) {
      for (const c of st.allCommodities) {
        if (c.amount > 0) out.push({ symbol: c.symbol, name: c.name });
      }
    }
    return out;
  }, [depots, stagedBlueprints]);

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
      for (const st of stagedBlueprints) {
        for (const c of st.allCommodities) {
          if (c.amount <= 0) continue;
          const key = c.name.toLowerCase();
          const prev = map.get(key);
          if (prev) prev.deficit += c.amount;
          else map.set(key, { name: c.name, deficit: c.amount });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.deficit - a.deficit);
  }, [depots, stagedBlueprints]);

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

  const handleUnstage = async (item: StagedBlueprintAwaitingDepot) => {
    setUnstagingId(item.plan.id);
    try {
      await upsertPlanItem({
        ...item.plan,
        status: "planned",
        updatedAt: new Date().toISOString(),
      });
      await refreshJournalStatus();
    } finally {
      setUnstagingId(null);
    }
  };

  return (
    <DockedMarketProvider refreshKey={snapshot}>
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
        <ActiveEventBanner domain="hauling" />
        <header className="border-b border-hairline bg-surface-panel/95 px-5 lg:px-7 pt-3.5 shrink-0">
          <div className="max-w-[1680px] mx-auto w-full space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
                  <Truck className="w-4 h-4 text-accent shrink-0" />
                  <span>{snapshot?.systemName || "HIP 88323"} Colony Hauling</span>
                  <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                    · {activeLayer === "global" ? "Global YTEC" : "Local Sandbox"}
                  </span>
                </h1>
                <p className="text-xs text-ink-secondary mt-0.5 truncate">
                  Active construction depot manifests, cargo matching, hauling claims, and pre-staged blueprints from Planning.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro">
                <button
                  type="button"
                  onClick={() => openPlanningWithFocus()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 uppercase cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>Planning ({plans.length})</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openSourcingDrawer({
                      name: availableDeficits[0]?.name || "__MULTI__",
                      deficit: availableDeficits[0]?.deficit ?? (profile?.shipCargoCapacity ?? 784),
                      availableDeficits,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55 uppercase cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Source Cargo</span>
                </button>
              </div>
            </div>

            <nav className="flex items-center gap-1 font-mono-tabular text-caption">
              <button
                type="button"
                onClick={() => setSubTab("depots")}
                className={`px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
                  subTab === "depots"
                    ? "border-accent bg-accent/12 text-ink"
                    : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <Truck className="w-3.5 h-3.5" />
                <span>
                  Active Depots ({counts.activeDepots}
                  {stagedBlueprints.length > 0 ? ` · ${stagedBlueprints.length} staged` : ""})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSubTab("timeline")}
                className={`px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
                  subTab === "timeline"
                    ? "border-accent bg-accent/12 text-ink"
                    : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>Timeline</span>
              </button>
            </nav>
          </div>
        </header>

        {subTab === "depots" && (
          <DockedStationBanner needed={neededCommodities} />
        )}

        {subTab === "depots" && (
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
        )}

        <div className="flex-1 min-h-0 overflow-y-auto relic-page-pad">
          <div className="max-w-[1680px] mx-auto w-full space-y-4">
            {subTab === "depots" && (
              <HaulingTab
                depots={depots}
                plannedSlotsCount={counts.plannedSlots}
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

            {subTab === "depots" && stagedBlueprints.length > 0 && (() => {
              const stagedExpanded =
                stagedOpenOverride ?? (counts.activeDepots === 0);
              return (
              <section className="bg-surface-panel border border-accent/45 p-3.5 space-y-2.5 font-mono-tabular">
                <button
                  type="button"
                  onClick={() => setStagedOpenOverride(!stagedExpanded)}
                  className="w-full flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-accent-hi">
                    {stagedExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Staged from Planning · Awaiting In-Game Beacon ({stagedBlueprints.length})
                    </span>
                  </div>
                  <span className="text-micro text-ink-tertiary">
                    Auto-links when construction beacon is deployed
                  </span>
                </button>

                {stagedExpanded && (
                <div className="space-y-2 border-t border-hairline pt-2.5">
                  {stagedBlueprints.map((st) => {
                    const isHighlighted = highlightedPlanId === st.plan.id;
                    return (
                      <div
                        key={st.plan.id}
                        className={`p-2.5 border bg-surface-canvas space-y-2 ${
                          isHighlighted ? "border-accent" : "border-hairline"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="font-semibold text-ink">
                                {st.plan.customName || st.facilityName}
                              </span>
                              {st.tier && (
                                <span className="px-1.5 py-0.5 text-micro uppercase border border-accent/45 bg-accent/12 text-accent-hi">
                                  T{st.tier} {st.facilityName}
                                </span>
                              )}
                              <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline text-ink-secondary">
                                {st.bodyName} · {st.plan.slotKind}
                              </span>
                              <span className="text-micro text-accent-hi">
                                ~{st.estimatedTons.toLocaleString()} t est.
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {st.topCommodities[0] && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenSourcing({
                                    name: st.topCommodities[0].name,
                                    deficit: st.topCommodities[0].amount,
                                  })
                                }
                                className="px-2 py-0.5 text-micro uppercase border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Search className="w-3 h-3" />
                                <span>Pre-Source</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                openPlanningWithFocus({
                                  bodyId: st.plan.bodyId,
                                  slotKind: st.plan.slotKind,
                                })
                              }
                              className="px-2 py-0.5 text-micro uppercase border border-hairline bg-surface-panel text-ink-secondary hover:text-ink cursor-pointer"
                            >
                              Planning
                            </button>
                            <button
                              type="button"
                              disabled={unstagingId === st.plan.id}
                              onClick={() => void handleUnstage(st)}
                              title="Move back to Planned status in Planning"
                              className="p-1 border border-hairline bg-surface-panel text-ink-tertiary hover:text-status-warning hover:border-status-critical/50 cursor-pointer disabled:opacity-40"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {st.topCommodities.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {st.topCommodities.map((c) => (
                              <button
                                key={c.symbol}
                                type="button"
                                onClick={() =>
                                  handleOpenSourcing({ name: c.name, deficit: c.amount })
                                }
                                className="px-2 py-0.5 text-micro border border-hairline bg-surface-panel text-ink-secondary hover:text-accent-hi hover:border-accent/55 cursor-pointer"
                              >
                                {c.name}: {c.amount.toLocaleString()}t
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                )}
              </section>
              );
            })()}

            {subTab === "timeline" && <ConstructionTimelineTab />}
          </div>
        </div>
      </div>
    </DockedMarketProvider>
  );
}
