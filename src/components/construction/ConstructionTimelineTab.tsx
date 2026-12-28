import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { CheckCircle2, Flag, History, Package, Radio, RefreshCw, Warehouse } from "lucide-react";
import {
  backfillColonizationTimeline,
  getColonizationTimeline,
  isTauriRuntime,
} from "../../lib/ipc";
import type {
  ColonyTimeline,
  ColonizationMilestone,
  ColonizationTimeline,
  SquadronBankSnapshot,
} from "../../lib/types";

const EMPTY_TIMELINE: ColonizationTimeline = {
  colonies: [],
  bankSnapshots: [],
  claimedSystems: [],
  backfillDone: false,
};

function formatWhen(ts?: string | null): string {
  if (!ts) return "--";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

function formatInt(n?: number | null): string {
  if (n == null) return "--";
  return n.toLocaleString();
}

function colonyLabel(c: ColonyTimeline): string {
  if (c.systemName) return c.systemName;
  if (c.systemAddress) return `System ${c.systemAddress}`;
  return "Unknown system";
}

function colonyKey(c: ColonyTimeline, idx: number): string {
  return c.systemAddress != null ? `a:${c.systemAddress}` : `n:${c.systemName ?? idx}`;
}

const MILESTONE_META: Record<string, { label: string; tone: string; Icon: typeof Flag }> = {
  claim: { label: "System claimed", tone: "text-accent-hi border-accent/45", Icon: Flag },
  beacon: { label: "Colonisation beacon deployed", tone: "text-accent-hi border-accent/45", Icon: Radio },
  depot_first_seen: { label: "Construction depot first seen", tone: "text-status-active border-status-active/45", Icon: Warehouse },
  depot_complete: { label: "Depot construction complete", tone: "text-status-complete border-status-complete/45", Icon: CheckCircle2 },
  depot_failed: { label: "Depot construction failed", tone: "text-status-warning border-status-critical/50", Icon: Warehouse },
};

function milestoneLabel(m: ColonizationMilestone): string {
  return MILESTONE_META[m.kind]?.label ?? m.kind;
}

function MilestoneRow({ m }: { m: ColonizationMilestone }) {
  const meta = MILESTONE_META[m.kind] ?? {
    label: m.kind,
    tone: "text-ink-secondary border-hairline",
    Icon: History,
  };
  const Icon = meta.Icon;
  const depot = m.marketId != null ? m.stationName || `Depot #${m.marketId}` : null;
  return (
    <li className="flex items-start gap-3 py-1.5">
      <span className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center border bg-surface-canvas ${meta.tone}`}>
        <Icon className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="text-ink">{milestoneLabel(m)}</span>
          {depot && <span className="font-mono-tabular text-micro text-ink-secondary">{depot}</span>}
        </div>
        <div className="font-mono-tabular text-micro text-ink-tertiary">{formatWhen(m.timestamp)}</div>
      </div>
    </li>
  );
}

/** Daily contribution totals as stacked bars (sum across commodities per day). */
function ContributionCurve({ colony }: { colony: ColonyTimeline }) {
  const days = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of colony.dailyContributions) {
      map.set(d.day, (map.get(d.day) ?? 0) + d.amount);
    }
    return Array.from(map.entries())
      .map(([day, amount]) => ({ day, amount }))
      .sort((a, b) => a.day.localeCompare(b.day));
  }, [colony.dailyContributions]);
  const max = Math.max(1, ...days.map((d) => d.amount));
  if (days.length === 0) {
    return <p className="text-xs text-ink-tertiary">No contributions recorded for this colony.</p>;
  }
  return (
    <div className="flex h-28 items-end gap-1 overflow-x-auto border-b border-hairline pb-1">
      {days.map((d) => (
        <div key={d.day} className="flex min-w-[22px] flex-1 flex-col items-center gap-1" title={`${d.day}: ${formatInt(d.amount)} t`}>
          <span className="font-mono-tabular text-micro text-ink-secondary">{formatInt(d.amount)}</span>
          <div
            className="w-full bg-accent/70"
            style={{ height: `${Math.max(3, Math.round((d.amount / max) * 72))}px` }}
          />
          <span className="whitespace-nowrap font-mono-tabular text-micro text-ink-tertiary">{formatDay(d.day)}</span>
        </div>
      ))}
    </div>
  );
}

function BankCurve({ snapshots }: { snapshots: SquadronBankSnapshot[] }) {
  const values = snapshots.map((s) => s.commoditiesDeposited ?? 0);
  const max = Math.max(1, ...values);
  const first = snapshots[0];
  const last = snapshots[snapshots.length - 1];
  return (
    <section className="border border-hairline bg-surface-panel p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Package className="h-4 w-4 text-accent" />
          Squadron bank deposits
        </h3>
        <span className="font-mono-tabular text-micro uppercase tracking-wider text-ink-tertiary">
          Cumulative squadron totals, not per commander
        </span>
      </div>
      {snapshots.length === 0 ? (
        <p className="text-xs text-ink-tertiary">No Statistics.Squadron snapshots recorded yet.</p>
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 font-mono-tabular text-caption md:grid-cols-4">
            <div className="border border-hairline bg-surface-canvas px-2 py-1.5">
              <div className="text-micro uppercase text-ink-tertiary">Commodities deposited</div>
              <div className="text-ink">
                {formatInt(first?.commoditiesDeposited)} → {formatInt(last?.commoditiesDeposited)}
              </div>
            </div>
            <div className="border border-hairline bg-surface-canvas px-2 py-1.5">
              <div className="text-micro uppercase text-ink-tertiary">Credits deposited</div>
              <div className="text-ink">{formatInt(last?.creditsDeposited)}</div>
            </div>
            <div className="border border-hairline bg-surface-canvas px-2 py-1.5">
              <div className="text-micro uppercase text-ink-tertiary">Colonisation leaderboard high</div>
              <div className="text-ink">
                {formatInt(first?.colonisationContributionHigh)} → {formatInt(last?.colonisationContributionHigh)}
              </div>
            </div>
            <div className="border border-hairline bg-surface-canvas px-2 py-1.5">
              <div className="text-micro uppercase text-ink-tertiary">Snapshots</div>
              <div className="text-ink">{snapshots.length}</div>
            </div>
          </div>
          <div className="flex h-24 items-end gap-1 overflow-x-auto border-b border-hairline pb-1">
            {snapshots.map((s) => (
              <div
                key={s.recordedAt}
                className="flex min-w-[18px] flex-1 flex-col items-center gap-1"
                title={`${formatWhen(s.recordedAt)}: ${formatInt(s.commoditiesDeposited)} commodities deposited`}
              >
                <div
                  className="w-full bg-status-complete/70"
                  style={{ height: `${Math.max(3, Math.round(((s.commoditiesDeposited ?? 0) / max) * 70))}px` }}
                />
                <span className="whitespace-nowrap font-mono-tabular text-micro text-ink-tertiary">
                  {formatDay(s.recordedAt.slice(0, 10))}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function ColonyCard({ colony }: { colony: ColonyTimeline }) {
  const [showDaily, setShowDaily] = useState(false);
  return (
    <section className="border border-hairline bg-surface-panel">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-2.5">
        <h3 className="text-sm font-semibold text-ink">{colonyLabel(colony)}</h3>
        <div className="flex flex-wrap gap-1.5 font-mono-tabular text-micro">
          <span className="border border-hairline bg-surface-canvas px-2 py-0.5 text-ink-secondary">
            Claim:{" "}
            <span className={colony.claimKnown ? "text-accent-hi" : "text-status-active"}>
              {colony.claimKnown ? formatWhen(colony.claimAt) : "claim date unknown"}
            </span>
          </span>
          <span className="border border-hairline bg-surface-canvas px-2 py-0.5 text-ink-secondary">
            Beacon: <span className="text-accent-hi">{formatWhen(colony.beaconAt)}</span>
          </span>
          <span className="border border-hairline bg-surface-canvas px-2 py-0.5 text-ink-secondary">
            Contributed: <span className="text-ink">{formatInt(colony.contributedTons)} t</span>
          </span>
        </div>
      </header>

      <div className="grid gap-4 p-4 lg:grid-cols-2">
        <div>
          <h4 className="mb-1 font-mono-tabular text-micro uppercase tracking-wider text-ink-tertiary">Milestones</h4>
          {colony.milestones.length === 0 ? (
            <p className="text-xs text-ink-tertiary">No claim, beacon or depot milestones recorded.</p>
          ) : (
            <ol className="divide-y divide-hairline">
              {colony.milestones.map((m, i) => (
                <MilestoneRow key={`${m.kind}-${m.marketId ?? "x"}-${m.timestamp}-${i}`} m={m} />
              ))}
            </ol>
          )}
        </div>

        <div className="space-y-4">
          <div>
            <h4 className="mb-1 font-mono-tabular text-micro uppercase tracking-wider text-ink-tertiary">
              Depots ({colony.depots.length})
            </h4>
            {colony.depots.length === 0 ? (
              <p className="text-xs text-ink-tertiary">No depots tracked in this system.</p>
            ) : (
              <table className="w-full font-mono-tabular text-caption">
                <thead className="text-left text-micro uppercase text-ink-tertiary">
                  <tr>
                    <th className="py-1 pr-2 font-normal">Depot</th>
                    <th className="py-1 pr-2 font-normal">First seen</th>
                    <th className="py-1 pr-2 font-normal">Progress</th>
                    <th className="py-1 pr-2 font-normal">Finished</th>
                    <th className="py-1 text-right font-normal">Your tons</th>
                  </tr>
                </thead>
                <tbody>
                  {colony.depots.map((d) => (
                    <tr key={d.marketId} className="border-t border-hairline text-ink">
                      <td className="py-1 pr-2">{d.stationName || `Depot #${d.marketId}`}</td>
                      <td className="py-1 pr-2 text-ink-secondary">{formatWhen(d.firstSeenAt)}</td>
                      <td className="py-1 pr-2">
                        {d.failed ? (
                          <span className="text-status-warning">failed</span>
                        ) : d.complete ? (
                          <span className="text-status-complete">complete</span>
                        ) : (
                          `${Math.round((d.progress ?? 0) * 100)}%`
                        )}
                      </td>
                      <td className="py-1 pr-2 text-ink-secondary">{formatWhen(d.failedAt ?? d.completedAt)}</td>
                      <td className="py-1 text-right">{formatInt(d.contributedTons)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div>
            <h4 className="mb-1 font-mono-tabular text-micro uppercase tracking-wider text-ink-tertiary">
              Contributions per day
            </h4>
            <ContributionCurve colony={colony} />
          </div>
        </div>
      </div>

      {colony.commodityTotals.length > 0 && (
        <div className="border-t border-hairline px-4 py-3">
          <h4 className="mb-2 font-mono-tabular text-micro uppercase tracking-wider text-ink-tertiary">
            Commodities contributed
          </h4>
          <div className="flex flex-wrap gap-1.5 font-mono-tabular text-micro">
            {colony.commodityTotals.map((c) => (
              <span key={c.commoditySymbol} className="border border-hairline bg-surface-canvas px-2 py-0.5 text-ink">
                {c.commodityName} <span className="text-accent-hi">{formatInt(c.amount)} t</span>
                <span className="text-ink-tertiary"> · {c.contributionCount}x</span>
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowDaily((v) => !v)}
            className="mt-2 cursor-pointer font-mono-tabular text-micro uppercase tracking-wider text-accent-hi hover:underline"
          >
            {showDaily ? "Hide daily breakdown" : "Show daily breakdown"}
          </button>
          {showDaily && (
            <table className="mt-2 w-full font-mono-tabular text-caption">
              <thead className="text-left text-micro uppercase text-ink-tertiary">
                <tr>
                  <th className="py-1 pr-2 font-normal">Day (UTC)</th>
                  <th className="py-1 pr-2 font-normal">Commodity</th>
                  <th className="py-1 pr-2 text-right font-normal">Tons</th>
                  <th className="py-1 text-right font-normal">Entries</th>
                </tr>
              </thead>
              <tbody>
                {colony.dailyContributions.map((d) => (
                  <tr key={`${d.day}-${d.commoditySymbol}`} className="border-t border-hairline text-ink">
                    <td className="py-1 pr-2 text-ink-secondary">{d.day}</td>
                    <td className="py-1 pr-2">{d.commodityName}</td>
                    <td className="py-1 pr-2 text-right">{formatInt(d.amount)}</td>
                    <td className="py-1 text-right">{d.contributionCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}

/** Plan 45: per-colony colonization timeline. Local SQLite only. */
export function ConstructionTimelineTab() {
  const [timeline, setTimeline] = useState<ColonizationTimeline>(EMPTY_TIMELINE);
  const [selected, setSelected] = useState<string>("all");
  const [loading, setLoading] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getColonizationTimeline(null);
      setTimeline(data ?? EMPTY_TIMELINE);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    if (!isTauriRuntime()) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    for (const evt of ["journal://updated", "depot://updated"]) {
      listen(evt, () => {
        void load();
      })
        .then((fn) => {
          if (disposed) fn();
          else unlisteners.push(fn);
        })
        .catch(() => undefined);
    }
    return () => {
      disposed = true;
      for (const fn of unlisteners) fn();
    };
  }, [load]);

  const rebuild = async () => {
    setRebuilding(true);
    try {
      await backfillColonizationTimeline();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRebuilding(false);
    }
  };

  const colonies = timeline.colonies;
  const visible = colonies.filter((c, i) => selected === "all" || colonyKey(c, i) === selected);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <History className="h-4 w-4 text-accent" />
          <span className="text-sm font-semibold text-ink">Colonization Timeline</span>
          <span className="font-mono-tabular text-micro text-ink-tertiary">
            Claim → beacon → depot → contributions → completion · local journals only
          </span>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="border border-hairline bg-surface-canvas px-2 py-1 font-mono-tabular text-caption text-ink"
          >
            <option value="all">All colonies</option>
            {colonies.map((c, i) => (
              <option key={colonyKey(c, i)} value={colonyKey(c, i)}>
                {colonyLabel(c)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void rebuild()}
            disabled={rebuilding}
            className="inline-flex cursor-pointer items-center gap-1.5 border border-accent/60 bg-accent/15 px-2.5 py-1 font-mono-tabular text-micro uppercase tracking-wider text-accent-hi hover:bg-accent/25 disabled:opacity-50"
            title="Rebuild the timeline from every journal on disk. Only timeline tables are rewritten."
          >
            <RefreshCw className={`h-3 w-3 ${rebuilding ? "animate-spin" : ""}`} />
            Rebuild from journals
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-status-critical/50 bg-status-critical/12 px-3 py-2 text-xs text-status-warning">{error}</div>
      )}

      {!isTauriRuntime() && (
        <div className="border border-hairline bg-surface-canvas px-3 py-2 text-xs text-ink-secondary">
          Timeline data comes from the local desktop database and is not available in the browser preview.
        </div>
      )}

      {loading && colonies.length === 0 && !error && (
        <p className="text-xs text-ink-tertiary">Loading timeline…</p>
      )}

      {!loading && colonies.length === 0 && isTauriRuntime() && !error && (
        <p className="text-xs text-ink-tertiary">
          No colonization milestones yet. Claims, beacons and depot activity appear here as journals are read.
        </p>
      )}

      {visible.map((c, i) => (
        <ColonyCard key={colonyKey(c, i)} colony={c} />
      ))}

      <BankCurve snapshots={timeline.bankSnapshots} />
    </div>
  );
}
