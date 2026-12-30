import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Shield,
  Swords,
  Trophy,
} from "lucide-react";
import { formatGalacticUtc } from "../../lib/orbital/galacticTime";
import type { SystemConflict } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";

export type CzTier = "low" | "medium" | "high" | "ground";

export interface CzVictoryEntry {
  id: string;
  conflictKey: string;
  sideName: string;
  tier: CzTier;
  cmdrName: string;
  galacticUtc: string;
}

const STORAGE_KEY = "airelic.bgs.czVictories.v1";
const HIP_88323_ADDRESS = 560182888811;

function loadEntries(systemAddress: number): CzVictoryEntry[] {
  try {
    const raw =
      window.localStorage.getItem(`${STORAGE_KEY}:${systemAddress}`) ??
      (systemAddress === HIP_88323_ADDRESS
        ? window.localStorage.getItem(STORAGE_KEY)
        : null);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CzVictoryEntry[]) : [];
  } catch {
    return [];
  }
}

function conflictKeyFor(c: SystemConflict): string {
  const names = [c.faction1.name, c.faction2.name]
    .map((n) => n.trim().toLowerCase())
    .sort();
  return `${c.warType.toLowerCase()}:${names[0]}__${names[1]}`;
}

interface ConflictZoneTrackerPanelProps {
  conflicts: readonly SystemConflict[];
  cmdrName: string;
  dayKey: string;
}

/**
 * Coordinates War / Civil War / Election progress and logs Conflict Zone victories
 * (Low / Medium / High Space CZs and Ground CZs) by side with Galactic UTC (3312) timestamps.
 */
