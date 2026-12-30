import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { getHaulerStats, type HaulerStatsSummary } from "../../lib/ipc";
import { logSilentError } from "../../lib/diagnostics/errorReporter";

interface ColonyHaulageLedgerPanelProps {
  systemName: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

/**
 * Plan 67 M67.2 — Colony Haulage Ledger relocated from Roster to Construction -> Hauling,
 * using a dynamic active-system heading and collapsible section pattern.
 */
export function ColonyHaulageLedgerPanel({
  systemName,
  collapsed,
  onToggleCollapse,
}: ColonyHaulageLedgerPanelProps) {
  const [haulerStats, setHaulerStats] = useState<HaulerStatsSummary | null>(
    null
  );
  const [haulerLoadErr, setHaulerLoadErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getHaulerStats()
      .then((stats) => {
        if (!cancelled) {
          setHaulerStats(stats);
          setHaulerLoadErr(null);
        }
      })
      .catch((err) => {
        logSilentError("hauling:getHaulerStats", err);
        if (!cancelled) {
          setHaulerLoadErr("Couldn't load colony haulage ledger.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [systemName]);

  if (haulerLoadErr && !haulerStats) {
    return (
      <div className="bg-surface-panel border border-status-warning/40 p-3 text-xs font-mono-tabular text-status-warning">
        {haulerLoadErr}
      </div>
    );
  }

  if (!haulerStats) return null;

  return (
    <section className="relic-panel relic-hud-frame font-mono-tabular">
      <button
        type="button"
        onClick={onToggleCollapse}
        className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-surface-hover/60 cursor-pointer"
      >
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
          )}
          <span>{systemName} Colony Haulage Ledger</span>
        </div>
        <div className="flex items-center gap-3 text-micro text-ink-secondary">
          <span>
            DELIVERED:{" "}
            <strong className="text-status-complete">
              {haulerStats.totalColonyTons.toLocaleString()} t
            </strong>
          </span>
          <span>
            RUNS:{" "}
            <strong className="text-accent-hi">
              {haulerStats.totalDeliveries.toLocaleString()}
            </strong>
          </span>
          <span>
            BUILT SLOTS:{" "}
            <strong className="text-status-active">
              {haulerStats.totalBuiltSlots}
            </strong>
          </span>
        </div>
      </button>

      {!collapsed && (
        <div className="p-4 border-t border-hairline space-y-3">
          {haulerStats.commanders.length === 0 ? (
            <div className="p-3 bg-surface-canvas border border-hairline text-caption font-sans text-ink-secondary">
              No depot deliveries logged yet. Contributions from Elite Dangerous
              journals accumulate here automatically.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="space-y-2">
                <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                  Squadron Contributors
                </div>
                {haulerStats.commanders.map((c, idx) => {
                  const maxTons = Math.max(
                    1,
                    haulerStats.commanders[0]?.totalTons ?? 1
                  );
                  const pct = Math.max(
                    4,
                    Math.round((c.totalTons / maxTons) * 100)
                  );
                  return (
                    <div
                      key={c.cmdrName}
                      className="p-2.5 bg-surface-canvas border border-hairline space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-caption">
                        <span className="text-ink truncate">
                          <span className="text-ink-tertiary mr-1.5">
                            #{idx + 1}
                          </span>
                          CMDR {c.cmdrName}
                        </span>
                        <span className="text-status-complete font-semibold shrink-0">
                          {c.totalTons.toLocaleString()} t
                          <span className="text-ink-secondary font-normal ml-1.5">
                            · {c.deliveries} run{c.deliveries === 1 ? "" : "s"}
                            {c.builtCount > 0 ? ` · ${c.builtCount} built` : ""}
                          </span>
                        </span>
                      </div>
                      <div className="h-1 bg-surface-elevated overflow-hidden">
                        <div
                          className="h-full bg-status-complete/80"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {haulerStats.topCommodities.length > 0 && (
                <div className="space-y-2">
                  <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                    Top Hauled Commodities
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {haulerStats.topCommodities.slice(0, 8).map((item) => (
                      <div
                        key={item.symbol}
                        className="px-2.5 py-1.5 bg-surface-canvas border border-hairline flex items-center justify-between gap-2 text-micro"
                      >
                        <span className="text-ink truncate">
                          {item.displayName}
                        </span>
                        <span className="text-accent-hi font-semibold shrink-0">
                          {item.tons.toLocaleString()} t
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
