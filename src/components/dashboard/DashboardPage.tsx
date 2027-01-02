import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Compass,
  Cpu,
  Flag,
  Globe2,
  Hammer,
  Layers,
  LayoutDashboard,
  Newspaper,
  Orbit,
  Ship,
  Target,
  Users,
} from "lucide-react";
import { applyPageSubTab } from "../../lib/bridge/controlBridge";
import {
  getSquadronRoleplayBundle,
  listGalnetArticles,
  listYtecTerritory,
  type GalnetArticle,
} from "../../lib/ipc";
import {
  computeInitiativeTier,
  resolveDivisionSpec,
} from "../../lib/social/corporateDivisions";
import { formatCommodityDisplayName } from "../../lib/commodities/catalog";
import { summarizeConstructionCounts } from "../../lib/construction/constructionSummary";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import { aggregateActiveDepots } from "../../lib/trailblazers/planner";
import type { SquadronRoleplayBundle, YtecTerritorySystem } from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { AiGate } from "../ai/AiGate";
import { CareerDashboardPanel } from "../social/CareerDashboardPanel";
import { GalaxyMapCard } from "../galaxy/GalaxyMapCard";
import { MagnitudeBarRow } from "../ui";

export function DashboardPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const aiCoreStatus = useAppStore((s) => s.aiCoreStatus);
  const journalStatus = useAppStore((s) => s.journalStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const [recentGalnet, setRecentGalnet] = useState<GalnetArticle[]>([]);
  const [territory, setTerritory] = useState<YtecTerritorySystem[]>([]);
  const [roleplay, setRoleplay] = useState<SquadronRoleplayBundle | null>(null);
  const [galnetLoadErr, setGalnetLoadErr] = useState<string | null>(null);
  const [territoryLoadErr, setTerritoryLoadErr] = useState<string | null>(null);

  useEffect(() => {
    void listGalnetArticles(4)
      .then((rows) => {
        setRecentGalnet(rows);
        setGalnetLoadErr(null);
      })
      .catch((err) => {
        logSilentError("dashboard:listGalnetArticles", err);
        setGalnetLoadErr("Couldn't load GalNet dispatches.");
      });
    void listYtecTerritory()
      .then((rows) => {
        setTerritory(rows);
        setTerritoryLoadErr(null);
      })
      .catch((err) => {
        logSilentError("dashboard:listYtecTerritory", err);
        setTerritoryLoadErr("Couldn't load squadron territory data.");
      });
    void getSquadronRoleplayBundle()
      .then((bundle) => setRoleplay(bundle))
      .catch(() => {});
  }, []);

  const topInitiatives = useMemo(
    () => (roleplay?.initiatives ?? []).filter((i) => i.status === "active").slice(0, 2),
    [roleplay?.initiatives]
  );

  const territoryPulse = useMemo(() => {
    let controlled = 0;
    const alerts: YtecTerritorySystem[] = [];
    for (const s of territory) {
      if (s.ytecControlling) controlled++;
      if (s.conflictState || (s.ytecInfluence > 0 && s.ytecInfluence < 0.1)) {
        alerts.push(s);
      }
    }
    return { total: territory.length, controlled, alerts };
  }, [territory]);

  const shipCargoMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const item of snapshot?.pilot.cargo ?? []) {
      m.set(item.symbol, (m.get(item.symbol) ?? 0) + item.count);
    }
    return m;
  }, [snapshot?.pilot.cargo]);

  const constructionCounts = useMemo(
    () =>
      summarizeConstructionCounts(
        snapshot?.depots ?? [],
        snapshot?.plans ?? []
      ),
    [snapshot?.depots, snapshot?.plans]
  );

  const bottlenecks = useMemo(
    () =>
      aggregateActiveDepots(
        snapshot?.depots ?? [],
        snapshot?.carriers ?? [],
        shipCargoMap
      ),
    [snapshot?.depots, snapshot?.carriers, shipCargoMap]
  );

  const totalNetDeficit = useMemo(
    () => bottlenecks.reduce((sum, row) => sum + row.netDeficit, 0),
    [bottlenecks]
  );

  const activeSystemName = snapshot?.systemName ?? "HIP 88323";
  const activeSystemUpper = activeSystemName.toUpperCase();

  const hipCarriers = useMemo(
    () =>
      (snapshot?.carriers ?? []).filter(
        (c) => c.currentSystem?.toUpperCase() === activeSystemUpper
      ),
    [snapshot?.carriers, activeSystemUpper]
  );

  const ytecFaction = useMemo(() => {
    const factions = snapshot?.systemBgs?.factions ?? [];
    return (
      factions.find((f) => f.name.toLowerCase().includes("yke")) ??
      factions[0] ??
      null
    );
  }, [snapshot?.systemBgs]);

  const bodyById = useMemo(
    () => new Map((snapshot?.bodies ?? []).map((b) => [b.bodyId, b.name])),
    [snapshot?.bodies]
  );

  const pilot = snapshot?.pilot;
  const profile = snapshot?.activeProfile;
  const shipCap = profile?.shipCargoCapacity ?? 720;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas hud-grid-bg relic-page-pad">
      <div className="max-w-[1680px] mx-auto w-full space-y-4">
        {/* Plan 98 M98.3: Slim Command Header + Unified Operational Telemetry Bar */}
        <section className="relic-panel relic-hud-frame overflow-hidden font-mono-tabular">
          <div className="px-4 py-3 border-b border-hairline flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 text-micro uppercase tracking-[0.16em] text-accent-hi">
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span>{activeSystemName} Command Overview</span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="text-lg font-display font-semibold text-ink tracking-wide">
                  {profile?.cmdrName
                    ? `CMDR ${profile.cmdrName}`
                    : `${activeSystemName} Colony Operations`}
                </h1>
                <span className="text-caption text-ink-secondary">
                  {pilot?.shipType ? pilot.shipType : "Telemetry Standby"}
                  {pilot?.currentSystem ? ` · ${pilot.currentSystem}` : ""}
                  {pilot ? ` · Hold ${pilot.cargoCount} t` : ""}
                  {journalStatus?.watching ? ` · ${journalStatus.filesTracked} journals` : ""}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-micro">
              <span
                className={`px-2 py-0.5 border uppercase ${
                  snapshot?.activeLayer === "global"
                    ? "border-accent/55 bg-accent/12 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary"
                }`}
              >
                {snapshot?.activeLayer === "global" ? "Global YTEC" : "Local Pilot"}
              </span>
              <button
                type="button"
                onClick={() => setActiveView("map3d")}
                className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-ink hover:bg-accent/25 uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Orbit className="w-3.5 h-3.5 text-accent-hi" />
                <span>3D Map</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveView("galaxy")}
                className="px-2.5 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent uppercase inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Globe2 className="w-3.5 h-3.5 text-accent-hi" />
                <span>Galaxy</span>
              </button>
            </div>
          </div>

          {/* Unified 4-Column Operational KPI Strip (hairline-divided, zero box-in-box borders) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
            <button
              type="button"
              onClick={() => setActiveView("hauling")}
              className="text-left hover:bg-surface-hover/50 px-4 py-3 space-y-0.5 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-micro uppercase text-ink-secondary">
                <span>Active Construction</span>
                <Hammer className="w-3.5 h-3.5 text-accent-hi" />
              </div>
              <div className="text-xl font-semibold text-ink">
                {constructionCounts.activeDepots} Active Depot
                {constructionCounts.activeDepots === 1 ? "" : "s"}
              </div>
              <div className="text-micro text-ink-secondary truncate">
                {totalNetDeficit > 0
                  ? `${totalNetDeficit.toLocaleString()} t net (${Math.ceil(totalNetDeficit / shipCap)} runs) · ${constructionCounts.plannedSlots} planned`
                  : constructionCounts.summaryLine}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveView("carriers")}
              className="text-left hover:bg-surface-hover/50 px-4 py-3 space-y-0.5 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-micro uppercase text-ink-secondary">
                <span>Staged Fleet Carriers</span>
                <Ship className="w-3.5 h-3.5 text-accent-hi" />
              </div>
              <div className="text-xl font-semibold text-accent-hi">
                {hipCarriers.length} In System
              </div>
              <div className="text-micro text-ink-secondary">
                {(snapshot?.carriers.length ?? 0)} tracked across squadron
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveView("factions")}
              className="text-left hover:bg-surface-hover/50 px-4 py-3 space-y-0.5 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-micro uppercase text-ink-secondary">
                <span>{activeSystemName} Control</span>
                <Flag className="w-3.5 h-3.5 text-status-complete" />
              </div>
              <div className="text-xl font-semibold text-status-complete">
                {ytecFaction
                  ? `${(ytecFaction.influence * 100).toFixed(1)}%`
                  : "Nominal"}
              </div>
              <div className="text-micro text-ink-secondary truncate">
                {ytecFaction
                  ? `${ytecFaction.name}${ytecFaction.activeStates.length > 0 ? ` · ${ytecFaction.activeStates[0]}` : ""}`
                  : `${snapshot?.physicalBodyCount ?? 38} surveyed bodies`}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveView("archive")}
              className="text-left hover:bg-surface-hover/50 px-4 py-3 space-y-0.5 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-micro uppercase text-ink-secondary">
                <span>Galactic Lore Archive</span>
                <Layers className="w-3.5 h-3.5 text-status-active" />
              </div>
              <div className="text-xl font-semibold text-ink">
                2026–3312
              </div>
              <div className="text-micro text-ink-secondary">
                Timeline · GalNet · Beacons · Codex
              </div>
            </button>
          </div>

          {/* Stage 2 Collective Squadron Totals — integrated cleanly as a quiet footer band on Global */}
          {snapshot?.activeLayer === "global" && snapshot.squadronTotals && (
            <div className="px-4 py-2.5 border-t border-hairline bg-surface-canvas/65 flex flex-wrap items-center justify-between gap-3 text-micro">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="uppercase tracking-[0.14em] text-accent-hi font-semibold">
                  YTEC Collective ({snapshot.squadronTotals.pilotCount} pilot
                  {snapshot.squadronTotals.pilotCount === 1 ? "" : "s"})
                </span>
                <span className="text-ink-secondary">
                  Colony <strong className="text-ink">{snapshot.squadronTotals.colonyTons.toLocaleString()} t</strong>
                </span>
                <span className="text-ink-secondary">
                  Mining <strong className="text-ink">{snapshot.squadronTotals.miningRefinedTons.toLocaleString()} t</strong>
                </span>
                <span className="text-ink-secondary">
                  Missions <strong className="text-status-complete">{snapshot.squadronTotals.missionsCompleted.toLocaleString()} done</strong>
                </span>
                <span className="text-ink-secondary">
                  Trade <strong className="text-accent-hi">{(snapshot.squadronTotals.tradeBoughtTons + snapshot.squadronTotals.tradeSoldTons).toLocaleString()} t</strong>
                </span>
                <span className="text-ink-tertiary">
                  {snapshot.stations.length} shared stations
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveView("roster")}
                className="text-accent-hi hover:underline uppercase cursor-pointer shrink-0"
              >
                Roster Breakdown →
              </button>
            </div>
          )}
        </section>

        {/* Plan 88 M88.4: Fresh-install Day-1 journal folder guidance */}
        {journalStatus && journalStatus.filesTracked === 0 && (
          <section className="relic-panel border-status-active/55 bg-status-active/8 p-3.5 flex flex-wrap items-center justify-between gap-3 font-mono-tabular">
            <div className="space-y-0.5 text-caption">
              <div className="text-status-active uppercase tracking-[0.14em] font-semibold">
                No Elite Dangerous Journals Detected Yet
              </div>
              <p className="text-xs font-sans text-ink-secondary">
                Launch Elite Dangerous once or point YKE Network to your custom Saved Games folder to populate live ship status, missions, trade markets, and colony hauling automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={() => useAppStore.getState().openSettingsTab("general")}
              className="px-3 py-1.5 border border-status-active/60 bg-status-active/15 text-status-active hover:bg-status-active/25 text-micro uppercase cursor-pointer shrink-0"
            >
              Configure Journal Folder
            </button>
          </section>
        )}

        {/* Plan 87 M87.2: Active YKE Technologies Corporate Mandates Strip */}
        {topInitiatives.length > 0 && (
          <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink font-semibold">
                <Target className="w-3.5 h-3.5 text-accent-hi" />
                <span>Active YKE Technologies Mandates</span>
                <span className="px-1.5 py-0.2 text-micro border border-status-complete/45 bg-status-complete/12 text-status-complete">
                  Peace is Paramount
                </span>
              </div>
              <div className="flex items-center gap-2 text-micro uppercase">
                <button
                  type="button"
                  onClick={() => {
                    applyPageSubTab("squadron", "chronicle");
                    setActiveView("squadron");
                  }}
                  className="text-ink-secondary hover:text-accent-hi inline-flex items-center gap-1 cursor-pointer"
                >
                  <BookOpen className="w-3 h-3" />
                  <span>Flight Chronicle ({roleplay?.flightLogs.length ?? 0})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyPageSubTab("squadron", "initiatives");
                    setActiveView("squadron");
                  }}
                  className="text-accent-hi hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>All Initiatives</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {topInitiatives.map((item) => {
                const div = resolveDivisionSpec(item.division);
                const tier = computeInitiativeTier(item.totalProgress, item.targetAmount);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      applyPageSubTab("squadron", "initiatives");
                      setActiveView("squadron");
                    }}
                    className="text-left border border-hairline bg-surface-canvas hover:border-accent/60 p-2.5 space-y-1.5 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-micro">
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <span className={`px-1.5 py-0.2 border uppercase shrink-0 ${div.badgeClass}`}>
                          {div.shortLabel}
                        </span>
                        <span className="text-ink font-semibold truncate">
                          {item.title}
                        </span>
                      </span>
                      <span className="text-accent-hi shrink-0">{tier.tierLabel}</span>
                    </div>
                    <MagnitudeBarRow
                      pct={tier.pct}
                      tone={tier.complete ? "complete" : "accent"}
                      thresholdPct={75}
                      left={
                        <span className="text-micro text-ink-secondary">
                          {item.sponsorFaction}
                          {item.targetSystem ? ` · ${item.targetSystem}` : ""}
                        </span>
                      }
                      right={
                        <span className="text-caption font-semibold text-ink">
                          {item.totalProgress.toLocaleString()} /{" "}
                          {item.targetAmount.toLocaleString()} {item.unit} ({tier.pct.toFixed(0)}%)
                        </span>
                      }
                    />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Main 2-Column Operational Workspace */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left Column: Colony Logistics & Staged Carriers */}
          <div className="xl:col-span-7 space-y-4">
            <div className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.14em] text-ink inline-flex items-center gap-2">
                  <Activity className="w-3.5 h-3.5 text-accent-hi" />
                  <span>Top Construction Bottlenecks</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView("planning")}
                  className="text-caption uppercase text-accent-hi hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Open Planner</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {bottlenecks.length === 0 ? (
                <div className="p-3 bg-surface-canvas border border-hairline text-xs text-ink-secondary">
                  No active {activeSystemName} construction shortages right now. Open Planning to plan new orbital or surface builds.
                </div>
              ) : (() => {
                const topSix = bottlenecks.slice(0, 6);
                const maxDeficit = Math.max(1, topSix[0]?.netDeficit ?? 1);
                return (
                <div className="divide-y divide-hairline border border-hairline bg-surface-canvas">
                  {topSix.map((b) => {
                    const pct = Math.max(4, Math.round((b.netDeficit / maxDeficit) * 100));
                    return (
                      <MagnitudeBarRow
                        key={b.symbol}
                        pct={pct}
                        tone="active"
                        className="px-3.5"
                        left={<span className="text-ink truncate">{b.name}</span>}
                        right={
                          <span className="text-status-active shrink-0">
                            {b.netDeficit.toLocaleString()} t net ·{" "}
                            <span className="text-ink-secondary">
                              {Math.ceil(b.netDeficit / shipCap)} runs
                            </span>
                          </span>
                        }
                      />
                    );
                  })}
                </div>
                );
              })()}
            </div>

            <div className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.14em] text-ink inline-flex items-center gap-2">
                  <Ship className="w-3.5 h-3.5 text-accent-hi" />
                  <span>Fleet Carriers In {activeSystemName} ({hipCarriers.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView("carriers")}
                  className="text-caption uppercase text-accent-hi hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Carrier Staging</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {hipCarriers.length === 0 ? (
                <div className="p-3 bg-surface-canvas border border-hairline text-xs text-ink-secondary">
                  No Fleet Carriers currently recorded inside {activeSystemName}.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {hipCarriers.slice(0, 4).map((c) => {
                    const orbit =
                      c.parkedBodyId != null
                        ? (bodyById.get(c.parkedBodyId) ?? `Body #${c.parkedBodyId}`)
                        : `${activeSystemName} Orbit`;
                    return (
                      <div
                        key={c.marketId}
                        className="p-3 bg-surface-canvas border border-hairline space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-accent-hi font-semibold">
                            {c.callsign}
                          </span>
                          <span className="text-caption text-ink-muted truncate">
                            {orbit}
                          </span>
                        </div>
                        <div className="text-ink truncate">
                          {c.name || "Unnamed Fleet Carrier"}
                        </div>
                        <div className="text-caption text-ink-secondary">
                          {c.cargoUsed != null && c.totalCapacity != null
                            ? `${c.cargoUsed.toLocaleString()} / ${c.totalCapacity.toLocaleString()} t`
                            : "Manifest standby"}
                          {c.tritium != null ? ` · Tritium ${c.tritium} t` : ""}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            {/* Squadron Territory Pulse (387+ Systems) */}
            <div className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.14em] text-ink inline-flex items-center gap-2">
                  <Globe2 className="w-3.5 h-3.5 text-status-complete" />
                  <span>
                    Squadron Territory Pulse ({territoryPulse.controlled} Ctrl /{" "}
                    {territoryPulse.total} Total)
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView("territory")}
                  className="text-caption uppercase text-accent-hi hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Open Watchlist</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {territoryLoadErr && territoryPulse.total === 0 ? (
                <div className="p-3 bg-surface-canvas border border-status-warning/40 text-xs text-status-warning">
                  {territoryLoadErr}
                </div>
              ) : territoryPulse.total === 0 ? (
                <div className="p-3 bg-surface-canvas border border-hairline text-xs text-ink-secondary">
                  Open System &amp; BGS &gt; Territory and click Sync Territory to populate live squadron-wide BGS alerts.
                </div>
              ) : territoryPulse.alerts.length === 0 ? (
                <div className="p-3 bg-surface-canvas border border-hairline text-xs text-status-complete">
                  All {territoryPulse.total} YKE Technologies star systems nominal — zero active conflicts or low-influence alerts.
                </div>
              ) : (
                <div className="divide-y divide-hairline border border-hairline bg-surface-canvas">
                  {territoryPulse.alerts.slice(0, 5).map((s) => (
                    <div
                      key={s.systemAddress}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="text-ink truncate inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-3 h-3 text-status-warning shrink-0" />
                        <span>{s.name}</span>
                      </span>
                      <span className="text-status-warning shrink-0">
                        {(s.ytecInfluence * 100).toFixed(1)}% ·{" "}
                        {s.conflictState || "Low INF"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>

          {/* Right Column: Latest GalNet + Commander Career + Wishlist + Subsystem Links (Balanced Height) */}
          <div className="xl:col-span-5 space-y-4">
            <div className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.14em] text-ink inline-flex items-center gap-2">
                  <Newspaper className="w-3.5 h-3.5 text-status-active" />
                  <span>Latest GalNet Dispatches</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView("archive")}
                  className="text-caption uppercase text-accent-hi hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Lore Archive</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {galnetLoadErr && recentGalnet.length === 0 ? (
                <div className="p-3 bg-surface-canvas border border-status-warning/40 text-xs text-status-warning">
                  {galnetLoadErr}
                </div>
              ) : recentGalnet.length === 0 ? (
                <div className="p-3 bg-surface-canvas border border-hairline text-xs text-ink-secondary">
                  Open Lore Archive &gt; GalNet to sync dispatches.
                </div>
              ) : (
                <div className="space-y-2">
                  {recentGalnet.map((a) => (
                    <button
                      key={a.uid}
                      type="button"
                      onClick={() => setActiveView("archive")}
                      className="w-full text-left p-2.5 bg-surface-canvas border border-hairline hover:border-accent cursor-pointer"
                    >
                      <div className="text-caption text-accent-hi">
                        {a.galnetDate}
                      </div>
                      <div className="text-xs text-ink mt-0.5 line-clamp-1">
                        {a.title}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Plan 46: compact commander career summary */}
            <CareerDashboardPanel variant="compact" />

            {(profile?.pinnedCommodities?.length ?? 0) > 0 && (
              <div className="relic-panel relic-hud-frame p-4 space-y-2.5 font-mono-tabular">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs uppercase tracking-[0.14em] text-ink">
                    Pinned Commodity Wishlist ({profile!.pinnedCommodities.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveView("commodities")}
                    className="text-caption uppercase text-accent-hi hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Commodities</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {profile!.pinnedCommodities.map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setActiveView("commodities")}
                      className="px-2 py-1 text-caption border border-accent/40 bg-accent/10 text-accent-hi hover:border-accent cursor-pointer"
                    >
                      {formatCommodityDisplayName(sym)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="relic-panel relic-hud-frame p-4 space-y-2.5 font-mono-tabular">
              <div className="text-xs uppercase tracking-[0.14em] text-ink">
                Subsystems &amp; Squadron
              </div>
              <div className="grid grid-cols-2 gap-2 text-caption">
                <button
                  type="button"
                  onClick={() => setActiveView("orrery2d")}
                  className="p-2.5 bg-surface-canvas border border-hairline hover:border-accent text-left flex items-center gap-2 cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5 text-accent-hi shrink-0" />
                  <span className="truncate">2D Orrery</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView("roster")}
                  className="p-2.5 bg-surface-canvas border border-hairline hover:border-accent text-left flex items-center gap-2 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5 text-status-complete shrink-0" />
                  <span className="truncate">
                    Roster ({snapshot?.roster.length ?? 0})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView("economy")}
                  className="p-2.5 bg-surface-canvas border border-hairline hover:border-accent text-left flex items-center gap-2 cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5 text-status-active shrink-0" />
                  <span className="truncate">System Overview</span>
                </button>
                <AiGate>
                  <button
                    type="button"
                    onClick={() => setActiveView("relic")}
                    className="p-2.5 bg-surface-canvas border border-hairline hover:border-status-warning text-left flex items-center gap-2 cursor-pointer"
                  >
                    <Cpu className="w-3.5 h-3.5 text-status-warning shrink-0" />
                    <span className="truncate">
                      Nadir ({aiCoreStatus?.running ? "Online" : "Standby"})
                    </span>
                  </button>
                </AiGate>
              </div>
            </div>
          </div>
        </section>

        {/* Plan 79: Compact Live Galactic Position & Plotted Route Card */}
        <GalaxyMapCard
          title="Galactic Navigation & Live Route"
          subtitle="Top-down · Live ship position, plotted route & recent trail"
          preset={{
            lockTopDown: true,
            cameraPreset: "route",
            colorMode: "default",
            showRoute: true,
            showJumpTrail: true,
            initialTab: "route",
          }}
          height={240}
        />
      </div>
    </div>
  );
}
