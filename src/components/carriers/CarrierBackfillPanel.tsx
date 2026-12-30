import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  ChevronDown,
  ChevronRight,
  RotateCw,
} from "lucide-react";
import { getCategoryAccent } from "../../lib/commodities/catalog";
import {
  buildDefaultParTargets,
  CARRIER_ECONOMY_PRESETS,
  evaluateCarrierBackfill,
  TRAILBLAZER_CATEGORIES,
} from "../../lib/orbital/carrierReserves";
import type { ActiveDepot, FleetCarrier } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";

const ROLES_STORAGE_KEY = "airelic.carriers.categoryRoles.v1";
const PAR_STORAGE_KEY = "airelic.carriers.parTargets.v1";

function loadRoleAssignments(): Record<number, string[]> {
  try {
    const raw = window.localStorage.getItem(ROLES_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<number, string[]>;
  } catch {
    return {};
  }
}

function loadParTargets(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(PAR_STORAGE_KEY);
    if (!raw) return buildDefaultParTargets(25_000);
    const parsed = JSON.parse(raw) as Record<string, number>;
    return Object.keys(parsed).length > 0
      ? parsed
      : buildDefaultParTargets(25_000);
  } catch {
    return buildDefaultParTargets(25_000);
  }
}

interface CarrierBackfillPanelProps {
  carriers: readonly FleetCarrier[];
  depots: readonly ActiveDepot[];
}

/**
 * Assigns Fleet/Squadron Carriers to Trailblazers ED commodity categories and tracks
 * standing par-level backfill reserves even when 0 depots are active, plus immediate
 * rotation pull when constructions go live.
 */
