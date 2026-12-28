import { useMemo } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Flag,
  Swords,
  TrendingUp,
} from "lucide-react";
import { formatGalacticDayKey } from "../../lib/orbital/galacticTime";
import type { SystemBgsSnapshot } from "../../lib/types";
import {
  analyzeFactions,
  buildInfluenceSeries,
  classifyBgsStateTone,
} from "../../lib/status/factionsEconomy";

interface Props {
  bgs: SystemBgsSnapshot | null;
  history: SystemBgsSnapshot[];
  collapsed: boolean;
  onToggleCollapse: () => void;
}

const TONE_CLASSES: Record<"blue" | "teal" | "amber" | "crimson", string> = {
  blue: "border-accent/45 bg-accent/12 text-accent-hi",
  teal: "border-status-complete/45 bg-status-complete/12 text-status-complete",
  amber: "border-status-active/45 bg-status-active/12 text-status-active",
  crimson: "border-status-critical/45 bg-status-critical/15 text-status-warning",
};

const FACTION_PALETTE = [
  "#3B9EFF",
  "#4FB39A",
  "#D99B38",
  "#F04E5E",
  "#A78BFA",
  "#94A3B8",
];

export function MinorFactionsPanel({
  bgs,
  history,
  collapsed,
  onToggleCollapse,
}: Props) {
  const { factions, alerts } = useMemo(
    () => analyzeFactions(bgs, history),
    [bgs, history]
  );
  const series = useMemo(() => buildInfluenceSeries(history), [history]);
  const totalInf = useMemo(
    () => factions.reduce((acc, f) => acc + f.influencePct, 0) || 100,
    [factions]
  );

  return (
    <section className="bg-surface-panel border border-hairline">
      <button
        type="button"
        onClick={onToggleCollapse}
        className="w-full px-4 py-2.5 flex items-center justify-between border-b border-hairline hover:bg-surface-elevated/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.16em] text-ink">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
          )}
          <Flag className="w-3.5 h-3.5 text-accent-hi" />
          <span>Minor Factions &amp; Influence Distribution ({factions.length})</span>
        </div>
        <span className="text-micro font-mono-tabular text-ink-secondary">
          {history.length > 1
            ? `${history.length} daily ticks tracked`
            : history.length === 1
              ? "1 daily tick recorded"
              : "Awaiting journal"}
        </span>
      </button>

      {!collapsed && (
        <div className="p-3.5 space-y-3.5">
          {/* 100% Stacked Political Control Bar */}
          {factions.length > 0 && (
            <div className="bg-surface-canvas border border-hairline p-3 space-y-2 font-mono-tabular">
              <div className="flex flex-wrap items-center justify-between gap-2 text-micro uppercase tracking-wider text-ink-secondary">
                <span>System Political Share (100% Influence Distribution)</span>
                <span className="text-micro text-ink-tertiary">
                  Thresholds: Retreat 2.5% · Expansion 75%
                </span>
              </div>
              <div className="relative w-full h-3.5 bg-surface-elevated flex overflow-hidden border border-hairline">
                {factions.map((fac, idx) => {
                  const color = FACTION_PALETTE[idx % FACTION_PALETTE.length];
                  const widthPct = (fac.influencePct / totalInf) * 100;
                  return (
                    <div
                      key={fac.name}
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: color,
                      }}
                      className="h-full border-r border-hairline/70 last:border-r-0 transition-all"
                      title={`${fac.name}: ${fac.influencePct.toFixed(1)}%`}
                    />
                  );
                })}
                {/* Subtle 75% Expansion marker */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-px bg-ink/45"
                  style={{ left: "75%" }}
                  title="75% Expansion Trigger"
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-micro">
                {factions.map((fac, idx) => {
                  const color = FACTION_PALETTE[idx % FACTION_PALETTE.length];
                  return (
                    <span
                      key={fac.name}
                      className="inline-flex items-center gap-1.5 text-ink"
                    >
                      <span
                        className="w-2 h-2 shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <span className={fac.isControlling ? "text-ink font-semibold" : ""}>
                        {fac.name}
                      </span>
                      <span className="text-ink-secondary">{fac.influencePct.toFixed(1)}%</span>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* BGS Alerts */}
          {alerts.length > 0 && (
            <div className="space-y-1.5">
              {alerts.map((alert, idx) => (
                <div
                  key={`${alert.code}-${idx}`}
                  className={`px-3 py-2 border text-caption font-mono-tabular flex items-start gap-2 ${
                    alert.severity === "critical"
                      ? "border-status-critical/55 bg-status-critical/12 text-status-warning"
                      : alert.severity === "warn"
                        ? "border-status-active/45 bg-status-active/10 text-status-active"
                        : "border-accent/45 bg-accent/10 text-accent-hi"
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold uppercase mr-1.5">
                      [{alert.code}]
                    </span>
                    <span className="text-ink">{alert.message}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Active Conflicts */}
          {(bgs?.conflicts?.length ?? 0) > 0 && (
            <div className="space-y-2">
              <div className="text-micro font-mono-tabular uppercase tracking-[0.15em] text-status-warning flex items-center gap-1.5">
                <Swords className="w-3.5 h-3.5" />
                <span>Active &amp; Pending Conflicts</span>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {bgs!.conflicts.map((c, idx) => (
                  <div
                    key={`${c.faction1.name}-${c.faction2.name}-${idx}`}
                    className="bg-surface-canvas border border-status-critical/45 p-3 font-mono-tabular space-y-2"
                  >
                    <div className="flex items-center justify-between text-micro uppercase">
                      <span className="text-status-warning font-semibold">
                        {c.warType}
                      </span>
                      <span className="text-ink-secondary">{c.status || "active"}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-caption">
                      <div className="space-y-0.5">
                        <div className="text-ink font-medium truncate">
                          {c.faction1.name}
                        </div>
                        <div className="text-micro text-accent-hi">
                          Won Days: {c.faction1.wonDays} / 4
                        </div>
                        {c.faction1.stake && (
                          <div className="text-micro text-ink-secondary truncate">
                            Stake: {c.faction1.stake}
                          </div>
                        )}
                      </div>
                      <div className="space-y-0.5 text-right">
                        <div className="text-ink font-medium truncate">
                          {c.faction2.name}
                        </div>
                        <div className="text-micro text-status-active">
                          Won Days: {c.faction2.wonDays} / 4
                        </div>
                        {c.faction2.stake && (
                          <div className="text-micro text-ink-secondary truncate">
                            Stake: {c.faction2.stake}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Ranked Minor Faction Rows */}
          {factions.length === 0 ? (
            <div className="bg-surface-canvas border border-hairline p-4 text-xs text-ink-secondary">
              No minor faction records loaded yet.
            </div>
          ) : (
            <div className="space-y-2">
              {factions.map((fac, idx) => {
                const color = FACTION_PALETTE[idx % FACTION_PALETTE.length];
                const barWidth = Math.max(1.5, Math.min(100, fac.influencePct));

                return (
                  <div
                    key={fac.name}
                    className={`bg-surface-canvas border px-3.5 py-2.5 space-y-2 ${
                      fac.isControlling
                        ? "border-accent/50"
                        : "border-hairline"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-micro font-mono-tabular text-ink-tertiary w-5">
                          #{idx + 1}
                        </span>
                        <span
                          className="w-2.5 h-2.5 shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-xs font-semibold text-ink truncate">
                          {fac.name}
                        </span>
                        {fac.tags.map((t) => (
                          <span
                            key={t.label}
                            className={`px-1.5 py-0.5 text-micro font-mono-tabular uppercase border ${TONE_CLASSES[t.tone]}`}
                          >
                            {t.label}
                          </span>
                        ))}
                      </div>

                      <div className="flex items-center gap-2.5 font-mono-tabular shrink-0">
                        {fac.deltaPct !== null && (
                          <span
                            className={`text-micro px-1.5 py-0.5 border ${
                              fac.deltaPct > 0
                                ? "border-status-complete/40 bg-status-complete/10 text-status-complete"
                                : fac.deltaPct < 0
                                  ? "border-status-critical/40 bg-status-critical/10 text-status-warning"
                                  : "border-hairline text-ink-tertiary"
                            }`}
                          >
                            {fac.deltaPct > 0
                              ? `+${fac.deltaPct.toFixed(1)}%`
                              : `${fac.deltaPct.toFixed(1)}%`}
                          </span>
                        )}
                        <span className="text-sm font-semibold text-ink w-14 text-right">
                          {fac.influencePct.toFixed(1)}%
                        </span>
                      </div>
                    </div>

                    {/* Calibrated Influence Bar with 2.5% Retreat & 75% Expansion ticks */}
                    <div className="relative w-full h-2 bg-surface-elevated overflow-hidden">
                      <div
                        className="h-full transition-all"
                        style={{
                          width: `${barWidth}%`,
                          backgroundColor: color,
                        }}
                      />
                      <div
                        className="pointer-events-none absolute top-0 bottom-0 w-px bg-status-critical/50"
                        style={{ left: "2.5%" }}
                        title="2.5% Retreat Risk"
                      />
                      <div
                        className="pointer-events-none absolute top-0 bottom-0 w-px bg-ink/30"
                        style={{ left: "75%" }}
                        title="75% Expansion Trigger"
                      />
                    </div>

                    {/* Metadata & States */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-micro font-mono-tabular">
                      <span className="text-ink-secondary">
                        {fac.government} · {fac.allegiance}
                        {fac.happiness ? ` · ${fac.happiness}` : ""}
                      </span>

                      <div className="flex flex-wrap items-center gap-1">
                        {fac.activeStates.length === 0 &&
                          fac.pendingStates.length === 0 &&
                          fac.recoveringStates.length === 0 && (
                            <span className="px-1.5 py-0.5 text-micro border border-hairline text-ink-tertiary">
                              {fac.factionState || "None"}
                            </span>
                          )}
                        {fac.activeStates.map((st) => (
                          <span
                            key={`act-${st}`}
                            className={`px-1.5 py-0.5 text-micro border ${
                              TONE_CLASSES[classifyBgsStateTone(st)]
                            }`}
                          >
                            Active: {st}
                          </span>
                        ))}
                        {fac.pendingStates.map((st) => (
                          <span
                            key={`pend-${st.state}`}
                            className="px-1.5 py-0.5 text-micro border border-status-active/40 bg-status-active/10 text-status-active"
                          >
                            Pending: {st.state}
                          </span>
                        ))}
                        {fac.recoveringStates.map((st) => (
                          <span
                            key={`rec-${st.state}`}
                            className="px-1.5 py-0.5 text-micro border border-hairline bg-surface-elevated text-ink-secondary"
                          >
                            Recovering: {st.state}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Multi-Day Influence History Chart */}
          {history.length >= 2 && series.length > 0 ? (
            <div className="bg-surface-canvas border border-hairline p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-micro font-mono-tabular uppercase tracking-[0.15em] text-ink-secondary flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-accent" />
                  <span>
                    Influence % Trend ({formatGalacticDayKey(history[0].dayKey)}{" "}
                    to{" "}
                    {formatGalacticDayKey(history[history.length - 1].dayKey)})
                  </span>
                </div>
                <div className="flex flex-wrap gap-3 text-micro font-mono-tabular">
                  {series.map((s, idx) => (
                    <span
                      key={s.factionName}
                      className="inline-flex items-center gap-1 text-ink"
                    >
                      <span
                        className="w-2 h-2 inline-block"
                        style={{
                          backgroundColor:
                            FACTION_PALETTE[idx % FACTION_PALETTE.length],
                        }}
                      />
                      {s.factionName}
                    </span>
                  ))}
                </div>
              </div>

              <svg
                viewBox="0 0 640 158"
                className="w-full h-40 overflow-visible"
                role="img"
                aria-label="Minor faction influence history"
              >
                {[0, 25, 50, 75, 100].map((tick) => {
                  const y = 128 - (tick / 100) * 114;
                  return (
                    <g key={tick}>
                      <line
                        x1="36"
                        y1={y}
                        x2="626"
                        y2={y}
                        stroke={tick === 75 ? "#3B9EFF44" : "#242936"}
                        strokeDasharray={tick === 75 ? "4 3" : undefined}
                        strokeWidth="1"
                      />
                      <text
                        x="30"
                        y={y + 3}
                        textAnchor="end"
                        fill="#5A6275"
                        fontSize="9"
                        fontFamily="monospace"
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                {/* X-Axis date ticks */}
                {[0, Math.floor((history.length - 1) / 2), history.length - 1]
                  .filter((v, i, a) => a.indexOf(v) === i)
                  .map((idx) => {
                    const denom = Math.max(1, history.length - 1);
                    const x = 40 + (idx / denom) * 582;
                    return (
                      <text
                        key={`x-${idx}`}
                        x={x}
                        y="148"
                        textAnchor={
                          idx === 0
                            ? "start"
                            : idx === history.length - 1
                              ? "end"
                              : "middle"
                        }
                        fill="#5A6275"
                        fontSize="9"
                        fontFamily="monospace"
                      >
                        {formatGalacticDayKey(history[idx].dayKey)}
                      </text>
                    );
                  })}

                {series.map((s, sIdx) => {
                  const color = FACTION_PALETTE[sIdx % FACTION_PALETTE.length];
                  const denom = Math.max(1, s.points.length - 1);
                  const pts = s.points
                    .map((p, i) => {
                      const x = 40 + (i / denom) * 582;
                      const y =
                        128 -
                        (Math.min(100, Math.max(0, p.influencePct)) / 100) * 114;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(" ");
                  return (
                    <g key={s.factionName}>
                      <polyline
                        fill="none"
                        stroke={color}
                        strokeWidth={s.isControlling ? "2.4" : "1.5"}
                        points={pts}
                      />
                      {s.points.map((p, i) => {
                        const x = 40 + (i / denom) * 582;
                        const y =
                          128 -
                          (Math.min(100, Math.max(0, p.influencePct)) / 100) * 114;
                        return (
                          <circle
                            key={`${s.factionName}-${p.dayKey}-${i}`}
                            cx={x}
                            cy={y}
                            r={s.isControlling ? "3" : "2.3"}
                            fill={color}
                          >
                            <title>{`${s.factionName} (${formatGalacticDayKey(p.dayKey)}): ${p.influencePct.toFixed(1)}%`}</title>
                          </circle>
                        );
                      })}
                    </g>
                  );
                })}
              </svg>
            </div>
          ) : (
            history.length === 1 && (
              <div className="bg-surface-canvas border border-hairline px-3 py-2 text-micro font-mono-tabular text-ink-secondary flex items-center gap-2">
                <TrendingUp className="w-3.5 h-3.5 text-ink-tertiary shrink-0" />
                <span>
                  1 daily BGS tick recorded (
                  {formatGalacticDayKey(history[0].dayKey)}). Multi-day
                  Influence trend lines appear automatically once 2+ UTC days of
                  HIP 88323 jumps or logins are captured.
                </span>
              </div>
            )
          )}
        </div>
      )}
    </section>
  );
}
