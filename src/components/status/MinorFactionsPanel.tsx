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
  blue: "border-[#3B9EFF]/45 bg-[#3B9EFF]/12 text-[#6CC6FF]",
  teal: "border-[#4FB39A]/45 bg-[#4FB39A]/12 text-[#4FB39A]",
  amber: "border-[#D99B38]/45 bg-[#D99B38]/12 text-[#F5C97B]",
  crimson: "border-[#D93848]/45 bg-[#D93848]/15 text-[#F04E5E]",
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
    <section className="bg-[#101218] border border-[#242936]">
      <button
        type="button"
        onClick={onToggleCollapse}
        className="w-full px-4 py-2.5 flex items-center justify-between border-b border-[#242936] hover:bg-[#161922]/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.16em] text-[#EDF2FA]">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
          )}
          <Flag className="w-3.5 h-3.5 text-[#6CC6FF]" />
          <span>Minor Factions &amp; Influence Distribution ({factions.length})</span>
        </div>
        <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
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
            <div className="bg-[#090A0D] border border-[#242936] p-3 space-y-2 font-mono-tabular">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-[#8B93A7]">
                <span>System Political Share (100% Influence Distribution)</span>
                <span className="text-[9px] text-[#5A6275]">
                  Thresholds: Retreat 2.5% · Expansion 75%
                </span>
              </div>
              <div className="relative w-full h-3.5 bg-[#161922] flex overflow-hidden border border-[#242936]">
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
                      className="h-full border-r border-[#090A0D]/70 last:border-r-0 transition-all"
                      title={`${fac.name}: ${fac.influencePct.toFixed(1)}%`}
                    />
                  );
                })}
                {/* Subtle 75% Expansion marker */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#EDF2FA]/45"
                  style={{ left: "75%" }}
                  title="75% Expansion Trigger"
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px]">
                {factions.map((fac, idx) => {
                  const color = FACTION_PALETTE[idx % FACTION_PALETTE.length];
                  return (
                    <span
                      key={fac.name}
                      className="inline-flex items-center gap-1.5 text-[#C4CAD6]"
                    >
                      <span
                        className="w-2 h-2 shrink-0"
                        style={{ backgroundColor: color }}
                      />
                      <span className={fac.isControlling ? "text-[#EDF2FA] font-semibold" : ""}>
                        {fac.name}
                      </span>
                      <span className="text-[#8B93A7]">{fac.influencePct.toFixed(1)}%</span>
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
                  className={`px-3 py-2 border text-[11px] font-mono-tabular flex items-start gap-2 ${
                    alert.severity === "critical"
                      ? "border-[#D93848]/55 bg-[#D93848]/12 text-[#F04E5E]"
                      : alert.severity === "warn"
                        ? "border-[#D99B38]/45 bg-[#D99B38]/10 text-[#F5C97B]"
                        : "border-[#3B9EFF]/45 bg-[#3B9EFF]/10 text-[#6CC6FF]"
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold uppercase mr-1.5">
                      [{alert.code}]
                    </span>
                    <span className="text-[#E6E8EE]">{alert.message}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Active Conflicts */}
          {(bgs?.conflicts?.length ?? 0) > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-mono-tabular uppercase tracking-[0.15em] text-[#F04E5E] flex items-center gap-1.5">
                <Swords className="w-3.5 h-3.5" />
                <span>Active &amp; Pending Conflicts</span>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {bgs!.conflicts.map((c, idx) => (
                  <div
                    key={`${c.faction1.name}-${c.faction2.name}-${idx}`}
                    className="bg-[#090A0D] border border-[#D93848]/45 p-3 font-mono-tabular space-y-2"
                  >
                    <div className="flex items-center justify-between text-[10px] uppercase">
                      <span className="text-[#F04E5E] font-semibold">
                        {c.warType}
                      </span>
                      <span className="text-[#8B93A7]">{c.status || "active"}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-[11px]">
                      <div className="space-y-0.5">
                        <div className="text-[#EDF2FA] font-medium truncate">
                          {c.faction1.name}
                        </div>
                        <div className="text-[10px] text-[#6CC6FF]">
                          Won Days: {c.faction1.wonDays} / 4
                        </div>
                        {c.faction1.stake && (
                          <div className="text-[9px] text-[#8B93A7] truncate">
                            Stake: {c.faction1.stake}
                          </div>
                        )}
                      </div>
                      <div className="space-y-0.5 text-right">
                        <div className="text-[#EDF2FA] font-medium truncate">
                          {c.faction2.name}
                        </div>
                        <div className="text-[10px] text-[#D99B38]">
                          Won Days: {c.faction2.wonDays} / 4
                        </div>
                        {c.faction2.stake && (
                          <div className="text-[9px] text-[#8B93A7] truncate">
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
            <div className="bg-[#090A0D] border border-[#242936] p-4 text-xs text-[#8B93A7]">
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
                    className={`bg-[#090A0D] border px-3.5 py-2.5 space-y-2 ${
                      fac.isControlling
                        ? "border-[#3B9EFF]/50"
                        : "border-[#242936]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-[10px] font-mono-tabular text-[#5A6275] w-5">
                          #{idx + 1}
                        </span>
                        <span
                          className="w-2.5 h-2.5 shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-xs font-semibold text-[#EDF2FA] truncate">
                          {fac.name}
                        </span>
                        {fac.tags.map((t) => (
                          <span
                            key={t.label}
                            className={`px-1.5 py-0.5 text-[9px] font-mono-tabular uppercase border ${TONE_CLASSES[t.tone]}`}
                          >
                            {t.label}
                          </span>
                        ))}
                      </div>

                      <div className="flex items-center gap-2.5 font-mono-tabular shrink-0">
                        {fac.deltaPct !== null && (
                          <span
                            className={`text-[10px] px-1.5 py-0.5 border ${
                              fac.deltaPct > 0
                                ? "border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[#4FB39A]"
                                : fac.deltaPct < 0
                                  ? "border-[#D93848]/40 bg-[#D93848]/10 text-[#F04E5E]"
                                  : "border-[#242936] text-[#5A6275]"
                            }`}
                          >
                            {fac.deltaPct > 0
                              ? `+${fac.deltaPct.toFixed(1)}%`
                              : `${fac.deltaPct.toFixed(1)}%`}
                          </span>
                        )}
                        <span className="text-sm font-semibold text-[#EDF2FA] w-14 text-right">
                          {fac.influencePct.toFixed(1)}%
                        </span>
                      </div>
                    </div>

                    {/* Calibrated Influence Bar with 2.5% Retreat & 75% Expansion ticks */}
                    <div className="relative w-full h-2 bg-[#161922] overflow-hidden">
                      <div
                        className="h-full transition-all"
                        style={{
                          width: `${barWidth}%`,
                          backgroundColor: color,
                        }}
                      />
                      <div
                        className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#D93848]/50"
                        style={{ left: "2.5%" }}
                        title="2.5% Retreat Risk"
                      />
                      <div
                        className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#EDF2FA]/30"
                        style={{ left: "75%" }}
                        title="75% Expansion Trigger"
                      />
                    </div>

                    {/* Metadata & States */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tabular">
                      <span className="text-[#8B93A7]">
                        {fac.government} · {fac.allegiance}
                        {fac.happiness ? ` · ${fac.happiness}` : ""}
                      </span>

                      <div className="flex flex-wrap items-center gap-1">
                        {fac.activeStates.length === 0 &&
                          fac.pendingStates.length === 0 &&
                          fac.recoveringStates.length === 0 && (
                            <span className="px-1.5 py-0.5 text-[9px] border border-[#242936] text-[#5A6275]">
                              {fac.factionState || "None"}
                            </span>
                          )}
                        {fac.activeStates.map((st) => (
                          <span
                            key={`act-${st}`}
                            className={`px-1.5 py-0.5 text-[9px] border ${
                              TONE_CLASSES[classifyBgsStateTone(st)]
                            }`}
                          >
                            Active: {st}
                          </span>
                        ))}
                        {fac.pendingStates.map((st) => (
                          <span
                            key={`pend-${st.state}`}
                            className="px-1.5 py-0.5 text-[9px] border border-[#D99B38]/40 bg-[#D99B38]/10 text-[#F5C97B]"
                          >
                            Pending: {st.state}
                          </span>
                        ))}
                        {fac.recoveringStates.map((st) => (
                          <span
                            key={`rec-${st.state}`}
                            className="px-1.5 py-0.5 text-[9px] border border-[#242936] bg-[#161922] text-[#8B93A7]"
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
            <div className="bg-[#090A0D] border border-[#242936] p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[10px] font-mono-tabular uppercase tracking-[0.15em] text-[#8B93A7] flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-[#3B9EFF]" />
                  <span>
                    Influence % Trend ({formatGalacticDayKey(history[0].dayKey)}{" "}
                    to{" "}
                    {formatGalacticDayKey(history[history.length - 1].dayKey)})
                  </span>
                </div>
                <div className="flex flex-wrap gap-3 text-[9px] font-mono-tabular">
                  {series.map((s, idx) => (
                    <span
                      key={s.factionName}
                      className="inline-flex items-center gap-1 text-[#C4CAD6]"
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
              <div className="bg-[#090A0D] border border-[#242936] px-3 py-2 text-[10px] font-mono-tabular text-[#8B93A7] flex items-center gap-2">
                <TrendingUp className="w-3.5 h-3.5 text-[#5A6275] shrink-0" />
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
