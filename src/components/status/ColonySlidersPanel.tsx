import { ChevronDown, ChevronRight, Sliders } from "lucide-react";
import type { ColonyStatSplit } from "../../lib/status/factionsEconomy";

interface Props {
  statSplit: ColonyStatSplit;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

const STAT_ROWS: Array<{
  key: keyof ColonyStatSplit["built"];
  label: string;
  target: number;
  hint: string;
}> = [
  {
    key: "developmentLevel",
    label: "Development Level",
    target: 20,
    hint: "Lifts new-colony commodity supply throttle (aim 15-20+)",
  },
  {
    key: "techLevel",
    label: "Tech Level",
    target: 20,
    hint: "Unlocks Shipyard, Outfitting tiers & high-grade modules",
  },
  {
    key: "wealth",
    label: "Wealth",
    target: 20,
    hint: "Boosts station demand & high-value commodity stock",
  },
  {
    key: "standardOfLiving",
    label: "Standard of Living",
    target: 20,
    hint: "Favors Boom / Investment states over Famine / Unrest",
  },
  {
    key: "security",
    label: "Security",
    target: 15,
    hint: "Positive buffer counters Lockdown & pirate raids",
  },
  {
    key: "population",
    label: "Population",
    target: 20,
    hint: "Expands market scale & BGS influence inertia",
  },
];

function formatSigned(val: number): string {
  if (val > 0) return `+${val}`;
  return `${val}`;
}

export function ColonySlidersPanel({
  statSplit,
  collapsed,
  onToggleCollapse,
}: Props) {
  return (
    <section className="relic-panel">
      <button
        type="button"
        onClick={onToggleCollapse}
        className="w-full px-4 py-3 flex items-center justify-between border-b border-[#262D3D] hover:bg-[#181D28]/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 text-xs font-display font-semibold tracking-wide text-[#EEF1F7]">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-[#9AA3B8]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#9AA3B8]" />
          )}
          <Sliders className="w-3.5 h-3.5 text-[#3B9EFF]" />
          <span>Trailblazers 6-Stat Colony Sliders</span>
        </div>
        <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
          Built: {statSplit.builtCount}
          {statSplit.retroactiveBuiltCount > 0
            ? ` (${statSplit.retroactiveBuiltCount} observed/retroactive)`
            : ""}{" "}
          · Planned / Active: {statSplit.plannedCount}
        </span>
      </button>

      {!collapsed && (
        <div className="p-3.5 space-y-2.5">
          {statSplit.builtCount === 0 && statSplit.plannedCount === 0 && (
            <div className="bg-[#090A0D] border border-[#242936] px-3 py-2 text-[11px] font-mono-tabular text-[#8B93A7]">
              No facilities assigned in your active layer plan yet. Mark existing
              HIP 88323 ports/installations as <span className="text-[#4FB39A]">Built</span>{" "}
              or stage <span className="text-[#6CC6FF]">Planned</span> slots in{" "}
              <span className="text-[#EDF2FA]">Construction -&gt; Planning</span> to drive
              these 6 sliders live.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 font-mono-tabular">
            {STAT_ROWS.map((row) => {
              const builtVal = statSplit.built[row.key];
              const planDelta = statSplit.plannedDelta[row.key];
              const total = statSplit.projectedTotal[row.key];

              // Bipolar scale [-target .. +target] mapped onto [0% .. 100%] with 50% zero center
              const clampHalf = (v: number) =>
                Math.min(50, (Math.abs(v) / row.target) * 50);
              const builtPct = clampHalf(builtVal);
              const totalPct = clampHalf(total);

              const totalTone =
                total > 0
                  ? "text-[#4FB39A]"
                  : total < 0
                    ? "text-[#F04E5E]"
                    : "text-[#8B93A7]";

              return (
                <div
                  key={row.key}
                  className="relic-inset p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-display font-semibold text-[#EEF1F7]">
                      {row.label}
                    </span>
                    <span className={`text-base font-mono-tabular font-semibold ${totalTone}`}>
                      {formatSigned(total)}
                    </span>
                  </div>

                  {/* Centered Bipolar Progress Gauge (Solid = Built, Translucent = Projected) */}
                  <div className="relative h-2 bg-[#161922] border border-[#242936]/80 overflow-hidden">
                    {/* Projected total translucent extension */}
                    {total !== 0 && (
                      <div
                        className="absolute top-0 bottom-0"
                        style={{
                          left: total > 0 ? "50%" : `${50 - totalPct}%`,
                          width: `${totalPct}%`,
                          backgroundColor:
                            total > 0
                              ? "rgba(59, 158, 255, 0.35)"
                              : "rgba(217, 56, 72, 0.38)",
                        }}
                      />
                    )}
                    {/* Built solid core */}
                    {builtVal !== 0 && (
                      <div
                        className="absolute top-0 bottom-0"
                        style={{
                          left: builtVal > 0 ? "50%" : `${50 - builtPct}%`,
                          width: `${builtPct}%`,
                          backgroundColor:
                            builtVal > 0 ? "#4FB39A" : "#D93848",
                        }}
                      />
                    )}
                    {/* Center Zero Axis */}
                    <div
                      className="absolute top-0 bottom-0 w-px bg-[#8B93A7]/70"
                      style={{ left: "50%" }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[#8B93A7]">
                    <span>
                      Built{" "}
                      <span className={builtVal >= 0 ? "text-[#4FB39A]" : "text-[#F04E5E]"}>
                        {formatSigned(builtVal)}
                      </span>
                    </span>
                    <span>
                      Planned{" "}
                      <span
                        className={
                          planDelta > 0
                            ? "text-[#6CC6FF]"
                            : planDelta < 0
                              ? "text-[#D99B38]"
                              : "text-[#5A6275]"
                        }
                      >
                        {formatSigned(planDelta)}
                      </span>
                    </span>
                  </div>

                  <div className="text-[10px] text-[#5A6275] leading-snug font-sans">
                    {row.hint}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
