import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Award,
  Briefcase,
  Check,
  ChevronDown,
  ChevronRight,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Target,
  Trash2,
} from "lucide-react";
import {
  createCorpObjective,
  deleteCorpObjective,
  getCorporationOverview,
  isTauriRuntime,
  recordCorpPromotion,
  recordCorpRecognition,
  setCorporationSharingSettings,
  toggleCorpObjectiveOptIn,
} from "../../lib/ipc";
import type {
  CorporationOverview,
  CorporationSharingPatch,
  MissionLedgerWindow,
  UserProfile,
} from "../../lib/types";
import { useAppStore } from "../../store/appStore";

const WINDOWS: Array<{ id: MissionLedgerWindow; label: string }> = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "all", label: "All time" },
];

export interface SquadronContributionRow {
  key: string;
  cmdrName: string;
  isSelf: boolean;
  permissionRole: string;
  inGameRank: string | null;
  latestEarnedRank: string | null;
  colonyLabel: string;
  miningLabel: string;
  missionsLabel: string;
  lastActivity: string;
}

function shortDate(ts?: string | null): string {
  if (!ts) return "--";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Pure row builder for the Squadron Contribution Table (Plan 78 D5):
 * The local pilot always sees their own live local figures; approved colleagues
 * without shared figures are explicitly labelled "Not shared", never 0.
 */
export function buildSquadronContributionRows(
  overview: CorporationOverview | null,
  roster: readonly UserProfile[],
  activeProfile: UserProfile | null
): SquadronContributionRow[] {
  const localCmdr =
    activeProfile?.cmdrName?.trim() ||
    overview?.localCmdrName?.trim() ||
    "Local Pilot";
  const localKey = localCmdr.toLowerCase();
  const promotions = overview?.promotions ?? [];

  const latestPromoFor = (cmdr: string): string | null => {
    const match = promotions.find(
      (p) => p.targetCmdr.trim().toLowerCase() === cmdr.trim().toLowerCase()
    );
    return match ? match.toRank : null;
  };

  const sum = overview?.localSummary;
  const selfRow: SquadronContributionRow = {
    key: activeProfile?.userId ?? "local:self",
    cmdrName: localCmdr,
    isSelf: true,
    permissionRole: activeProfile?.role ?? "local",
    inGameRank: overview?.inGameSquadronRankName ?? null,
    latestEarnedRank: latestPromoFor(localCmdr),
    colonyLabel: sum
      ? `${sum.colonyTons.toLocaleString()} t (${sum.colonyDeliveries} deliv)`
      : "0 t (0 deliv)",
    miningLabel: sum
      ? `${sum.miningRefinedTons.toLocaleString()} t · ${sum.miningCoresCracked} cores`
      : "0 t · 0 cores",
    missionsLabel: sum
      ? `${sum.missionsCompleted} done · ${sum.missionsActive} active`
      : "0 done · 0 active",
    lastActivity: shortDate(sum?.lastContributionAt),
  };

  const rows: SquadronContributionRow[] = [selfRow];
  const seen = new Set<string>([localKey]);

  for (const member of roster) {
    const name = member.cmdrName.trim();
    if (!name) continue;
    const norm = name.toLowerCase();
    if (seen.has(norm)) continue;
    seen.add(norm);
    rows.push({
      key: member.userId,
      cmdrName: name,
      isSelf: false,
      permissionRole: member.role,
      inGameRank: null,
      latestEarnedRank: latestPromoFor(name),
      colonyLabel: "Not shared",
      miningLabel: "Not shared",
      missionsLabel: "Not shared",
      lastActivity: "Not shared",
    });
  }

  return rows;
}

export function CorporationContributionPanel({
  canEdit,
}: {
  canEdit: boolean;
}) {
  const snapshot = useAppStore((s) => s.snapshot);
  const roster = snapshot?.roster ?? [];
  const activeProfile = snapshot?.activeProfile ?? null;

  const [windowKey, setWindowKey] = useState<MissionLedgerWindow>("7d");
  const [overview, setOverview] = useState<CorporationOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showPrivacyPanel, setShowPrivacyPanel] = useState(false);

  // Forms for local manual promotions, recognition-only rewards, and objectives
  const [promoTarget, setPromoTarget] = useState("");
  const [promoToRank, setPromoToRank] = useState("");
  const [promoNote, setPromoNote] = useState("");

  const [recogTarget, setRecogTarget] = useState("");
  const [recogTitle, setRecogTitle] = useState("");
  const [recogNote, setRecogNote] = useState("");

  const [objTitle, setObjTitle] = useState("");
  const [objActivity, setObjActivity] = useState<
    "colonization" | "mining" | "missions"
  >("colonization");
  const [objTarget, setObjTarget] = useState("5000");

  const load = useCallback(async () => {
    try {
      const next = await getCorporationOverview(windowKey);
      setOverview(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [windowKey]);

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

  const rows = useMemo(
    () => buildSquadronContributionRows(overview, roster, activeProfile),
    [overview, roster, activeProfile]
  );

  const actorName =
    activeProfile?.cmdrName || overview?.localCmdrName || "Local Architect";

  const handleSharingToggle = async (patch: CorporationSharingPatch) => {
    try {
      const nextSharing = await setCorporationSharingSettings(patch);
      setOverview((prev) => (prev ? { ...prev, sharing: nextSharing } : prev));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleAddPromotion = async () => {
    if (!promoTarget.trim() || !promoToRank.trim()) return;
    try {
      await recordCorpPromotion({
        targetCmdr: promoTarget.trim(),
        fromRank: overview?.inGameSquadronRankName ?? null,
        toRank: promoToRank.trim(),
        note: promoNote.trim() || null,
        recordedBy: actorName,
      });
      setPromoTarget("");
      setPromoToRank("");
      setPromoNote("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleAddRecognition = async () => {
    if (!recogTarget.trim() || !recogTitle.trim()) return;
    try {
      await recordCorpRecognition({
        targetCmdr: recogTarget.trim(),
        title: recogTitle.trim(),
        periodLabel: windowKey,
        note: recogNote.trim() || null,
        recordedBy: actorName,
      });
      setRecogTarget("");
      setRecogTitle("");
      setRecogNote("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleCreateObjective = async () => {
    const targetNum = Math.max(1, Number(objTarget) || 0);
    if (!objTitle.trim() || targetNum <= 0) return;
    try {
      await createCorpObjective({
        title: objTitle.trim(),
        activity: objActivity,
        targetAmount: targetNum,
        unit: objActivity === "missions" ? "missions" : "t",
        createdBy: actorName,
      });
      setObjTitle("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const sum = overview?.localSummary;
  const sharing = overview?.sharing;

  return (
    <section className="bg-surface-panel border border-hairline p-4 space-y-4 font-mono-tabular">
      {/* Header + Window Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <div>
          <h2 className="text-xs uppercase tracking-[0.16em] text-ink flex items-center gap-2">
            <Briefcase className="w-3.5 h-3.5 text-accent" />
            <span>Corporation Contribution, Recognition &amp; Promotions</span>
          </h2>
          <p className="text-caption font-sans text-ink-secondary mt-0.5">
            Local-first unified contribution view across colonization, mining, and
            missions. Everything stays private until opted in; nothing is uploaded here.
          </p>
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
          <button
            type="button"
            onClick={() => void load()}
            className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-surface-canvas border border-status-critical/50 p-2.5 text-caption text-status-warning">
          {error}
        </div>
      )}

      {/* Unified Local Pilot Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
        <div className="bg-surface-canvas border border-hairline p-3 space-y-1">
          <div className="text-micro uppercase text-ink-tertiary">
            Colonization &amp; Hauling
          </div>
          <div className="text-sm font-semibold text-ink">
            {(sum?.colonyTons ?? 0).toLocaleString()} t
          </div>
          <div className="text-micro text-ink-secondary">
            {sum?.colonyDeliveries ?? 0} deliveries · {sum?.colonyBuiltSlots ?? 0} built slots
          </div>
        </div>

        <div className="bg-surface-canvas border border-hairline p-3 space-y-1">
          <div className="text-micro uppercase text-ink-tertiary">Mining</div>
          <div className="text-sm font-semibold text-ink">
            {(sum?.miningRefinedTons ?? 0).toLocaleString()} t refined
          </div>
          <div className="text-micro text-ink-secondary">
            {sum?.miningCoresCracked ?? 0} cores · {sum?.miningRawCollected ?? 0} raw mats
          </div>
        </div>

        <div className="bg-surface-canvas border border-hairline p-3 space-y-1">
          <div className="text-micro uppercase text-ink-tertiary">Missions</div>
          <div className="text-sm font-semibold text-ink">
            {sum?.missionsCompleted ?? 0} completed
          </div>
          <div className="text-micro text-ink-secondary">
            {sum?.missionsActive ?? 0} active ·{" "}
            {(sum?.missionsRewardCredits ?? 0).toLocaleString()} Cr reward
          </div>
        </div>

        <div className="bg-surface-canvas border border-hairline p-3 space-y-1">
          <div className="text-micro uppercase text-ink-tertiary">
            In-Game Rank &amp; Engineering
          </div>
          <div className="text-sm font-semibold text-accent-hi truncate">
            {overview?.inGameSquadronRankName ?? "Not captured yet"}
          </div>
          <div className="text-micro text-ink-secondary">
            Engineering contribution metrics: deferred until defined
          </div>
        </div>
      </div>

      {/* Squadron Contribution Table ("Not shared" for colleagues who haven't shared) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-micro uppercase text-ink-secondary">
          <span>Squadron Member Contributions ({rows.length})</span>
          <span className="text-ink-tertiary normal-case">
            Unshared members show &quot;Not shared&quot; rather than zero
          </span>
        </div>
        <div className="overflow-x-auto border border-hairline bg-surface-canvas">
          <table className="w-full text-left border-collapse text-caption">
            <thead className="text-micro uppercase text-ink-secondary border-b border-hairline bg-surface-panel">
              <tr>
                <th className="py-2 px-3">Commander</th>
                <th className="py-2 px-2">Rank / Earned</th>
                <th className="py-2 px-2">Colonization</th>
                <th className="py-2 px-2">Mining</th>
                <th className="py-2 px-2">Missions</th>
                <th className="py-2 px-3 text-right">Last Activity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline/50">
              {rows.map((row) => (
                <tr key={row.key} className="hover:bg-surface-elevated/40">
                  <td className="py-2 px-3 text-ink font-medium">
                    <span>{row.cmdrName}</span>
                    {row.isSelf && (
                      <span className="ml-1.5 px-1 py-0.5 text-micro uppercase border border-accent/50 bg-accent/12 text-accent-hi">
                        You
                      </span>
                    )}
                    <span className="ml-1.5 text-micro text-ink-tertiary uppercase">
                      [{row.permissionRole}]
                    </span>
                  </td>
                  <td className="py-2 px-2 text-ink-secondary">
                    {row.latestEarnedRank ?? row.inGameRank ?? "--"}
                  </td>
                  <td
                    className={`py-2 px-2 ${
                      row.colonyLabel === "Not shared"
                        ? "text-ink-tertiary italic"
                        : "text-ink"
                    }`}
                  >
                    {row.colonyLabel}
                  </td>
                  <td
                    className={`py-2 px-2 ${
                      row.miningLabel === "Not shared"
                        ? "text-ink-tertiary italic"
                        : "text-ink"
                    }`}
                  >
                    {row.miningLabel}
                  </td>
                  <td
                    className={`py-2 px-2 ${
                      row.missionsLabel === "Not shared"
                        ? "text-ink-tertiary italic"
                        : "text-ink"
                    }`}
                  >
                    {row.missionsLabel}
                  </td>
                  <td
                    className={`py-2 px-3 text-right ${
                      row.lastActivity === "Not shared"
                        ? "text-ink-tertiary italic"
                        : "text-ink-secondary"
                    }`}
                  >
                    {row.lastActivity}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Private-by-Default Local Sharing Settings (D4/D6) */}
      <div className="border border-hairline bg-surface-canvas">
        <button
          type="button"
          onClick={() => setShowPrivacyPanel((v) => !v)}
          className="w-full px-3 py-2 flex items-center justify-between text-left cursor-pointer hover:bg-surface-elevated/40"
        >
          <span className="inline-flex items-center gap-2 text-micro uppercase tracking-wider text-ink">
            {showPrivacyPanel ? (
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
            )}
            <Lock className="w-3.5 h-3.5 text-status-complete" />
            <span>Opt-In Sharing &amp; Payout Privacy (Local Settings Only)</span>
          </span>
          <span className="text-micro text-ink-secondary">
            {overview?.sharedPreview.anyShared
              ? "Local opt-in preview active"
              : "All private (default)"}
          </span>
        </button>

        {showPrivacyPanel && sharing && (
          <div className="p-3 border-t border-hairline space-y-2.5 text-caption">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {(
                [
                  ["colonization", "Share Colonization", sharing.colonization],
                  ["mining", "Share Mining", sharing.mining],
                  ["missions", "Share Missions", sharing.missions],
                  ["payouts", "Share Mission Payouts", sharing.payouts],
                ] as const
              ).map(([key, label, active]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    void handleSharingToggle({ [key]: !active })
                  }
                  className={`px-2.5 py-2 border text-left flex items-center justify-between cursor-pointer ${
                    active
                      ? "border-status-complete/60 bg-status-complete/10 text-status-complete"
                      : "border-hairline bg-surface-panel text-ink-secondary hover:text-ink"
                  }`}
                >
                  <span className="text-micro uppercase">{label}</span>
                  <span className="text-micro font-semibold">
                    {active ? "ON" : "OFF"}
                  </span>
                </button>
              ))}
            </div>
            <div className="text-micro text-ink-secondary">
              Missions master visibility (from Missions tab):{" "}
              <strong className="text-ink">
                {sharing.missionsMasterVisible ? "Opted In" : "Hidden"}
              </strong>
              . Mission payouts remain hidden unless{" "}
              <strong className="text-ink">Share Mission Payouts</strong> is turned
              on. No figures are uploaded to Supabase in this local-first stage.
            </div>
          </div>
        )}
      </div>

      {/* Promotions (Manual), Recognition-Only Rewards, & Local Objectives */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Manual Promotions (separate from ytec_members permission roles) */}
        <div className="bg-surface-canvas border border-hairline p-3 space-y-2.5">
          <div className="flex items-center justify-between text-micro uppercase text-ink">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-accent-hi" />
              <span>Earned Ranks &amp; Promotions</span>
            </span>
            <span className="text-ink-tertiary">Manual</span>
          </div>
          <p className="text-micro font-sans text-ink-secondary">
            Separate from account permission roles (architect / hauler). Recorded
            manually by an architect.
          </p>
          {canEdit && (
            <div className="space-y-1.5 text-micro">
              <input
                type="text"
                value={promoTarget}
                onChange={(e) => setPromoTarget(e.target.value)}
                placeholder="CMDR name..."
                className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
              />
              <input
                type="text"
                value={promoToRank}
                onChange={(e) => setPromoToRank(e.target.value)}
                placeholder="New earned rank..."
                className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={promoNote}
                  onChange={(e) => setPromoNote(e.target.value)}
                  placeholder="Note (optional)..."
                  className="flex-1 bg-surface-panel border border-hairline px-2 py-1 text-ink"
                />
                <button
                  type="button"
                  onClick={() => void handleAddPromotion()}
                  className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi uppercase cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Log</span>
                </button>
              </div>
            </div>
          )}
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {(overview?.promotions ?? []).length === 0 ? (
              <div className="text-micro text-ink-tertiary">
                No manual promotions recorded yet.
              </div>
            ) : (
              (overview?.promotions ?? []).map((p) => (
                <div
                  key={p.id}
                  className="border border-hairline bg-surface-panel p-2 text-micro space-y-0.5"
                >
                  <div className="text-ink font-medium">
                    {p.targetCmdr} →{" "}
                    <span className="text-accent-hi">{p.toRank}</span>
                  </div>
                  {p.note && <div className="text-ink-secondary">{p.note}</div>}
                  <div className="text-ink-tertiary">
                    By {p.recordedBy} · {shortDate(p.recordedAt)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recognition-Only Rewards (No Credits / No Bank Transfers) */}
        <div className="bg-surface-canvas border border-hairline p-3 space-y-2.5">
          <div className="flex items-center justify-between text-micro uppercase text-ink">
            <span className="inline-flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-status-complete" />
              <span>Recognition Rewards</span>
            </span>
            <span className="text-ink-tertiary">No Credits</span>
          </div>
          <p className="text-micro font-sans text-ink-secondary">
            Recognition entries only (e.g. top hauler this period). No automatic
            credit payouts or bank transfers.
          </p>
          {canEdit && (
            <div className="space-y-1.5 text-micro">
              <input
                type="text"
                value={recogTarget}
                onChange={(e) => setRecogTarget(e.target.value)}
                placeholder="CMDR name..."
                className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
              />
              <input
                type="text"
                value={recogTitle}
                onChange={(e) => setRecogTitle(e.target.value)}
                placeholder="Recognition title (e.g. Top Hauler)..."
                className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={recogNote}
                  onChange={(e) => setRecogNote(e.target.value)}
                  placeholder="Note (optional)..."
                  className="flex-1 bg-surface-panel border border-hairline px-2 py-1 text-ink"
                />
                <button
                  type="button"
                  onClick={() => void handleAddRecognition()}
                  className="px-2.5 py-1 border border-status-complete/60 bg-status-complete/15 text-status-complete uppercase cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Award</span>
                </button>
              </div>
            </div>
          )}
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {(overview?.recognitions ?? []).length === 0 ? (
              <div className="text-micro text-ink-tertiary">
                No recognition entries logged yet.
              </div>
            ) : (
              (overview?.recognitions ?? []).map((r) => (
                <div
                  key={r.id}
                  className="border border-hairline bg-surface-panel p-2 text-micro space-y-0.5"
                >
                  <div className="text-ink font-medium">
                    {r.title} ·{" "}
                    <span className="text-status-complete">{r.targetCmdr}</span>
                  </div>
                  {r.note && <div className="text-ink-secondary">{r.note}</div>}
                  <div className="text-ink-tertiary">
                    {r.periodLabel ? `${r.periodLabel} · ` : ""}By {r.recordedBy}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Local Squadron Objectives with Opt-In Progress */}
        <div className="bg-surface-canvas border border-hairline p-3 space-y-2.5">
          <div className="flex items-center justify-between text-micro uppercase text-ink">
            <span className="inline-flex items-center gap-1.5">
              <Target className="w-3.5 h-3.5 text-status-active" />
              <span>Squadron Objectives</span>
            </span>
            <span className="text-ink-tertiary">Opt-In</span>
          </div>
          <p className="text-micro font-sans text-ink-secondary">
            Opt in to track your local contribution progress against shared
            corporate targets.
          </p>
          {canEdit && (
            <div className="space-y-1.5 text-micro">
              <input
                type="text"
                value={objTitle}
                onChange={(e) => setObjTitle(e.target.value)}
                placeholder="Objective title..."
                className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink"
              />
              <div className="flex gap-1.5">
                <select
                  aria-label="Objective activity"
                  value={objActivity}
                  onChange={(e) =>
                    setObjActivity(
                      e.target.value as "colonization" | "mining" | "missions"
                    )
                  }
                  className="bg-surface-panel border border-hairline px-2 py-1 text-ink"
                >
                  <option value="colonization">Colonization (t)</option>
                  <option value="mining">Mining (t)</option>
                  <option value="missions">Missions</option>
                </select>
                <input
                  type="number"
                  min={1}
                  value={objTarget}
                  onChange={(e) => setObjTarget(e.target.value)}
                  className="w-20 bg-surface-panel border border-hairline px-2 py-1 text-ink"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateObjective()}
                  className="px-2.5 py-1 border border-status-active/60 bg-status-active/15 text-status-active uppercase cursor-pointer inline-flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          )}
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {(overview?.objectives ?? []).length === 0 ? (
              <div className="text-micro text-ink-tertiary">
                No squadron objectives created yet.
              </div>
            ) : (
              (overview?.objectives ?? []).map((obj) => {
                const pct = Math.min(
                  100,
                  Math.round(
                    (obj.currentProgress / Math.max(1, obj.targetAmount)) * 100
                  )
                );
                return (
                  <div
                    key={obj.id}
                    className="border border-hairline bg-surface-panel p-2 text-micro space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink font-medium truncate">
                        {obj.title}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void toggleCorpObjectiveOptIn(obj.id, !obj.optedIn).then(
                              load
                            )
                          }
                          className={`px-1.5 py-0.5 border uppercase cursor-pointer inline-flex items-center gap-1 ${
                            obj.optedIn
                              ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                              : "border-hairline text-ink-secondary hover:text-ink"
                          }`}
                        >
                          {obj.optedIn && <Check className="w-2.5 h-2.5" />}
                          <span>{obj.optedIn ? "Opted In" : "Opt In"}</span>
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            aria-label={`Delete objective ${obj.title}`}
                            onClick={() =>
                              void deleteCorpObjective(obj.id).then(load)
                            }
                            className="p-0.5 text-ink-tertiary hover:text-status-warning cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-ink-secondary">
                      {obj.optedIn
                        ? `${obj.currentProgress.toLocaleString()} / ${obj.targetAmount.toLocaleString()} ${obj.unit} (${pct}%)`
                        : `Target: ${obj.targetAmount.toLocaleString()} ${obj.unit} (${obj.activity})`}
                    </div>
                    {obj.optedIn && (
                      <div className="h-1 bg-surface-canvas border border-hairline">
                        <div
                          className="h-full bg-status-active"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
