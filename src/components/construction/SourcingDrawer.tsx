import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Clock,
  Layers,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { queryMultiCommoditySources } from "../../lib/ipc";
import type {
  MultiCommodityQueryItem,
  MultiCommoditySourceResult,
} from "../../lib/types";
import { useAppStore } from "../../store/appStore";

export interface DeficitCommodityOption {
  name: string;
  deficit: number;
  /** Optional total mission reward credits for Source & Return buy-cost vs. reward checks. */
  rewardCredits?: number;
  /** Optional active contract count requesting this commodity. */
  missionCount?: number;
}

interface SourcingDrawerProps {
  commodityName: string | null;
  defaultMinSupply: number;
  availableDeficits?: DeficitCommodityOption[];
  referenceSystem?: string | null;
  contextLabel?: string | null;
  onClose: () => void;
}

function formatCompactCr(credits: number): string {
  const abs = Math.abs(credits);
  const sign = credits < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B Cr`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M Cr`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000).toLocaleString()}k Cr`;
  return `${sign}${Math.round(abs).toLocaleString()} Cr`;
}

function formatAgeLabel(ageHours: number | null): {
  text: string;
  tone: "fresh" | "aging" | "stale";
} {
  if (ageHours === null) return { text: "Age unknown", tone: "stale" };
  if (ageHours < 1) {
    return { text: `${Math.max(1, Math.round(ageHours * 60))}m ago · FRESH`, tone: "fresh" };
  }
  if (ageHours <= 6) {
    return { text: `${ageHours.toFixed(1)}h ago · FRESH`, tone: "fresh" };
  }
  if (ageHours <= 24) {
    return { text: `${Math.round(ageHours)}h ago`, tone: "aging" };
  }
  return {
    text: `${(ageHours / 24).toFixed(1)}d ago · STALE`,
    tone: "stale",
  };
}

export function SourcingDrawer({
  commodityName,
  defaultMinSupply,
  availableDeficits = [],
  referenceSystem = null,
  contextLabel = null,
  onClose,
}: SourcingDrawerProps) {
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const profile = useAppStore((s) => s.snapshot?.activeProfile);
  const activeSystemName = useAppStore((s) => s.snapshot?.systemName ?? "HIP 88323");

  const [basket, setBasket] = useState<MultiCommodityQueryItem[]>([]);
  const [customInput, setCustomInput] = useState("");
  const [padSize, setPadSize] = useState<"L" | "M">(
    profile?.defaultPadSize === "M" ? "M" : "L"
  );
  const [maxLy, setMaxLy] = useState(profile?.defaultSourcingLy ?? 50);
  const [maxAgeHours, setMaxAgeHours] = useState<number>(24);
  const [excludeCarriers, setExcludeCarriers] = useState(true);
  const [useRefAnchor, setUseRefAnchor] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string | null>(null);
  const [results, setResults] = useState<MultiCommoditySourceResult[]>([]);

  const normalizedRef = referenceSystem?.trim() || null;
  const effectiveAnchor =
    useRefAnchor && normalizedRef ? normalizedRef : activeSystemName;
  const deficitsFingerprint = useMemo(
    () =>
      availableDeficits
        .slice(0, 8)
        .map((d) => `${d.name}:${d.deficit}:${d.rewardCredits ?? 0}`)
        .join("|"),
    [availableDeficits]
  );
  const deficitByNameLower = useMemo(() => {
    const map = new Map<string, DeficitCommodityOption>();
    for (const d of availableDeficits) {
      map.set(d.name.trim().toLowerCase(), d);
    }
    return map;
  }, [availableDeficits]);

  // Reset anchor preference when switching reference system
  useEffect(() => {
    setUseRefAnchor(true);
  }, [normalizedRef]);

  // Initialize basket whenever opened with a target commodity (or multi-mode)
  useEffect(() => {
    if (!commodityName) return;
    if (commodityName === "__MULTI__") {
      const top = availableDeficits.slice(0, 4).map((d) => ({
        name: d.name,
        minSupply: Math.max(100, Math.min(d.deficit, profile?.shipCargoCapacity ?? 720)),
      }));
      setBasket(top);
    } else {
      setBasket([
        {
          name: commodityName,
          minSupply: Math.max(100, Math.min(defaultMinSupply || 100, profile?.shipCargoCapacity ?? 720)),
        },
      ]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commodityName, defaultMinSupply, deficitsFingerprint]);

  const basketNamesLower = useMemo(
    () => new Set(basket.map((b) => b.name.toLowerCase())),
    [basket]
  );

  const runLookup = async (
    itemsToRun: MultiCommodityQueryItem[] = basket,
    anchorOverride?: string | null
  ) => {
    if (itemsToRun.length === 0 || localOnlyMode) return;
    setLoading(true);
    setError(null);
    const anchorToUse =
      anchorOverride !== undefined
        ? anchorOverride
        : useRefAnchor
          ? normalizedRef
          : null;
    try {
      const rows = await queryMultiCommoditySources(
        itemsToRun,
        padSize,
        maxLy,
        maxAgeHours > 0 ? maxAgeHours : null,
        excludeCarriers,
        anchorToUse
      );
      setResults(rows);
      setLastRefreshed(
        new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (commodityName && basket.length > 0 && !localOnlyMode) {
      void runLookup(basket);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basket.length, commodityName, normalizedRef, useRefAnchor, deficitsFingerprint]);

  const toggleDeficitInBasket = (d: DeficitCommodityOption) => {
    if (basketNamesLower.has(d.name.toLowerCase())) {
      setBasket((prev) =>
        prev.filter((b) => b.name.toLowerCase() !== d.name.toLowerCase())
      );
    } else if (basket.length < 6) {
      setBasket((prev) => [
        ...prev,
        {
          name: d.name,
          minSupply: Math.max(
            100,
            Math.min(d.deficit, profile?.shipCargoCapacity ?? 720)
          ),
        },
      ]);
    }
  };

  const addCustomCommodity = () => {
    const clean = customInput.trim();
    if (!clean || basket.length >= 6 || basketNamesLower.has(clean.toLowerCase())) {
      return;
    }
    setBasket((prev) => [...prev, { name: clean, minSupply: 100 }]);
    setCustomInput("");
  };

  if (!commodityName) return null;

  return (
    <div className="w-[450px] bg-surface-panel border-l border-hairline flex flex-col shrink-0 overflow-hidden">
      {/* Header */}
      <div className="p-3.5 border-b border-hairline flex items-center justify-between bg-surface-inset">
        <div className="min-w-0">
          <div className="text-micro font-mono-tabular uppercase tracking-[0.16em] text-accent-hi flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {contextLabel || "Multi-Commodity One-Stop Sourcing"}
            </span>
          </div>
          <div className="text-xs font-mono-tabular text-ink-secondary mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>
              Anchor: <strong className="text-ink">{effectiveAnchor}</strong>
            </span>
            {normalizedRef &&
              normalizedRef.toLowerCase() !== activeSystemName.toLowerCase() && (
                <button
                  type="button"
                  onClick={() => setUseRefAnchor((v) => !v)}
                  className="text-micro text-accent-hi hover:underline cursor-pointer"
                >
                  {useRefAnchor
                    ? `Switch to ${activeSystemName}`
                    : `Use ${normalizedRef}`}
                </button>
              )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Multi-Commodity Basket & Quick Deficit Chips */}
      <div className="p-3.5 border-b border-hairline space-y-2.5 bg-surface-canvas/70 font-mono-tabular text-caption">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-micro uppercase text-ink-secondary">
            <span>Search Basket ({basket.length}/6)</span>
            {availableDeficits.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  const top = availableDeficits.slice(0, 4).map((d) => ({
                    name: d.name,
                    minSupply: Math.max(
                      100,
                      Math.min(d.deficit, profile?.shipCargoCapacity ?? 720)
                    ),
                  }));
                  setBasket(top);
                  void runLookup(top);
                }}
                className="text-accent-hi hover:underline cursor-pointer"
              >
                Load Top 4 Needs
              </button>
            )}
          </div>

          {basket.length === 0 ? (
            <div className="text-micro text-ink-tertiary py-1">
              Pick needed commodities below or add a commodity name.
            </div>
          ) : (
            <div className="space-y-1">
              {basket.map((item) => (
                <div
                  key={item.name}
                  className="flex items-center justify-between gap-2 px-2 py-1 bg-surface-panel border border-hairline"
                >
                  <span className="text-ink truncate flex-1">
                    {item.name}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-micro text-ink-tertiary">MIN</span>
                    <input
                      type="number"
                      min={1}
                      value={item.minSupply}
                      onChange={(e) => {
                        const val = Math.max(1, Number(e.target.value) || 1);
                        setBasket((prev) =>
                          prev.map((b) =>
                            b.name === item.name ? { ...b, minSupply: val } : b
                          )
                        );
                      }}
                      className="w-16 bg-surface-canvas border border-hairline px-1.5 py-0.5 text-micro text-ink text-right"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setBasket((prev) =>
                          prev.filter((b) => b.name !== item.name)
                        )
                      }
                      className="text-ink-tertiary hover:text-status-warning cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Quick-add remaining depot deficits */}
          {availableDeficits.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5 max-h-20 overflow-y-auto">
              {availableDeficits.slice(0, 12).map((d) => {
                const selected = basketNamesLower.has(d.name.toLowerCase());
                return (
                  <button
                    key={d.name}
                    type="button"
                    onClick={() => toggleDeficitInBasket(d)}
                    className={`px-1.5 py-0.5 text-micro border cursor-pointer transition-colors ${
                      selected
                        ? "border-status-complete bg-status-complete/15 text-status-complete"
                        : "border-hairline bg-surface-panel text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {selected ? "✓ " : "+ "}
                    {d.name} ({d.deficit.toLocaleString()}t)
                  </button>
                );
              })}
            </div>
          )}

          {/* Manual commodity add */}
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCustomCommodity();
                }
              }}
              placeholder="Add another commodity (e.g. Steel, Titanium)..."
              className="flex-1 bg-surface-panel border border-hairline px-2 py-1 text-micro text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
            <button
              type="button"
              disabled={!customInput.trim() || basket.length >= 6}
              onClick={addCustomCommodity}
              className="px-2 py-1 border border-line-strong bg-surface-elevated text-ink hover:border-accent inline-flex items-center gap-1 text-micro cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3 h-3" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {/* Filters: Pad, Range, Freshness, Carriers */}
        <div className="grid grid-cols-3 gap-2 pt-1 border-t border-hairline">
          <label className="space-y-1">
            <span className="text-micro uppercase text-ink-secondary">Pad Size</span>
            <select
              value={padSize}
              onChange={(e) => setPadSize(e.target.value as "L" | "M")}
              className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink focus:outline-none focus:border-accent"
            >
              <option value="L">Large (L)</option>
              <option value="M">Medium+ (M/L)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-micro uppercase text-ink-secondary">Max LY</span>
            <input
              type="number"
              value={maxLy}
              onChange={(e) =>
                setMaxLy(Math.max(5, Math.min(250, Number(e.target.value) || 50)))
              }
              className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink focus:outline-none focus:border-accent"
            />
          </label>
          <label className="space-y-1">
            <span className="text-micro uppercase text-ink-secondary">Max Age</span>
            <select
              value={maxAgeHours}
              onChange={(e) => setMaxAgeHours(Number(e.target.value))}
              className="w-full bg-surface-panel border border-hairline px-2 py-1 text-ink focus:outline-none focus:border-accent"
            >
              <option value={6}>Fresh (≤ 6h)</option>
              <option value={24}>Recent (≤ 24h)</option>
              <option value={72}>3 Days (≤ 72h)</option>
              <option value={0}>Any Age</option>
            </select>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 text-micro">
          <label className="inline-flex items-center gap-1.5 text-ink-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={excludeCarriers}
              onChange={(e) => setExcludeCarriers(e.target.checked)}
              className="accent-accent"
            />
            <span>Exclude Fleet Carriers</span>
          </label>
          {lastRefreshed && (
            <span className="text-micro text-ink-tertiary">
              Pulled {lastRefreshed}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={loading || localOnlyMode || basket.length === 0}
          onClick={() => void runLookup()}
          className="w-full py-1.5 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
        >
          {loading ? (
            <RefreshCw className="w-3 h-3 animate-spin" />
          ) : (
            <Search className="w-3 h-3" />
          )}
          <span>
            {loading
              ? "Querying Live EDDN/Spansh..."
              : `Refresh Live One-Stop Search (${basket.length})`}
          </span>
        </button>
      </div>

      {/* Results */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
        {localOnlyMode && (
          <div className="p-3 border border-status-active/50 bg-status-active/10 text-caption font-mono-tabular text-status-active flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Local-Only Mode is active. Disable it in Settings to run read-only
              market queries.
            </span>
          </div>
        )}

        {error && (
          <div className="p-3 border border-status-critical/50 bg-status-critical/10 text-caption font-mono-tabular text-status-critical">
            {error}
          </div>
        )}

        {!loading && !error && !localOnlyMode && results.length === 0 && (
          <div className="text-xs font-mono-tabular text-ink-secondary py-8 text-center space-y-1">
            <div>No fresh stations matched within {maxLy} LY.</div>
            <div className="text-micro text-ink-tertiary">
              Try increasing Max Range, widening Max Age, or lowering min stock.
            </div>
          </div>
        )}

        {results.map((r, idx) => {
          const isAllInOne =
            r.requestedCount > 1 && r.matchedCount === r.requestedCount;
          const age = formatAgeLabel(r.ageHours);
          return (
            <div
              key={`${r.systemName}-${r.stationName}-${idx}`}
              className={`bg-surface-canvas border p-2.5 font-mono-tabular space-y-1.5 ${
                isAllInOne
                  ? "border-status-complete/55"
                  : "border-hairline hover:border-line-strong"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-ink truncate">
                    {r.stationName}
                  </div>
                  <div className="text-micro text-ink-secondary truncate">
                    {r.systemName} · {r.stationType}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {r.requestedCount > 1 && (
                    <span
                      className={`px-1.5 py-0.5 text-micro border uppercase ${
                        isAllInOne
                          ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                          : "border-status-active/50 bg-status-active/12 text-status-active"
                      }`}
                    >
                      {r.matchedCount}/{r.requestedCount}
                      {isAllInOne ? " 1-STOP" : ""}
                    </span>
                  )}
                  <span className="px-1.5 py-0.5 text-micro border border-accent/40 text-accent-hi">
                    {r.distanceLy.toFixed(1)} LY
                  </span>
                </div>
              </div>

              {/* Per-commodity stock breakdown + optional Source & Return buy-cost check */}
              {(() => {
                let estBuyCost = 0;
                let matchedReward = 0;
                let totalNeededTons = 0;
                let hasRewardContext = false;
                for (const c of r.commodities) {
                  const opt = deficitByNameLower.get(c.name.trim().toLowerCase());
                  if (opt && opt.rewardCredits && opt.rewardCredits > 0 && c.buyPrice > 0) {
                    hasRewardContext = true;
                    estBuyCost += c.buyPrice * opt.deficit;
                    matchedReward += opt.rewardCredits;
                    totalNeededTons += opt.deficit;
                  }
                }
                const netMargin = matchedReward - estBuyCost;
                const marginPct =
                  matchedReward > 0 ? (netMargin / matchedReward) * 100 : 0;

                return (
                  <>
                    <div className="space-y-1 border-t border-hairline pt-1.5 text-micro">
                      {r.commodities.map((c) => {
                        const opt = deficitByNameLower.get(c.name.trim().toLowerCase());
                        return (
                          <div
                            key={c.name}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="text-ink truncate">
                              {c.name}
                              {opt && opt.deficit > 0 && (
                                <span className="text-ink-tertiary ml-1">
                                  (need {opt.deficit.toLocaleString()}t)
                                </span>
                              )}
                            </span>
                            <span className="text-status-complete shrink-0">
                              {c.supply.toLocaleString()} t
                              {c.buyPrice > 0 && (
                                <span className="text-ink-secondary ml-1.5">
                                  @ {c.buyPrice.toLocaleString()} CR
                                </span>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {hasRewardContext && (
                      <div
                        className={`px-2 py-1 border text-micro flex flex-wrap items-center justify-between gap-1.5 ${
                          netMargin <= 0
                            ? "border-status-critical/50 bg-status-critical/10 text-status-warning"
                            : marginPct < 15
                              ? "border-status-active/45 bg-status-active/10 text-status-active"
                              : "border-status-complete/40 bg-status-complete/10 text-status-complete"
                        }`}
                      >
                        <span className="text-ink-secondary">
                          Buy {totalNeededTons.toLocaleString()}t:{" "}
                          <strong className="text-ink">
                            {formatCompactCr(estBuyCost)}
                          </strong>{" "}
                          vs. {formatCompactCr(matchedReward)}
                        </span>
                        <span className="font-semibold">
                          Net {netMargin >= 0 ? "+" : ""}
                          {formatCompactCr(netMargin)}
                        </span>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* Pad, LS, and Freshness footer */}
              <div className="flex items-center justify-between text-micro pt-1 border-t border-hairline">
                <span className="text-ink-secondary">
                  PAD <strong className="text-ink">{r.maxPadSize}</strong> ·{" "}
                  {Math.round(r.distanceToArrivalLs).toLocaleString()} LS
                </span>
                <span
                  className={`inline-flex items-center gap-1 ${
                    age.tone === "fresh"
                      ? "text-status-complete"
                      : age.tone === "aging"
                        ? "text-status-active"
                        : "text-status-warning"
                  }`}
                >
                  <Clock className="w-2.5 h-2.5" />
                  <span>{age.text}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Universal app-wide commodity sourcing overlay.
 * Mounted once in App.tsx and triggered from any workspace (Missions, Construction,
 * Planning, Hauling, Commodities, Carriers, Trade) via `useAppStore.openSourcingDrawer`.
 */
export function GlobalSourcingDrawer() {
  const target = useAppStore((s) => s.sourcingDrawer);
  const closeSourcingDrawer = useAppStore((s) => s.closeSourcingDrawer);
  const depots = useAppStore((s) => s.snapshot?.depots);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") closeSourcingDrawer();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target, closeSourcingDrawer]);

  const fallbackDeficits = useMemo<DeficitCommodityOption[]>(() => {
    if (target?.availableDeficits && target.availableDeficits.length > 0) {
      return target.availableDeficits;
    }
    const map = new Map<string, DeficitCommodityOption>();
    for (const d of depots ?? []) {
      if (d.complete || d.failed) continue;
      for (const r of d.resources) {
        const rem = Math.max(0, r.required - r.provided);
        if (rem <= 0) continue;
        const key = r.name.toLowerCase();
        const prev = map.get(key);
        if (prev) prev.deficit += rem;
        else map.set(key, { name: r.name, deficit: rem });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.deficit - a.deficit);
  }, [target?.availableDeficits, depots]);

  if (!target) return null;

  return (
    <aside
      aria-label="Universal Commodity Sourcing Drawer"
      className="fixed top-10 right-0 bottom-7 z-40 shadow-2xl flex max-w-full"
    >
      <SourcingDrawer
        commodityName={target.name}
        defaultMinSupply={target.deficit}
        availableDeficits={fallbackDeficits}
        referenceSystem={target.referenceSystem ?? null}
        contextLabel={target.contextLabel ?? null}
        onClose={closeSourcingDrawer}
      />
    </aside>
  );
}
