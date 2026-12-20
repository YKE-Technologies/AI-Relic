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
    <section className="relic-panel">
      <button
        type="button"
        onClick={() => sec.toggle("panel")}
        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#262D3D] hover:bg-[#181D28]/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 text-xs font-display font-semibold tracking-wide text-[#EEF1F7]">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-[#9AA3B8]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#9AA3B8]" />
          )}
          <Boxes className="w-4 h-4 text-[#4FB39A]" />
          <span>Carrier Category Roles &amp; Trailblazers Backfill Reserve</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-tabular text-[#9AA3B8]">
          <span>
            Reserve:{" "}
            <strong className="text-[#4FB39A]">{overallFillPct}%</strong> (
            {summary.totalSystemStaged.toLocaleString()} /{" "}
            {summary.totalSystemPar.toLocaleString()} t)
          </span>
          <span>
            Backfill:{" "}
            <strong
              className={
                summary.totalSystemBackfill > 0
                  ? "text-[#F5C97B]"
                  : "text-[#4FB39A]"
              }
            >
              {summary.totalSystemBackfill.toLocaleString()} t
            </strong>
          </span>
          {summary.immediateDepotPullTons > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] border border-[#3B9EFF]/45 bg-[#3B9EFF]/12 text-[#6CC6FF]">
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
            <div className="text-xs text-[#9AA3B8]">
              Assign each carrier to Trailblazers commodity categories to keep a
              standing backfill warehouse in HIP 88323 even between builds.
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-[10px]">
              <button
                type="button"
                onClick={() => setParTargets(buildDefaultParTargets(25_000))}
                className="px-2.5 py-1 border border-[#3B9EFF]/45 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 cursor-pointer"
              >
                25k Standard Preset
              </button>
              <button
                type="button"
                onClick={() => setParTargets(buildDefaultParTargets(60_000))}
                className="px-2.5 py-1 border border-[#4FB39A]/45 bg-[#4FB39A]/10 text-[#4FB39A] hover:bg-[#4FB39A]/20 cursor-pointer"
              >
                60k Squadron Preset
              </button>
            </div>
          </div>

          {summary.unassignedCategories.length > 0 && carriers.length > 0 && (
            <div className="text-[11px] font-mono-tabular text-[#9AA3B8] flex flex-wrap items-center gap-1.5">
              <span className="text-[#656E85] uppercase text-[10px] mr-0.5">
                Unassigned Categories:
              </span>
              {summary.unassignedCategories.map((cat) => (
                <span
                  key={cat}
                  className="px-1.5 py-0.5 text-[10px] border border-[#242936] bg-[#0B0D12] text-[#9AA3B8]"
                >
                  {cat}
                </span>
              ))}
            </div>
          )}

          {carriers.length === 0 ? (
            <div className="relic-inset p-4 text-xs text-[#9AA3B8]">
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
                        <span className="text-sm font-display font-semibold text-[#EEF1F7]">
                          {rep.name}
                        </span>
                        <span className="text-[11px] font-mono-tabular text-[#6CC6FF]">
                          [{rep.callsign}]
                        </span>
                        {rep.overCapacityTons > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9.5px] font-mono-tabular border border-[#D93848]/50 bg-[#D93848]/15 text-[#F04E5E]">
                            <AlertTriangle className="w-3 h-3" />
                            <span>
                              +{rep.overCapacityTons.toLocaleString()} t over{" "}
                              {rep.capacityTons.toLocaleString()} t cap
                            </span>
                          </span>
                        )}
                        {rep.offRoleTons > 0 && (
                          <span className="text-[10px] font-mono-tabular text-[#F5C97B]">
                            · {rep.offRoleTons.toLocaleString()} t off-role cargo
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5 font-mono-tabular text-[11px]">
                        <span className="text-[#9AA3B8]">
                          {rep.totalStagedRoleTons.toLocaleString()} /{" "}
                          {rep.totalParTons.toLocaleString()} t
                        </span>
                        <div className="w-24 h-1.5 bg-[#161922] border border-[#262D3D] overflow-hidden">
                          <div
                            className="h-full bg-[#4FB39A]"
                            style={{ width: `${rep.fillPct}%` }}
                          />
                        </div>
                        <span className="text-[#4FB39A] font-semibold w-9 text-right">
                          {rep.fillPct}%
                        </span>
                      </div>
                    </div>

                    {/* Quick Economy Presets + Individual Category Toggle Pills */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono-tabular">
                        <span className="text-[#656E85] uppercase mr-1">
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
                            className="px-2 py-0.5 border border-[#262D3D] bg-[#11141C] text-[#9AA3B8] hover:border-[#3B9EFF] hover:text-[#6CC6FF] cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-1.5 font-mono-tabular text-[10px]">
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
                                  ? "border-[#4FB39A]/60 bg-[#4FB39A]/15 text-[#EEF1F7]"
                                  : "border-[#262D3D] bg-[#11141C] text-[#656E85] hover:text-[#9AA3B8]"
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
                      <div className="border-t border-[#262D3D] pt-2">
                        <button
                          type="button"
                          onClick={() =>
                            carrierRowsCollapse.toggle(
                              String(rep.carrierMarketId)
                            )
                          }
                          className="w-full flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-wider text-[#9AA3B8] hover:text-[#EEF1F7] cursor-pointer pb-1.5"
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
                            <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                              <thead className="text-[9.5px] text-[#9AA3B8] uppercase border-b border-[#262D3D] sticky top-0 bg-[#0B0D12]">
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
                              <tbody className="divide-y divide-[#262D3D]/50">
                                {rep.rows.map((row) => (
                                  <tr
                                    key={row.symbol}
                                    className="hover:bg-[#181D28]/50"
                                  >
                                    <td className="py-1 pr-2 text-[#EEF1F7]">
                                      <span>{row.name}</span>
                                      <span className="ml-1.5 text-[9px] text-[#656E85]">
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
                                        className="w-20 px-1.5 py-0.5 bg-[#11141C] border border-[#262D3D] text-[#EEF1F7] text-right"
                                      />
                                    </td>
                                    <td className="py-1 px-2 text-right text-[#6CC6FF]">
                                      {row.stagedOnCarrier.toLocaleString()} t
                                    </td>
                                    <td
                                      className={`py-1 px-2 text-right font-semibold ${
                                        row.backfillNeeded === 0
                                          ? "text-[#4FB39A]"
                                          : "text-[#F5C97B]"
                                      }`}
                                    >
                                      {row.backfillNeeded === 0
                                        ? "FULL"
                                        : `+${row.backfillNeeded.toLocaleString()} t`}
                                    </td>
                                    <td className="py-1 pl-2 text-right text-[#4FB39A]">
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
