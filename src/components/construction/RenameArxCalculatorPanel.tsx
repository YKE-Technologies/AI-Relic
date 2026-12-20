import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Coins, RotateCcw } from "lucide-react";
import {
  stripConstructionPrefix,
  type ConstructionPlanItem,
  type ObservedAssetsIndex,
} from "../../lib/trailblazers/planner";
import type { SystemBody } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";

const ARX_PER_RENAME = 5_000;
const STORAGE_KEY = "airelic.planning.arxRenames.v2";

interface SavedArxState {
  /** Construction keys marked as already renamed / paid (one-time permanent unlock). */
  unlockedKeys: string[];
  /** Construction keys excluded from rename budget (keeping default name). */
  excludedKeys: string[];
  /** Extra hypothetical construction sites to budget for. */
  extraSites: number;
}

function loadSavedState(): SavedArxState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { unlockedKeys: [], excludedKeys: [], extraSites: 0 };
    const parsed = JSON.parse(raw) as Partial<SavedArxState>;
    return {
      unlockedKeys: Array.isArray(parsed.unlockedKeys)
        ? parsed.unlockedKeys.map(String)
        : [],
      excludedKeys: Array.isArray(parsed.excludedKeys)
        ? parsed.excludedKeys.map(String)
        : [],
      extraSites:
        typeof parsed.extraSites === "number" && Number.isFinite(parsed.extraSites)
          ? Math.max(0, Math.floor(parsed.extraSites))
          : 0,
    };
  } catch {
    return { unlockedKeys: [], excludedKeys: [], extraSites: 0 };
  }
}

export interface SystemConstructionSite {
  key: string;
  name: string;
  bodyName: string;
  slotKind: "orbital" | "surface";
  state: "built" | "active";
  detail: string;
}

interface RenameArxCalculatorPanelProps {
  observed: ObservedAssetsIndex;
  plans: readonly ConstructionPlanItem[];
  bodyById: ReadonlyMap<number, SystemBody>;
  facilityNameFor: (key: string) => string;
}

/**
 * One-time 5,000 ARX permanent rename cost calculator based on ALL finished and
 * active constructions across HIP 88323 (observed stations/settlements/depots
 * plus built/active plan entries, deduplicated).
 */