export function CarrierBackfillPanel({
  carriers,
  depots,
}: CarrierBackfillPanelProps) {
  const activeSystemName = useAppStore(
    (s) => s.snapshot?.systemName ?? "HIP 88323"
  );
  const sec = useCollapsibleSet("carriers.backfill_panel");
  const carrierRowsCollapse = useCollapsibleSet("carriers.backfill_rows");
  const collapsed = sec.isCollapsed("panel");

  const [roleAssignments, setRoleAssignments] =
    useState<Record<number, string[]>>(loadRoleAssignments);
  const [parTargets, setParTargets] =
    useState<Record<string, number>>(loadParTargets);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        ROLES_STORAGE_KEY,
        JSON.stringify(roleAssignments)
      );
    } catch {
      // ignore
    }
  }, [roleAssignments]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PAR_STORAGE_KEY, JSON.stringify(parTargets));
    } catch {
      // ignore
    }
  }, [parTargets]);

  const summary = useMemo(
    () => evaluateCarrierBackfill(carriers, depots, roleAssignments, parTargets),
    [carriers, depots, roleAssignments, parTargets]
  );

  const toggleCategoryForCarrier = (marketId: number, category: string) => {
    setRoleAssignments((prev) => {
      const cur = new Set(prev[marketId] ?? []);
      if (cur.has(category)) cur.delete(category);
      else cur.add(category);
      return { ...prev, [marketId]: [...cur] };
    });
  };

  const applyEconomyPreset = (
    marketId: number,
    categories: readonly string[]
  ) => {
    setRoleAssignments((prev) => ({
      ...prev,
      [marketId]: [...categories],
    }));
  };

  const updatePar = (symbol: string, raw: string) => {
    const n = raw.trim() === "" ? 0 : Math.max(0, parseInt(raw, 10));
    if (Number.isNaN(n)) return;
    setParTargets((prev) => ({ ...prev, [symbol]: n }));
  };

  const overallFillPct =
    summary.totalSystemPar > 0
      ? Math.min(
          100,
          Math.round((summary.totalSystemStaged / summary.totalSystemPar) * 100)
        )
      : 0;

  return (
    <section className="relic-panel relic-hud-frame">
      <button
        type="button"
        onClick={() => sec.toggle("panel")}
        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-hairline hover:bg-surface-elevated/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 text-xs font-display font-semibold tracking-wide text-ink">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
          )}
          <Boxes className="w-4 h-4 text-status-complete" />
          <span>Carrier Category Roles &amp; Trailblazers Backfill Reserve</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-caption font-mono-tabular text-ink-secondary">
          <span>
            Reserve:{" "}
            <strong className="text-status-complete">{overallFillPct}%</strong> (
            {summary.totalSystemStaged.toLocaleString()} /{" "}
            {summary.totalSystemPar.toLocaleString()} t)
          </span>
          <span>
            Backfill:{" "}
            <strong
              className={
                summary.totalSystemBackfill > 0
                  ? "text-status-active"
                  : "text-status-complete"
              }
            >
              {summary.totalSystemBackfill.toLocaleString()} t
            </strong>
          </span>
          {summary.immediateDepotPullTons > 0 && (
            <span className="px-1.5 py-0.5 text-micro border border-accent/45 bg-accent/12 text-accent-hi">
              <RotateCw className="w-2.5 h-2.5 inline mr-1" />
              PULL READY: {summary.immediateDepotPullTons.toLocaleString()} t
            </span>
          )}
        </div>
      </button>

      {!collapsed && (
        <div className="p-4 space-y-4">
          {/* Reserve Scale Presets & Unassigned Categories */}
          <div className="relic-inset px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-ink-secondary">
              Assign each carrier to Trailblazers commodity categories to keep a
              standing backfill warehouse in {activeSystemName} even between builds.
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro">
              <button
                type="button"
                onClick={() => setParTargets(buildDefaultParTargets(25_000))}
                className="px-2.5 py-1 border border-accent/45 bg-accent/10 text-accent-hi hover:bg-accent/20 cursor-pointer"
              >
                25k Standard Preset
              </button>
              <button
                type="button"
                onClick={() => setParTargets(buildDefaultParTargets(60_000))}
                className="px-2.5 py-1 border border-status-complete/45 bg-status-complete/10 text-status-complete hover:bg-status-complete/20 cursor-pointer"
              >
                60k Squadron Preset
              </button>
            </div>
          </div>

          {summary.unassignedCategories.length > 0 && carriers.length > 0 && (
            <div className="text-caption font-mono-tabular text-ink-secondary flex flex-wrap items-center gap-1.5">
              <span className="text-ink-tertiary uppercase text-micro mr-0.5">
                Unassigned Categories:
              </span>
              {summary.unassignedCategories.map((cat) => (
                <span
                  key={cat}
                  className="px-1.5 py-0.5 text-micro border border-hairline bg-surface-inset text-ink-secondary"
                >
                  {cat}
                </span>
              ))}
            </div>
          )}

          {carriers.length === 0 ? (
            <div className="relic-inset p-4 text-xs text-ink-secondary">
              No Fleet Carriers detected yet. Link Frontier cAPI or dock at a
              YTEC carrier to assign commodity category roles and track standing
              backfill reserves.
            </div>
          ) : (
            <div className="space-y-3">
              {summary.carrierReports.map((rep) => {
                const tableMin = carrierRowsCollapse.isCollapsed(
                  String(rep.carrierMarketId)
                );
                return (
                  <div
                    key={rep.carrierMarketId}
                    className="relic-inset p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-sm font-display font-semibold text-ink">
                          {rep.name}
                        </span>
                        <span className="text-caption font-mono-tabular text-accent-hi">
                          [{rep.callsign}]
                        </span>
                        {rep.overCapacityTons > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-micro font-mono-tabular border border-status-critical/50 bg-status-critical/15 text-status-warning">
                            <AlertTriangle className="w-3 h-3" />
                            <span>
                              +{rep.overCapacityTons.toLocaleString()} t over{" "}
                              {rep.capacityTons.toLocaleString()} t cap
                            </span>
                          </span>
                        )}
                        {rep.offRoleTons > 0 && (
                          <span className="text-micro font-mono-tabular text-status-active">
                            · {rep.offRoleTons.toLocaleString()} t off-role cargo
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 font-mono-tabular text-caption">
                        <span className="text-ink-secondary">
                          {rep.totalStagedRoleTons.toLocaleString()} /{" "}
                          {rep.totalParTons.toLocaleString()} t
                        </span>
                        <div className="w-24 h-1.5 bg-surface-elevated border border-hairline overflow-hidden">
                          <div
                            className="h-full bg-status-complete"
                            style={{ width: `${rep.fillPct}%` }}
                          />
                        </div>
                        <span className="text-status-complete font-semibold w-9 text-right">
                          {rep.fillPct}%
                        </span>
                      </div>
                    </div>

                    {/* Quick Economy Presets + Individual Category Toggle Pills */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-micro font-mono-tabular">
                        <span className="text-ink-tertiary uppercase mr-1">
                          Presets:
                        </span>
                        {CARRIER_ECONOMY_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              applyEconomyPreset(
                                rep.carrierMarketId,
                                preset.categories
                              )
                            }
                            className="px-2 py-0.5 border border-hairline bg-surface-panel text-ink-secondary hover:border-accent hover:text-accent-hi cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-1.5 font-mono-tabular text-micro">
                        {TRAILBLAZER_CATEGORIES.map((cat) => {
                          const active = rep.assignedCategories.includes(cat);
                          const dot = getCategoryAccent(cat);
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() =>
                                toggleCategoryForCarrier(
                                  rep.carrierMarketId,
                                  cat
                                )
                              }
                              className={`px-2 py-1 border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                active
                                  ? "border-status-complete/60 bg-status-complete/15 text-ink"
                                  : "border-hairline bg-surface-panel text-ink-tertiary hover:text-ink-secondary"
                              }`}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: dot }}
                              />
                              <span>{cat}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Assigned Commodity Par & Backfill Table */}
                    {rep.rows.length > 0 && (
                      <div className="border-t border-hairline pt-2">
                        <button
                          type="button"
                          onClick={() =>
                            carrierRowsCollapse.toggle(
                              String(rep.carrierMarketId)
                            )
                          }
                          className="w-full flex items-center justify-between text-micro font-mono-tabular uppercase tracking-wider text-ink-secondary hover:text-ink cursor-pointer pb-1.5"
                        >
                          <span className="inline-flex items-center gap-1">
                            {tableMin ? (
                              <ChevronRight className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                            <span>
                              Backfill Manifest ({rep.rows.length} Commodities ·{" "}
                              {rep.totalBackfillNeeded.toLocaleString()} t to
                              restock)
                            </span>
                          </span>
                          <span>{tableMin ? "EXPAND" : "HIDE"}</span>
                        </button>

                        {!tableMin && (
                          <div className="overflow-x-auto max-h-64 overflow-y-auto">
                            <table className="w-full text-left border-collapse font-mono-tabular text-caption">
                              <thead className="text-micro text-ink-secondary uppercase border-b border-hairline sticky top-0 bg-surface-inset">
                                <tr>
                                  <th className="py-1 pr-2">Commodity</th>
                                  <th className="py-1 px-2 w-24 text-right">
                                    Par Target
                                  </th>
                                  <th className="py-1 px-2 w-24 text-right">
                                    Staged
                                  </th>
                                  <th className="py-1 px-2 w-24 text-right">
                                    Backfill
                                  </th>
                                  <th className="py-1 pl-2 w-24 text-right">
                                    Depot Pull
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-hairline/50">
                                {rep.rows.map((row) => (
                                  <tr
                                    key={row.symbol}
                                    className="hover:bg-surface-elevated/50"
                                  >
                                    <td className="py-1 pr-2 text-ink">
                                      <span>{row.name}</span>
                                      <span className="ml-1.5 text-micro text-ink-tertiary">
                                        {row.category}
                                      </span>
                                    </td>
                                    <td className="py-1 px-2 text-right">
                                      <input
                                        type="number"
                                        min={0}
                                        step={50}
                                        aria-label={`Par target for ${row.name}`}
                                        value={row.parTons}
                                        onChange={(e) =>
                                          updatePar(row.symbol, e.target.value)
                                        }
                                        className="w-20 px-1.5 py-0.5 bg-surface-panel border border-hairline text-ink text-right"
                                      />
                                    </td>
                                    <td className="py-1 px-2 text-right text-accent-hi">
                                      {row.stagedOnCarrier.toLocaleString()} t
                                    </td>
                                    <td
                                      className={`py-1 px-2 text-right font-semibold ${
                                        row.backfillNeeded === 0
                                          ? "text-status-complete"
                                          : "text-status-active"
                                      }`}
                                    >
                                      {row.backfillNeeded === 0
                                        ? "FULL"
                                        : `+${row.backfillNeeded.toLocaleString()} t`}
                                    </td>
                                    <td className="py-1 pl-2 text-right text-status-complete">
                                      {row.immediatePullTons > 0
                                        ? `${row.immediatePullTons.toLocaleString()} t`
                                        : "--"}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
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
