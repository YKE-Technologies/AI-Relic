import { ChevronDown, ChevronRight, Sliders } from "lucide-react";
import type { ColonyStatSplit } from "../../lib/status/factionsEconomy";
import { useAppStore } from "../../store/appStore";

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
  const activeSystemName = useAppStore(
    (s) => s.snapshot?.systemName ?? "HIP 88323"
  );
  return (
    <section className="relic-panel relic-hud-frame">
      <button
        type="button"
        onClick={onToggleCollapse}
        className="w-full px-4 py-3 flex items-center justify-between border-b border-hairline hover:bg-surface-elevated/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 text-xs font-display font-semibold tracking-wide text-ink">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
          )}
          <Sliders className="w-3.5 h-3.5 text-accent" />
          <span>Trailblazers 6-Stat Colony Sliders</span>
        </div>
        <span className="text-micro font-mono-tabular text-ink-secondary">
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
            <div className="bg-surface-canvas border border-hairline px-3 py-2 text-caption font-mono-tabular text-ink-secondary">
              No facilities assigned in your active layer plan yet. Mark existing{" "}
              {activeSystemName} ports/installations as <span className="text-status-complete">Built</span>{" "}
              or stage <span className="text-accent-hi">Planned</span> slots in{" "}
              <span className="text-ink">Construction -&gt; Planning</span> to drive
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
                  ? "text-status-complete"
                  : total < 0
                    ? "text-status-warning"
                    : "text-ink-secondary";

              return (
                <div
                  key={row.key}
                  className="relic-inset p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-display font-semibold text-ink">
                      {row.label}
                    </span>
                    <span className={`text-base font-mono-tabular font-semibold ${totalTone}`}>
                      {formatSigned(total)}
                    </span>
                  </div>

                  {/* Centered Bipolar Progress Gauge (Solid = Built, Translucent = Projected) */}
                  <div className="relative h-2 bg-surface-elevated border border-hairline/80 overflow-hidden">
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
                      className="absolute top-0 bottom-0 w-px bg-ink-secondary/70"
                      style={{ left: "50%" }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-micro text-ink-secondary">
                    <span>
                      Built{" "}
                      <span className={builtVal >= 0 ? "text-status-complete" : "text-status-warning"}>
                        {formatSigned(builtVal)}
                      </span>
                    </span>
                    <span>
                      Planned{" "}
                      <span
                        className={
                          planDelta > 0
                            ? "text-accent-hi"
                            : planDelta < 0
                              ? "text-status-active"
                              : "text-ink-tertiary"
                        }
                      >
                        {formatSigned(planDelta)}
                      </span>
                    </span>
                  </div>

                  <div className="text-micro text-ink-tertiary leading-snug font-sans">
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