export function RenameArxCalculatorPanel({
  observed,
  plans,
  bodyById,
  facilityNameFor,
}: RenameArxCalculatorPanelProps) {
  const collapse = useCollapsibleSet("planning.arxCalc", ["panel"]);
  const collapsed = collapse.isCollapsed("panel");

  const [saved, setSaved] = useState<SavedArxState>(loadSavedState);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // ignore storage restrictions
    }
  }, [saved]);

  const unlockedSet = useMemo(() => new Set(saved.unlockedKeys), [saved.unlockedKeys]);
  const excludedSet = useMemo(() => new Set(saved.excludedKeys), [saved.excludedKeys]);

  const sites = useMemo<SystemConstructionSite[]>(() => {
    const out: SystemConstructionSite[] = [];
    const seenNorm = new Set<string>();

    const shortBody = (bodyId: number | null) =>
      bodyId != null
        ? bodyById.get(bodyId)?.name.replace(/^HIP 88323\s*/i, "") ?? `Body #${bodyId}`
        : "Unlinked";

    const pushSite = (
      bodyId: number | null,
      rawName: string,
      slotKind: "orbital" | "surface",
      state: "built" | "active",
      detail: string,
      fallbackKey: string
    ) => {
      const clean = stripConstructionPrefix(rawName) || rawName;
      const norm = `${bodyId ?? "u"}:${clean.toLowerCase()}`;
      if (seenNorm.has(norm)) return;
      seenNorm.add(norm);
      out.push({
        key: fallbackKey,
        name: clean,
        bodyName: shortBody(bodyId),
        slotKind,
        state,
        detail,
      });
    };

    for (const [bodyId, list] of observed.byBody.entries()) {
      for (const a of list) {
        pushSite(bodyId, a.cleanName, a.slotKind, a.state, a.stationType, a.key);
      }
    }
    for (const a of observed.unlinked) {
      pushSite(null, a.cleanName, a.slotKind, a.state, a.stationType, a.key);
    }
    for (const p of plans) {
      if (p.status !== "built" && p.status !== "active") continue;
      const facName = facilityNameFor(p.facilityKey);
      pushSite(
        p.bodyId,
        p.customName || facName,
        p.slotKind,
        p.status,
        facName,
        `plan:${p.id}`
      );
    }

    return out.sort(
      (a, b) =>
        (a.state === "active" ? 0 : 1) - (b.state === "active" ? 0 : 1) ||
        a.bodyName.localeCompare(b.bodyName) ||
        a.name.localeCompare(b.name)
    );
  }, [observed, plans, bodyById, facilityNameFor]);

  const totals = useMemo(() => {
    let includedSites = 0;
    let unlockedSites = 0;
    for (const s of sites) {
      if (!excludedSet.has(s.key)) {
        includedSites += 1;
        if (unlockedSet.has(s.key)) unlockedSites += 1;
      }
    }
    const totalBudgetSites = includedSites + saved.extraSites;
    const remainingSites = Math.max(0, totalBudgetSites - unlockedSites);
    return {
      systemTotalSites: sites.length,
      totalBudgetSites,
      unlockedSites,
      remainingSites,
      totalArx: totalBudgetSites * ARX_PER_RENAME,
      spentArx: unlockedSites * ARX_PER_RENAME,
      remainingArx: remainingSites * ARX_PER_RENAME,
    };
  }, [sites, excludedSet, unlockedSet, saved.extraSites]);

  const toggleExcluded = (key: string) => {
    setSaved((prev) => {
      const set = new Set(prev.excludedKeys);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      return { ...prev, excludedKeys: [...set] };
    });
  };

  const toggleUnlocked = (key: string) => {
    setSaved((prev) => {
      const set = new Set(prev.unlockedKeys);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      return { ...prev, unlockedKeys: [...set] };
    });
  };

  return (
    <section className="bg-[#101218] border border-[#242936] p-3.5 space-y-2.5 font-mono-tabular">
      <button
        type="button"
        onClick={() => collapse.toggle("panel")}
        className="w-full flex flex-wrap items-center justify-between gap-2 text-left text-[11px] uppercase tracking-[0.14em] text-[#EDF2FA] cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5">
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
          )}
          <Coins className="w-3.5 h-3.5 text-[#D99B38]" />
          <span>
            System Rename Cost Calculator ({totals.systemTotalSites} Constructions · 5,000 ARX / Site)
          </span>
        </span>
        <span className="text-[10px] text-[#8B93A7] normal-case tracking-normal">
          <span className="text-[#F5C97B] font-semibold">
            {totals.remainingArx.toLocaleString()} ARX remaining
          </span>
          {" · "}
          <span>
            {totals.totalBudgetSites} site{totals.totalBudgetSites === 1 ? "" : "s"} (
            {totals.totalArx.toLocaleString()} ARX total)
          </span>
        </span>
      </button>

      {!collapsed && (
        <div className="border-t border-[#242936] pt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#090A0D] border border-[#242936] px-3 py-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <div className="text-[9px] uppercase text-[#8B93A7]">
                  Remaining Budget
                </div>
                <div className="text-sm font-semibold text-[#F5C97B]">
                  {totals.remainingArx.toLocaleString()} ARX
                </div>
              </div>
              <div>
                <div className="text-[9px] uppercase text-[#8B93A7]">
                  Already Unlocked
                </div>
                <div className="text-sm font-semibold text-[#4FB39A]">
                  {totals.spentArx.toLocaleString()} ARX ({totals.unlockedSites})
                </div>
              </div>
              <div>
                <div className="text-[9px] uppercase text-[#8B93A7]">
                  Full Colony Rename Total
                </div>
                <div className="text-sm font-semibold text-[#EDF2FA]">
                  {totals.totalArx.toLocaleString()} ARX ({totals.totalBudgetSites} sites)
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] text-[#8B93A7]">Future sites:</span>
              <div className="inline-flex items-center border border-[#242936] bg-[#101218]">
                <button
                  type="button"
                  onClick={() =>
                    setSaved((prev) => ({
                      ...prev,
                      extraSites: Math.max(0, prev.extraSites - 1),
                    }))
                  }
                  className="px-2 py-0.5 text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
                >
                  −
                </button>
                <span className="px-2 py-0.5 text-[#EDF2FA] border-x border-[#242936]">
                  {saved.extraSites}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSaved((prev) => ({
                      ...prev,
                      extraSites: prev.extraSites + 1,
                    }))
                  }
                  className="px-2 py-0.5 text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
                >
                  +
                </button>
              </div>
              {(saved.extraSites > 0 ||
                saved.unlockedKeys.length > 0 ||
                saved.excludedKeys.length > 0) && (
                <button
                  type="button"
                  title="Reset calculator selections"
                  onClick={() =>
                    setSaved({ unlockedKeys: [], excludedKeys: [], extraSites: 0 })
                  }
                  className="p-1 border border-[#242936] text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="text-[10px] text-[#8B93A7]">
            Counts every finished and active construction across HIP 88323
            (orbital &amp; planetary). Each 5,000 ARX purchase permanently unlocks
            renaming for that site. Mark already-paid sites as Unlocked or skip
            ones keeping their default name.
          </div>

          {sites.length > 0 && (
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="text-[9px] uppercase text-[#8B93A7] border-b border-[#242936] sticky top-0 bg-[#101218]">
                  <tr>
                    <th className="py-1 pr-2">Construction Site</th>
                    <th className="py-1 px-2 w-24">Body</th>
                    <th className="py-1 px-2 w-24">State</th>
                    <th className="py-1 px-2 w-24 text-center">Budget</th>
                    <th className="py-1 px-2 w-24 text-center">Unlock</th>
                    <th className="py-1 pl-2 w-20 text-right">ARX</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242936]/50">
                  {sites.map((s) => {
                    const excluded = excludedSet.has(s.key);
                    const unlocked = unlockedSet.has(s.key);
                    return (
                      <tr key={s.key} className="hover:bg-[#161922]/50">
                        <td className="py-1.5 pr-2 text-[#EDF2FA]">
                          <span className="font-medium">{s.name}</span>
                          <span className="text-[9px] text-[#8B93A7] ml-1.5 uppercase">
                            [{s.slotKind === "orbital" ? "ORB" : "SURF"}]
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-[#8B93A7] whitespace-nowrap">
                          {s.bodyName}
                        </td>
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <span
                            className={`px-1 py-0.25 text-[9px] uppercase border ${
                              s.state === "active"
                                ? "border-[#D99B38]/45 bg-[#D99B38]/12 text-[#F5C97B]"
                                : "border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[#4FB39A]"
                            }`}
                          >
                            {s.state === "active" ? "ACTIVE" : "BUILT"}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => toggleExcluded(s.key)}
                            className={`px-1.5 py-0.5 text-[9px] uppercase border cursor-pointer ${
                              !excluded
                                ? "border-[#3B9EFF]/50 bg-[#3B9EFF]/15 text-[#6CC6FF]"
                                : "border-[#242936] bg-[#090A0D] text-[#5A6275]"
                            }`}
                          >
                            {excluded ? "SKIP" : "RENAME"}
                          </button>
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          {!excluded ? (
                            <button
                              type="button"
                              onClick={() => toggleUnlocked(s.key)}
                              className={`px-1.5 py-0.5 text-[9px] uppercase border cursor-pointer ${
                                unlocked
                                  ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                                  : "border-[#D99B38]/45 bg-[#D99B38]/12 text-[#F5C97B]"
                              }`}
                            >
                              {unlocked ? "UNLOCKED" : "DUE"}
                            </button>
                          ) : (
                            <span className="text-[#5A6275]">--</span>
                          )}
                        </td>
                        <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                          {excluded ? (
                            <span className="text-[#5A6275]">0</span>
                          ) : unlocked ? (
                            <span className="text-[#4FB39A] line-through opacity-75">
                              5,000
                            </span>
                          ) : (
                            <span className="text-[#F5C97B]">5,000</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
