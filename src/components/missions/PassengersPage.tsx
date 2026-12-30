/**
 * Plan 81: Dedicated Passenger Lounge workspace (`passengers` view).
 *
 * Mirrors Elite Dangerous's Starport Services split between Mission Board and
 * Passenger Lounge: active passenger contracts sit immediately above the fold
 * with VIP / Bulk / Sightseeing / Evacuation badges, live expiry countdowns,
 * destination Galaxy Map handoff, embedded sightseeing route map, and closed
 * passenger history with local-only squadron visibility controls.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowUpRight,
  Briefcase,
  ClipboardList,
  Clock,
  Coins,
  Crosshair,
  Eye,
  EyeOff,
  Flag,
  RefreshCw,
} from "lucide-react";
import { applyPageSubTab } from "../../lib/bridge/controlBridge";
import {
  backfillBgsMissions,
  getMissionLedger,
  isTauriRuntime,
  setMissionSquadronVisibility,
} from "../../lib/ipc";
import {
  classifyMission,
  formatExpiryCountdown,
} from "../../lib/missions/missionClassifier";
import type {
  MissionLedger,
  MissionLedgerWindow,
  MissionRecord,
  MissionStatus,
} from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { GalaxyMapCard } from "../galaxy/GalaxyMapCard";

const WINDOWS: Array<{ id: MissionLedgerWindow; label: string }> = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "all", label: "All time" },
];

type HistoryStatusFilter = "all" | "complete" | "failed" | "abandoned";

function formatCredits(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "0 Cr";
  return `${Math.round(n).toLocaleString()} Cr`;
}

function shortDate(iso: string | null | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function urgencyClass(urgency: string): string {
  if (urgency === "urgent" || urgency === "expired") {
    return "border-status-critical/55 bg-status-critical/12 text-status-warning";
  }
  if (urgency === "soon") {
    return "border-status-active/55 bg-status-active/12 text-status-active";
  }
  return "border-hairline bg-surface-panel text-ink-secondary";
}

function statusTone(status: string): string {
  switch (status) {
    case "active":
      return "border-accent/55 bg-accent/15 text-accent-hi";
    case "complete":
      return "border-status-complete/55 bg-status-complete/15 text-status-complete";
    case "failed":
      return "border-status-critical/55 bg-status-critical/15 text-status-warning";
    case "abandoned":
      return "border-status-active/55 bg-status-active/15 text-status-active";
    default:
      return "border-hairline bg-surface-canvas text-ink-secondary";
  }
}

export function PassengersPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const openGalaxyWithPreset = useAppStore((s) => s.openGalaxyWithPreset);

  const [windowKey, setWindowKey] = useState<MissionLedgerWindow>("7d");
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>("all");
  const [ledger, setLedger] = useState<MissionLedger | null>(null);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const load = useCallback(async () => {
    try {
      const next = await getMissionLedger({
        window: windowKey,
        status: statusFilter === "all" ? null : (statusFilter as MissionStatus),
      });
      setLedger(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [windowKey, statusFilter]);

  useEffect(() => {
    void load();
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen("journal://updated", () => {
      void load();
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [load]);

  const activePassengers = useMemo(
    () =>
      (ledger?.activeMissions ?? [])
        .filter((m) => m.passengerMission === true)
        .sort((a, b) => {
          const ea = a.expiry ? Date.parse(a.expiry) : Number.MAX_SAFE_INTEGER;
          const eb = b.expiry ? Date.parse(b.expiry) : Number.MAX_SAFE_INTEGER;
          return ea - eb;
        }),
    [ledger?.activeMissions]
  );

  const historyPassengers = useMemo(
    () =>
      (ledger?.missions ?? []).filter(
        (m) => m.passengerMission === true && m.status !== "active"
      ),
    [ledger?.missions]
  );

  useEffect(() => {
    if (activePassengers.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [activePassengers.length]);

  const stats = useMemo(() => {
    let completed = 0;
    let failed = 0;
    let abandoned = 0;
    let totalCredits = 0;
    let activePotential = 0;
    for (const m of activePassengers) {
      activePotential += Math.max(0, m.reward ?? 0);
    }
    for (const m of historyPassengers) {
      if (m.status === "complete") {
        completed += 1;
        totalCredits += Math.max(0, m.reward ?? 0);
      } else if (m.status === "failed") {
        failed += 1;
      } else if (m.status === "abandoned") {
        abandoned += 1;
      }
    }
    return { completed, failed, abandoned, totalCredits, activePotential };
  }, [activePassengers, historyPassengers]);

  const masterVisible = ledger?.squadronVisibleMaster === true;
  const managedSystems = snapshot?.managedSystems ?? [];

  const handleOpenFaction = () => {
    applyPageSubTab("factions", "roster");
    setActiveView("factions");
  };

  const handleFocusSystem = (systemName: string | null | undefined) => {
    if (!systemName) return;
    const match = managedSystems.find(
      (s) => s.name.toLowerCase() === systemName.trim().toLowerCase()
    );
    if (match) {
      openGalaxyWithPreset({
        cameraPreset: { focusSystemAddress: match.systemAddress },
        showMissions: true,
        showRoute: true,
      });
    } else {
      openGalaxyWithPreset({
        cameraPreset: "route",
        showMissions: true,
        showRoute: true,
      });
    }
  };

  const handleToggleMission = async (missionId: string, nextVisible: boolean) => {
    try {
      await setMissionSquadronVisibility(missionId, nextVisible);
      setLedger((prev) => {
        if (!prev) return prev;
        const patch = (list: MissionRecord[]) =>
          list.map((m) =>
            m.missionId === missionId ? { ...m, squadronVisible: nextVisible } : m
          );
        return {
          ...prev,
          activeMissions: patch(prev.activeMissions),
          recentCompletions: patch(prev.recentCompletions),
          missions: patch(prev.missions),
        };
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleRebuild = async () => {
    setRebuilding(true);
    setError(null);
    try {
      await backfillBgsMissions();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRebuilding(false);
    }
  };

  const renderPassengerCard = (m: MissionRecord) => {
    const cls = classifyMission(m);
    const exp = formatExpiryCountdown(m.expiry, nowMs);
    const rowVisible = m.squadronVisible === true;
    const effectiveShared = masterVisible && rowVisible;

    return (
      <article
        key={m.missionId}
        className="bg-surface-canvas border border-hairline p-3 space-y-2 font-mono-tabular"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-ink">
                {m.localisedName || m.name || `Contract #${m.missionId}`}
              </span>
              {m.status !== "active" && (
                <span
                  className={`px-1.5 py-0.5 text-micro uppercase border ${statusTone(m.status)}`}
                >
                  {m.status}
                </span>
              )}
              <span className="px-1.5 py-0.5 text-micro uppercase border border-accent/45 bg-accent/12 text-accent-hi">
                {cls.shape}
              </span>
              {cls.bgsStateTag && (
                <span className="px-1.5 py-0.5 text-micro uppercase border border-line-strong bg-surface-elevated text-ink-secondary">
                  {cls.bgsStateTag}
                </span>
              )}
              {m.status === "active" && m.expiry && (
                <span
                  className={`px-1.5 py-0.5 text-micro uppercase border inline-flex items-center gap-1 ${urgencyClass(exp.urgency)}`}
                  title={`Expires ${shortDate(m.expiry)}`}
                >
                  <Clock className="w-3 h-3" />
                  <span>{exp.label}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-ink-secondary">
              {m.faction && (
                <span>
                  Issuer:{" "}
                  <button
                    type="button"
                    onClick={handleOpenFaction}
                    className="text-accent-hi hover:underline cursor-pointer"
                  >
                    {m.faction}
                  </button>
                </span>
              )}
              {(m.originSystem || m.destinationSystem || m.destinationStation) && (
                <span>
                  Route:{" "}
                  <strong className="text-ink">{m.originSystem ?? "--"}</strong>
                  {(m.destinationSystem || m.destinationStation) && (
                    <>
                      {" -> "}
                      <strong className="text-ink">
                        {m.destinationSystem ?? "--"}
                        {m.destinationStation ? ` (${m.destinationStation})` : ""}
                      </strong>
                    </>
                  )}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {m.destinationSystem && (
              <button
                type="button"
                onClick={() => handleFocusSystem(m.destinationSystem)}
                aria-label={`Focus ${m.destinationSystem} on Galactic Map`}
                title={`Focus ${m.destinationSystem} on Galactic Map`}
                className="p-1.5 border border-hairline bg-surface-panel text-ink-secondary hover:text-accent-hi hover:border-accent/55 cursor-pointer transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleToggleMission(m.missionId, !rowVisible)}
              aria-pressed={rowVisible}
              title={
                effectiveShared
                  ? "Visible to squadron (local preference)"
                  : "Hidden from squadron (local preference)"
              }
              className={`p-1.5 border cursor-pointer transition-colors ${
                effectiveShared
                  ? "border-status-complete/55 bg-status-complete/12 text-status-complete"
                  : rowVisible
                    ? "border-accent/50 bg-accent/10 text-accent-hi"
                    : "border-hairline bg-surface-panel text-ink-tertiary hover:text-ink"
              }`}
            >
              {rowVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-hairline/60 text-micro">
          {m.reward != null && m.reward > 0 && (
            <span className="px-2 py-0.5 border border-status-complete/45 bg-status-complete/10 text-status-complete inline-flex items-center gap-1">
              <Coins className="w-3 h-3" />
              <span>{formatCredits(m.reward)}</span>
            </span>
          )}
          {m.influence && (
            <span className="px-1.5 py-0.5 border border-hairline bg-surface-panel text-ink-secondary">
              INF <strong className="text-status-complete">{m.influence}</strong>
            </span>
          )}
          {m.reputation && (
            <span className="px-1.5 py-0.5 border border-hairline bg-surface-panel text-ink-secondary">
              REP <strong className="text-accent-hi">{m.reputation}</strong>
            </span>
          )}
          {m.status !== "active" && m.closedAt && (
            <span className="text-ink-tertiary ml-auto">Closed {shortDate(m.closedAt)}</span>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
      <div className="w-full space-y-4">
        {/* Header */}
        <div className="border-b border-hairline pb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Briefcase className="w-4 h-4 text-accent" />
              <span>Passenger Lounge</span>
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              VIP sightseeing, bulk transport, and evacuation contracts tracked from local journals.
            </p>
          </div>

          <div className="flex items-center gap-1.5 font-mono-tabular">
            <button
              type="button"
              onClick={() => setActiveView("missions")}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-caption uppercase tracking-wider bg-surface-panel border border-hairline text-ink-secondary hover:text-accent-hi hover:border-accent/55 whitespace-nowrap cursor-pointer"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>Mission Board</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => void handleRebuild()}
              disabled={rebuilding}
              aria-label="Rebuild passenger ledger from local journals"
              title="Rebuild passenger ledger from local journals"
              className="p-1.5 bg-surface-panel border border-hairline text-ink hover:border-accent hover:text-accent-hi disabled:opacity-50 cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rebuilding ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* 3-Card Compact Cabin Telemetry Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono-tabular">
          <div className="relic-kpi px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-micro uppercase tracking-wider text-ink-secondary">Active Contracts</div>
              <div className="text-base font-semibold text-ink">{activePassengers.length}</div>
            </div>
            <Briefcase className="w-4 h-4 text-accent shrink-0" />
          </div>
          <div className="relic-kpi px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-micro uppercase tracking-wider text-ink-secondary">Pending Fares</div>
              <div className="text-base font-semibold text-status-complete">{formatCredits(stats.activePotential)}</div>
            </div>
            <Coins className="w-4 h-4 text-status-complete shrink-0" />
          </div>
          <div className="relic-kpi px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-micro uppercase tracking-wider text-ink-secondary">Completed ({windowKey})</div>
              <div className="text-base font-semibold text-ink">
                {stats.completed}
                {stats.totalCredits > 0 ? (
                  <span className="text-micro text-ink-secondary ml-2 font-normal">
                    {formatCredits(stats.totalCredits)}
                  </span>
                ) : null}
              </div>
            </div>
            <Flag className="w-4 h-4 text-ink-secondary shrink-0" />
          </div>
        </section>

        {error && (
          <div className="bg-surface-panel border border-status-critical/50 p-3 text-xs font-mono-tabular text-status-warning">
            {error}
          </div>
        )}

        {/* Active Passenger Manifests (above the fold) */}
        <section className="bg-surface-panel border border-hairline p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2 font-mono-tabular">
            <h2 className="text-xs uppercase tracking-[0.16em] text-ink flex items-center gap-2">
              <Flag className="w-3.5 h-3.5 text-accent" />
              <span>Active Passenger Contracts ({activePassengers.length})</span>
            </h2>
            {stats.activePotential > 0 && (
              <span className="text-micro text-status-complete">
                Pending Fares: {formatCredits(stats.activePotential)}
              </span>
            )}
          </div>

          {loading ? (
            <div className="text-xs font-mono-tabular text-ink-secondary">
              Loading passenger lounge records...
            </div>
          ) : activePassengers.length === 0 ? (
            <div className="text-xs text-ink-secondary bg-surface-canvas border border-hairline p-3">
              No passenger missions recorded. Accept VIP, sightseeing, or bulk transport contracts in Starport Services to track cabins, expiry countdowns, and sightseeing routes here.
            </div>
          ) : (
            <div className="space-y-2.5">
              {activePassengers.map(renderPassengerCard)}
            </div>
          )}
        </section>

        {/* Embedded Route / Destination Map */}
        <GalaxyMapCard
          title="Passenger Destinations & Sightseeing Route"
          subtitle="Top-down · Active destinations and live plotted route"
          preset={{
            lockTopDown: true,
            cameraPreset: "route",
            colorMode: "default",
            showMissions: true,
            showRoute: true,
          }}
          height={220}
          defaultCollapsed={activePassengers.length === 0}
        />

        {/* Passenger History */}
        <section className="bg-surface-panel border border-hairline p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5 font-mono-tabular">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xs uppercase tracking-[0.16em] text-ink">
                Passenger History ({historyPassengers.length})
              </h2>
              <span className="text-micro text-ink-secondary">
                {stats.completed} completed · {stats.failed} failed · {stats.abandoned} abandoned
                {stats.totalCredits > 0 ? ` · ${formatCredits(stats.totalCredits)} earned` : ""}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-micro">
              <div className="inline-flex border border-hairline bg-surface-canvas">
                {WINDOWS.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setWindowKey(w.id)}
                    className={`px-2 py-1 uppercase cursor-pointer ${
                      windowKey === w.id
                        ? "bg-accent/15 text-accent-hi"
                        : "text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
              <select
                aria-label="Filter passenger history status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as HistoryStatusFilter)}
                className="bg-surface-canvas border border-hairline px-2 py-1 text-ink cursor-pointer"
              >
                <option value="all">All closed</option>
                <option value="complete">Completed</option>
                <option value="failed">Failed</option>
                <option value="abandoned">Abandoned</option>
              </select>
            </div>
          </div>

          {historyPassengers.length === 0 ? (
            <div className="text-xs text-ink-secondary bg-surface-canvas border border-hairline p-3">
              No closed passenger contracts in this window.
            </div>
          ) : (
            <div className="space-y-2.5">
              {historyPassengers.map(renderPassengerCard)}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
