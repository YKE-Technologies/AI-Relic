import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Coins, RotateCcw } from "lucide-react";
import {
  buildObservedAssetsIndex,
  type ConstructionPlanItem,
  type ObservedAssetsIndex,
  type TrailblazersCatalog,
} from "../../lib/trailblazers/planner";
import type { SystemBody } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import {
  type AssetPlannedName,
  DEFAULT_ARX_PER_RENAME,
  HIP_88323_ADDRESS,
  arxBudgetShortfall,
  buildRenameSites,
  computeRenameCost,
  resolvePlannedNames,
  type RenameScope,
  type SavedArxState,
} from "../../lib/construction/plannedNames";
import {
  getArxRate,
  listAllPlannedNames,
  listColonyRenameAssets,
  loadArxCalcState,
  saveArxCalcState,
  setArxRate,
  type ColonyRenameSystemAssets,
} from "../../lib/construction/plannedNamesStorage";
import { PlannedNameSubtag, usePlannedNamesForActiveSystem } from "./PlannedNameSubtag";

interface RenameArxCalculatorPanelProps {
  observed: ObservedAssetsIndex;
  plans: readonly ConstructionPlanItem[];
  bodyById: ReadonlyMap<number, SystemBody>;
  facilityNameFor: (key: string) => string;
  activeSystemName?: string;
  activeSystemAddress?: number;
}

function shortBodyLabel(name: string, systemName: string): string {
  const escaped = systemName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return name.replace(new RegExp(`^${escaped}\\s*`, "i"), "").trim() || name;
}

/**
 * Plan 37: planned-name aware ARX rename calculator. 5,000 ARX per rename
 * (rate overridable). Real in-game names stay primary; planned names are subtags.
 */
