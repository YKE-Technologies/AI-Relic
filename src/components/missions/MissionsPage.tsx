/**
 * Plan 76 + Plan 80 + Plan 81: Dedicated Mission Board Cockpit (`missions` view).
 *
 * Plan 81 overhaul:
 * - Active contracts sit immediately above the fold (no 6-card history strip or
 *   expanded map pushing live contracts down).
 * - 3 focused sub-tabs: Active | History | BGS Ledger (Passengers promoted to
 *   its own top-level `passengers` lounge mirroring Starport Services).
 * - Frontier journal Name classification (category, shape, BGS state suffix),
 *   live expiry countdowns, N/20 slot gauge, 10-min UTC board-flip indicator,
 *   cleaned commodity labels, ship-hold + trips-left math on CargoDepot runs,
 *   WMM Share Readiness + Pirate Massacre parallel-stack analyzer, Galaxy Map
 *   focus handoff, and 1-click Wing Haul Help via <CommsDrawer />.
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
  Gift,
  History,
  MessageSquareLock,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Swords,
  Users,
  X,
} from "lucide-react";
import { applyPageSubTab } from "../../lib/bridge/controlBridge";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import {
  backfillBgsMissions,
  getMissionLedger,
  isTauriRuntime,
  setMissionsMasterVisibility,
  setMissionSquadronVisibility,
} from "../../lib/ipc";
import {
  buildActiveMissionSourcingBasket,
  classifyMission,
  computeMissionCargoProgress,
  evaluateMassacreStacks,
  formatExpiryCountdown,
  formatNextBoardFlipUtc,
  MISSION_SLOT_CAP,
  type MissionBoardCategory,
} from "../../lib/missions/missionClassifier";
import {
  evaluateWmmReadiness,
  formatCreditsCompact,
  formatWmmShareCardText,
} from "../../lib/missions/wmmReadiness";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import type {
  MissionLedger,
  MissionLedgerWindow,
  MissionRecord,
  MissionStatus,
} from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { GalaxyMapCard } from "../galaxy/GalaxyMapCard";
import { MissionInfluencePanel } from "../bgs/MissionInfluencePanel";
import { FactionDonationsPanel } from "./FactionDonationsPanel";
import { ActiveEventBanner } from "../social/ActiveEventBanner";

export type MissionsSubTab = "active" | "history" | "bgs";
const MISSIONS_TABS: readonly MissionsSubTab[] = ["active", "history", "bgs"];
const DISMISSED_MISSIONS_KEY = "airelic.missions.dismissed.v1";

function loadDismissedMissionIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(DISMISSED_MISSIONS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === "string"));
    }
  } catch {
    // ignore malformed storage
  }
  return new Set();
}

function saveDismissedMissionIds(ids: ReadonlySet<string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      DISMISSED_MISSIONS_KEY,
      JSON.stringify(Array.from(ids))
    );
  } catch {
    // ignore quota errors
  }
}

type ActiveSortKey = "expiry" | "reward" | "destination";
type ActiveGroupMode = "flat" | "system" | "category";
type HistoryStatusFilter = "all" | "complete" | "failed" | "abandoned";

const WINDOWS: Array<{ id: MissionLedgerWindow; label: string }> = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "all", label: "All time" },
];

/** Pure helper kept for backwards-compatibility with Plan 76/81 unit tests. */
export function splitMissionsForTab(
  missions: MissionRecord[],
  tab: "missions" | "passengers" | MissionsSubTab
): MissionRecord[] {
  if (tab === "passengers") {
    return missions.filter((m) => m.passengerMission === true);
  }
  return missions.filter((m) => m.passengerMission !== true);
}

/** Pure helper: a mission is only considered shared when BOTH master AND per-mission flags are true. */
export function isMissionSharedWithSquadron(
  masterVisible: boolean,
  missionVisible: boolean | null | undefined
): boolean {
  return Boolean(masterVisible && missionVisible);
}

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

function urgencyClass(urgency: string): string {
  if (urgency === "urgent" || urgency === "expired") {
    return "border-status-critical/55 bg-status-critical/12 text-status-warning";
  }
  if (urgency === "soon") {
    return "border-status-active/55 bg-status-active/12 text-status-active";
  }
  return "border-hairline bg-surface-panel text-ink-secondary";
}

function formatStepTone(step: string | null | undefined, trend: string | null | undefined): string {
  if (!step) return "text-ink-secondary";
  if (step.startsWith("-") || trend === "DownGood" || trend === "DownBad") {
    return "text-status-warning";
  }
  return "text-status-complete";
}

