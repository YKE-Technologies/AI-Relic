import { BarChart3, Layers, TrendingUp } from "lucide-react";
import { shortBodyLabel } from "../../lib/orbital/bodyLabel";
import { economyColor } from "../economy/StationEconomiesPanel";

export interface TrajectoryPoint {
  id: string;
  label: string;
  title: string;
  t2: number;
  t3: number;
  canAfford: boolean;
  tons: number;
  trips: number;
  status: "now" | "active" | "planned";
}

export interface ClusterSlotStat {
  id: string;
  label: string;
  built: number;
  planned: number;
  total: number;
}

export interface EconomySlice {
  economy: string;
  sharePct: number;
}

interface PlanningVisualsStripProps {
  trajectory: TrajectoryPoint[];
  clusterStats: ClusterSlotStat[];
  selectedBodyName: string;
  systemName?: string;
  economyMix: EconomySlice[];
  t2UnlockThreshold?: number;
  onSelectCluster?: (clusterId: string) => void;
}

export function PlanningVisualsStrip({
  trajectory,
  clusterStats,
  selectedBodyName,
  systemName = "HIP 88323",
  economyMix,
  t2UnlockThreshold = 3,
  onSelectCluster,
}: PlanningVisualsStripProps) {
  const visibleTrajectory =
    trajectory.length > 12 ? trajectory.slice(0, 12) : trajectory;
  const maxT2 = Math.max(
    t2UnlockThreshold + 1,
    ...visibleTrajectory.map((pt) => Math.max(0, pt.t2))
  );
  const minT2 = Math.min(0, ...visibleTrajectory.map((pt) => pt.t2));
  const spanT2 = Math.max(1, maxT2 - minT2);

  const queuedBuilds = trajectory.filter((pt) => pt.status !== "now");
  const maxTons = Math.max(1000, ...queuedBuilds.map((b) => b.tons));

  // SVG dimensions for the Point Trajectory bar chart
  const svgW = 320;
  const svgH = 128;
  const padL = 24;
  const padR = 10;
  const padT = 18;
  const padB = 26;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const yFor = (val: number) => padT + ((maxT2 - val) / spanT2) * plotH;
  const zeroY = yFor(0);
  const unlockY = yFor(t2UnlockThreshold);

  return (
    <section className="grid grid-cols-1 xl:grid-cols-3 gap-3.5 font-mono-tabular">
      {/* Chart 1: T2 Point Trajectory Bar Chart */}
      <div className="bg-surface-panel border border-hairline p-3.5 flex flex-col justify-between gap-2">
        <div className="flex items-center justify-between gap-2 text-micro uppercase tracking-[0.14em] text-ink">
          <span className="inline-flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-status-complete" />
            <span>T2 Point Trajectory</span>
          </span>
          <span className="text-ink-secondary">
            {trajectory.length > 12
              ? `Next 11 of ${queuedBuilds.length} · Unlock ${t2UnlockThreshold} T2`
              : `Unlock Line: ${t2UnlockThreshold} T2`}
          </span>
        </div>

        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-32 block select-none"
          role="img"
          aria-label="Tier 2 construction point trajectory across queued builds"
        >
          {/* Baseline 0 line */}
          <line
            x1={padL}
            y1={zeroY}
            x2={svgW - padR}
            y2={zeroY}
            stroke="#32394B"
            strokeWidth="1"
          />
          <text
            x={padL - 5}
            y={zeroY + 3}
            textAnchor="end"
            fill="#656E85"
            fontSize="8.5"
          >
            0
          </text>

          {/* Dashed Unlock Threshold Line (e.g. 3 T2 for Coriolis) */}
          <line
            x1={padL}
            y1={unlockY}
            x2={svgW - padR}
            y2={unlockY}
            stroke="#3B9EFF"
            strokeWidth="1"
            strokeDasharray="3 3"
            opacity="0.8"
          />
          <text
            x={padL - 5}
            y={unlockY + 3}
            textAnchor="end"
            fill="#6CC6FF"
            fontSize="8.5"
          >
            {t2UnlockThreshold}
          </text>

          {/* Bars */}
          {visibleTrajectory.map((pt, idx) => {
            const slotW = plotW / Math.max(1, visibleTrajectory.length);
            const barW = Math.min(34, Math.max(10, slotW * 0.56));
            const x = padL + idx * slotW + (slotW - barW) / 2;
            const valY = yFor(pt.t2);
            const topY = Math.min(zeroY, valY);
            const h = Math.max(3, Math.abs(zeroY - valY));
            const fill =
              pt.status === "now"
                ? "#3B9EFF"
                : !pt.canAfford || pt.t2 < 0
                  ? "#D93848"
                  : "#4FB39A";
            return (
              <g key={pt.id}>
                <title>{`${pt.title}: ${pt.t2} T2 · ${pt.t3} T3`}</title>
                <rect
                  x={x}
                  y={topY}
                  width={barW}
                  height={h}
                  fill={fill}
                  fillOpacity={pt.status === "now" ? 0.85 : 0.78}
                  stroke={fill}
                  strokeWidth="1"
                />
                <text
                  x={x + barW / 2}
                  y={pt.t2 >= 0 ? topY - 4 : topY + h + 10}
                  textAnchor="middle"
                  fill="#EDF2FA"
                  fontSize="9.5"
                  fontWeight="600"
                >
                  {pt.t2}
                </text>
                <text
                  x={x + barW / 2}
                  y={svgH - 6}
                  textAnchor="middle"
                  fill="#8B93A7"
                  fontSize="8.5"
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="flex items-center justify-between text-micro text-ink-tertiary border-t border-hairline pt-1.5">
          <span>Blue: In-Game Bank</span>
          <span>Green: Ready</span>
          <span>Red: Locked</span>
        </div>
      </div>

      {/* Chart 2: Cluster Slot Saturation Stacked Bars */}
      <div className="bg-surface-panel border border-hairline p-3.5 flex flex-col justify-between gap-2">
        <div className="flex items-center justify-between gap-2 text-micro uppercase tracking-[0.14em] text-ink">
          <span className="inline-flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-accent" />
            <span>{systemName} Slot Saturation</span>
          </span>
          <span className="text-ink-secondary">Orbital + Surface</span>
        </div>

        <div className="space-y-2.5 my-auto py-1">
          {clusterStats.map((c) => {
            const total = Math.max(1, c.total);
            const builtPct = Math.min(100, (c.built / total) * 100);
            const plannedPct = Math.min(
              100 - builtPct,
              (c.planned / total) * 100
            );
            const open = Math.max(0, c.total - c.built - c.planned);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCluster?.(c.id)}
                className="w-full text-left space-y-1 group cursor-pointer"
              >
                <div className="flex items-center justify-between text-micro">
                  <span className="text-ink group-hover:text-accent-hi transition-colors">
                    {c.label}
                  </span>
                  <span className="text-ink-secondary">
                    <span className="text-status-complete">{c.built}</span> built ·{" "}
                    <span className="text-accent-hi">{c.planned}</span> plan ·{" "}
                    <span className="text-ink">{open}</span> open /{" "}
                    {c.total}
                  </span>
                </div>
                <div className="h-2.5 w-full bg-surface-canvas border border-hairline flex overflow-hidden">
                  {builtPct > 0 && (
                    <div
                      style={{ width: `${builtPct}%` }}
                      className="h-full bg-status-complete"
                    />
                  )}
                  {plannedPct > 0 && (
                    <div
                      style={{ width: `${plannedPct}%` }}
                      className="h-full bg-accent"
                    />
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-micro text-ink-tertiary border-t border-hairline pt-1.5">
          <span>Green: Built</span>
          <span>Blue: Planned</span>
          <span>Dark: Open Slots</span>
        </div>
      </div>

      {/* Chart 3: Queued Build Tonnage Bars + Selected Body Economy Mix */}
      <div className="bg-surface-panel border border-hairline p-3.5 flex flex-col justify-between gap-2.5">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-micro uppercase tracking-[0.14em] text-ink">
            <span className="inline-flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-status-active" />
              <span>Queued Haul Tonnage</span>
            </span>
            <span className="text-ink-secondary">{queuedBuilds.length} builds</span>
          </div>

          {queuedBuilds.length === 0 ? (
            <div className="text-micro text-ink-tertiary py-2">
              Queue a build below to compare haul tonnage &amp; trip counts.
            </div>
          ) : (
            <div className="space-y-1.5">
              {queuedBuilds.slice(0, 4).map((b) => {
                const pct = Math.max(4, Math.round((b.tons / maxTons) * 100));
                const barCls = !b.canAfford
                  ? "bg-status-critical"
                  : b.status === "active"
                    ? "bg-status-active"
                    : "bg-status-complete";
                return (
                  <div key={b.id} className="space-y-0.5">
                    <div className="flex items-center justify-between text-micro gap-2">
                      <span className="text-ink truncate">
                        {b.label} {b.title}
                      </span>
                      <span className="text-ink-secondary shrink-0">
                        {(b.tons / 1000).toFixed(1)}k t · {b.trips}r
                      </span>
                    </div>
                    <div className="h-2 w-full bg-surface-canvas border border-hairline overflow-hidden">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full ${barCls}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Body Predicted Economy Stacked Bar */}
        <div className="border-t border-hairline pt-2 space-y-1.5">
          <div className="flex items-center justify-between text-micro uppercase text-ink-secondary">
            <span className="truncate">
              {shortBodyLabel(selectedBodyName, systemName)} Economy Mix
            </span>
            <span>Predicted</span>
          </div>
          {economyMix.length === 0 ? (
            <div className="text-micro text-ink-tertiary">No economy data</div>
          ) : (
            <>
              <div className="h-2.5 w-full bg-surface-canvas border border-hairline flex overflow-hidden">
                {economyMix.map((sl) => (
                  <div
                    key={sl.economy}
                    style={{
                      width: `${Math.max(2, sl.sharePct)}%`,
                      backgroundColor: economyColor(sl.economy),
                    }}
                    title={`${sl.economy}: ${Math.round(sl.sharePct)}%`}
                    className="h-full"
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-micro">
                {economyMix.slice(0, 4).map((sl) => (
                  <span
                    key={sl.economy}
                    className="inline-flex items-center gap-1 text-ink"
                  >
                    <span
                      className="w-2 h-2 inline-block shrink-0"
                      style={{ backgroundColor: economyColor(sl.economy) }}
                    />
                    <span>
                      {sl.economy} {Math.round(sl.sharePct)}%
                    </span>
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