export function ConflictZoneTrackerPanel({
  conflicts,
  cmdrName,
  dayKey,
}: ConflictZoneTrackerPanelProps) {
  const sec = useCollapsibleSet("factions.cz_tracker");
  const collapsed = sec.isCollapsed("panel");
  const systemAddress = useAppStore(
    (s) => s.snapshot?.systemAddress ?? HIP_88323_ADDRESS
  );
  const activeSystemName = useAppStore(
    (s) => s.snapshot?.systemName ?? "HIP 88323"
  );
  const [czState, setCzState] = useState<{
    address: number;
    entries: CzVictoryEntry[];
  }>(() => ({ address: systemAddress, entries: loadEntries(systemAddress) }));
  // Re-load cleanly when the active system changes (render-time adjustment).
  if (czState.address !== systemAddress) {
    setCzState({ address: systemAddress, entries: loadEntries(systemAddress) });
  }
  const entries =
    czState.address === systemAddress
      ? czState.entries
      : loadEntries(systemAddress);
  const setEntries = (
    updater: CzVictoryEntry[] | ((prev: CzVictoryEntry[]) => CzVictoryEntry[])
  ) => {
    setCzState((prev) => {
      const base =
        prev.address === systemAddress ? prev.entries : loadEntries(systemAddress);
      const next = typeof updater === "function" ? updater(base) : updater;
      return { address: systemAddress, entries: next };
    });
  };

  useEffect(() => {
    try {
      if (czState.address !== systemAddress) return;
      window.localStorage.setItem(
        `${STORAGE_KEY}:${systemAddress}`,
        JSON.stringify(czState.entries)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [czState, systemAddress]);

  const logVictory = (conflictKey: string, sideName: string, tier: CzTier) => {
    const next: CzVictoryEntry = {
      id: `cz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      conflictKey,
      sideName,
      tier,
      cmdrName: cmdrName || "YTEC Pilot",
      galacticUtc: formatGalacticUtc(),
    };
    setEntries((prev) => [next, ...prev]);
  };

  const undoLastFor = (conflictKey: string, sideName: string) => {
    setEntries((prev) => {
      const idx = prev.findIndex(
        (e) => e.conflictKey === conflictKey && e.sideName === sideName
      );
      if (idx === -1) return prev;
      return [...prev.slice(0, idx), ...prev.slice(idx + 1)];
    });
  };

  const clearConflict = (conflictKey: string) => {
    setEntries((prev) => prev.filter((e) => e.conflictKey !== conflictKey));
  };

  const totalVictories = useMemo(() => entries.length, [entries]);

  return (
    <section className="bg-surface-panel border border-hairline p-3.5 space-y-2.5 font-mono-tabular">
      <button
        type="button"
        onClick={() => sec.toggle("panel")}
        className="w-full flex flex-wrap items-center justify-between gap-2 text-left text-caption uppercase tracking-[0.14em] text-ink cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
          )}
          <Swords className="w-3.5 h-3.5 text-status-active" />
          <span>
            Conflict Zone Victory Coordinator ({conflicts.length} Active ·{" "}
            {totalVictories} CZ Wins Logged)
          </span>
        </span>
        <span className="text-micro text-ink-secondary normal-case tracking-normal">
          Tick {dayKey}
        </span>
      </button>

      {!collapsed && (
        <div className="border-t border-hairline pt-3 space-y-3">
          {conflicts.length === 0 ? (
            <div className="bg-surface-canvas border border-hairline p-3 flex flex-wrap items-center justify-between gap-2 text-caption text-ink-secondary">
              <span className="inline-flex items-center gap-2">
                <Shield className="w-4 h-4 text-status-complete shrink-0" />
                <span>
                  {activeSystemName} is currently at peace — no active War, Civil War, or
                  Election detected in the latest BGS tick. When two factions
                  equalize Influence, their Conflict Zone scorecard and daily CZ
                  victory tracker will activate here automatically.
                </span>
              </span>
            </div>
          ) : (
            <div className="space-y-3">
              {conflicts.map((c) => {
                const key = conflictKeyFor(c);
                const cEntries = entries.filter((e) => e.conflictKey === key);
                const tallyFor = (sideName: string) => {
                  const side = cEntries.filter((e) => e.sideName === sideName);
                  return {
                    total: side.length,
                    low: side.filter((e) => e.tier === "low").length,
                    medium: side.filter((e) => e.tier === "medium").length,
                    high: side.filter((e) => e.tier === "high").length,
                    ground: side.filter((e) => e.tier === "ground").length,
                  };
                };
                const t1 = tallyFor(c.faction1.name);
                const t2 = tallyFor(c.faction2.name);
                const isElection = c.warType.toLowerCase().includes("election");

                return (
                  <div
                    key={key}
                    className="bg-surface-canvas border border-status-active/45 p-3 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-status-active/60 bg-status-active/15 text-status-active">
                          {c.warType} · {c.status || "ACTIVE"}
                        </span>
                        <span className="text-xs text-ink font-semibold">
                          {c.faction1.name} ({c.faction1.wonDays}) vs{" "}
                          {c.faction2.name} ({c.faction2.wonDays})
                        </span>
                      </div>
                      {cEntries.length > 0 && (
                        <button
                          type="button"
                          onClick={() => clearConflict(key)}
                          title="Reset logged CZ victories for this conflict"
                          className="px-2 py-0.5 text-micro border border-hairline text-ink-secondary hover:text-status-warning inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          <span>Reset Tally</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {[
                        { side: c.faction1, tally: t1, accent: "#3B9EFF" },
                        { side: c.faction2, tally: t2, accent: "#F04E5E" },
                      ].map(({ side, tally, accent }) => (
                        <div
                          key={side.name}
                          className="bg-surface-panel border border-hairline p-2.5 space-y-2"
                          style={{ borderLeftWidth: 2, borderLeftColor: accent }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-ink truncate">
                                {side.name}
                              </div>
                              <div className="text-micro text-ink-secondary">
                                Stake: {side.stake || "None"} · Days Won:{" "}
                                <strong className="text-ink">
                                  {side.wonDays} / 4
                                </strong>
                              </div>
                            </div>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-micro border border-status-complete/45 bg-status-complete/12 text-status-complete shrink-0">
                              <Trophy className="w-3 h-3" />
                              <span>{tally.total} CZ</span>
                            </span>
                          </div>

                          <div className="text-micro text-ink-secondary flex flex-wrap gap-2">
                            <span>Low: {tally.low}</span>
                            <span>Med: {tally.medium}</span>
                            <span>High: {tally.high}</span>
                            <span>Ground: {tally.ground}</span>
                          </div>

                          {!isElection && (
                            <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-hairline/70">
                              {(["low", "medium", "high", "ground"] as const).map(
                                (tier) => (
                                  <button
                                    key={tier}
                                    type="button"
                                    onClick={() => logVictory(key, side.name, tier)}
                                    className="px-2 py-0.5 text-micro uppercase border border-accent/45 bg-accent/10 text-accent-hi hover:bg-accent/25 cursor-pointer"
                                  >
                                    +1 {tier}
                                  </button>
                                )
                              )}
                              {tally.total > 0 && (
                                <button
                                  type="button"
                                  onClick={() => undoLastFor(key, side.name)}
                                  className="px-1.5 py-0.5 text-micro border border-hairline text-ink-secondary hover:text-status-warning cursor-pointer ml-auto"
                                >
                                  Undo
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {cEntries.length > 0 && (
                      <div className="pt-1.5 border-t border-hairline/70 space-y-1">
                        <div className="text-micro uppercase text-ink-secondary">
                          Recent Logged CZ Victories
                        </div>
                        <div className="max-h-24 overflow-y-auto space-y-0.5 text-micro text-ink-secondary">
                          {cEntries.slice(0, 8).map((e) => (
                            <div
                              key={e.id}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="truncate">
                                <strong className="text-ink">
                                  {e.sideName}
                                </strong>{" "}
                                · {e.tier.toUpperCase()} CZ · CMDR {e.cmdrName}
                              </span>
                              <span className="text-micro text-ink-tertiary shrink-0">
                                {e.galacticUtc}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
