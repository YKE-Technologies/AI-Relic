import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Award, RefreshCw } from "lucide-react";
import { backfillCareer, getCareerSummary, isTauriRuntime } from "../../lib/ipc";
import type { CareerCategory, CareerField, CareerSummary } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

/**
 * Plan 46: Commander Career Dashboard.
 * Reads journal lifetime statistics (Statistics, Rank, Progress, Reputation, SquadronStartup)
 * from local SQLite. Local only; no network.
 * variant "full"    -> Profile (my profile) Career section
 * variant "compact" -> Dashboard summary card
 */

function compactNumber(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e9) return sign + (abs / 1e9).toFixed(2) + " B";
  if (abs >= 1e6) return sign + (abs / 1e6).toFixed(2) + " M";
  if (abs >= 1e5) return sign + (abs / 1e3).toFixed(1) + " K";
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function formatValue(f: { value?: number | null; text?: string | null; unit: string }): string {
  if (f.value == null) return f.text ?? "--";
  if (f.unit === "s") {
    const h = f.value / 3600;
    return h >= 1 ? h.toLocaleString(undefined, { maximumFractionDigits: 1 }) + " h" : Math.round(f.value / 60) + " min";
  }
  const base = f.unit === "cr" || Math.abs(f.value) >= 1e5 ? compactNumber(f.value) : f.value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (f.unit === "cr") return base + " cr";
  if (f.unit === "ly") return base + " ly";
  return base;
}

function formatDelta(d: number | null | undefined, unit: string): string | null {
  if (d == null || d === 0) return d === 0 ? "±0" : null;
  const sign = d > 0 ? "+" : "-";
  const abs = Math.abs(d);
  if (unit === "s") return sign + (abs / 3600).toLocaleString(undefined, { maximumFractionDigits: 1 }) + " h";
  const body = abs >= 1e5 ? compactNumber(abs) : abs.toLocaleString(undefined, { maximumFractionDigits: 2 });
  return sign + body + (unit === "cr" ? " cr" : unit === "ly" ? " ly" : "");
}

function deltaTone(d: number | null | undefined): string {
  if (d == null || d === 0) return "text-ink-tertiary";
  return d > 0 ? "text-status-complete" : "text-status-warning";
}

