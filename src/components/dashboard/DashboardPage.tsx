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
import { aggregateActiveDepots } from "../../lib/trailblazers/planner";
import type { YtecTerritorySystem } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

export function DashboardPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const aiCoreStatus = useAppStore((s) => s.aiCoreStatus);
  const journalStatus = useAppStore((s) => s.journalStatus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const [recentGalnet, setRecentGalnet] = useState<GalnetArticle[]>([]);
  const [territory, setTerritory] = useState<YtecTerritorySystem[]>([]);

  useEffect(() => {
    void listGalnetArticles(4)
      .then(setRecentGalnet)
      .catch(() => {});
    void listYtecTerritory()
      .then(setTerritory)
      .catch(() => {});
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

  const activeDepots = useMemo(
    () => (snapshot?.depots ?? []).filter((d) => !d.complete && !d.failed),
    [snapshot?.depots]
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

  const hipCarriers = useMemo(
    () =>
      (snapshot?.carriers ?? []).filter(
        (c) => c.currentSystem?.toUpperCase() === "HIP 88323"
      ),
    [snapshot?.carriers]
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
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#07080B] hud-grid-bg relic-page-pad">
      <div className="max-w-[1680px] mx-auto w-full space-y-5">
        {/* Command Overview Hero */}
        <section className="bg-[#101218]/95 border border-[#2B3345] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-[10px] font-mono-tabular uppercase tracking-[0.16em] text-[#6CC6FF]">
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>YKE TECHNOLOGIES // HIP 88323 COMMAND DASHBOARD</span>
            </div>
            <h1 className="text-xl font-display font-semibold text-[#EEF1F7] tracking-wide">
              {profile?.cmdrName
                ? `Welcome back, CMDR ${profile.cmdrName}`
                : "HIP 88323 Colony Operations"}
            </h1>
            <p className="text-xs font-mono-tabular text-[#8B93A7]">
              {pilot?.shipType ? `Active Vessel: ${pilot.shipType}` : "Telemetry Standby"}
              {pilot?.currentSystem ? ` · System: ${pilot.currentSystem}` : ""}
              {pilot ? ` · Hold: ${pilot.cargoCount} t` : ""}
              {journalStatus?.watching ? ` · Watcher Live (${journalStatus.filesTracked} journals)` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px]">
            <button
              type="button"
              onClick={() => setActiveView("map3d")}
              className="px-3.5 py-2 border border-[#3B9EFF]/65 bg-[#3B9EFF]/18 text-[#EDF2FA] hover:bg-[#3B9EFF]/28 uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer"
            >
              <Orbit className="w-4 h-4 text-[#6CC6FF]" />
              <span>Launch 3D System Map</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView("construction")}
              className="px-3 py-2 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF] uppercase inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Hammer className="w-3.5 h-3.5 text-[#8B93A7]" />
              <span>Construction</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView("mining")}
              className="px-3 py-2 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF] uppercase inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Pickaxe className="w-3.5 h-3.5 text-[#8B93A7]" />
              <span>Mining</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView("comms")}
              className="px-3 py-2 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#4FB39A] uppercase inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquareLock className="w-3.5 h-3.5 text-[#4FB39A]" />
              <span>Comms</span>
            </button>
          </div>
        </section>

        {/* 4-Column Operational KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 font-mono-tabular">
          <button
            type="button"
            onClick={() => setActiveView("construction")}
            className="text-left bg-[#101218]/92 border border-[#242936] hover:border-[#3B9EFF]/70 p-4 space-y-1 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-[10px] uppercase text-[#8B93A7]">
              <span>Active Construction</span>
              <Hammer className="w-3.5 h-3.5 text-[#6CC6FF]" />
            </div>
            <div className="text-2xl font-semibold text-[#EDF2FA]">
              {activeDepots.length} Depot{activeDepots.length === 1 ? "" : "s"}
            </div>
            <div className="text-[11px] text-[#8B93A7]">
              {totalNetDeficit > 0
                ? `${totalNetDeficit.toLocaleString()} t net (${Math.ceil(totalNetDeficit / shipCap)} runs @ ${shipCap}t)`
                : `${snapshot?.plans.length ?? 0} planned slot${(snapshot?.plans.length ?? 0) === 1 ? "" : "s"} queued`}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveView("carriers")}
            className="text-left bg-[#101218]/92 border border-[#242936] hover:border-[#3B9EFF]/70 p-4 space-y-1 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-[10px] uppercase text-[#8B93A7]">
              <span>Staged Fleet Carriers</span>
              <Ship className="w-3.5 h-3.5 text-[#6CC6FF]" />
            </div>
            <div className="text-2xl font-semibold text-[#6CC6FF]">
              {hipCarriers.length} In System
            </div>
            <div className="text-[11px] text-[#8B93A7]">
              {(snapshot?.carriers.length ?? 0)} tracked across squadron
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveView("factions")}
            className="text-left bg-[#101218]/92 border border-[#242936] hover:border-[#3B9EFF]/70 p-4 space-y-1 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-[10px] uppercase text-[#8B93A7]">
              <span>HIP 88323 Control</span>
              <Flag className="w-3.5 h-3.5 text-[#4FB39A]" />
            </div>
            <div className="text-2xl font-semibold text-[#4FB39A]">
              {ytecFaction
                ? `${(ytecFaction.influence * 100).toFixed(1)}%`
                : "Nominal"}
            </div>
            <div className="text-[11px] text-[#8B93A7] truncate">
              {ytecFaction
                ? `${ytecFaction.name}${ytecFaction.activeStates.length > 0 ? ` · ${ytecFaction.activeStates[0]}` : ""}`
                : `${snapshot?.physicalBodyCount ?? 38} surveyed bodies`}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveView("archive")}
            className="text-left bg-[#101218]/92 border border-[#242936] hover:border-[#3B9EFF]/70 p-4 space-y-1 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-[10px] uppercase text-[#8B93A7]">
              <span>Galactic Lore Archive</span>
              <Layers className="w-3.5 h-3.5 text-[#F0B44C]" />
            </div>
            <div className="text-2xl font-semibold text-[#EDF2FA]">
              2026–3312
            </div>
            <div className="text-[11px] text-[#8B93A7]">
              Timeline · GalNet · Beacons · Codex
            </div>
          </button>
        </section>

        {/* Main 2-Column Operational Workspace */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left Column: Colony Logistics & Staged Carriers */}
          <div className="xl:col-span-7 space-y-4">
            <div className="bg-[#101218]/92 border border-[#242936] p-4 space-y-3 font-mono-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA] inline-flex items-center gap-2">
                  <Activity className="w-3.5 h-3.5 text-[#6CC6FF]" />
                  <span>Top Construction Bottlenecks</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView("construction")}
                  className="text-[10px] uppercase text-[#6CC6FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Open Planner</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {bottlenecks.length === 0 ? (
                <div className="p-3 bg-[#090A0D] border border-[#242936] text-xs text-[#8B93A7]">
                  No active HIP 88323 construction shortages right now. Open Construction to plan new orbital or surface builds.
                </div>
              ) : (
                <div className="divide-y divide-[#1A202D] border border-[#242936] bg-[#090A0D]">
                  {bottlenecks.slice(0, 6).map((b) => (
                    <div
                      key={b.symbol}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="text-[#EDF2FA] truncate">{b.name}</span>
                      <span className="text-[#F0B44C] shrink-0">
                        {b.netDeficit.toLocaleString()} t net ·{" "}
                        <span className="text-[#8B93A7]">
                          {Math.ceil(b.netDeficit / shipCap)} runs
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#101218]/92 border border-[#242936] p-4 space-y-3 font-mono-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA] inline-flex items-center gap-2">
                  <Ship className="w-3.5 h-3.5 text-[#6CC6FF]" />
                  <span>Fleet Carriers In HIP 88323 ({hipCarriers.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView("carriers")}
                  className="text-[10px] uppercase text-[#6CC6FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Carrier Staging</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {hipCarriers.length === 0 ? (
                <div className="p-3 bg-[#090A0D] border border-[#242936] text-xs text-[#8B93A7]">
                  No Fleet Carriers currently recorded inside HIP 88323.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {hipCarriers.slice(0, 4).map((c) => {
                    const orbit =
                      c.parkedBodyId != null
                        ? (bodyById.get(c.parkedBodyId) ?? `Body #${c.parkedBodyId}`)
                        : "HIP 88323 Orbit";
                    return (
                      <div
                        key={c.marketId}
                        className="p-3 bg-[#090A0D] border border-[#242936] space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6CC6FF] font-semibold">
                            {c.callsign}
                          </span>
                          <span className="text-[10px] text-[#5A6275] truncate">
                            {orbit}
                          </span>
                        </div>
                        <div className="text-[#EDF2FA] truncate">
                          {c.name || "Unnamed Fleet Carrier"}
                        </div>
                        <div className="text-[10px] text-[#8B93A7]">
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
            <div className="bg-[#101218]/92 border border-[#242936] p-4 space-y-3 font-mono-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA] inline-flex items-center gap-2">
                  <Globe2 className="w-3.5 h-3.5 text-[#4FB39A]" />
                  <span>
                    Squadron Territory Pulse ({territoryPulse.controlled} Ctrl /{" "}
                    {territoryPulse.total} Total)
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView("factions")}
                  className="text-[10px] uppercase text-[#6CC6FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Open Watchlist</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {territoryPulse.total === 0 ? (
                <div className="p-3 bg-[#090A0D] border border-[#242936] text-xs text-[#8B93A7]">
                  Open System &gt; Factions &gt; YTEC Territory and click Sync Territory to populate live squadron-wide BGS alerts.
                </div>
              ) : territoryPulse.alerts.length === 0 ? (
                <div className="p-3 bg-[#090A0D] border border-[#242936] text-xs text-[#4FB39A]">
                  All {territoryPulse.total} YKE Technologies star systems nominal — zero active conflicts or low-influence alerts.
                </div>
              ) : (
                <div className="divide-y divide-[#1A202D] border border-[#242936] bg-[#090A0D]">
                  {territoryPulse.alerts.slice(0, 5).map((s) => (
                    <div
                      key={s.systemAddress}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="text-[#EDF2FA] truncate inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-3 h-3 text-[#F04E5E] shrink-0" />
                        <span>{s.name}</span>
                      </span>
                      <span className="text-[#F04E5E] shrink-0">
                        {(s.ytecInfluence * 100).toFixed(1)}% ·{" "}
                        {s.conflictState || "Low INF"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(profile?.pinnedCommodities?.length ?? 0) > 0 && (
              <div className="bg-[#101218]/92 border border-[#242936] p-4 space-y-2.5 font-mono-tabular">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
                    Pinned Commodity Wishlist ({profile!.pinnedCommodities.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveView("commodities")}
                    className="text-[10px] uppercase text-[#6CC6FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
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
                      className="px-2 py-1 text-[10px] border border-[#3B9EFF]/40 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:border-[#6CC6FF] cursor-pointer"
                    >
                      {formatCommodityDisplayName(sym)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Latest GalNet + Squadron & Subsystem Quick Links */}
          <div className="xl:col-span-5 space-y-4">
            <div className="bg-[#101218]/92 border border-[#242936] p-4 space-y-3 font-mono-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA] inline-flex items-center gap-2">
                  <Newspaper className="w-3.5 h-3.5 text-[#F0B44C]" />
                  <span>Latest GalNet Dispatches</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveView("archive")}
                  className="text-[10px] uppercase text-[#6CC6FF] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Lore Archive</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {recentGalnet.length === 0 ? (
                <div className="p-3 bg-[#090A0D] border border-[#242936] text-xs text-[#8B93A7]">
                  Open Lore Archive &gt; GalNet to sync dispatches.
                </div>
              ) : (
                <div className="space-y-2">
                  {recentGalnet.map((a) => (
                    <button
                      key={a.uid}
                      type="button"
                      onClick={() => setActiveView("archive")}
                      className="w-full text-left p-2.5 bg-[#090A0D] border border-[#242936] hover:border-[#3B9EFF] cursor-pointer"
                    >
                      <div className="text-[10px] text-[#6CC6FF]">
                        {a.galnetDate}
                      </div>
                      <div className="text-xs text-[#EDF2FA] mt-0.5 line-clamp-1">
                        {a.title}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#101218]/92 border border-[#242936] p-4 space-y-2.5 font-mono-tabular">
              <div className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
                Subsystems &amp; Squadron
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setActiveView("orrery2d")}
                  className="p-2.5 bg-[#090A0D] border border-[#242936] hover:border-[#3B9EFF] text-left flex items-center gap-2 cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5 text-[#6CC6FF] shrink-0" />
                  <span className="truncate">2D Orrery</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView("roster")}
                  className="p-2.5 bg-[#090A0D] border border-[#242936] hover:border-[#3B9EFF] text-left flex items-center gap-2 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5 text-[#4FB39A] shrink-0" />
                  <span className="truncate">
                    Roster ({snapshot?.roster.length ?? 0})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView("economy")}
                  className="p-2.5 bg-[#090A0D] border border-[#242936] hover:border-[#3B9EFF] text-left flex items-center gap-2 cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5 text-[#F0B44C] shrink-0" />
                  <span className="truncate">System Overview</span>
                </button>
                {aiCoreStatus?.enabled && (
                  <button
                    type="button"
                    onClick={() => setActiveView("relic")}
                    className="p-2.5 bg-[#090A0D] border border-[#242936] hover:border-[#F04E5E] text-left flex items-center gap-2 cursor-pointer"
                  >
                    <Cpu className="w-3.5 h-3.5 text-[#F04E5E] shrink-0" />
                    <span className="truncate">
                      Nadir ({aiCoreStatus.running ? "Online" : "Standby"})
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
