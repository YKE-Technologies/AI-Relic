import { useMemo, useState } from "react";
import { ActiveEventBanner } from "../social/ActiveEventBanner";
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Compass,
  Flag,
  MessageSquareLock,
  RefreshCw,
  Shield,
  Swords,
  Users,
} from "lucide-react";
import { buildSquadronPresenceIndex } from "../../lib/social/presenceIndex";
import { CommanderChip } from "../social/CommanderChip";
import {
  analyzeFactions,
  BGS_STATE_CATALOG,
  classifyPopulationInertia,
  formatPopulation,
  summarizeSystemBgsStates,
} from "../../lib/status/factionsEconomy";
import { formatGalacticDayKey } from "../../lib/orbital/galacticTime";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import { ConflictZoneTrackerPanel } from "./ConflictZoneTrackerPanel";
import { MinorFactionsPanel } from "./MinorFactionsPanel";
import { GalaxyMapCard } from "../galaxy/GalaxyMapCard";

function buildBgsBuckets(systemName: string) {
  return [
    {
      name: "Trade Profit",
      effect: "INF + Economy (Boom / Investment)",
      note: "High-margin sells at YTEC-controlled markets; capped per tick per commander.",
    },
    {
      name: "Bounty Vouchers",
      effect: "INF + Security (Counters Lockdown)",
      note: `Critical while ${systemName} sits at Low Security; redeem at YTEC ports.`,
    },
    {
      name: "Missions (INF+++++)",
      effect: "Direct INF & State Steering",
      note: "Best surgical lever for widening lead or holding Expansion cleanly.",
    },
    {
      name: "Cartographics",
      effect: "INF (Independent Bucket)",
      note: "Sell exploration pages in small batches at YTEC-owned Universal Cartographics.",
    },
    {
      name: "Conflict / Elections",
      effect: "Asset Ownership (Best of 7 Days)",
      note: "Triggered when two factions equalize Influence; fight CZs or run non-combat missions.",
    },
  ];
}

type FactionsSubTab = "roster" | "conflicts" | "states";
const FACTIONS_TABS: readonly FactionsSubTab[] = [
  "roster",
  "conflicts",
  "states",
];

