import { useEffect, useMemo, useState } from "react";
import {
  economyColor,
  KEY_SERVICE_LABELS,
  StationEconomiesPanel,
} from "./StationEconomiesPanel";
import { ColonySlidersPanel } from "./ColonySlidersPanel";
import { FinanceBankPanel } from "./FinanceBankPanel";
import {
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Layers,
  Network,
  RefreshCw,
  Wrench,
} from "lucide-react";
import { shortBodyLabel } from "../../lib/orbital/bodyLabel";
import {
  buildObservedAssetsIndex,
  computeSystemEconomyMatrix,
} from "../../lib/trailblazers/planner";
import { computeBuiltVsPlannedStats } from "../../lib/status/factionsEconomy";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";

const RETRO_OVERRIDES_KEY = "airelic.economy.retroFacilityOverrides.v1";
const HIP_88323_ADDRESS = 560182888811;

function loadRetroOverrides(systemAddress: number): Record<string, string> {
  try {
    const raw =
      window.localStorage.getItem(`${RETRO_OVERRIDES_KEY}:${systemAddress}`) ??
      (systemAddress === HIP_88323_ADDRESS
        ? window.localStorage.getItem(RETRO_OVERRIDES_KEY)
        : null);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

type EconomySubTab = "sliders" | "matrix" | "markets" | "finance";
const ECONOMY_TABS: readonly EconomySubTab[] = [
  "sliders",
  "matrix",
  "markets",
  "finance",
];

export function EconomyPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const triggerJournalRescan = useAppStore((s) => s.triggerJournalRescan);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const sec = useCollapsibleSet("economy_page_sections", ["asset_ledger"]);
  const [economyTab, setEconomyTab] = usePersistedSubTab<EconomySubTab>(
    "economy",
    "sliders",
    ECONOMY_TABS
  );

  useBridgeSubTab("economy", ECONOMY_TABS, economyTab, setEconomyTab);
  const [scanning, setScanning] = useState(false);

  const bgs = snapshot?.systemBgs ?? null;
  const bodies = snapshot?.bodies ?? [];
  const stations = snapshot?.stations ?? [];
  const depots = snapshot?.depots ?? [];
  const signals = snapshot?.signals ?? [];
  const surfacePois = snapshot?.surfacePois ?? [];
  const plans = snapshot?.plans ?? [];
  const activeSystemName = snapshot?.systemName || "HIP 88323";
  const activeSystemAddress = snapshot?.systemAddress ?? HIP_88323_ADDRESS;

  const [retroState, setRetroState] = useState<{
    address: number;
    overrides: Record<string, string>;
  }>(() => ({
    address: activeSystemAddress,
    overrides: loadRetroOverrides(activeSystemAddress),
  }));
  // Re-load cleanly when the active system changes (render-time adjustment).
  if (retroState.address !== activeSystemAddress) {
    setRetroState({
      address: activeSystemAddress,
      overrides: loadRetroOverrides(activeSystemAddress),
    });
  }
  const retroOverrides =
    retroState.address === activeSystemAddress
      ? retroState.overrides
      : loadRetroOverrides(activeSystemAddress);
  const setRetroOverrides = (
    updater:
      | Record<string, string>
      | ((prev: Record<string, string>) => Record<string, string>)
  ) => {
    setRetroState((prev) => {
      const base =
        prev.address === activeSystemAddress
          ? prev.overrides
          : loadRetroOverrides(activeSystemAddress);
      const next = typeof updater === "function" ? updater(base) : updater;
      return { address: activeSystemAddress, overrides: next };
    });
  };

  useEffect(() => {
    if (retroState.address !== activeSystemAddress) return;
    try {
      window.localStorage.setItem(
        `${RETRO_OVERRIDES_KEY}:${activeSystemAddress}`,
        JSON.stringify(retroState.overrides)
      );
    } catch {
      // ignore
    }
  }, [retroState, activeSystemAddress]);

  const observed = useMemo(
    () =>
      buildObservedAssetsIndex(
        bodies,
        stations,
        depots,
        signals,
        surfacePois,
        catalog
      ),
    [bodies, stations, depots, signals, surfacePois, catalog]
  );

  const retroOverrideMap = useMemo(
    () => new Map(Object.entries(retroOverrides)),
    [retroOverrides]
  );

  const statSplit = useMemo(
    () =>
      computeBuiltVsPlannedStats(plans, catalog, observed, retroOverrideMap),
    [plans, catalog, observed, retroOverrideMap]
  );

  const bodyById = useMemo(
    () => new Map(bodies.map((b) => [b.bodyId, b])),
    [bodies]
  );

  const economyMatrix = useMemo(() => {
    if (!catalog) return [];
    return computeSystemEconomyMatrix(bodies, plans, catalog);
  }, [bodies, plans, catalog]);

  const serviceSummary = useMemo(() => {
    const present = new Set<string>();
    let stationsWithSplits = 0;
    for (const st of stations) {
      if ((st.economies?.length ?? 0) > 0) stationsWithSplits++;
      for (const s of st.services ?? []) {
        present.add(s.trim().toLowerCase());
      }
    }
    const onlineLabels = KEY_SERVICE_LABELS.filter((k) => present.has(k.match));
    return { onlineLabels, stationsWithSplits };
  }, [stations]);

  const handleFocusBody = (bodyId: number) => {
    requestCameraFocus("selected_body", bodyId);
    setActiveView("map3d");
  };

  const handleRefresh = async () => {
    setScanning(true);
    try {
      await triggerJournalRescan();
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
      <div className="w-full space-y-4">
        {/* Page Header + Focused Sub-Navigation */}
        <div className="border-b border-hairline space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
                <Building2 className="w-4 h-4 text-status-active" />
                <span>{activeSystemName} System Overview</span>
              </h1>
              <p className="text-xs text-ink-secondary mt-0.5">
                Colony development gauges, economy links, station markets, and personal &amp; squadron treasury.
              </p>
            </div>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-caption font-mono-tabular uppercase tracking-wider bg-surface-panel border border-hairline text-ink hover:border-accent hover:text-accent-hi disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? "animate-spin" : ""}`} />
              <span>{scanning ? "Scanning..." : "Scan Journals"}</span>
            </button>
          </div>

          <nav className="flex items-center gap-1 font-mono-tabular text-caption overflow-x-auto">
            {(
              [
                {
                  id: "sliders",
                  label: "6-Stat Sliders & Ledger",
                  count: statSplit.ledger.length,
                },
                {
                  id: "matrix",
                  label: "Economy Link Matrix",
                  count: economyMatrix.length,
                },
                {
                  id: "markets",
                  label: "Station Markets",
                  count: stations.length,
                },
                {
                  id: "finance",
                  label: "Credits & Bank",
                  count: null,
                },
              ] as const
            ).map((t) => {
              const active = economyTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setEconomyTab(t.id)}
                  className={`px-3 py-1.5 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border-b-2 ${
                    active
                      ? "border-status-active bg-status-active/12 text-ink"
                      : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                  }`}
                >
                  <span>{t.label}</span>
                  {t.count != null && (
                  <span className="px-1.5 py-0.25 text-micro border border-hairline bg-surface-canvas text-ink-secondary">
                    {t.count}
                  </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* 4-Card Economy Command Strip (Shown on Economic Sub-Tabs, hidden on Personal Credits & Bank) */}
        {economyTab !== "finance" && (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="relic-kpi border-t-2 border-t-status-active px-4 py-3.5 space-y-1.5">
            <div className="text-caption font-display font-medium text-ink-secondary">
              System Economy Profile
            </div>
            <div className="flex items-center gap-2 text-base font-display font-semibold text-ink">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: economyColor(bgs?.economy ?? "Colony") }}
              />
              <span className="truncate">{bgs?.economy ?? "Awaiting Journal"}</span>
            </div>
            <div className="text-micro text-ink-secondary flex items-center gap-1.5">
              {bgs?.secondEconomy ? (
                <>
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: economyColor(bgs.secondEconomy) }}
                  />
                  <span>Secondary: {bgs.secondEconomy}</span>
                </>
              ) : (
                <span>Single primary economy</span>
              )}
            </div>
          </div>

          <div className="relic-kpi border-t-2 border-t-line-strong px-4 py-3.5 space-y-1.5">
            <div className="text-caption font-display font-medium text-ink-secondary">
              Ports &amp; Market Splits
            </div>
            <div className="text-base font-mono-tabular font-semibold text-ink">
              {stations.length} Station{stations.length === 1 ? "" : "s"}
            </div>
            <div className="text-caption text-ink-tertiary">
              {serviceSummary.stationsWithSplits} with exact proportional splits
            </div>
          </div>

          <div className="relic-kpi border-t-2 border-t-status-complete px-4 py-3.5 space-y-1.5">
            <div className="text-caption font-display font-medium text-ink-secondary">
              Dev &amp; Tech Readiness
            </div>
            <div className="flex items-center gap-3 text-base font-mono-tabular font-semibold">
              <span className="text-status-complete">
                DEV {statSplit.projectedTotal.developmentLevel >= 0 ? "+" : ""}
                {statSplit.projectedTotal.developmentLevel}
              </span>
              <span className="text-accent-hi">
                TECH {statSplit.projectedTotal.techLevel >= 0 ? "+" : ""}
                {statSplit.projectedTotal.techLevel}
              </span>
            </div>
            <div className="text-caption text-ink-tertiary truncate">
              {statSplit.projectedTotal.developmentLevel >= 15
                ? "Market supply throttle lifted"
                : "Target Dev 15+ to lift stock caps"}
            </div>
          </div>

          <div className="relic-kpi border-t-2 border-t-accent px-4 py-3.5 space-y-1.5">
            <div className="text-caption font-display font-medium text-ink-secondary flex items-center gap-1.5">
              <Wrench className="w-3 h-3 text-accent-hi" />
              <span>Colony Services Online</span>
            </div>
            {serviceSummary.onlineLabels.length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-0.5 font-mono-tabular">
                {serviceSummary.onlineLabels.slice(0, 6).map((svc) => (
                  <span
                    key={svc.match}
                    className="px-1.5 py-0.5 text-micro border border-accent/35 bg-accent/10 text-accent-hi"
                  >
                    {svc.label}
                  </span>
                ))}
              </div>
            ) : (
              <div className="text-caption text-ink-tertiary pt-0.5">
                Dock at {activeSystemName} stations to verify active services
              </div>
            )}
          </div>
        </section>
        )}

        {/* Trailblazers 6-Stat Bipolar Gauges & System Asset Ledger */}
        {economyTab === "sliders" && (
        <>
        <ColonySlidersPanel
          statSplit={statSplit}
          collapsed={sec.isCollapsed("summary")}
          onToggleCollapse={() => sec.toggle("summary")}
        />

        {/* Complete HIP 88323 System Asset Ledger (Built, Retroactive & Planned) */}
        <section className="relic-panel relic-hud-frame">
          <button
            type="button"
            onClick={() => sec.toggle("asset_ledger")}
            className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-hairline hover:bg-surface-elevated/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.16em] text-ink">
              {sec.isCollapsed("asset_ledger") ? (
                <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
              )}
              <Layers className="w-3.5 h-3.5 text-accent-hi" />
              <span>
                System Asset Ledger ({statSplit.ledger.length} Assets)
              </span>
            </div>
            <span className="text-micro font-mono-tabular text-ink-secondary">
              {statSplit.builtCount} Built
              {statSplit.retroactiveBuiltCount > 0
                ? ` (${statSplit.retroactiveBuiltCount} retroactive/unplanned)`
                : ""}{" "}
              · {statSplit.plannedCount} Planned / Active
            </span>
          </button>

          {!sec.isCollapsed("asset_ledger") && (
            <div className="p-3.5 overflow-x-auto">
              {statSplit.ledger.length === 0 ? (
                <div className="bg-surface-canvas border border-hairline p-3 text-xs font-mono-tabular text-ink-secondary">
                  No built, observed, or planned {activeSystemName} assets recorded yet.
                </div>
              ) : (
                <table className="w-full text-left border-collapse font-mono-tabular text-caption">
                  <thead className="text-micro text-ink-secondary uppercase border-b border-hairline">
                    <tr>
                      <th className="py-1.5 pr-2">Asset</th>
                      <th className="py-1.5 px-2 w-24">Body</th>
                      <th className="py-1.5 px-2 w-24">Origin</th>
                      <th className="py-1.5 px-2">Facility Type (Stat Profile)</th>
                      <th className="py-1.5 px-1.5 text-right w-10">DEV</th>
                      <th className="py-1.5 px-1.5 text-right w-10">TEC</th>
                      <th className="py-1.5 px-1.5 text-right w-10">WLT</th>
                      <th className="py-1.5 px-1.5 text-right w-10">SOL</th>
                      <th className="py-1.5 px-1.5 text-right w-10">SEC</th>
                      <th className="py-1.5 pl-1.5 text-right w-10">POP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline/50">
                    {statSplit.ledger.map((row) => {
                      const body =
                        row.bodyId != null ? bodyById.get(row.bodyId) : undefined;
                      const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);
                      return (
                        <tr key={row.key} className="hover:bg-surface-elevated/50">
                          <td className="py-1.5 pr-2 text-ink font-medium">
                            <span>{row.name}</span>
                            <span className="ml-1.5 text-micro text-ink-secondary uppercase">
                              [{row.slotKind === "orbital" ? "ORB" : "SURF"}]
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-ink-secondary whitespace-nowrap">
                            {body ? (
                              <button
                                type="button"
                                onClick={() => handleFocusBody(body.bodyId)}
                                className="text-accent-hi hover:underline cursor-pointer"
                              >
                                {shortBodyLabel(body.name, activeSystemName)}
                              </button>
                            ) : (
                              "Unlinked"
                            )}
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            <span
                              className={`px-1 py-0.25 text-micro uppercase border ${
                                row.origin === "retroactive"
                                  ? "border-status-active/45 bg-status-active/12 text-status-active"
                                  : row.state === "built"
                                    ? "border-status-complete/45 bg-status-complete/12 text-status-complete"
                                    : "border-accent/45 bg-accent/12 text-accent-hi"
                              }`}
                            >
                              {row.origin === "retroactive"
                                ? `RETRO · ${row.state}`
                                : row.state}
                            </span>
                          </td>
                          <td className="py-1.5 px-2">
                            {row.origin === "retroactive" && catalog ? (
                              <select
                                aria-label={`Override facility type for ${row.name}`}
                                value={row.facilityKey}
                                onChange={(e) =>
                                  setRetroOverrides((prev) => ({
                                    ...prev,
                                    [row.key]: e.target.value,
                                  }))
                                }
                                className="bg-surface-canvas border border-hairline px-1.5 py-0.5 text-micro text-ink max-w-[270px] cursor-pointer"
                              >
                                {catalog.facilities
                                  .filter((f) => f.location === row.slotKind)
                                  .map((f) => (
                                    <option key={f.key} value={f.key}>
                                      T{f.tier} {f.name}
                                    </option>
                                  ))}
                              </select>
                            ) : (
                              <span className="text-ink-secondary">
                                {row.facilityName}
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-status-complete">
                            {fmt(row.stats.developmentLevel)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-accent-hi">
                            {fmt(row.stats.techLevel)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-ink">
                            {fmt(row.stats.wealth)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-ink">
                            {fmt(row.stats.standardOfLiving)}
                          </td>
                          <td
                            className={`py-1.5 px-1.5 text-right ${
                              row.stats.security < 0
                                ? "text-status-warning"
                                : "text-ink"
                            }`}
                          >
                            {fmt(row.stats.security)}
                          </td>
                          <td className="py-1.5 pl-1.5 text-right text-ink">
                            {fmt(row.stats.population)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>
        </>
        )}

        {/* System-Wide Economy Link Matrix (Strong 0.4+ vs Weak 0.05 Links) */}
        {economyTab === "matrix" && (
        <section className="bg-surface-panel border border-hairline">
          <button
            type="button"
            onClick={() => sec.toggle("link_matrix")}
            className="w-full px-4 py-2.5 flex items-center justify-between border-b border-hairline hover:bg-surface-elevated/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.16em] text-ink">
              {sec.isCollapsed("link_matrix") ? (
                <ChevronRight className="w-3.5 h-3.5 text-ink-secondary" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-secondary" />
              )}
              <Network className="w-3.5 h-3.5 text-status-complete" />
              <span>
                Trailblazers Economy Link Matrix ({economyMatrix.length}{" "}
                {economyMatrix.length === 1 ? "Body" : "Bodies"})
              </span>
            </div>
            <span className="text-micro font-mono-tabular text-ink-secondary">
              Strong (same body 0.4+) · Weak (system-wide 0.05) · Top-2 Protected
            </span>
          </button>

          {!sec.isCollapsed("link_matrix") && (
            <div className="p-3.5">
              {economyMatrix.length === 0 ? (
                <div className="bg-surface-canvas border border-hairline p-3.5 text-xs font-mono-tabular text-ink-secondary flex flex-wrap items-center justify-between gap-2">
                  <span>
                    No body slots staged in your active layer plan yet. Assign ports
                    and installations in Planning to model Strong/Weak
                    economy flows and cannibalization warnings across {activeSystemName}.
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveView("planning")}
                    className="px-2.5 py-1 border border-accent/50 bg-accent/12 text-accent-hi hover:bg-accent/20 text-micro uppercase cursor-pointer"
                  >
                    Open Planning
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse font-mono-tabular text-caption">
                    <thead className="text-micro text-ink-secondary uppercase border-b border-hairline">
                      <tr>
                        <th className="py-1.5 pr-3">Body</th>
                        <th className="py-1.5 px-2 text-right w-24">Slots</th>
                        <th className="py-1.5 px-2 text-right w-28">Links (S / W)</th>
                        <th className="py-1.5 px-3">Predicted Market Mix</th>
                        <th className="py-1.5 pl-2 text-right w-24">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline/50">
                      {economyMatrix.map((row) => (
                        <tr key={row.bodyId} className="hover:bg-surface-elevated/40">
                          <td className="py-1.5 pr-3">
                            <button
                              type="button"
                              onClick={() => handleFocusBody(row.bodyId)}
                              title="Focus body in 3D Map"
                              className="inline-flex items-center gap-1.5 text-ink hover:text-accent-hi font-semibold cursor-pointer"
                            >
                              <Crosshair className="w-3 h-3 text-accent" />
                              <span>{shortBodyLabel(row.bodyName, activeSystemName)}</span>
                            </button>
                          </td>
                          <td className="py-1.5 px-2 text-right text-ink-secondary whitespace-nowrap">
                            O:{row.orbitalCount} · S:{row.surfaceCount}
                          </td>
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            <span className="text-status-complete">{row.strongLinkCount}S</span>
                            <span className="text-ink-tertiary"> / </span>
                            <span className="text-accent-hi">{row.weakLinkCount}W</span>
                          </td>
                          <td className="py-1.5 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {row.topEconomies.map((ec) => (
                                <span
                                  key={ec.economy}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-micro bg-surface-canvas border border-hairline text-ink"
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full"
                                    style={{ backgroundColor: economyColor(ec.economy) }}
                                  />
                                  <span>
                                    {ec.economy} {ec.percent}%
                                  </span>
                                  {ec.protectedTopTwo && (
                                    <span className="text-status-complete">★</span>
                                  )}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                            {row.warningCount > 0 ? (
                              <span
                                title={row.warnings.join(" | ")}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-micro border border-status-active/50 bg-status-active/12 text-status-active"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                <span>{row.warningCount} Warn</span>
                              </span>
                            ) : (
                              <span className="text-micro text-status-complete uppercase">
                                Clean
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
        )}

        {/* Live Docked Station Economies & Services (always expanded on its dedicated sub-tab) */}
        {economyTab === "markets" && (
        <StationEconomiesPanel
          stations={stations}
          collapsed={false}
          collapsible={false}
        />
        )}

        {/* Personal Credits, Carrier Balance & Manual Vanguards Squadron Bank */}
        {economyTab === "finance" && <FinanceBankPanel />}
      </div>
    </div>
  );
}
