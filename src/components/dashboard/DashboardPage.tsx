import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Compass,
  Cpu,
  Flag,
  Globe2,
  Hammer,
  Layers,
  LayoutDashboard,
  MessageSquareLock,
  Newspaper,
  Orbit,
  Pickaxe,
  Ship,
  Users,
} from "lucide-react";
import {
  listGalnetArticles,
  listYtecTerritory,
  type GalnetArticle,
} from "../../lib/ipc";
import { formatCommodityDisplayName } from "../../lib/commodities/catalog";
import { summarizeConstructionCounts } from "../../lib/construction/constructionSummary";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import { aggregateActiveDepots } from "../../lib/trailblazers/planner";
import type { YtecTerritorySystem } from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { AiGate } from "../ai/AiGate";
import { CareerDashboardPanel } from "../social/CareerDashboardPanel";

export function DashboardPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const aiCoreStatus = useAppStore((s) => s.aiCoreStatus);
  const journalStatus = useAppStore((s) => s.journalStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const [recentGalnet, setRecentGalnet] = useState<GalnetArticle[]>([]);
  const [territory, setTerritory] = useState<YtecTerritorySystem[]>([]);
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
  }, []);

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
      <div className="max-w-[1680px] mx-auto w-full space-y-5">
        {/* Command Overview Hero */}
        <section className="bg-surface-panel/95 border border-hairline p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-caption font-mono-tabular uppercase tracking-[0.16em] text-accent-hi">
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>YKE TECHNOLOGIES // {activeSystemName} COMMAND DASHBOARD</span>
            </div>
            <h1 className="text-xl font-display font-semibold text-ink tracking-wide">
              {profile?.cmdrName
                ? `Welcome back, CMDR ${profile.cmdrName}`
                : `${activeSystemName} Colony Operations`}
            </h1>
            <p className="text-xs font-mono-tabular text-ink-secondary">
              {pilot?.shipType ? `Active Vessel: ${pilot.shipType}` : "Telemetry Standby"}
              {pilot?.currentSystem ? ` · System: ${pilot.currentSystem}` : ""}
              {pilot ? ` · Hold: ${pilot.cargoCount} t` : ""}
              {journalStatus?.watching ? ` · Watcher Live (${journalStatus.filesTracked} journals)` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-caption">
            <button
              type="button"
              onClick={() => setActiveView("map3d")}
              className="px-3.5 py-2 border border-accent/65 bg-accent/18 text-ink hover:bg-accent/28 uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
            >
              <Orbit className="w-4 h-4 text-accent-hi" />
              <span>Launch 3D Map</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView("galaxy")}
              className="px-3 py-2 border border-hairline bg-surface-canvas text-ink hover:border-accent uppercase inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Globe2 className="w-3.5 h-3.5 text-accent-hi" />
              <span>Galactic Map</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView("construction")}
              className="px-3 py-2 border border-hairline bg-surface-canvas text-ink hover:border-accent uppercase inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Hammer className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Construction</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView("mining")}
              className="px-3 py-2 border border-hairline bg-surface-canvas text-ink hover:border-accent uppercase inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Pickaxe className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Mining</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView("comms")}
              className="px-3 py-2 border border-hairline bg-surface-canvas text-ink hover:border-status-complete uppercase inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquareLock className="w-3.5 h-3.5 text-status-complete" />
              <span>Comms</span>
            </button>
          </div>
        </section>

        {/* 4-Column Operational KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 font-mono-tabular">
          <button
            type="button"
            onClick={() => setActiveView("construction")}
            className="text-left relic-panel relic-hud-frame hover:border-accent/70 p-4 space-y-1 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-caption uppercase text-ink-secondary">
              <span>Active Construction</span>
              <Hammer className="w-3.5 h-3.5 text-accent-hi" />
            </div>
            <div className="text-2xl font-semibold text-ink">
              {constructionCounts.activeDepots} Active Depot
              {constructionCounts.activeDepots === 1 ? "" : "s"}
            </div>
            <div className="text-caption text-ink-secondary">
              {totalNetDeficit > 0
                ? `${totalNetDeficit.toLocaleString()} t net (${Math.ceil(totalNetDeficit / shipCap)} runs @ ${shipCap}t) · ${constructionCounts.plannedSlots} planned slot${constructionCounts.plannedSlots === 1 ? "" : "s"}`
                : constructionCounts.summaryLine}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveView("carriers")}
            className="text-left relic-panel relic-hud-frame hover:border-accent/70 p-4 space-y-1 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-caption uppercase text-ink-secondary">
              <span>Staged Fleet Carriers</span>
              <Ship className="w-3.5 h-3.5 text-accent-hi" />
            </div>
            <div className="text-2xl font-semibold text-accent-hi">
              {hipCarriers.length} In System
            </div>
            <div className="text-caption text-ink-secondary">
              {(snapshot?.carriers.length ?? 0)} tracked across squadron
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveView("factions")}
            className="text-left relic-panel relic-hud-frame hover:border-accent/70 p-4 space-y-1 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-caption uppercase text-ink-secondary">
              <span>{activeSystemName} Control</span>
              <Flag className="w-3.5 h-3.5 text-status-complete" />
            </div>
            <div className="text-2xl font-semibold text-status-complete">
              {ytecFaction
                ? `${(ytecFaction.influence * 100).toFixed(1)}%`
                : "Nominal"}
            </div>
            <div className="text-caption text-ink-secondary truncate">
              {ytecFaction
                ? `${ytecFaction.name}${ytecFaction.activeStates.length > 0 ? ` · ${ytecFaction.activeStates[0]}` : ""}`
                : `${snapshot?.physicalBodyCount ?? 38} surveyed bodies`}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveView("archive")}
            className="text-left relic-panel relic-hud-frame hover:border-accent/70 p-4 space-y-1 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-caption uppercase text-ink-secondary">
              <span>Galactic Lore Archive</span>
              <Layers className="w-3.5 h-3.5 text-status-active" />
            </div>
            <div className="text-2xl font-semibold text-ink">
              2026–3312
            </div>
            <div className="text-caption text-ink-secondary">
              Timeline · GalNet · Beacons · Codex
            </div>
          </button>
        </section>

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
                  onClick={() => setActiveView("construction")}
                  className="text-caption uppercase text-accent-hi hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Open Planner</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {bottlenecks.length === 0 ? (
                <div className="p-3 bg-surface-canvas border border-hairline text-xs text-ink-secondary">
                  No active {activeSystemName} construction shortages right now. Open Construction to plan new orbital or surface builds.
                </div>
              ) : (
                <div className="divide-y divide-hairline border border-hairline bg-surface-canvas">
                  {bottlenecks.slice(0, 6).map((b) => (
                    <div
                      key={b.symbol}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="text-ink truncate">{b.name}</span>
                      <span className="text-status-active shrink-0">
                        {b.netDeficit.toLocaleString()} t net ·{" "}
                        <span className="text-ink-secondary">
                          {Math.ceil(b.netDeficit / shipCap)} runs
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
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

            {/* Plan 46: compact commander career summary */}
            <CareerDashboardPanel variant="compact" />
          </div>

          {/* Right Column: Latest GalNet + Squadron & Subsystem Quick Links */}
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
      </div>
    </div>
  );
}
