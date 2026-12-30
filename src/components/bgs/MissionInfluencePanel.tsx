import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { ClipboardList, RefreshCw } from "lucide-react";
import {
  backfillBgsMissions,
  getMissionLedger,
  getSquadronOverview,
  isTauriRuntime,
} from "../../lib/ipc";
import type {
  InfluenceTally,
  MissionLedger,
  MissionLedgerWindow,
  MissionRecord,
  ReputationTally,
  StepCount,
} from "../../lib/types";

const WINDOWS: Array<{ id: MissionLedgerWindow; label: string }> = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "all", label: "All time" },
];

const FALLBACK_SQUADRON_FACTIONS = ["YKE Technologies", "Xenological Protection Agency"];

function systemLabel(address?: number | null, name?: string | null): string {
  if (name) return name;
  if (address) return `System ${address}`;
  return "No system";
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

function missionTitle(m: MissionRecord): string {
  return m.localisedName || m.name || `Mission ${m.missionId}`;
}

/** Raw step chips, e.g. "3x +++". Never converted to percentages. */
function StepChips({ positive, negative }: { positive: StepCount[]; negative: StepCount[] }) {
  if (positive.length === 0 && negative.length === 0) {
    return <span className="text-ink-tertiary">--</span>;
  }
  return (
    <span className="inline-flex flex-wrap gap-1">
      {positive.map((s) => (
        <span
          key={`p-${s.step}`}
          className="px-1.5 py-0.5 border border-status-complete/45 bg-status-complete/12 text-status-complete"
          title={`${s.count} push${s.count === 1 ? "" : "es"} of ${s.step}`}
        >
          {s.count}x {s.step}
        </span>
      ))}
      {negative.map((s) => (
        <span
          key={`n-${s.step}`}
          className="px-1.5 py-0.5 border border-status-critical/50 bg-status-critical/12 text-status-warning"
          title={`${s.count} negative push${s.count === 1 ? "" : "es"} of ${s.step}`}
        >
          {s.count}x {s.step.startsWith("-") ? s.step : `${s.step} down`}
        </span>
      ))}
    </span>
  );
}

function EffectStep({ step, trend }: { step?: string | null; trend?: string | null }) {
  if (!step) return <span className="text-ink-tertiary">--</span>;
  const down = step.startsWith("-") || (trend ?? "").toLowerCase().startsWith("down");
  return (
    <span className={down ? "text-status-warning" : "text-status-complete"} title={trend ?? undefined}>
      {step}
      {down && !step.startsWith("-") ? " down" : ""}
    </span>
  );
}

function statusTone(status: string): string {
  switch (status) {
    case "active":
      return "border-accent/50 bg-accent/12 text-accent-hi";
    case "complete":
      return "border-status-complete/45 bg-status-complete/12 text-status-complete";
    case "failed":
      return "border-status-critical/50 bg-status-critical/12 text-status-warning";
    default:
      return "border-status-active/45 bg-status-active/12 text-status-active";
  }
}

function useLedgerRefresh(load: () => Promise<void>) {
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
}

function CargoProgress({ m }: { m: MissionRecord }) {
  if (m.cargoTotal == null || m.cargoTotal <= 0) return null;
  const delivered = m.cargoDelivered ?? 0;
  const collected = m.cargoCollected ?? 0;
  const pct = Math.round(((m.cargoProgress ?? 0) as number) * 100);
  return (
    <div className="mt-1 space-y-0.5">
      <div className="flex items-center justify-between text-micro text-ink-secondary">
        <span>
          Cargo depot{m.commodity ? ` · ${m.commodity}` : ""}: collected {collected} / delivered {delivered} of {m.cargoTotal}
        </span>
        <span>{pct}%</span>
      </div>
      <div className="h-1 bg-surface-canvas border border-hairline">
        <div className="h-full bg-accent" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
    </div>
  );
}

export interface MissionInfluencePanelProps {
  /** "full" renders the Factions page ledger; "summary" renders the compact Squadron card. */
  variant?: "full" | "summary";
  /** Hide Active/Recent/All mission lists when embedded in MissionsPage (which has dedicated Active & History tabs). */
  hideMissionLists?: boolean;
  /** Hide the panel's Rebuild button when the parent page already exposes Rebuild in its header. */
  hideRebuildButton?: boolean;
}

export function MissionInfluencePanel({
  variant = "full",
  hideMissionLists = false,
  hideRebuildButton = false,
}: MissionInfluencePanelProps) {
  if (variant === "summary") return <SquadronMissionSummary />;
  return (
    <FullMissionLedger
      hideMissionLists={hideMissionLists}
      hideRebuildButton={hideRebuildButton}
    />
  );
}

function FullMissionLedger({
  hideMissionLists = false,
  hideRebuildButton = false,
}: {
  hideMissionLists?: boolean;
  hideRebuildButton?: boolean;
}) {
  const [windowKey, setWindowKey] = useState<MissionLedgerWindow>("7d");
  const [faction, setFaction] = useState("");
  const [system, setSystem] = useState("");
  const [ledger, setLedger] = useState<MissionLedger | null>(null);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [showEstimate, setShowEstimate] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await getMissionLedger({
        window: windowKey,
        faction: faction || null,
        system: system || null,
      });
      setLedger(next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [windowKey, faction, system]);

  useLedgerRefresh(load);

  const handleRebuild = async () => {
    setRebuilding(true);
    try {
      await backfillBgsMissions();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRebuilding(false);
    }
  };

  const influence = ledger?.influenceTallies ?? [];
  const reputation = ledger?.reputationTallies ?? [];
  const active = ledger?.activeMissions ?? [];
  const recent = ledger?.recentCompletions ?? [];

  return (
    <section className="bg-surface-panel border border-hairline">
      <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-hairline">
        <div className="flex items-center gap-2 text-caption font-mono-tabular uppercase tracking-[0.15em] text-ink">
          <ClipboardList className="w-3.5 h-3.5 text-accent-hi" />
          <span>Mission Influence Ledger</span>
          <span className="px-1.5 py-0.5 text-micro border border-hairline bg-surface-canvas text-ink-secondary normal-case tracking-normal">
            Local only
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro">
          <div className="inline-flex border border-hairline">
            {WINDOWS.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setWindowKey(w.id)}
                className={`px-2 py-1 cursor-pointer ${
                  windowKey === w.id ? "bg-accent/18 text-ink" : "text-ink-secondary hover:text-ink"
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>
          <select
            value={faction}
            onChange={(e) => setFaction(e.target.value)}
            className="bg-surface-canvas border border-hairline px-2 py-1 text-ink"
            aria-label="Filter by faction"
          >
            <option value="">All factions</option>
            {(ledger?.factions ?? []).map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <select
            value={system}
            onChange={(e) => setSystem(e.target.value)}
            className="bg-surface-canvas border border-hairline px-2 py-1 text-ink"
            aria-label="Filter by system"
          >
            <option value="">All systems</option>
            {(ledger?.systems ?? []).map((s) => (
              <option key={s.systemAddress} value={s.name ?? String(s.systemAddress)}>
                {systemLabel(s.systemAddress, s.name)}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1 text-ink-secondary cursor-pointer" title="Sums step lengths (+ = 1, ++ = 2, ...). An estimate only; the journal does not report influence percentages.">
            <input type="checkbox" checked={showEstimate} onChange={(e) => setShowEstimate(e.target.checked)} />
            <span>Est. weight</span>
          </label>
          {!hideRebuildButton && (
            <button
              type="button"
              onClick={() => void handleRebuild()}
              disabled={rebuilding}
              className="inline-flex items-center gap-1 px-2 py-1 border border-hairline bg-surface-canvas text-ink hover:border-accent disabled:opacity-50 cursor-pointer"
              title="Rebuild the mission ledger from every journal on disk"
            >
              <RefreshCw className={`w-3 h-3 ${rebuilding ? "animate-spin" : ""}`} />
              <span>{rebuilding ? "Rebuilding..." : "Rebuild from journals"}</span>
            </button>
          )}
        </div>
      </div>

      <div className="p-3.5 space-y-3.5 font-mono-tabular text-caption">
        {error && (
          <div className="px-3 py-2 border border-status-critical/60 bg-status-critical/12 text-status-critical">{error}</div>
        )}
        <p className="text-micro text-ink-secondary font-sans">
          Tallies count the raw influence and reputation steps (+, ++, +++, ...) recorded on completed missions.
          The journal does not report percentage influence, so none is shown.
          {ledger ? ` ${ledger.completionsInWindow} completed mission${ledger.completionsInWindow === 1 ? "" : "s"} with faction effects in this window · ${ledger.totalMissions} missions tracked.` : ""}
        </p>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
          <div className="xl:col-span-2 bg-surface-canvas border border-hairline">
            <div className="px-3 py-1.5 border-b border-hairline text-micro uppercase tracking-[0.14em] text-ink-secondary">
              Influence pushes by faction and system
            </div>
            {influence.length === 0 ? (
              <div className="px-3 py-3 text-ink-tertiary">
                {loading ? "Loading..." : "No mission influence pushes in this window."}
              </div>
            ) : (
              <table className="w-full">
                <thead className="text-micro uppercase text-ink-tertiary">
                  <tr>
                    <th className="text-left px-3 py-1 font-normal">Faction</th>
                    <th className="text-left px-3 py-1 font-normal">System</th>
                    <th className="text-left px-3 py-1 font-normal">Steps</th>
                    <th className="text-right px-3 py-1 font-normal">Pushes</th>
                    {showEstimate && <th className="text-right px-3 py-1 font-normal">Est.</th>}
                  </tr>
                </thead>
                <tbody>
                  {influence.map((t: InfluenceTally) => (
                    <tr key={`${t.faction}-${t.systemAddress ?? 0}`} className="border-t border-hairline">
                      <td className="px-3 py-1.5 text-ink">{t.faction}</td>
                      <td className="px-3 py-1.5 text-ink-secondary">{systemLabel(t.systemAddress, t.systemName)}</td>
                      <td className="px-3 py-1.5">
                        <StepChips positive={t.positiveSteps} negative={t.negativeSteps} />
                      </td>
                      <td className="px-3 py-1.5 text-right text-ink">{t.pushes}</td>
                      {showEstimate && (
                        <td className="px-3 py-1.5 text-right text-status-active">{t.estimatedWeight}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="bg-surface-canvas border border-hairline">
            <div className="px-3 py-1.5 border-b border-hairline text-micro uppercase tracking-[0.14em] text-ink-secondary">
              Reputation pushes by faction
            </div>
            {reputation.length === 0 ? (
              <div className="px-3 py-3 text-ink-tertiary">{loading ? "Loading..." : "No reputation pushes in this window."}</div>
            ) : (
              <div className="divide-y divide-hairline">
                {reputation.map((t: ReputationTally) => (
                  <div key={t.faction} className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-ink">{t.faction}</span>
                    <span className="flex items-center gap-2">
                      <StepChips positive={t.positiveSteps} negative={t.negativeSteps} />
                      {showEstimate && <span className="text-status-active">est. {t.estimatedWeight}</span>}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {!hideMissionLists && (
        <>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <div className="bg-surface-canvas border border-hairline">
            <div className="px-3 py-1.5 border-b border-hairline text-micro uppercase tracking-[0.14em] text-ink-secondary">
              Active missions ({active.length})
            </div>
            {active.length === 0 ? (
              <div className="px-3 py-3 text-ink-tertiary">No active missions recorded.</div>
            ) : (
              <div className="divide-y divide-hairline">
                {active.map((m) => (
                  <div key={m.missionId} className="px-3 py-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-ink">{missionTitle(m)}</span>
                      <span className="text-ink-secondary">
                        {m.faction ?? "Unknown issuer"}
                        {m.influence ? ` · INF ${m.influence}` : ""}
                        {m.reputation ? ` · REP ${m.reputation}` : ""}
                      </span>
                    </div>
                    <div className="text-micro text-ink-tertiary">
                      {m.originSystem ? `From ${m.originSystem}` : ""}
                      {m.destinationSystem ? ` · to ${m.destinationSystem}` : ""}
                      {m.acceptedAt ? ` · accepted ${shortDate(m.acceptedAt)}` : ""}
                    </div>
                    <CargoProgress m={m} />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-surface-canvas border border-hairline">
            <div className="px-3 py-1.5 border-b border-hairline text-micro uppercase tracking-[0.14em] text-ink-secondary">
              Recent completions ({recent.length})
            </div>
            {recent.length === 0 ? (
              <div className="px-3 py-3 text-ink-tertiary">No completed missions in this window.</div>
            ) : (
              <div className="divide-y divide-hairline">
                {recent.map((m) => (
                  <div key={m.missionId} className="px-3 py-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-ink">{missionTitle(m)}</span>
                      <span className="text-micro text-ink-tertiary">{shortDate(m.closedAt)}</span>
                    </div>
                    <div className="text-micro text-ink-secondary">Issuer: {m.faction ?? "Unknown"}</div>
                    {m.effects.length > 0 && (
                      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-micro">
                        {m.effects.map((e, idx) => (
                          <span key={`${e.faction}-${e.systemAddress ?? 0}-${idx}`} className="text-ink-secondary">
                            {e.faction} · {systemLabel(e.systemAddress, e.systemName)} · INF{" "}
                            <EffectStep step={e.influence} trend={e.influenceTrend} /> · REP{" "}
                            <EffectStep step={e.reputation} trend={e.reputationTrend} />
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {(ledger?.missions.length ?? 0) > 0 && (
          <details className="bg-surface-canvas border border-hairline">
            <summary className="px-3 py-1.5 cursor-pointer text-micro uppercase tracking-[0.14em] text-ink-secondary">
              All tracked missions ({ledger?.missions.length ?? 0})
            </summary>
            <table className="w-full">
              <thead className="text-micro uppercase text-ink-tertiary">
                <tr>
                  <th className="text-left px-3 py-1 font-normal">Mission</th>
                  <th className="text-left px-3 py-1 font-normal">Issuer</th>
                  <th className="text-left px-3 py-1 font-normal">Status</th>
                  <th className="text-left px-3 py-1 font-normal">Accepted</th>
                  <th className="text-left px-3 py-1 font-normal">Closed</th>
                </tr>
              </thead>
              <tbody>
                {(ledger?.missions ?? []).map((m) => (
                  <tr key={m.missionId} className="border-t border-hairline">
                    <td className="px-3 py-1 text-ink">{missionTitle(m)}</td>
                    <td className="px-3 py-1 text-ink-secondary">{m.faction ?? "--"}</td>
                    <td className="px-3 py-1">
                      <span className={`px-1.5 py-0.5 text-micro uppercase border ${statusTone(m.status)}`}>{m.status}</span>
                    </td>
                    <td className="px-3 py-1 text-ink-secondary">{shortDate(m.acceptedAt)}</td>
                    <td className="px-3 py-1 text-ink-secondary">{shortDate(m.closedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
        </>
        )}
      </div>
    </section>
  );
}

function SquadronMissionSummary() {
  const [ledger, setLedger] = useState<MissionLedger | null>(null);
  const [tracked, setTracked] = useState<string[]>(FALLBACK_SQUADRON_FACTIONS);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [next, overview] = await Promise.all([
        getMissionLedger({ window: "7d" }),
        getSquadronOverview().catch(() => null),
      ]);
      setLedger(next);
      const names = (overview?.factions ?? [])
        .filter((f) => f.isActive)
        .map((f) => f.factionName)
        .filter((n) => n.trim().length > 0);
      if (names.length > 0) setTracked(names);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useLedgerRefresh(load);

  const rows = useMemo(() => {
    const wanted = tracked.map((n) => n.toLowerCase());
    const inf = (ledger?.influenceTallies ?? []).filter((t) => wanted.includes(t.faction.toLowerCase()));
    const rep = (ledger?.reputationTallies ?? []).filter((t) => wanted.includes(t.faction.toLowerCase()));
    return tracked.map((name) => ({
      name,
      influence: inf.filter((t) => t.faction.toLowerCase() === name.toLowerCase()),
      reputation: rep.find((t) => t.faction.toLowerCase() === name.toLowerCase()) ?? null,
    }));
  }, [ledger, tracked]);

  return (
    <section className="bg-surface-panel border border-hairline p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
        <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
          <ClipboardList className="w-3.5 h-3.5 text-accent-hi" />
          <span>Mission Influence · Last 7 Days</span>
        </div>
        <span className="text-micro font-mono-tabular text-ink-secondary">
          Raw journal steps · full ledger on the Factions page
        </span>
      </div>
      {error && <div className="text-micro font-mono-tabular text-status-warning">{error}</div>}
      <div className="space-y-2 font-mono-tabular text-caption">
        {rows.map((row) => (
          <div key={row.name} className="bg-surface-canvas border border-hairline px-3 py-2 space-y-1">
            <div className="text-ink">{row.name}</div>
            {row.influence.length === 0 && !row.reputation ? (
              <div className="text-micro text-ink-tertiary">No mission pushes in the last 7 days.</div>
            ) : (
              <>
                {row.influence.map((t) => (
                  <div key={`${t.faction}-${t.systemAddress ?? 0}`} className="flex flex-wrap items-center gap-2 text-micro">
                    <span className="text-ink-secondary min-w-[10rem]">{systemLabel(t.systemAddress, t.systemName)}</span>
                    <span className="text-ink-tertiary">INF</span>
                    <StepChips positive={t.positiveSteps} negative={t.negativeSteps} />
                  </div>
                ))}
                {row.reputation && (
                  <div className="flex flex-wrap items-center gap-2 text-micro">
                    <span className="text-ink-secondary min-w-[10rem]">Reputation</span>
                    <span className="text-ink-tertiary">REP</span>
                    <StepChips positive={row.reputation.positiveSteps} negative={row.reputation.negativeSteps} />
                  </div>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