export function FactionsPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const triggerJournalRescan = useAppStore((s) => s.triggerJournalRescan);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);
  const sec = useCollapsibleSet("factions_page_sections", ["states_atlas"]);
  const [factionsTab, setFactionsTab] = usePersistedSubTab<FactionsSubTab>(
    "factions",
    "roster",
    FACTIONS_TABS
  );

  useBridgeSubTab("factions", FACTIONS_TABS, factionsTab, setFactionsTab);
  const [scanning, setScanning] = useState(false);

  const bgs = snapshot?.systemBgs ?? null;
  const history = snapshot?.bgsHistory ?? [];
  const inertia = bgs ? classifyPopulationInertia(bgs.population) : null;
  const bgsStateSummary = useMemo(() => summarizeSystemBgsStates(bgs), [bgs]);
  const activeStateKeySet = useMemo(
    () =>
      new Set(
        bgsStateSummary.activeStates.map((s) =>
          s.trim().toLowerCase().replace(/[\s_-]+/g, "")
        )
      ),
    [bgsStateSummary.activeStates]
  );
  const pendingStateKeySet = useMemo(
    () =>
      new Set(
        bgsStateSummary.pendingStates.map((s) =>
          s.trim().toLowerCase().replace(/[\s_-]+/g, "")
        )
      ),
    [bgsStateSummary.pendingStates]
  );
  const { factions } = useMemo(
    () => analyzeFactions(bgs, history),
    [bgs, history]
  );

  const leadInfo = useMemo(() => {
    if (factions.length === 0) return null;
    const top = factions[0];
    const runner = factions[1];
    const margin = runner
      ? Number((top.influencePct - runner.influencePct).toFixed(1))
      : top.influencePct;
    return {
      top,
      runner,
      margin,
      safe: margin > 6.0,
    };
  }, [factions]);

  const isLowSec =
    bgs?.security.toLowerCase().includes("low") ||
    bgs?.security.toLowerCase().includes("anarchy");
  const isHighSec = bgs?.security.toLowerCase().includes("high");

  const securityTone = bgs
    ? isHighSec
      ? "text-status-complete border-status-complete/45 bg-status-complete/12"
      : isLowSec
        ? "text-status-warning border-status-critical/45 bg-status-critical/12"
        : "text-status-active border-status-active/45 bg-status-active/12"
    : "text-ink-secondary border-hairline bg-surface-canvas";

  const conflictCount = bgs?.conflicts.length ?? 0;

  const handleRefresh = async () => {
    setScanning(true);
    try {
      await triggerJournalRescan();
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
      <div className="w-full space-y-4">
        <ActiveEventBanner domain="bgs_missions" />
        {/* Page Header + Focused Sub-Navigation */}
        <div className="border-b border-hairline space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
                <Flag className="w-4 h-4 text-accent" />
                <span>{snapshot?.systemName || "HIP 88323"} Focus Colony BGS</span>
              </h1>
              <p className="text-xs text-ink-secondary mt-0.5">
                Daily Background Simulation (BGS) political control, influence thresholds, active/pending states, and conflict tracking.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              {bgs && (
                <span className="text-micro font-mono-tabular text-ink-secondary px-2 py-1 bg-surface-panel border border-hairline">
                  TICK: {formatGalacticDayKey(bgs.dayKey)}
                </span>
              )}
              <button
                type="button"
                onClick={handleRefresh}
                disabled={scanning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-caption font-mono-tabular uppercase tracking-wider bg-surface-panel border border-hairline text-ink hover:border-accent hover:text-accent-hi disabled:opacity-50 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanning ? "animate-spin" : ""}`} />
                <span>{scanning ? "Scanning..." : "Scan Journals"}</span>
              </button>
            </div>
          </div>

          <nav className="flex items-center gap-1 font-mono-tabular text-caption overflow-x-auto">
            {(
              [
                { id: "roster", label: "Factions & Influence", count: factions.length },
                { id: "conflicts", label: "Conflicts & CZ Tracker", count: conflictCount },
                {
                  id: "states",
                  label: "BGS States & Buckets",
                  count: bgsStateSummary.activeStates.length,
                },
              ] as const
            ).map((t) => {
              const active = factionsTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFactionsTab(t.id)}
                  className={`px-3 py-1.5 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border-b-2 ${
                    active
                      ? "border-accent bg-accent/12 text-ink"
                      : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                  }`}
                >
                  <span>{t.label}</span>
                  {t.count !== null && (
                    <span className="px-1.5 py-0.25 text-micro border border-hairline bg-surface-canvas text-ink-secondary">
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* 4-Card Political Command Strip */}
        {bgs ? (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="relic-kpi border-t-2 border-t-accent px-4 py-3.5 space-y-1.5">
              <div className="text-caption font-display font-medium text-ink-secondary flex items-center justify-between">
                <span>Controlling Faction</span>
                {leadInfo && (
                  <span className="font-mono-tabular text-ink font-semibold">
                    {leadInfo.top.influencePct.toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="text-sm font-display font-semibold text-ink truncate">
                {bgs.controllingFaction ?? "Unassigned"}
              </div>
              {leadInfo && (
                <div className="text-micro flex items-center gap-1.5">
                  <span
                    className={
                      leadInfo.safe ? "text-status-complete" : "text-status-warning font-semibold"
                    }
                  >
                    +{leadInfo.margin.toFixed(1)}% lead
                  </span>
                  {leadInfo.runner && (
                    <span className="text-ink-tertiary truncate">
                      over {leadInfo.runner.name}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="relic-kpi border-t-2 border-t-line-strong px-4 py-3.5 space-y-1.5">
              <div className="text-caption font-display font-medium text-ink-secondary flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3 h-3 text-accent" />
                  <span>Population &amp; Inertia</span>
                </span>
                {inertia && (
                  <span className="px-1 py-0.2 text-micro font-mono-tabular border border-accent/40 bg-accent/10 text-accent-hi uppercase">
                    {inertia.inertia}
                  </span>
                )}
              </div>
              <div className="text-base font-mono-tabular font-semibold text-ink">
                {formatPopulation(bgs.population)}{" "}
                <span className="text-micro font-normal text-ink-tertiary">
                  ({bgs.population.toLocaleString()})
                </span>
              </div>
              <div className="text-caption text-ink-tertiary truncate">
                {inertia?.label ?? "No BGS bucket"}
              </div>
            </div>

            <div className="relic-kpi border-t-2 border-t-status-complete px-4 py-3.5 space-y-1.5">
              <div className="text-caption font-display font-medium text-ink-secondary flex items-center gap-1.5">
                <Shield className="w-3 h-3 text-ink-secondary" />
                <span>Security Posture</span>
              </div>
              <div className="pt-0.5">
                <span className={`inline-block px-2 py-0.5 text-caption font-mono-tabular font-semibold border ${securityTone}`}>
                  {bgs.security}
                </span>
              </div>
              <div className="text-caption text-ink-tertiary truncate">
                {isLowSec
                  ? "Thin Lockdown buffer · prioritize bounties"
                  : isHighSec
                    ? "Strong patrol buffer against Unrest"
                    : "Standard security response"}
              </div>
            </div>

            <div
              className={`relic-kpi border-t-2 px-4 py-3.5 space-y-1.5 ${
                conflictCount > 0 ? "border-t-status-critical" : "border-t-line-strong"
              }`}
            >
              <div className="text-caption font-display font-medium text-ink-secondary flex items-center justify-between">
                <span>Governance &amp; Conflicts</span>
                <Swords
                  className={`w-3 h-3 ${
                    conflictCount > 0 ? "text-status-warning" : "text-ink-tertiary"
                  }`}
                />
              </div>
              <div className="text-sm font-display font-semibold text-ink truncate">
                {bgs.government}{" "}
                <span className="text-caption font-normal text-ink-secondary">
                  · {bgs.allegiance}
                </span>
              </div>
              <div
                className={`text-caption font-mono-tabular ${
                  conflictCount > 0 ? "text-status-warning font-semibold" : "text-status-complete"
                }`}
              >
                {conflictCount > 0
                  ? `${conflictCount} Active / Pending Conflict${conflictCount > 1 ? "s" : ""}`
                  : "0 Active Conflicts · Stable"}
              </div>
            </div>
          </section>
        ) : (
          <div className="bg-surface-panel border border-hairline p-4 text-xs text-ink-secondary">
            No {snapshot?.systemName || "HIP 88323"} `Location` or `FSDJump` event has been ingested yet. Launch
            into {snapshot?.systemName || "HIP 88323"} (or click Scan Journals) to populate live minor faction
            influence and BGS states.
          </div>
        )}

        {/* Primary Faction Roster, Control Bar, Alerts, Conflicts & History Chart */}
        {factionsTab === "roster" && (
        <MinorFactionsPanel
          bgs={bgs}
          history={history}
          collapsed={sec.isCollapsed("factions")}
          onToggleCollapse={() => sec.toggle("factions")}
        />
        )}

        {/* Plan 79 + Plan 80: Live Squadron Presence Bar + Embedded top-down Faction Territory Map */}
        {factionsTab === "roster" && (() => {
          const sysAddr = snapshot?.systemAddress ?? 560182888811;
          const sysName = snapshot?.systemName ?? "HIP 88323";
          const presence = buildSquadronPresenceIndex({
            roster: snapshot?.roster,
            remoteAnchors: liveTelemetry?.remoteAnchors,
            selfAnchor: liveTelemetry?.selfAnchor,
            activeProfile: snapshot?.activeProfile,
            managedSystems: snapshot?.managedSystems,
            activeWing: liveTelemetry?.activeWing,
          });
          const pilotsHere = presence.pilotsInSystem(sysAddr);
          return (
            <div className="bg-surface-panel border border-hairline px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono-tabular">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-micro uppercase text-ink-secondary">
                  <Users className="w-3.5 h-3.5 text-status-complete" />
                  <span>
                    Squadron in {sysName} ({pilotsHere.length})
                  </span>
                </span>
                {pilotsHere.length > 0 ? (
                  pilotsHere.map((p) => (
                    <CommanderChip key={p.userId} pilot={p} compact />
                  ))
                ) : (
                  <span className="text-micro text-ink-tertiary">
                    No live squadron beacons in this system right now
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  openCommsDrawer({
                    roomId: "channel:colony-ops",
                    roomKind: "channel",
                    title: `#colony-ops · ${sysName}`,
                    subtitle: `Faction & operations coordination for ${sysName}`,
                  })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase cursor-pointer"
              >
                <MessageSquareLock className="w-3 h-3" />
                <span>Ops Comms</span>
              </button>
            </div>
          );
        })()}
        {factionsTab === "roster" && (
          <GalaxyMapCard
            title="Faction Territory Map"
            subtitle="Top-down · Colored by overseeing faction"
            preset={{
              lockTopDown: true,
              cameraPreset: "colony",
              colorMode: "factions",
              showRoute: true,
              showBridges: false,
            }}
            height={260}
          />
        )}

        {/* Plan 76 D8: Mission Influence Ledger moved to the dedicated Missions tab */}
        {factionsTab === "roster" && (
          <div className="bg-surface-panel border border-hairline px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-caption font-mono-tabular">
            <span className="text-ink-secondary">
              Mission contracts and the Mission Influence Ledger now live in the dedicated Missions tab.
            </span>
            <button
              type="button"
              onClick={() => setActiveView("missions")}
              className="px-2.5 py-1 border border-accent/55 bg-accent/12 text-accent-hi hover:bg-accent/20 inline-flex items-center gap-1 uppercase text-micro cursor-pointer"
            >
              <span>Open Missions</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Conflict Zone Victory Coordinator */}
        {factionsTab === "conflicts" && (
        <ConflictZoneTrackerPanel
          conflicts={bgs?.conflicts ?? []}
          cmdrName={
            snapshot?.activeProfile?.cmdrName ??
            snapshot?.pilot.cmdrName ??
            "YTEC Pilot"
          }
          dayKey={bgs ? formatGalacticDayKey(bgs.dayKey) : "--"}
        />
        )}

        {/* BGS States Reference & Daily Tick Buckets */}
        {factionsTab === "states" && (
        <>
        <section className="bg-surface-panel border border-hairline">
          <button
            type="button"
            onClick={() => sec.toggle("states_atlas")}
            className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-surface-elevated/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-caption font-mono-tabular uppercase tracking-[0.15em] text-ink">
              {sec.isCollapsed("states_atlas") ? (
                <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
              )}
              <Shield className="w-3.5 h-3.5 text-accent-hi" />
              <span>BGS States Reference &amp; System State Radar</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro">
              {bgsStateSummary.activeStates.length > 0 ? (
                bgsStateSummary.activeStates.slice(0, 4).map((st) => (
                  <span
                    key={st}
                    className="px-1.5 py-0.5 border border-status-complete/45 bg-status-complete/12 text-status-complete uppercase"
                  >
                    {st}
                  </span>
                ))
              ) : (
                <span className="text-ink-secondary">
                  {BGS_STATE_CATALOG.length} BGS states indexed
                </span>
              )}
            </div>
          </button>

          {!sec.isCollapsed("states_atlas") && (
            <div className="p-3.5 border-t border-hairline grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 font-mono-tabular">
              {BGS_STATE_CATALOG.map((st) => {
                const isActive = activeStateKeySet.has(st.key);
                const isPending = pendingStateKeySet.has(st.key);
                const toneBorder =
                  st.tone === "teal"
                    ? "border-l-status-complete"
                    : st.tone === "amber"
                      ? "border-l-status-active"
                      : st.tone === "crimson"
                        ? "border-l-status-critical"
                        : "border-l-accent";
                return (
                  <div
                    key={st.key}
                    className={`bg-surface-canvas border border-hairline border-l-2 ${toneBorder} p-2.5 space-y-1 ${
                      isActive ? "ring-1 ring-status-complete/40" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-caption font-semibold text-ink">
                        {st.label}
                      </span>
                      <div className="flex items-center gap-1">
                        {isActive && (
                          <span className="px-1 text-micro uppercase border border-status-complete/50 bg-status-complete/15 text-status-complete">
                            ACTIVE
                          </span>
                        )}
                        {isPending && (
                          <span className="px-1 text-micro uppercase border border-status-active/50 bg-status-active/15 text-status-active">
                            PENDING
                          </span>
                        )}
                        <span className="text-micro uppercase text-ink-secondary">
                          {st.category}
                        </span>
                      </div>
                    </div>
                    <div className="text-micro text-ink font-sans leading-snug">
                      {st.effect}
                    </div>
                    <div className="text-micro text-ink-secondary font-sans leading-snug">
                      <span className="text-accent-hi font-mono-tabular">YTEC:</span>{" "}
                      {st.action}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Collapsible Daily Tick Buckets Tactical Strip */}
        <section className="bg-surface-panel border border-hairline">
          <button
            type="button"
            onClick={() => sec.toggle("buckets")}
            className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-surface-elevated/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-caption font-mono-tabular uppercase tracking-[0.15em] text-ink">
              {sec.isCollapsed("buckets") ? (
                <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
              )}
              <Compass className="w-3.5 h-3.5 text-status-complete" />
              <span>Daily BGS Tick Buckets &amp; Inertia Guidance</span>
            </div>
            <span className="text-micro font-mono-tabular text-ink-secondary flex items-center gap-1.5">
              <Activity className="w-3 h-3 text-accent" />
              <span>Spread actions across buckets to bypass diminishing returns</span>
            </span>
          </button>

          {!sec.isCollapsed("buckets") && (
            <div className="p-3.5 border-t border-hairline space-y-2.5">
              {inertia && (
                <div className="bg-surface-canvas border border-hairline px-3 py-2 text-caption text-ink-secondary">
                  <span className="text-accent-hi font-mono-tabular uppercase mr-1.5">
                    [{inertia.label}]
                  </span>
                  {inertia.summary}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-2 font-mono-tabular">
                {buildBgsBuckets(snapshot?.systemName || "HIP 88323").map((b) => (
                  <div
                    key={b.name}
                    className="bg-surface-canvas border border-hairline p-2.5 space-y-1"
                  >
                    <div className="text-caption font-semibold text-ink">
                      {b.name}
                    </div>
                    <div className="text-micro text-accent-hi uppercase">
                      {b.effect}
                    </div>
                    <div className="text-micro text-ink-secondary leading-snug font-sans">
                      {b.note}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
        </>
        )}

      </div>
    </div>
  );
}