export function RenameArxCalculatorPanel({
  observed,
  plans,
  bodyById,
  facilityNameFor,
  activeSystemName = "HIP 88323",
  activeSystemAddress = HIP_88323_ADDRESS,
}: RenameArxCalculatorPanelProps) {
  usePlannedNamesForActiveSystem();
  const collapse = useCollapsibleSet("planning.arxCalc", ["panel", "budget"]);
  const collapsed = collapse.isCollapsed("panel");
  const budgetCollapsed = collapse.isCollapsed("budget");

  const plannedNames = useAppStore((s) => s.plannedNames);
  const plannedNamesSystem = useAppStore((s) => s.plannedNamesSystemAddress);
  const catalog = useAppStore((s) => s.catalog) as TrailblazersCatalog | null;
  const markPlannedNameApplied = useAppStore((s) => s.markPlannedNameApplied);
  const savePlannedName = useAppStore((s) => s.savePlannedName);
  const clearPlannedName = useAppStore((s) => s.clearPlannedName);

  const [saved, setSaved] = useState<SavedArxState>({ unlockedKeys: [], excludedKeys: [], extraSites: 0 });
  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  const [rate, setRate] = useState<number>(DEFAULT_ARX_PER_RENAME);
  const [scope, setScope] = useState<RenameScope>("system");
  const [allColonies, setAllColonies] = useState(false);
  const [colonyData, setColonyData] = useState<ColonyRenameSystemAssets[] | null>(null);
  const [colonyPlanned, setColonyPlanned] = useState<Record<number, AssetPlannedName[]>>({});
  const [colonyUnavailable, setColonyUnavailable] = useState(false);
  const [colonyCalc, setColonyCalc] = useState<Record<number, SavedArxState>>({});
  const [heldArx, setHeldArx] = useState("");
  const [packSize, setPackSize] = useState("");
  const saveTimer = useRef<number | null>(null);

  // Per-system calculator state (legacy unscoped state migrates into HIP 88323 once).
  useEffect(() => {
    let cancelled = false;
    setLoadedFor(null);
    void loadArxCalcState(activeSystemAddress).then((state) => {
      if (cancelled) return;
      setSaved(state);
      setLoadedFor(activeSystemAddress);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSystemAddress]);

  useEffect(() => {
    void getArxRate().then(setRate);
  }, []);

  useEffect(() => {
    if (loadedFor !== activeSystemAddress) return;
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void saveArxCalcState(activeSystemAddress, saved);
    }, 150);
  }, [saved, loadedFor, activeSystemAddress]);

  const sites = useMemo(() => {
    const list = buildRenameSites(observed, plans, facilityNameFor);
    return list.sort(
      (a, b) =>
        (a.state === "active" ? 0 : 1) - (b.state === "active" ? 0 : 1) ||
        a.name.localeCompare(b.name)
    );
  }, [observed, plans, facilityNameFor]);

  const systemRecords = useMemo(
    () =>
      plannedNamesSystem === activeSystemAddress
        ? Object.values(plannedNames).filter((r) => r.systemAddress === activeSystemAddress)
        : [],
    [plannedNames, plannedNamesSystem, activeSystemAddress]
  );

  const resolution = useMemo(() => resolvePlannedNames(sites, systemRecords), [sites, systemRecords]);

  // Persist applied_at transitions (set once when applied, cleared if the name diverges again).
  useEffect(() => {
    if (plannedNamesSystem !== activeSystemAddress) return;
    for (const [siteKey, p] of resolution.bySiteKey.entries()) {
      void siteKey;
      const applied = p.status === "applied";
      if (applied !== !!p.record.appliedAt) {
        void markPlannedNameApplied(p.storedKey, applied);
      }
    }
  }, [resolution, plannedNamesSystem, activeSystemAddress, markPlannedNameApplied]);

  // Persist plan -> market carry-overs and settlement/signal re-links.
  const movedRef = useRef(new Set<string>());
  useEffect(() => {
    for (const mv of resolution.moves) {
      const tag = `${activeSystemAddress}:${mv.from.assetKey}->${mv.toKey}`;
      if (movedRef.current.has(tag)) continue;
      movedRef.current.add(tag);
      void (async () => {
        await savePlannedName({
          assetKey: mv.toKey,
          marketId: mv.toKey.startsWith("market:") ? Number(mv.toKey.slice(7)) : mv.from.marketId,
          bodyId: mv.from.bodyId,
          assetKind: mv.from.assetKind,
          originalName: mv.from.originalName,
          plannedName: mv.from.plannedName,
          excluded: mv.from.excluded,
          appliedAt: mv.from.appliedAt,
        });
        await clearPlannedName(mv.from.assetKey);
      })();
    }
  }, [resolution, activeSystemAddress, savePlannedName, clearPlannedName]);

  const cost = useMemo(
    () => computeRenameCost(sites, resolution, saved, rate, scope),
    [sites, resolution, saved, rate, scope]
  );

  // All tracked colony systems (scope 3).
  useEffect(() => {
    if (!allColonies) return;
    let cancelled = false;
    void Promise.all([listColonyRenameAssets(), listAllPlannedNames()]).then(async ([data, planned]) => {
      if (cancelled) return;
      if (!data) {
        setColonyUnavailable(true);
        setColonyData(null);
        return;
      }
      setColonyUnavailable(false);
      setColonyData(data);
      const calc: Record<number, SavedArxState> = {};
      for (const sys of data) {
        if (sys.systemAddress !== activeSystemAddress) calc[sys.systemAddress] = await loadArxCalcState(sys.systemAddress);
      }
      if (!cancelled) setColonyCalc(calc);
      const grouped: typeof colonyPlanned = {};
      for (const r of planned ?? []) (grouped[r.systemAddress] ??= []).push(r);
      setColonyPlanned(grouped);
    });
    return () => {
      cancelled = true;
    };
  }, [allColonies, plannedNames, saved]);

  const colonyRows = useMemo(() => {
    if (!colonyData) return null;
    return colonyData.map((sys) => {
      if (!sys.hydrated && sys.systemAddress !== activeSystemAddress) {
        return { sys, hydrated: false, totalSites: 0, totalArx: 0 };
      }
      const idx = buildObservedAssetsIndex([], sys.stations, sys.depots, sys.signals, sys.surfacePois, catalog);
      const sysSites = buildRenameSites(idx, sys.plans, facilityNameFor);
      const records =
        sys.systemAddress === activeSystemAddress ? systemRecords : colonyPlanned[sys.systemAddress] ?? [];
      const res = resolvePlannedNames(sysSites, records);
      // Other systems' calculator toggles are loaded lazily below; active system uses live state.
      const state = sys.systemAddress === activeSystemAddress ? saved : colonyCalc[sys.systemAddress] ?? { unlockedKeys: [], excludedKeys: [], extraSites: 0 };
      const c = computeRenameCost(sysSites, res, state, rate, scope);
      return { sys, hydrated: true, totalSites: c.totalSites, totalArx: c.totalArx };
    });
  }, [colonyData, colonyPlanned, catalog, facilityNameFor, activeSystemAddress, systemRecords, saved, rate, scope, colonyCalc]);

  const coloniesActive = allColonies && scope === "system";
  const displayTotalArx =
    coloniesActive && colonyRows
      ? colonyRows.reduce((acc, r) => acc + r.totalArx, 0)
      : cost.totalArx;

  const toggleKey = (field: "excludedKeys" | "unlockedKeys", key: string) => {
    setSaved((prev) => {
      const set = new Set(prev[field]);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      return { ...prev, [field]: [...set] };
    });
  };

  const bodyLabel = (bodyId: number | null) =>
    bodyId != null
      ? (() => {
          const n = bodyById.get(bodyId)?.name;
          return n ? shortBodyLabel(n, activeSystemName) : `Body #${bodyId}`;
        })()
      : "Unlinked";

  const budget = arxBudgetShortfall(
    displayTotalArx,
    Number(heldArx) || 0,
    Number(packSize) > 0 ? Number(packSize) : null
  );

  const scopeBtn = (id: RenameScope, label: string) => (
    <button
      type="button"
      onClick={() => setScope(id)}
      className={`px-2 py-0.5 text-caption uppercase border cursor-pointer ${
        scope === id
          ? "border-accent/60 bg-accent/15 text-accent-hi"
          : "border-hairline bg-surface-inset text-ink-secondary hover:text-ink"
      }`}
    >
      {label}
    </button>
  );

  return (
    <section className="relic-panel relic-hud-frame bg-surface-panel border border-hairline p-3.5 space-y-2.5 font-mono-tabular">
      <button
        type="button"
        onClick={() => collapse.toggle("panel")}
        className="w-full flex flex-wrap items-center justify-between gap-2 text-left text-caption uppercase tracking-[0.14em] text-ink cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5">
          {collapsed ? <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" /> : <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />}
          <Coins className="w-3.5 h-3.5 text-status-active" />
          <span>
            System Rename Cost Calculator ({sites.length} Constructions · {rate.toLocaleString()} ARX / Site)
          </span>
        </span>
        <span className="text-caption text-ink-secondary normal-case tracking-normal">
          <span className="text-status-active font-semibold">{displayTotalArx.toLocaleString()} ARX</span>
          {" · "}
          <span>
            {scope === "pending" ? "pending planned renames" : coloniesActive ? "all tracked colony systems" : `${activeSystemName} assets`}
          </span>
        </span>
      </button>

      {!collapsed && (
        <div className="border-t border-hairline pt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex">
              {scopeBtn("pending", "Pending Planned Renames")}
              {scopeBtn("system", "All System Assets")}
            </div>
            {scope === "system" && (
              <label className="inline-flex items-center gap-1.5 text-caption text-ink-secondary cursor-pointer">
                <input type="checkbox" checked={allColonies} onChange={(e) => setAllColonies(e.target.checked)} />
                All Tracked Colony Systems
              </label>
            )}
            <label className="inline-flex items-center gap-1.5 text-caption text-ink-secondary ml-auto">
              Rate
              <input
                type="number"
                min={1}
                value={rate}
                onChange={(e) => {
                  const n = Math.floor(Number(e.target.value));
                  if (Number.isFinite(n) && n > 0) setRate(n);
                }}
                onBlur={() => void setArxRate(rate === DEFAULT_ARX_PER_RENAME ? null : rate).then(setRate)}
                className="w-20 bg-surface-inset border border-hairline px-1.5 py-0.5 text-caption text-ink"
                aria-label="ARX per rename"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-surface-inset border border-hairline px-3 py-2 text-caption">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <div className="text-caption uppercase text-ink-secondary">Estimated Cost</div>
                <div className="text-sm font-semibold text-status-active">{displayTotalArx.toLocaleString()} ARX</div>
              </div>
              <div>
                <div className="text-caption uppercase text-ink-secondary">Breakdown</div>
                <div className="text-sm font-semibold text-ink">
                  {(coloniesActive && colonyRows ? colonyRows.reduce((a, r) => a + r.totalSites, 0) : cost.totalSites).toLocaleString()} ×{" "}
                  {rate.toLocaleString()} ARX = {displayTotalArx.toLocaleString()} ARX
                </div>
              </div>
              <div className="text-caption text-ink-secondary">
                <span className="text-status-complete">{cost.appliedCount} applied</span>
                {" · "}
                <span>{cost.unlockedCount} unlocked</span>
                {" · "}
                <span>{cost.excludedCount} skipped</span>
                {" · "}
                <span className={cost.orphanedCount ? "text-status-active" : ""}>{cost.orphanedCount} orphaned</span>
              </div>
            </div>

            {scope === "system" && (
              <div className="flex items-center gap-2">
                <span className="text-caption text-ink-secondary">Future sites:</span>
                <div className="inline-flex items-center border border-hairline bg-surface-panel">
                  <button
                    type="button"
                    onClick={() => setSaved((prev) => ({ ...prev, extraSites: Math.max(0, prev.extraSites - 1) }))}
                    className="px-2 py-0.5 text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    −
                  </button>
                  <span className="px-2 py-0.5 text-ink border-x border-hairline">{saved.extraSites}</span>
                  <button
                    type="button"
                    onClick={() => setSaved((prev) => ({ ...prev, extraSites: prev.extraSites + 1 }))}
                    className="px-2 py-0.5 text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    +
                  </button>
                </div>
                {(saved.extraSites > 0 || saved.unlockedKeys.length > 0 || saved.excludedKeys.length > 0) && (
                  <button
                    type="button"
                    title="Reset calculator selections"
                    onClick={() => setSaved({ unlockedKeys: [], excludedKeys: [], extraSites: 0 })}
                    className="p-1 border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="text-caption text-ink-secondary">
            {scope === "pending"
              ? `Counts only assets in ${activeSystemName} with a saved planned name that differs from the real in-game name.`
              : `Counts every finished and active construction across ${activeSystemName} (orbital & planetary).`}
            {" "}
            Each {rate.toLocaleString()} ARX purchase permanently unlocks renaming for that site. Applied renames are detected automatically; mark already-paid sites as Unlocked or skip ones keeping their default name. Totals are estimates.
          </div>

          {coloniesActive && (
            <div className="border border-hairline bg-surface-inset p-2 text-caption">
              {colonyUnavailable ? (
                <div className="text-status-active">
                  Cross-system totals need the updated app backend. Rebuild YKE Network once Elite Dangerous is closed to enable them.
                </div>
              ) : colonyRows ? (
                <table className="w-full text-left">
                  <thead className="text-ink-secondary uppercase">
                    <tr>
                      <th className="py-0.5">System</th>
                      <th className="py-0.5 text-right">Sites</th>
                      <th className="py-0.5 text-right">ARX</th>
                    </tr>
                  </thead>
                  <tbody>
                    {colonyRows.map((r) => (
                      <tr key={r.sys.systemAddress}>
                        <td className="py-0.5 text-ink">
                          {r.sys.systemName}
                          {!r.hydrated && <span className="text-status-active ml-1.5">not hydrated</span>}
                        </td>
                        <td className="py-0.5 text-right text-ink-secondary">{r.hydrated ? r.totalSites : "—"}</td>
                        <td className="py-0.5 text-right text-status-active">{r.hydrated ? r.totalArx.toLocaleString() : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="text-ink-secondary">Loading colony systems…</div>
              )}
            </div>
          )}

          {resolution.orphans.length > 0 && (
            <div className="border border-status-active/40 bg-status-active/10 p-2 text-caption space-y-1">
              <div className="uppercase text-status-active">Planned names needing re-link ({resolution.orphans.length})</div>
              {resolution.orphans.map((o) => (
                <div key={o.assetKey} className="flex flex-wrap items-center gap-2">
                  <span className="text-ink">{o.originalName}</span>
                  <span className="text-status-active">↳ Planned: {o.plannedName} · re-link</span>
                  <select
                    defaultValue=""
                    aria-label={`Re-link planned name ${o.plannedName}`}
                    onChange={(e) => {
                      const target = sites.find((s) => s.key === e.target.value);
                      if (!target) return;
                      void (async () => {
                        await savePlannedName({
                          assetKey: target.stableKey,
                          marketId: target.marketId,
                          bodyId: target.bodyId,
                          assetKind: target.kind,
                          originalName: target.name,
                          plannedName: o.plannedName,
                        });
                        await clearPlannedName(o.assetKey);
                      })();
                    }}
                    className="bg-surface-panel border border-hairline px-1 py-0.5 text-caption text-ink"
                  >
                    <option value="">Re-link to…</option>
                    {sites.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void clearPlannedName(o.assetKey)}
                    className="px-1.5 py-0.5 border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              ))}
            </div>
          )}

          {sites.length > 0 && (
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-left border-collapse text-caption">
                <thead className="text-caption uppercase text-ink-secondary border-b border-hairline sticky top-0 bg-surface-panel">
                  <tr>
                    <th className="py-1 pr-2">Construction Site</th>
                    <th className="py-1 px-2 w-24">Body</th>
                    <th className="py-1 px-2 w-24">State</th>
                    <th className="py-1 px-2 w-24 text-center">Status</th>
                    <th className="py-1 px-2 w-24 text-center">Budget</th>
                    <th className="py-1 px-2 w-24 text-center">Unlock</th>
                    <th className="py-1 pl-2 w-20 text-right">ARX</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline/50">
                  {cost.rows.map((row) => {
                    const s = row.site;
                    const badge = row.excluded
                      ? "SKIP"
                      : row.applied
                        ? "APPLIED"
                        : row.unlocked
                          ? "UNLOCKED"
                          : row.status === "pending"
                            ? "PENDING"
                            : "—";
                    return (
                      <tr key={s.key} className="hover:bg-surface-hover/50">
                        <td className="py-1.5 pr-2 text-ink">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-medium">{s.name}</span>
                            <span className="text-caption text-ink-secondary uppercase">
                              [{s.slotKind === "orbital" ? "ORB" : "SURF"}]
                            </span>
                          </div>
                          <PlannedNameSubtag
                            editable
                            target={{
                              key: s.key,
                              marketId: s.marketId,
                              bodyId: s.bodyId,
                              realName: s.name,
                              kind: s.kind,
                            }}
                          />
                        </td>
                        <td className="py-1.5 px-2 text-ink-secondary whitespace-nowrap">{bodyLabel(s.bodyId)}</td>
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <span
                            className={`px-1 py-0.25 text-caption uppercase border ${
                              s.state === "active"
                                ? "border-status-active/45 bg-status-active/12 text-status-active"
                                : "border-status-complete/40 bg-status-complete/10 text-status-complete"
                            }`}
                          >
                            {s.state === "active" ? "ACTIVE" : "BUILT"}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-center text-caption text-ink-secondary">{badge}</td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => toggleKey("excludedKeys", s.key)}
                            className={`px-1.5 py-0.5 text-caption uppercase border cursor-pointer ${
                              !row.excluded
                                ? "border-accent/50 bg-accent/15 text-accent-hi"
                                : "border-hairline bg-surface-inset text-ink-secondary"
                            }`}
                          >
                            {row.excluded ? "SKIP" : "RENAME"}
                          </button>
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          {!row.excluded ? (
                            <button
                              type="button"
                              onClick={() => toggleKey("unlockedKeys", s.key)}
                              className={`px-1.5 py-0.5 text-caption uppercase border cursor-pointer ${
                                row.unlocked
                                  ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                                  : "border-status-active/45 bg-status-active/12 text-status-active"
                              }`}
                            >
                              {row.unlocked ? "UNLOCKED" : "DUE"}
                            </button>
                          ) : (
                            <span className="text-ink-secondary">--</span>
                          )}
                        </td>
                        <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                          {row.counted ? (
                            <span className="text-status-active">{rate.toLocaleString()}</span>
                          ) : (
                            <span className="text-ink-secondary">0</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="border-t border-hairline pt-2">
            <button
              type="button"
              onClick={() => collapse.toggle("budget")}
              className="text-caption uppercase tracking-[0.12em] text-ink-secondary hover:text-ink cursor-pointer"
            >
              {budgetCollapsed ? "▸" : "▾"} ARX budget helper (reference only)
            </button>
            {!budgetCollapsed && (
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-caption text-ink-secondary">
                <span>Reference only — pack sizes and prices are not verified by YKE Network.</span>
                <label className="inline-flex items-center gap-1">
                  ARX held
                  <input value={heldArx} onChange={(e) => setHeldArx(e.target.value)} inputMode="numeric" className="w-20 bg-surface-inset border border-hairline px-1.5 py-0.5 text-ink" />
                </label>
                <label className="inline-flex items-center gap-1">
                  Pack size
                  <input value={packSize} onChange={(e) => setPackSize(e.target.value)} inputMode="numeric" className="w-20 bg-surface-inset border border-hairline px-1.5 py-0.5 text-ink" />
                </label>
                <span className="text-ink">
                  Shortfall: {budget.shortfall.toLocaleString()} ARX
                  {budget.packs != null ? ` · ${budget.packs} pack${budget.packs === 1 ? "" : "s"}` : ""}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