function MissionCard({
  mission,
  masterVisible,
  nowMs,
  shipCargoMap,
  shipCargoCapacity,
  onToggleMissionVisible,
  onOpenFaction,
  onFocusSystem,
  onRequestWingHelp,
  onSourceCommodity,
  onDismissMission,
}: {
  mission: MissionRecord;
  masterVisible: boolean;
  nowMs: number;
  shipCargoMap: ReadonlyMap<string, number>;
  shipCargoCapacity: number;
  onToggleMissionVisible: (missionId: string, nextVisible: boolean) => void;
  onOpenFaction: (faction: string) => void;
  onFocusSystem: (systemName: string) => void;
  onRequestWingHelp: (mission: MissionRecord, remainingTons: number) => void;
  onSourceCommodity: (
    name: string,
    tons: number,
    mission: MissionRecord
  ) => void;
  onDismissMission?: (missionId: string) => void;
}) {
  const cls = classifyMission(mission);
  const exp = formatExpiryCountdown(mission.expiry, nowMs);
  const cargo = computeMissionCargoProgress(mission, shipCargoMap, shipCargoCapacity);

  const rowVisible = mission.squadronVisible === true;
  const effectiveShared = isMissionSharedWithSquadron(masterVisible, rowVisible);
  const hasRewardCredits = mission.reward != null && mission.reward > 0;
  const donatedNum =
    mission.donated != null && mission.donated > 0
      ? mission.donated
      : mission.donation
        ? Number(mission.donation.replace(/[^0-9.-]/g, "")) || null
        : null;
  const matRewards = mission.materialsReward ?? [];
  const comRewards = mission.commodityReward ?? [];
  const canRequestWingHelp =
    mission.status === "active" &&
    mission.wing &&
    cargo != null &&
    cargo.remainingTons > 0;

  const isFullyDelivered =
    mission.status === "active" && cargo != null && cargo.remainingTons === 0;

  return (
    <article
      className={`group bg-surface-canvas border p-3 flex flex-col justify-between gap-2 font-mono-tabular transition-colors ${
        isFullyDelivered
          ? "border-status-complete/45 border-l-2 border-l-status-complete"
          : mission.status === "active"
            ? "border-accent/40 border-l-2 border-l-accent"
            : "border-hairline opacity-90 hover:opacity-100"
      }`}
    >
      {/* Top row: 3-tier hierarchy (Title + single status badge on left, quiet hover actions on right) */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-ink">
              {mission.localisedName || mission.name || `Mission #${mission.missionId}`}
            </span>
            {mission.status !== "active" && (
              <span
                className={`px-1.5 py-0.5 text-micro uppercase border ${statusTone(mission.status)}`}
              >
                {mission.status}
              </span>
            )}
            {isFullyDelivered && (
              <span className="px-1.5 py-0.5 text-micro uppercase border border-status-complete/55 bg-status-complete/15 text-status-complete">
                Ready to Turn In
              </span>
            )}
            {mission.status === "active" && mission.expiry && (
              <span
                className={`px-1.5 py-0.5 text-micro uppercase border inline-flex items-center gap-1 ${urgencyClass(exp.urgency)}`}
                title={`Expires ${shortDate(mission.expiry)}`}
              >
                <Clock className="w-3 h-3" />
                <span>{exp.label}</span>
              </span>
            )}
            <span className="text-micro uppercase text-ink-tertiary">
              {[
                cls.shape !== "Contract" ? cls.shape : cls.category,
                cls.bgsStateTag,
                mission.wing ? "Wing" : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>

          {/* Faction Ties + Route */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-ink-secondary">
            {mission.faction && (
              <span className="inline-flex items-center gap-1">
                <span className="text-ink-tertiary uppercase">Issuer:</span>
                <button
                  type="button"
                  onClick={() => onOpenFaction(mission.faction!)}
                  className="text-accent-hi hover:underline cursor-pointer"
                >
                  {mission.faction}
                </button>
              </span>
            )}
            {mission.targetFaction && (
              <span className="inline-flex items-center gap-1">
                <span className="text-ink-tertiary uppercase">Target:</span>
                <button
                  type="button"
                  onClick={() => onOpenFaction(mission.targetFaction!)}
                  className="text-accent-hi hover:underline cursor-pointer"
                >
                  {mission.targetFaction}
                </button>
              </span>
            )}
            {(mission.originSystem || mission.destinationSystem || mission.destinationStation) && (
              <span>
                Route:{" "}
                <strong className="text-ink">{mission.originSystem ?? "--"}</strong>
                {(mission.destinationSystem || mission.destinationStation) && (
                  <>
                    {" -> "}
                    <strong className="text-ink">
                      {mission.destinationSystem ?? "--"}
                      {mission.destinationStation
                        ? ` (${mission.destinationStation})`
                        : ""}
                    </strong>
                  </>
                )}
              </span>
            )}
          </div>
        </div>

        {/* Icon-First Action Rail (never wraps below title/route) */}
        <div className="flex items-center gap-1 shrink-0">
          {mission.status === "active" &&
            !isFullyDelivered &&
            cls.cleanCommodity &&
            cls.shape !== "Delivery" && (() => {
              const netNeeded = cargo
                ? Math.max(0, cargo.remainingTons - cargo.inHoldTons)
                : Math.max(100, mission.commodityCount ?? 200);
              if (cargo && cargo.remainingTons > 0 && netNeeded === 0) {
                return (
                  <span
                    title="Your ship hold already covers the remaining tonnage for this contract"
                    className="px-2 py-1 text-micro uppercase border border-status-complete/55 bg-status-complete/15 text-status-complete whitespace-nowrap"
                  >
                    In Hold
                  </span>
                );
              }
              return (
                <button
                  type="button"
                  onClick={() =>
                    onSourceCommodity(cls.cleanCommodity!, netNeeded, mission)
                  }
                  title={`Source ${netNeeded.toLocaleString()}t ${cls.cleanCommodity} near ${mission.destinationSystem || mission.originSystem || "active system"}`}
                  className="px-2 py-1 text-micro uppercase border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Search className="w-3 h-3" />
                  <span>Source</span>
                </button>
              );
            })()}
          {mission.destinationSystem && (
            <button
              type="button"
              onClick={() => onFocusSystem(mission.destinationSystem!)}
              aria-label={`Focus ${mission.destinationSystem} on Galactic Map`}
              title={`Focus ${mission.destinationSystem} on Galactic Map`}
              className="p-1.5 border border-hairline bg-surface-panel text-ink-secondary hover:text-accent-hi hover:border-accent/55 cursor-pointer transition-colors"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          )}
          {canRequestWingHelp && (
            <button
              type="button"
              onClick={() => onRequestWingHelp(mission, cargo.remainingTons)}
              aria-label="Request wing hauling help in #hauling-dispatch"
              title="Draft a wing hauling help call in #hauling-dispatch"
              className="p-1.5 border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 cursor-pointer transition-colors"
            >
              <MessageSquareLock className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleMissionVisible(mission.missionId, !rowVisible)}
            aria-pressed={rowVisible}
            aria-label={effectiveShared ? "Squadron visible" : "Squadron hidden"}
            title={
              effectiveShared
                ? "Squadron: Shown (local preference)"
                : rowVisible && !masterVisible
                  ? "Marked visible, but master squadron sharing is off"
                  : "Squadron: Hidden (click to opt this contract in)"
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
          {mission.status !== "active" && onDismissMission && (
            <button
              type="button"
              onClick={() => onDismissMission(mission.missionId)}
              aria-label="Dismiss mission from board"
              title="Dismiss closed contract from Mission Board (keeps BGS ledger intact)"
              className="p-1.5 border border-hairline bg-surface-panel text-ink-tertiary hover:text-status-warning hover:border-status-critical/50 cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Cargo & Multi-Trip Progress */}
      {cargo && (
        <div className="space-y-1 bg-surface-panel/70 border border-hairline/70 px-2.5 py-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-ink-secondary">
            <span className="inline-flex items-center gap-1.5">
              <Package className="w-3 h-3 text-accent-hi shrink-0" />
              <strong className="text-ink">
                {cls.cleanCommodity || "Cargo"}
              </strong>
              <span>
                {mission.status === "active"
                  ? `· ${cargo.deliveredTons.toLocaleString()} / ${cargo.totalTons.toLocaleString()} t delivered`
                  : `· Delivered by you: ${cargo.deliveredTons.toLocaleString()} / ${cargo.totalTons.toLocaleString()} t`}
                {mission.status === "active" &&
                cargo.collectedTons > 0 &&
                cargo.collectedTons !== cargo.deliveredTons
                  ? ` (${cargo.collectedTons.toLocaleString()} t collected)`
                  : ""}
              </span>
            </span>
            <span className="flex items-center gap-2">
              {mission.status === "active" ? (
                <>
                  {cargo.inHoldTons > 0 && (
                    <span className="px-1.5 py-0.5 border border-status-complete/50 bg-status-complete/15 text-status-complete">
                      Hold: {cargo.inHoldTons.toLocaleString()} t
                    </span>
                  )}
                  {cargo.tripsRemaining != null && cargo.remainingTons > 0 && (
                    <span className="text-accent-hi">
                      {cargo.remainingTons.toLocaleString()} t left (~{cargo.tripsRemaining} trip
                      {cargo.tripsRemaining === 1 ? "" : "s"})
                    </span>
                  )}
                  <span>{cargo.pctComplete}%</span>
                </>
              ) : (
                <span
                  className={
                    mission.status === "complete"
                      ? "text-status-complete"
                      : "text-ink-tertiary uppercase"
                  }
                >
                  {mission.status === "complete"
                    ? mission.wing && cargo.deliveredTons < cargo.totalTons
                      ? `Wing complete (${cargo.pctComplete}% your share)`
                      : "Contract complete"
                    : mission.status}
                </span>
              )}
            </span>
          </div>
          <div className="h-1 bg-surface-canvas border border-hairline">
            <div
              className={`h-full ${
                mission.status === "complete" || isFullyDelivered
                  ? "bg-status-complete"
                  : "bg-accent"
              }`}
              style={{
                width: `${mission.status === "complete" || isFullyDelivered ? 100 : cargo.pctComplete}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Rewards, Donations & Raw Steps */}
      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-hairline/60 text-micro">
        {hasRewardCredits && (
          <span className="px-2 py-0.5 border border-status-complete/45 bg-status-complete/10 text-status-complete inline-flex items-center gap-1">
            <Coins className="w-3 h-3" />
            <span>{formatCredits(mission.reward!)}</span>
          </span>
        )}
        {donatedNum != null && donatedNum > 0 && (
          <span className="px-2 py-0.5 border border-status-active/45 bg-status-active/10 text-status-active inline-flex items-center gap-1">
            <Coins className="w-3 h-3" />
            <span>Donated: {formatCredits(donatedNum)}</span>
          </span>
        )}
        {!donatedNum && mission.donation && (
          <span className="px-2 py-0.5 border border-status-active/45 bg-status-active/10 text-status-active">
            Donated: {mission.donation}
          </span>
        )}
        {mission.influence && (
          <span className="px-1.5 py-0.5 border border-hairline bg-surface-panel text-ink-secondary">
            INF <strong className="text-status-complete">{mission.influence}</strong>
          </span>
        )}
        {mission.reputation && (
          <span className="px-1.5 py-0.5 border border-hairline bg-surface-panel text-ink-secondary">
            REP <strong className="text-accent-hi">{mission.reputation}</strong>
          </span>
        )}
        {matRewards.map((mat, idx) => (
          <span
            key={`${mat.name}-${idx}`}
            className="px-2 py-0.5 border border-accent/45 bg-accent/10 text-accent-hi inline-flex items-center gap-1"
          >
            <Gift className="w-3 h-3" />
            <span>
              {mat.localisedName || mat.name} ×{mat.count}
            </span>
          </span>
        ))}
        {comRewards.map((com, idx) => (
          <span
            key={`${com.name}-${idx}`}
            className="px-2 py-0.5 border border-line-strong bg-surface-elevated text-ink inline-flex items-center gap-1"
          >
            <Package className="w-3 h-3" />
            <span>
              {com.localisedName || com.name} ×{com.count}
            </span>
          </span>
        ))}
        {mission.status !== "active" && mission.closedAt && (
          <span className="text-ink-tertiary ml-auto">
            Closed {shortDate(mission.closedAt)}
          </span>
        )}
      </div>

      {/* Completed Faction Effects (de-boxed inline rows) */}
      {mission.effects.length > 0 && (
        <div className="pt-1.5 border-t border-hairline/50 flex flex-wrap gap-x-4 gap-y-1 text-micro">
          {mission.effects.map((ef, idx) => (
            <div
              key={`${ef.faction}-${ef.systemAddress ?? 0}-${idx}`}
              className="inline-flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                onClick={() => onOpenFaction(ef.faction)}
                className="text-accent-hi hover:underline cursor-pointer"
              >
                {ef.faction}
              </button>
              {(ef.systemName || ef.systemAddress) && (
                <span className="text-ink-tertiary">
                  · {ef.systemName || `System ${ef.systemAddress}`}
                </span>
              )}
              {ef.influence && (
                <span className={formatStepTone(ef.influence, ef.influenceTrend)}>
                  INF {ef.influence}
                </span>
              )}
              {ef.reputation && (
                <span className={formatStepTone(ef.reputation, ef.reputationTrend)}>
                  REP {ef.reputation}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export function MissionsPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);
  const openGalaxyWithPreset = useAppStore((s) => s.openGalaxyWithPreset);
  const openSourcingDrawer = useAppStore((s) => s.openSourcingDrawer);

  const [subTab, setSubTab] = usePersistedSubTab<MissionsSubTab>(
    "missions",
    "active",
    MISSIONS_TABS
  );
  useBridgeSubTab("missions", MISSIONS_TABS, subTab, setSubTab);

  // Plan 76 D14: History defaults to 7 days with 24h / 7d / 30d / all time available.
  const [windowKey, setWindowKey] = useState<MissionLedgerWindow>("7d");
  const [statusFilter, setStatusFilter] = useState<HistoryStatusFilter>("all");
  const [factionFilter, setFactionFilter] = useState<string>("");
  const [systemFilter, setSystemFilter] = useState<string>("");
  const [historyQuery, setHistoryQuery] = useState<string>("");
  const [historyViewMode, setHistoryViewMode] = useState<"ledger" | "cards">("ledger");
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [activeSort, setActiveSort] = useState<ActiveSortKey>("expiry");
  const [activeGroup, setActiveGroup] = useState<ActiveGroupMode>("flat");
  const [wingOnly, setWingOnly] = useState<boolean>(false);
  const [categoryFilter, setCategoryFilter] = useState<MissionBoardCategory | "All">("All");
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    loadDismissedMissionIds()
  );

  const dismissMissionIds = useCallback((idsToHide: string[]) => {
    if (idsToHide.length === 0) return;
    setDismissedIds((prev) => {
      const next = new Set(prev);
      for (const id of idsToHide) next.add(id);
      saveDismissedMissionIds(next);
      return next;
    });
  }, []);

  const restoreDismissedMissions = useCallback(() => {
    setDismissedIds(() => {
      const next = new Set<string>();
      saveDismissedMissionIds(next);
      return next;
    });
  }, []);

  const [ledger, setLedger] = useState<MissionLedger | null>(null);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const load = useCallback(async () => {
    try {
      const next = await getMissionLedger({
        window: windowKey,
        faction: factionFilter || null,
        system: systemFilter || null,
        status: statusFilter === "all" ? null : (statusFilter as MissionStatus),
      });
      setLedger(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [windowKey, factionFilter, systemFilter, statusFilter]);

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

  // Lightweight live clock for board-flip pill and expiry countdowns.
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const allActiveNonPassenger = useMemo(
    () => splitMissionsForTab(ledger?.activeMissions ?? [], "active"),
    [ledger?.activeMissions]
  );

  const activePassengerCount = useMemo(
    () => (ledger?.activeMissions ?? []).filter((m) => m.passengerMission === true).length,
    [ledger?.activeMissions]
  );

  const totalActiveSlots = (ledger?.activeMissions ?? []).length;

  const wmmReadiness = useMemo(
    () => evaluateWmmReadiness(allActiveNonPassenger),
    [allActiveNonPassenger]
  );

  const massacreStacks = useMemo(
    () => evaluateMassacreStacks(allActiveNonPassenger),
    [allActiveNonPassenger]
  );

  const availableCategories = useMemo(() => {
    const set = new Set<MissionBoardCategory>();
    for (const m of allActiveNonPassenger) {
      set.add(classifyMission(m).category);
    }
    return Array.from(set).sort();
  }, [allActiveNonPassenger]);

  const filteredActive = useMemo(() => {
    let list = allActiveNonPassenger.filter((m) => {
      if (wingOnly && !m.wing) return false;
      if (categoryFilter !== "All" && classifyMission(m).category !== categoryFilter) {
        return false;
      }
      return true;
    });
    list = [...list].sort((a, b) => {
      if (activeSort === "reward") {
        return (b.reward ?? 0) - (a.reward ?? 0);
      }
      if (activeSort === "destination") {
        return (a.destinationSystem ?? "zzz").localeCompare(b.destinationSystem ?? "zzz");
      }
      const ea = a.expiry ? Date.parse(a.expiry) : Number.MAX_SAFE_INTEGER;
      const eb = b.expiry ? Date.parse(b.expiry) : Number.MAX_SAFE_INTEGER;
      return ea - eb;
    });
    return list;
  }, [allActiveNonPassenger, wingOnly, categoryFilter, activeSort]);

  const groupedActive = useMemo(() => {
    if (activeGroup === "flat") {
      return [{ label: null as string | null, items: filteredActive }];
    }
    const map = new Map<string, MissionRecord[]>();
    for (const m of filteredActive) {
      const key =
        activeGroup === "system"
          ? m.destinationSystem || m.originSystem || "Unspecified System"
          : classifyMission(m).category;
      const list = map.get(key) ?? [];
      list.push(m);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([label, items]) => ({ label, items }));
  }, [filteredActive, activeGroup]);

  const allHistoryNonPassenger = useMemo(() => {
    const closed = (ledger?.missions ?? []).filter((m) => m.status !== "active");
    const nonPass = splitMissionsForTab(closed, "active");
    const q = historyQuery.trim().toLowerCase();
    if (!q) return nonPass;
    return nonPass.filter((m) =>
      `${m.localisedName ?? ""} ${m.name ?? ""} ${m.faction ?? ""} ${m.targetFaction ?? ""} ${m.destinationSystem ?? ""} ${m.commodity ?? ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [ledger?.missions, historyQuery]);

  const hiddenHistoryCount = useMemo(
    () => allHistoryNonPassenger.filter((m) => dismissedIds.has(m.missionId)).length,
    [allHistoryNonPassenger, dismissedIds]
  );

  const historyMissions = useMemo(
    () => allHistoryNonPassenger.filter((m) => !dismissedIds.has(m.missionId)),
    [allHistoryNonPassenger, dismissedIds]
  );

  const historyCounts = useMemo(() => {
    let complete = 0;
    let failed = 0;
    let abandoned = 0;
    for (const m of historyMissions) {
      if (m.status === "complete") complete++;
      else if (m.status === "failed") failed++;
      else if (m.status === "abandoned") abandoned++;
    }
    return { complete, failed, abandoned };
  }, [historyMissions]);

  const shipCargoMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of snapshot?.pilot.cargo ?? []) {
      const k = item.symbol.trim().toLowerCase();
      map.set(k, (map.get(k) ?? 0) + item.count);
    }
    return map;
  }, [snapshot?.pilot.cargo]);

  const shipCargoCapacity = snapshot?.activeProfile?.shipCargoCapacity ?? 784;
  const managedSystems = snapshot?.managedSystems ?? [];
  const masterVisible = ledger?.squadronVisibleMaster === true;

  const missionSourcing = useMemo(
    () => buildActiveMissionSourcingBasket(allActiveNonPassenger, shipCargoMap),
    [allActiveNonPassenger, shipCargoMap]
  );

  const openMissionCardSourcing = (
    name: string,
    netNeeded: number,
    mission: MissionRecord
  ) => {
    const others = missionSourcing.deficitsForDrawer.filter(
      (d) => d.name.toLowerCase() !== name.toLowerCase()
    );
    const matchingAgg = missionSourcing.deficitsForDrawer.find(
      (d) => d.name.toLowerCase() === name.toLowerCase()
    );
    const primaryOption = {
      name,
      deficit: Math.max(1, netNeeded),
      rewardCredits:
        mission.reward && mission.reward > 0
          ? mission.reward
          : (matchingAgg?.rewardCredits ?? 0),
      missionCount: 1,
    };
    openSourcingDrawer({
      name,
      deficit: Math.max(1, netNeeded),
      availableDeficits: [primaryOption, ...others],
      referenceSystem:
        mission.destinationSystem ??
        mission.originSystem ??
        snapshot?.pilot.currentSystem ??
        null,
      contextLabel: mission.localisedName || "Mission Source & Return",
    });
  };

  const summary = ledger?.summary ?? {
    activeCount: ledger?.activeMissions.length ?? 0,
    completedCount: ledger?.completedMissions ?? 0,
    failedCount: 0,
    abandonedCount: 0,
    totalRewardCredits: 0,
    totalDonatedCredits: 0,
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

  const handleToggleMaster = async () => {
    const next = !masterVisible;
    try {
      await setMissionsMasterVisibility(next);
      setLedger((prev) =>
        prev ? { ...prev, squadronVisibleMaster: next } : prev
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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

  const handleOpenFaction = () => {
    applyPageSubTab("factions", "roster");
    setActiveView("factions");
  };

  const handleFocusSystem = (systemName: string) => {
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

  const handleRequestWingHelp = (mission: MissionRecord, remainingTons: number) => {
    const cls = classifyMission(mission);
    const dest = [mission.destinationSystem, mission.destinationStation]
      .filter(Boolean)
      .join(" · ");
    const draft = [
      `[WING HAUL] ${mission.localisedName || mission.name || "Wing Contract"}`,
      `Remaining: ${remainingTons.toLocaleString()}t ${cls.cleanCommodity || "cargo"} -> ${dest || "Mission Depot"}`,
      mission.reward ? `Shared Reward: ${formatCredits(mission.reward)} per wingmate` : null,
      `[JUMP:missions]`,
    ]
      .filter(Boolean)
      .join("\n");
    openCommsDrawer({
      roomId: "channel:hauling-dispatch",
      roomKind: "channel",
      title: "#hauling-dispatch · Wing Help",
      subtitle: "Review and send wing delivery call to squadron",
      draft,
    });
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
      <div className="w-full space-y-4">
        <ActiveEventBanner domain="bgs_missions" />
        {/* Compact Cockpit Header + Slot Gauge + Icon-First Action Bar + Sub-Tabs */}
        <div className="border-b border-hairline space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <div className="min-w-0">
                <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-accent shrink-0" />
                  <span>Mission Board</span>
                </h1>
                <p className="text-xs text-ink-secondary mt-0.5">
                  Active contracts, wing stacks, and local BGS mission ledger.
                </p>
              </div>
              <div className="flex items-center gap-1.5 font-mono-tabular text-micro">
                <span
                  title="Elite Dangerous caps pilots at 20 concurrent active missions (including passengers)"
                  className={`px-2 py-1 border uppercase whitespace-nowrap ${
                    totalActiveSlots >= 18
                      ? "border-status-active/60 bg-status-active/15 text-status-active"
                      : "border-hairline bg-surface-panel text-ink"
                  }`}
                >
                  Slots <strong>{totalActiveSlots}</strong>/{MISSION_SLOT_CAP}
                </span>
                <span
                  title="Station mission boards refresh every 10 minutes on UTC :00/:10/:20/:30/:40/:50"
                  className="px-2 py-1 border border-hairline bg-surface-panel text-ink-secondary inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Clock className="w-3 h-3 text-accent-hi" />
                  <span>{formatNextBoardFlipUtc(nowMs)}</span>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 font-mono-tabular shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (missionSourcing.deficitsForDrawer.length > 0) {
                    openSourcingDrawer({
                      name: "__MULTI__",
                      deficit: shipCargoCapacity,
                      availableDeficits: missionSourcing.deficitsForDrawer,
                      referenceSystem:
                        missionSourcing.primaryTurnInSystem ??
                        snapshot?.pilot.currentSystem ??
                        null,
                      contextLabel: `Mission Sourcing (${missionSourcing.totalNetTons.toLocaleString()}t net)`,
                    });
                  } else {
                    openSourcingDrawer({
                      name: "__MULTI__",
                      deficit: shipCargoCapacity,
                      referenceSystem: snapshot?.pilot.currentSystem ?? null,
                      contextLabel: "Mission Commodity Search",
                    });
                  }
                }}
                title={
                  missionSourcing.deficitsForDrawer.length > 0
                    ? `Find 1-stop stations for ${missionSourcing.totalNetTons.toLocaleString()}t net remaining across active Source & Return / Wing contracts (ship hold subtracted)`
                    : "Open universal commodity sourcing search"
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-caption uppercase tracking-wider bg-surface-panel border border-accent/55 text-accent-hi hover:bg-accent/15 whitespace-nowrap cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>
                  {missionSourcing.deficitsForDrawer.length > 0
                    ? `Source (${missionSourcing.deficitsForDrawer.length})`
                    : "Source"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveView("passengers")}
                title="Open Passenger Lounge"
                className="inline-flex items-center gap-1 px-2 py-1.5 text-caption uppercase tracking-wider bg-surface-panel border border-hairline text-ink-secondary hover:text-accent-hi hover:border-accent/55 whitespace-nowrap cursor-pointer"
              >
                <Briefcase className="w-3.5 h-3.5" />
                {activePassengerCount > 0 && <span>{activePassengerCount}</span>}
                <ArrowUpRight className="w-3 h-3" />
              </button>

              <button
                type="button"
                onClick={() => void handleToggleMaster()}
                aria-pressed={masterVisible}
                aria-label={masterVisible ? "Squadron sharing enabled" : "Squadron sharing hidden"}
                title={`Squadron sharing: ${masterVisible ? "ON" : "HIDDEN"} (local preference). Controls whether opted-in missions can share later.`}
                className={`p-1.5 border cursor-pointer transition-colors ${
                  masterVisible
                    ? "border-status-complete/60 bg-status-complete/12 text-status-complete"
                    : "border-hairline bg-surface-panel text-ink-secondary hover:text-ink"
                }`}
              >
                {masterVisible ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleRebuild()}
                disabled={rebuilding}
                aria-label="Rebuild mission ledger from local journals"
                title="Rebuild mission ledger from local journals"
                className="p-1.5 bg-surface-panel border border-hairline text-ink hover:border-accent hover:text-accent-hi disabled:opacity-50 cursor-pointer transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rebuilding ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          <nav className="flex items-center gap-1 font-mono-tabular text-caption">
            <button
              type="button"
              onClick={() => setSubTab("active")}
              className={`px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
                subTab === "active"
                  ? "border-accent bg-accent/12 text-ink"
                  : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Active ({allActiveNonPassenger.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab("history")}
              className={`px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
                subTab === "history"
                  ? "border-accent bg-accent/12 text-ink"
                  : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>History ({historyMissions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab("bgs")}
              className={`px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
                subTab === "bgs"
                  ? "border-accent bg-accent/12 text-ink"
                  : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>BGS Ledger</span>
            </button>
          </nav>
        </div>

        {error && (
          <div className="bg-surface-panel border border-status-critical/50 p-3 text-xs font-mono-tabular text-status-warning">
            {error}
          </div>
        )}

        {/* TAB 1: ABOVE-THE-FOLD ACTIVE CONTRACT COCKPIT */}
        {subTab === "active" && (
          <div className="space-y-4">
            {/* Conditional WMM Wing-Share Readiness (only when at least 1 active WMM is stacked) */}
            {wmmReadiness.validWmmCount > 0 && (
              <section className="bg-surface-panel border border-accent/45 p-3.5 space-y-2.5 font-mono-tabular">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-accent-hi shrink-0" />
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-[0.12em] text-ink">
                        Wing Mining Mission Share Readiness ({wmmReadiness.validWmmCount}/{wmmReadiness.stackTarget})
                      </div>
                      <div className="text-micro text-ink-secondary">
                        Stack: {formatCreditsCompact(wmmReadiness.shareableRewardCredits)} · 4-CMDR share est.:{" "}
                        <span className="text-status-complete font-semibold">
                          {formatCreditsCompact(wmmReadiness.projectedFourPilotShareCredits)}
                        </span>{" "}
                        · {wmmReadiness.totalCommodityTons.toLocaleString()}t buyable minerals
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        openCommsDrawer({
                          roomId: "channel:hauling-dispatch",
                          roomKind: "channel",
                          title: "#hauling-dispatch · WMM Share",
                          subtitle: "Review and send WMM wing-share readiness card",
                          draft: formatWmmShareCardText(
                            wmmReadiness,
                            snapshot?.pilot.cmdrName ?? snapshot?.activeProfile?.cmdrName,
                            snapshot?.systemName
                          ),
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase cursor-pointer"
                    >
                      <Share2 className="w-3 h-3" />
                      <span>Share WMM Stack</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openCommsDrawer({
                          roomId: "channel:hauling-dispatch",
                          roomKind: "channel",
                          title: "#hauling-dispatch",
                          subtitle: "Squadron hauling & WMM wing coordination",
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink text-micro uppercase cursor-pointer"
                    >
                      <MessageSquareLock className="w-3 h-3" />
                      <span>Dispatch</span>
                    </button>
                  </div>
                </div>

                {wmmReadiness.commodityBreakdown.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {wmmReadiness.commodityBreakdown.map((c) => (
                      <button
                        key={c.commodity}
                        type="button"
                        onClick={() =>
                          openSourcingDrawer({
                            name: c.commodity,
                            deficit: c.tons,
                            availableDeficits: missionSourcing.deficitsForDrawer,
                            referenceSystem:
                              missionSourcing.primaryTurnInSystem ??
                              snapshot?.pilot.currentSystem ??
                              null,
                            contextLabel: "WMM Mineral Sourcing",
                          })
                        }
                        title={`Find markets supplying ${c.commodity}`}
                        className="px-2 py-0.5 text-micro border border-hairline bg-surface-canvas text-ink hover:border-accent/60 hover:text-accent-hi inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Search className="w-2.5 h-2.5 text-accent-hi" />
                        <span>
                          {c.commodity}: {c.tons.toLocaleString()}t ({c.missionCount})
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {wmmReadiness.warnings.length > 0 && (
                  <div className="space-y-1">
                    {wmmReadiness.warnings.map((w) => (
                      <div
                        key={w.missionId}
                        className="px-2.5 py-1 border border-status-active/55 bg-status-active/10 text-micro text-status-active"
                      >
                        <span className="font-semibold">{w.label}:</span> {w.reason}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Conditional Pirate Massacre Stack Efficiency Analyzer */}
            {massacreStacks.length > 0 && (
              <section className="bg-surface-panel border border-status-active/45 p-3.5 space-y-2 font-mono-tabular">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-ink">
                  <Swords className="w-4 h-4 text-status-active shrink-0" />
                  <span>Pirate Massacre Stack Efficiency</span>
                </div>
                <div className="space-y-1.5">
                  {massacreStacks.map((st) => (
                    <div
                      key={st.key}
                      className="bg-surface-canvas border border-hairline px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-micro"
                    >
                      <div>
                        <span className="font-semibold text-ink">
                          {st.targetFaction}
                        </span>{" "}
                        <span className="text-ink-secondary">
                          in {st.destinationSystem} · {st.missionCount} contracts ·{" "}
                          <strong className="text-status-complete">
                            {st.parallelMultiplier}x parallel kill stack
                          </strong>{" "}
                          ({formatCreditsCompact(st.totalRewardCredits)})
                        </span>
                      </div>
                      {st.hasSequentialOverlap ? (
                        <span className="px-2 py-0.5 border border-status-active/55 bg-status-active/10 text-status-active">
                          Sequential overlap from: {st.sequentialIssuerNames.join(", ")}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 border border-status-complete/50 bg-status-complete/10 text-status-complete">
                          Optimal (unique issuers)
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Active Missions List (Top & Immediate) */}
            <section className="bg-surface-panel border border-hairline p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5 font-mono-tabular">
                <h2 className="text-xs uppercase tracking-[0.16em] text-ink flex items-center gap-2">
                  <Flag className="w-3.5 h-3.5 text-accent" />
                  <span>Active Missions ({filteredActive.length})</span>
                </h2>

                {/* Sort, Group & Quick Filters */}
                <div className="flex flex-wrap items-center gap-1.5 text-micro">
                  <button
                    type="button"
                    onClick={() => setWingOnly((v) => !v)}
                    aria-pressed={wingOnly}
                    className={`px-2 py-1 uppercase border cursor-pointer ${
                      wingOnly
                        ? "border-accent/60 bg-accent/15 text-accent-hi"
                        : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                    }`}
                  >
                    Wing Only
                  </button>

                  {availableCategories.length > 1 && (
                    <select
                      aria-label="Filter active missions by category"
                      value={categoryFilter}
                      onChange={(e) =>
                        setCategoryFilter(e.target.value as MissionBoardCategory | "All")
                      }
                      className="bg-surface-canvas border border-hairline px-2 py-1 text-ink cursor-pointer"
                    >
                      <option value="All">All categories</option>
                      {availableCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    aria-label="Sort active missions"
                    value={activeSort}
                    onChange={(e) => setActiveSort(e.target.value as ActiveSortKey)}
                    className="bg-surface-canvas border border-hairline px-2 py-1 text-ink cursor-pointer"
                  >
                    <option value="expiry">Sort: Soonest expiry</option>
                    <option value="reward">Sort: Highest reward</option>
                    <option value="destination">Sort: Destination</option>
                  </select>

                  <select
                    aria-label="Group active missions"
                    value={activeGroup}
                    onChange={(e) => setActiveGroup(e.target.value as ActiveGroupMode)}
                    className="bg-surface-canvas border border-hairline px-2 py-1 text-ink cursor-pointer"
                  >
                    <option value="flat">View: Flat list</option>
                    <option value="system">Group: By destination</option>
                    <option value="category">Group: By category</option>
                  </select>
                </div>
              </div>

              {loading ? (
                <div className="text-xs font-mono-tabular text-ink-secondary">
                  Loading mission records...
                </div>
              ) : filteredActive.length === 0 ? (
                <div className="text-xs text-ink-secondary bg-surface-canvas border border-hairline p-3">
                  No active missions.
                </div>
              ) : (
                <div className="space-y-3">
                  {groupedActive.map((grp, gi) => (
                    <div key={grp.label ?? `flat-${gi}`} className="space-y-2">
                      {grp.label && (
                        <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-accent-hi border-b border-hairline/70 pb-1">
                          {grp.label} ({grp.items.length})
                        </div>
                      )}
                      <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5">
                        {grp.items.map((m) => (
                          <MissionCard
                            key={m.missionId}
                            mission={m}
                            masterVisible={masterVisible}
                            nowMs={nowMs}
                            shipCargoMap={shipCargoMap}
                            shipCargoCapacity={shipCargoCapacity}
                            onToggleMissionVisible={(id, next) =>
                              void handleToggleMission(id, next)
                            }
                            onOpenFaction={handleOpenFaction}
                            onFocusSystem={handleFocusSystem}
                            onRequestWingHelp={handleRequestWingHelp}
                            onSourceCommodity={openMissionCardSourcing}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Embedded Mission Destinations Map (cleanly below Active Contracts; collapsed if none active) */}
            <GalaxyMapCard
              title="Mission Destinations & Live Route"
              subtitle="Top-down · Active contract targets and ship position"
              preset={{
                lockTopDown: true,
                cameraPreset: "colony",
                colorMode: "default",
                showMissions: true,
                showRoute: true,
              }}
              height={230}
              defaultCollapsed={allActiveNonPassenger.length === 0}
            />
          </div>
        )}

        {/* TAB 2: HISTORY & LIFETIME SUMMARY */}
        {subTab === "history" && (
          <div className="space-y-4">
            <section
              aria-label="Local per-pilot mission summary"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono-tabular"
            >
              <div className="bg-surface-panel border border-hairline px-3 py-2">
                <div className="text-micro uppercase text-ink-tertiary">Active</div>
                <div className="text-sm font-semibold text-accent-hi mt-0.5">
                  {summary.activeCount}
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline px-3 py-2">
                <div className="text-micro uppercase text-ink-tertiary">Completed</div>
                <div className="text-sm font-semibold text-status-complete mt-0.5">
                  {summary.completedCount}
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline px-3 py-2">
                <div className="text-micro uppercase text-ink-tertiary">Failed</div>
                <div className="text-sm font-semibold text-status-warning mt-0.5">
                  {summary.failedCount}
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline px-3 py-2">
                <div className="text-micro uppercase text-ink-tertiary">Abandoned</div>
                <div className="text-sm font-semibold text-status-active mt-0.5">
                  {summary.abandonedCount}
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline px-3 py-2">
                <div className="text-micro uppercase text-ink-tertiary">Reward Credits</div>
                <div className="text-sm font-semibold text-ink mt-0.5">
                  {formatCredits(summary.totalRewardCredits)}
                </div>
              </div>
              <div className="bg-surface-panel border border-hairline px-3 py-2">
                <div className="text-micro uppercase text-ink-tertiary">Total Donated</div>
                <div className="text-sm font-semibold text-ink mt-0.5">
                  {formatCredits(summary.totalDonatedCredits)}
                </div>
              </div>
            </section>

            <section className="bg-surface-panel border border-hairline p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5 font-mono-tabular">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xs uppercase tracking-[0.16em] text-ink">
                    Mission History ({historyMissions.length})
                  </h2>
                  <span className="text-micro text-ink-secondary">
                    {historyCounts.complete} completed · {historyCounts.failed} failed ·{" "}
                    {historyCounts.abandoned} abandoned
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-micro">
                  <div className="relative">
                    <Search className="w-3 h-3 text-ink-tertiary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={historyQuery}
                      onChange={(e) => setHistoryQuery(e.target.value)}
                      placeholder="Search contracts..."
                      className="pl-6 pr-2 py-1 bg-surface-canvas border border-hairline text-ink placeholder:text-ink-tertiary w-40"
                    />
                  </div>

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
                    aria-label="Filter history status"
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as HistoryStatusFilter)
                    }
                    className="bg-surface-canvas border border-hairline px-2 py-1 text-ink cursor-pointer"
                  >
                    <option value="all">All closed</option>
                    <option value="complete">Completed</option>
                    <option value="failed">Failed</option>
                    <option value="abandoned">Abandoned</option>
                  </select>

                  <select
                    aria-label="Filter mission faction"
                    value={factionFilter}
                    onChange={(e) => setFactionFilter(e.target.value)}
                    className="bg-surface-canvas border border-hairline px-2 py-1 text-ink cursor-pointer max-w-[180px]"
                  >
                    <option value="">All factions</option>
                    {(ledger?.factions ?? []).map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter mission system"
                    value={systemFilter}
                    onChange={(e) => setSystemFilter(e.target.value)}
                    className="bg-surface-canvas border border-hairline px-2 py-1 text-ink cursor-pointer max-w-[180px]"
                  >
                    <option value="">All systems</option>
                    {(ledger?.systems ?? []).map((sys) => (
                      <option
                        key={sys.systemAddress}
                        value={sys.name || String(sys.systemAddress)}
                      >
                        {sys.name || `System ${sys.systemAddress}`}
                      </option>
                    ))}
                  </select>

                  <div className="inline-flex border border-hairline bg-surface-canvas text-micro uppercase">
                    {(["ledger", "cards"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setHistoryViewMode(mode)}
                        className={`px-2 py-1 cursor-pointer ${
                          historyViewMode === mode
                            ? "bg-accent/20 text-accent-hi font-semibold"
                            : "text-ink-secondary hover:text-ink"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>

                  {historyCounts.failed + historyCounts.abandoned > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        dismissMissionIds(
                          historyMissions
                            .filter((m) => m.status === "failed" || m.status === "abandoned")
                            .map((m) => m.missionId)
                        )
                      }
                      title="Hide failed and abandoned contracts from Mission History (preserves BGS ledger)"
                      className="px-2 py-1 uppercase border border-status-critical/45 bg-status-critical/10 text-status-warning hover:bg-status-critical/20 cursor-pointer"
                    >
                      Clear Failed ({historyCounts.failed + historyCounts.abandoned})
                    </button>
                  )}

                  {historyCounts.complete > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        dismissMissionIds(
                          historyMissions
                            .filter((m) => m.status === "complete")
                            .map((m) => m.missionId)
                        )
                      }
                      title="Hide completed contracts from Mission History (preserves BGS ledger)"
                      className="px-2 py-1 uppercase border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong cursor-pointer"
                    >
                      Clear Completed ({historyCounts.complete})
                    </button>
                  )}

                  {(hiddenHistoryCount > 0 || dismissedIds.size > 0) && (
                    <button
                      type="button"
                      onClick={restoreDismissedMissions}
                      title="Show all dismissed closed contracts again"
                      className="px-2 py-1 uppercase border border-accent/50 bg-accent/10 text-accent-hi hover:bg-accent/20 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore ({hiddenHistoryCount || dismissedIds.size})</span>
                    </button>
                  )}
                </div>
              </div>

              {historyMissions.length === 0 ? (
                <div className="text-xs text-ink-secondary bg-surface-canvas border border-hairline p-3 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {hiddenHistoryCount > 0
                      ? `All ${hiddenHistoryCount} closed contracts in this period are cleared from view.`
                      : "No missions in this period."}
                  </span>
                  {hiddenHistoryCount > 0 && (
                    <button
                      type="button"
                      onClick={restoreDismissedMissions}
                      className="px-2 py-1 text-micro font-mono-tabular uppercase border border-accent/50 bg-accent/10 text-accent-hi hover:bg-accent/20 cursor-pointer"
                    >
                      Restore Hidden ({hiddenHistoryCount})
                    </button>
                  )}
                </div>
              ) : historyViewMode === "ledger" ? (
                <div className="border border-hairline bg-surface-canvas overflow-x-auto">
                  <table className="w-full text-left font-mono-tabular text-caption border-collapse">
                    <thead className="sticky top-0 z-10 bg-surface-panel border-b border-hairline text-micro uppercase tracking-wider text-ink-tertiary">
                      <tr>
                        <th className="px-3 py-2 font-normal w-24">Status</th>
                        <th className="px-3 py-2 font-normal">Contract</th>
                        <th className="px-3 py-2 font-normal">Issuer &amp; Route</th>
                        <th className="px-3 py-2 font-normal text-right">Payout</th>
                        <th className="px-3 py-2 font-normal">BGS Impact</th>
                        <th className="px-3 py-2 font-normal text-right">Closed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline/60">
                      {historyMissions.map((m) => {
                        const cls = classifyMission(m);
                        const isExpanded = expandedHistoryId === m.missionId;
                        const statusDot =
                          m.status === "complete"
                            ? "bg-status-complete"
                            : m.status === "failed"
                              ? "bg-status-critical"
                              : "bg-status-active";
                        return (
                          <tr
                            key={m.missionId}
                            onClick={() =>
                              setExpandedHistoryId(isExpanded ? null : m.missionId)
                            }
                            className={`cursor-pointer transition-colors ${
                              isExpanded
                                ? "bg-accent/10"
                                : "hover:bg-surface-hover/60"
                            }`}
                          >
                            <td className="px-3 py-2 align-top whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5 text-micro uppercase text-ink-secondary">
                                <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
                                <span>{m.status}</span>
                              </span>
                            </td>
                            <td className="px-3 py-2 align-top">
                              <div className="text-xs font-medium text-ink">
                                {m.localisedName || m.name || `Mission #${m.missionId}`}
                              </div>
                              <div className="text-micro text-ink-tertiary">
                                {[cls.shape !== "Contract" ? cls.shape : cls.category, m.wing ? "Wing" : null]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                              {isExpanded && (
                                <div
                                  className="mt-2 pt-2 border-t border-hairline/60 space-y-1.5 text-micro"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {m.effects.length > 0 && (
                                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                                      {m.effects.map((ef, idx) => (
                                        <span key={idx} className="text-ink-secondary">
                                          <button
                                            type="button"
                                            onClick={() => handleOpenFaction()}
                                            className="text-accent-hi hover:underline cursor-pointer"
                                          >
                                            {ef.faction}
                                          </button>
                                          {ef.systemName ? ` (${ef.systemName})` : ""}
                                          {ef.influence ? ` INF ${ef.influence}` : ""}
                                          {ef.reputation ? ` REP ${ef.reputation}` : ""}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  <div className="flex items-center gap-2 pt-1">
                                    {(m.destinationSystem || m.originSystem) && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleFocusSystem(m.destinationSystem || m.originSystem!)
                                        }
                                        className="px-2 py-0.5 border border-hairline bg-surface-panel text-ink-secondary hover:text-accent-hi cursor-pointer"
                                      >
                                        Focus System
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => dismissMissionIds([m.missionId])}
                                      className="px-2 py-0.5 border border-hairline bg-surface-panel text-ink-secondary hover:text-status-warning cursor-pointer"
                                    >
                                      Dismiss Row
                                    </button>
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 align-top text-micro text-ink-secondary">
                              {m.faction && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenFaction();
                                  }}
                                  className="text-accent-hi hover:underline cursor-pointer block truncate max-w-[220px]"
                                >
                                  {m.faction}
                                </button>
                              )}
                              <div className="text-ink-tertiary truncate max-w-[260px]">
                                {m.originSystem ?? "--"}
                                {m.destinationSystem ? ` -> ${m.destinationSystem}` : ""}
                              </div>
                            </td>
                            <td className="px-3 py-2 align-top text-right whitespace-nowrap text-status-complete">
                              {m.reward != null && m.reward > 0
                                ? `${Math.round(m.reward).toLocaleString()} Cr`
                                : "--"}
                            </td>
                            <td className="px-3 py-2 align-top text-micro whitespace-nowrap text-ink-secondary">
                              {[
                                m.influence ? `INF ${m.influence}` : null,
                                m.reputation ? `REP ${m.reputation}` : null,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "--"}
                            </td>
                            <td className="px-3 py-2 align-top text-right whitespace-nowrap text-micro text-ink-tertiary">
                              {m.closedAt ? shortDate(m.closedAt) : "--"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5">
                  {historyMissions.map((m) => (
                    <MissionCard
                      key={m.missionId}
                      mission={m}
                      masterVisible={masterVisible}
                      nowMs={nowMs}
                      shipCargoMap={shipCargoMap}
                      shipCargoCapacity={shipCargoCapacity}
                      onToggleMissionVisible={(id, next) =>
                        void handleToggleMission(id, next)
                      }
                      onOpenFaction={handleOpenFaction}
                      onFocusSystem={handleFocusSystem}
                      onRequestWingHelp={handleRequestWingHelp}
                      onSourceCommodity={openMissionCardSourcing}
                      onDismissMission={(id) => dismissMissionIds([id])}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: DEDICATED BGS MISSION INFLUENCE LEDGER */}
        {subTab === "bgs" && (
          <div className="space-y-4">
            <FactionDonationsPanel window={windowKey} />
            <MissionInfluencePanel hideMissionLists hideRebuildButton />
          </div>
        )}
      </div>
    </div>
  );
}