function when(ts?: string | null): string {
  if (!ts) return "--";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function useCareer(since: string | null) {
  const [summary, setSummary] = useState<CareerSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await getCareerSummary(since);
      setSummary(s);
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, [since]);

  useEffect(() => {
    void load();
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;
    listen("journal://updated", () => {
      void load();
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [load]);

  return { summary, error, reload: load };
}

function humanizeCareerLabel(raw: string): string {
  const cleaned = raw
    .replace(/^FLEETCARRIER[\s_]+/i, "")
    .replace(/^TG[\s_]+ENCOUNTER[\s_]+/i, "")
    .replace(/^Squadron\s+Bank\s+/i, "Bank ")
    .replace(/^Squadron\s+Leaderboard\s+/i, "Leaderboard: ")
    .replace(/highestcontribution/gi, "Peak")
    .replace(/operationscore/gi, "Ops Score")
    .replace(/^Planets\s+Scanned\s+To\s+Level\s*(\d+)/i, "Scanned (Lvl $1)")
    .replace(/^Total\s+Hyperspace\s+Distance$/i, "Hyperspace Distance")
    .replace(/^Total\s+Hyperspace\s+Jumps$/i, "Hyperspace Jumps")
    .replace(/^Greatest\s+Distance\s+From\s+Start$/i, "Farthest From Start")
    .replace(/^On\s+Foot\s+Distance\s+Travelled$/i, "On-Foot Distance")
    .replace(/^Shuttle\s+Distance\s+Travelled$/i, "Shuttle Distance")
    .replace(/^Highest\s+Single\s+Transaction$/i, "Largest Transaction")
    .replace(/^TOTAL\s+LAST\s+SHIP$/i, "Last Ship")
    .replace(/^TOTAL\s+LAST\s+SYSTEM$/i, "Last System")
    .replace(/^TOTAL\s+LAST\s+TIMESTAMP$/i, "Last Seen")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/^[A-Z0-9\s]+$/.test(cleaned)) {
    return cleaned
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return cleaned.replace(/\b(aegis|bgs|cqc)\b/gi, (m) => m.toUpperCase()).replace(
    /^Leaderboard:\s+([a-z])/,
    (_, ch: string) => `Leaderboard: ${ch.toUpperCase()}`
  );
}

function CategoryCard({ cat, showDelta }: { cat: CareerCategory; showDelta: boolean }) {
  return (
    <div className="bg-surface-canvas border border-hairline p-3 space-y-2">
      <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">{cat.label}</div>
      <div className="space-y-1">
        {cat.fields.map((f: CareerField) => {
          const d = showDelta ? formatDelta(f.delta, f.unit) : null;
          const displayLabel = humanizeCareerLabel(f.label);
          return (
            <div key={f.key} className="flex items-baseline justify-between gap-2 text-caption">
              <span className="text-ink-secondary truncate" title={f.label}>
                {displayLabel}
              </span>
              <span className="flex items-baseline gap-1.5 shrink-0">
                <span className="text-ink">{formatValue(f)}</span>
                {d && <span className={"text-micro " + deltaTone(f.delta)}>{d}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CareerDashboardPanel({ variant = "full" }: { variant?: "full" | "compact" }) {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const [showDelta, setShowDelta] = useState(true);
  const [since, setSince] = useState<string>("");
  const [showMinor, setShowMinor] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const { summary, error, reload } = useCareer(variant === "full" && since ? since : null);

  if (variant === "compact") {
    const h = summary?.headline;
    const delta = (d?: number | null) => {
      const t = formatDelta(d, "");
      return t ? <span className={"ml-1 text-micro " + deltaTone(d)}>{t}</span> : null;
    };
    return (
      <div className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs uppercase tracking-[0.14em] text-ink inline-flex items-center gap-2">
            <Award className="w-3.5 h-3.5 text-status-active" />
            Commander Career
          </span>
          <button
            type="button"
            onClick={() => setActiveView("profile")}
            className="text-caption uppercase text-accent-hi hover:underline cursor-pointer"
          >
            Profile
          </button>
        </div>
        {!summary?.hasData ? (
          <div className="text-caption text-ink-secondary">
            No journal lifetime statistics recorded yet. They are written by Elite Dangerous at session start.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 text-caption">
            <div className="bg-surface-canvas border border-hairline p-2.5">
              <div className="text-micro uppercase text-ink-secondary">Systems visited</div>
              <div className="text-sm text-ink">
                {h?.systemsVisited != null ? h.systemsVisited.toLocaleString() : "--"}
                {delta(h?.systemsVisitedDelta)}
              </div>
            </div>
            <div className="bg-surface-canvas border border-hairline p-2.5">
              <div className="text-micro uppercase text-ink-secondary">Distance travelled</div>
              <div className="text-sm text-ink">
                {h?.distanceTravelledLy != null ? compactNumber(h.distanceTravelledLy) + " ly" : "--"}
                {delta(h?.distanceTravelledLyDelta)}
              </div>
            </div>
            <div className="bg-surface-canvas border border-hairline p-2.5">
              <div className="text-micro uppercase text-ink-secondary">Exobiology species</div>
              <div className="text-sm text-ink">
                {h?.exobiologySpecies != null ? h.exobiologySpecies.toLocaleString() : "--"}
                {delta(h?.exobiologySpeciesDelta)}
              </div>
            </div>
            <div className="bg-surface-canvas border border-hairline p-2.5">
              <div className="text-micro uppercase text-ink-secondary">Squadron rank</div>
              <div className="text-sm text-ink truncate">
                {summary.squadron?.currentRankName ?? "--"}
                {summary.squadron?.squadronName ? (
                  <span className="text-micro text-ink-secondary"> · {summary.squadron.squadronName}</span>
                ) : null}
              </div>
            </div>
          </div>
        )}
        <div className="text-micro text-ink-secondary">Journal lifetime stats · deltas vs previous session start</div>
      </div>
    );
  }

  const primary = summary?.categories.filter((c) => c.group === "primary") ?? [];
  const minor = summary?.categories.filter((c) => c.group !== "primary") ?? [];
  const baselineLabel =
    summary?.baseline === "since"
      ? "since " + when(summary.baselineAt)
      : "vs previous session start" + (summary?.baselineAt ? " (" + when(summary.baselineAt) + ")" : "");

  const rebuild = async () => {
    setRebuilding(true);
    try {
      await backfillCareer();
      await reload();
    } catch (e) {
      console.error(e);
    } finally {
      setRebuilding(false);
    }
  };

  return (
    <section className="bg-surface-panel border border-hairline p-4 space-y-4 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs uppercase tracking-[0.14em] text-ink inline-flex items-center gap-2">
            <Award className="w-3.5 h-3.5 text-status-active" />
            Career
          </div>
          <div className="text-micro text-ink-secondary mt-0.5">
            Source: journal lifetime stats (Statistics, Rank, Progress, Reputation, SquadronStartup). Updated at each session start.
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-micro uppercase">
          <button
            type="button"
            onClick={() => setShowDelta((v) => !v)}
            className={
              "px-2 py-1 border cursor-pointer " +
              (showDelta ? "border-accent/60 bg-accent/15 text-accent-hi" : "border-hairline text-ink-secondary")
            }
          >
            Deltas {showDelta ? "on" : "off"}
          </button>
          <label className="flex items-center gap-1 text-ink-secondary normal-case">
            Baseline
            <input
              type="date"
              value={since}
              onChange={(e) => setSince(e.target.value)}
              className="bg-surface-canvas border border-hairline text-ink px-1.5 py-0.5 text-micro"
            />
            {since && (
              <button type="button" onClick={() => setSince("")} className="text-accent-hi cursor-pointer">
                reset
              </button>
            )}
          </label>
          <button
            type="button"
            onClick={() => void rebuild()}
            disabled={rebuilding}
            className="px-2 py-1 border border-hairline text-ink-secondary hover:text-ink cursor-pointer inline-flex items-center gap-1 disabled:opacity-40"
          >
            <RefreshCw className={"w-3 h-3 " + (rebuilding ? "animate-spin" : "")} />
            Rebuild
          </button>
        </div>
      </div>

      {error && <div className="text-caption text-status-warning">{error}</div>}

      {!summary?.hasData ? (
        <div className="p-3 bg-surface-canvas border border-hairline text-caption text-ink-secondary">
          No journal lifetime statistics recorded yet. Elite Dangerous writes them at session start; use Rebuild to scan existing journals.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-micro text-ink-secondary">
            <span>
              Latest snapshot: <span className="text-ink">{when(summary.latestStatisticsAt)}</span>
            </span>
            <span>
              Sessions recorded: <span className="text-ink">{summary.sessionCount}</span>
            </span>
            {showDelta && (
              <span>
                Delta baseline: <span className="text-ink">{baselineLabel}</span>
              </span>
            )}
          </div>

          {summary.ranks.length > 0 && (
            <div className="space-y-2">
              <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">Ranks</div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {summary.ranks.map((r) => (
                  <div key={r.key} className="bg-surface-canvas border border-hairline p-2.5 space-y-1">
                    <div className="text-micro uppercase text-ink-secondary">{r.label}</div>
                    <div className="text-body-sm text-ink flex items-baseline justify-between gap-1">
                      <span>{r.rankName}</span>
                      {showDelta && r.rankDelta != null && r.rankDelta !== 0 && (
                        <span className={"text-micro " + deltaTone(r.rankDelta)}>{formatDelta(r.rankDelta, "")}</span>
                      )}
                    </div>
                    <div className="h-1 bg-surface-elevated overflow-hidden">
                      <div
                        className="h-full bg-accent/80"
                        style={{ width: Math.max(0, Math.min(100, r.progress ?? 0)) + "%" }}
                      />
                    </div>
                    <div className="text-micro text-ink-tertiary flex justify-between">
                      <span>{r.progress != null ? r.progress + "% to next" : "--"}</span>
                      {showDelta && r.progressDelta != null && r.progressDelta !== 0 && (
                        <span className={deltaTone(r.progressDelta)}>{formatDelta(r.progressDelta, "")}%</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {summary.reputation.length > 0 && (
              <div className="space-y-2">
                <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">Superpower reputation</div>
                <div className="grid grid-cols-2 gap-2">
                  {summary.reputation.map((r) => (
                    <div key={r.key} className="bg-surface-canvas border border-hairline p-2.5">
                      <div className="text-micro uppercase text-ink-secondary">{r.key}</div>
                      <div className="text-body-sm text-ink">
                        {r.value != null ? r.value.toFixed(1) + "%" : "--"}
                        {showDelta && r.delta != null && r.delta !== 0 && (
                          <span className={"ml-1 text-micro " + deltaTone(r.delta)}>
                            {(r.delta > 0 ? "+" : "") + r.delta.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-2">
              <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">Squadron standing</div>
              <div className="bg-surface-canvas border border-hairline p-2.5 space-y-1 text-caption">
                <div className="flex justify-between gap-2">
                  <span className="text-ink-secondary">Squadron</span>
                  <span className="text-ink">{summary.squadron?.squadronName ?? "--"}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-secondary">Squadron rank</span>
                  <span className="text-status-active">{summary.squadron?.currentRankName ?? "--"}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-ink-secondary">Bank credits deposited (cumulative)</span>
                  <span className="text-ink">
                    {summary.squadronBankLatest?.creditsDeposited != null
                      ? compactNumber(summary.squadronBankLatest.creditsDeposited) + " cr"
                      : "--"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveView("economy")}
                  className="text-micro uppercase text-accent-hi hover:underline cursor-pointer"
                >
                  Open Squadron Bank &amp; Credits ledger
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {primary.map((c) => (
              <CategoryCard key={c.key} cat={c} showDelta={showDelta} />
            ))}
          </div>

          {minor.length > 0 && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowMinor((v) => !v)}
                className="text-micro uppercase tracking-[0.14em] text-accent-hi hover:underline cursor-pointer"
              >
                {showMinor ? "Hide" : "Show"} other categories ({minor.length})
              </button>
              {showMinor && (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {minor.map((c) => (
                    <CategoryCard key={c.key} cat={c} showDelta={showDelta} />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
