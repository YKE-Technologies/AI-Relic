import { useEffect, useMemo, useState } from "react";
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
import {
  buildObservedAssetsIndex,
  computeSystemEconomyMatrix,
} from "../../lib/trailblazers/planner";
import { computeBuiltVsPlannedStats } from "../../lib/status/factionsEconomy";
import { reportActiveSubTab } from "../../lib/telemetry/appContext";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import {
  economyColor,
  KEY_SERVICE_LABELS,
  StationEconomiesPanel,
} from "./StationEconomiesPanel";
import { ColonySlidersPanel } from "./ColonySlidersPanel";
import { FinanceBankPanel } from "./FinanceBankPanel";

export function EconomyPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const triggerJournalRescan = useAppStore((s) => s.triggerJournalRescan);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const sec = useCollapsibleSet("economy_page_sections", ["asset_ledger"]);
  const [economyTab, setEconomyTab] = useState<
    "sliders" | "matrix" | "markets" | "finance"
  >("sliders");

  useEffect(() => {
    reportActiveSubTab("economy", economyTab);
  }, [economyTab]);
  const [scanning, setScanning] = useState(false);

  const bgs = snapshot?.systemBgs ?? null;
  const bodies = snapshot?.bodies ?? [];
  const stations = snapshot?.stations ?? [];
  const depots = snapshot?.depots ?? [];
  const signals = snapshot?.signals ?? [];
  const surfacePois = snapshot?.surfacePois ?? [];
  const plans = snapshot?.plans ?? [];

  const [retroOverrides, setRetroOverrides] = useState<Record<string, string>>(
    () => {
      try {
        const raw = window.localStorage.getItem(
          "airelic.economy.retroFacilityOverrides.v1"
        );
        return raw ? (JSON.parse(raw) as Record<string, string>) : {};
      } catch {
        return {};
      }
    }
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "airelic.economy.retroFacilityOverrides.v1",
        JSON.stringify(retroOverrides)
      );
    } catch {
      // ignore
    }
  }, [retroOverrides]);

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
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#07080B] relic-page-pad">
      <div className="max-w-[1440px] mx-auto w-full space-y-4">
        {/* Page Header + Focused Sub-Navigation */}
        <div className="border-b border-[#262D3D] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5">
                <Building2 className="w-4 h-4 text-[#D99B38]" />
                <span>HIP 88323 System Overview</span>
              </h1>
              <p className="text-xs text-[#9AA3B8] mt-0.5">
                Colony development gauges, economy links, station markets, and personal &amp; squadron treasury.
              </p>
            </div>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-mono-tabular uppercase tracking-wider bg-[#101218] border border-[#242936] text-[#E6E8EE] hover:border-[#3B9EFF] hover:text-[#6CC6FF] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? "animate-spin" : ""}`} />
              <span>{scanning ? "Scanning..." : "Scan Journals"}</span>
            </button>
          </div>

          <nav className="flex items-center gap-1 font-mono-tabular text-[11px] overflow-x-auto">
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
                      ? "border-[#D99B38] bg-[#D99B38]/12 text-[#EDF2FA]"
                      : "border-transparent text-[#8B93A7] hover:text-[#E6E8EE] hover:bg-[#161922]/60"
                  }`}
                >
                  <span>{t.label}</span>
                  {t.count != null && (
                  <span className="px-1.5 py-0.25 text-[9px] border border-[#242936] bg-[#090A0D] text-[#8B93A7]">
                    {t.count}
                  </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* 4-Card Economy Command Strip (Strictly Economic — Zero BGS Duplication) */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="relic-kpi border-t-2 border-t-[#D99B38] px-4 py-3.5 space-y-1.5">
            <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
              System Economy Profile
            </div>
            <div className="flex items-center gap-2 text-base font-display font-semibold text-[#EEF1F7]">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: economyColor(bgs?.economy ?? "Colony") }}
              />
              <span className="truncate">{bgs?.economy ?? "Awaiting Journal"}</span>
            </div>
            <div className="text-[10px] text-[#8B93A7] flex items-center gap-1.5">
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

          <div className="relic-kpi border-t-2 border-t-[#3A445B] px-4 py-3.5 space-y-1.5">
            <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
              Ports &amp; Market Splits
            </div>
            <div className="text-base font-mono-tabular font-semibold text-[#EEF1F7]">
              {stations.length} Station{stations.length === 1 ? "" : "s"}
            </div>
            <div className="text-[11px] text-[#656E85]">
              {serviceSummary.stationsWithSplits} with exact proportional splits
            </div>
          </div>

          <div className="relic-kpi border-t-2 border-t-[#4FB39A] px-4 py-3.5 space-y-1.5">
            <div className="text-[11px] font-display font-medium text-[#9AA3B8]">
              Dev &amp; Tech Readiness
            </div>
            <div className="flex items-center gap-3 text-base font-mono-tabular font-semibold">
              <span className="text-[#4FB39A]">
                DEV {statSplit.projectedTotal.developmentLevel >= 0 ? "+" : ""}
                {statSplit.projectedTotal.developmentLevel}
              </span>
              <span className="text-[#6CC6FF]">
                TECH {statSplit.projectedTotal.techLevel >= 0 ? "+" : ""}
                {statSplit.projectedTotal.techLevel}
              </span>
            </div>
            <div className="text-[11px] text-[#656E85] truncate">
              {statSplit.projectedTotal.developmentLevel >= 15
                ? "Market supply throttle lifted"
                : "Target Dev 15+ to lift stock caps"}
            </div>
          </div>

          <div className="relic-kpi border-t-2 border-t-[#3B9EFF] px-4 py-3.5 space-y-1.5">
            <div className="text-[11px] font-display font-medium text-[#9AA3B8] flex items-center gap-1.5">
              <Wrench className="w-3 h-3 text-[#6CC6FF]" />
              <span>Colony Services Online</span>
            </div>
            {serviceSummary.onlineLabels.length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-0.5 font-mono-tabular">
                {serviceSummary.onlineLabels.slice(0, 6).map((svc) => (
                  <span
                    key={svc.match}
                    className="px-1.5 py-0.5 text-[9px] border border-[#3B9EFF]/35 bg-[#3B9EFF]/10 text-[#6CC6FF]"
                  >
                    {svc.label}
                  </span>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-[#656E85] pt-0.5">
                Dock at HIP 88323 stations to verify active services
              </div>
            )}
          </div>
        </section>

        {/* Trailblazers 6-Stat Bipolar Gauges & System Asset Ledger */}
        {economyTab === "sliders" && (
        <>
        <ColonySlidersPanel
          statSplit={statSplit}
          collapsed={sec.isCollapsed("summary")}
          onToggleCollapse={() => sec.toggle("summary")}
        />

        {/* Complete HIP 88323 System Asset Ledger (Built, Retroactive & Planned) */}
        <section className="relic-panel">
          <button
            type="button"
            onClick={() => sec.toggle("asset_ledger")}
            className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#242936] hover:bg-[#161922]/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.16em] text-[#EDF2FA]">
              {sec.isCollapsed("asset_ledger") ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
              )}
              <Layers className="w-3.5 h-3.5 text-[#6CC6FF]" />
              <span>
                System Asset Ledger ({statSplit.ledger.length} Assets)
              </span>
            </div>
            <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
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
                <div className="bg-[#090A0D] border border-[#242936] p-3 text-xs font-mono-tabular text-[#8B93A7]">
                  No built, observed, or planned HIP 88323 assets recorded yet.
                </div>
              ) : (
                <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                  <thead className="text-[9.5px] text-[#8B93A7] uppercase border-b border-[#242936]">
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
                  <tbody className="divide-y divide-[#242936]/50">
                    {statSplit.ledger.map((row) => {
                      const body =
                        row.bodyId != null ? bodyById.get(row.bodyId) : undefined;
                      const fmt = (n: number) => (n > 0 ? `+${n}` : `${n}`);
                      return (
                        <tr key={row.key} className="hover:bg-[#161922]/50">
                          <td className="py-1.5 pr-2 text-[#EDF2FA] font-medium">
                            <span>{row.name}</span>
                            <span className="ml-1.5 text-[9px] text-[#8B93A7] uppercase">
                              [{row.slotKind === "orbital" ? "ORB" : "SURF"}]
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-[#8B93A7] whitespace-nowrap">
                            {body ? (
                              <button
                                type="button"
                                onClick={() => handleFocusBody(body.bodyId)}
                                className="text-[#6CC6FF] hover:underline cursor-pointer"
                              >
                                {body.name.replace(/^HIP 88323\s*/i, "")}
                              </button>
                            ) : (
                              "Unlinked"
                            )}
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            <span
                              className={`px-1 py-0.25 text-[8.5px] uppercase border ${
                                row.origin === "retroactive"
                                  ? "border-[#D99B38]/45 bg-[#D99B38]/12 text-[#F5C97B]"
                                  : row.state === "built"
                                    ? "border-[#4FB39A]/45 bg-[#4FB39A]/12 text-[#4FB39A]"
                                    : "border-[#3B9EFF]/45 bg-[#3B9EFF]/12 text-[#6CC6FF]"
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
                                className="bg-[#090A0D] border border-[#242936] px-1.5 py-0.5 text-[10px] text-[#E6E8EE] max-w-[270px] cursor-pointer"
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
                              <span className="text-[#8B93A7]">
                                {row.facilityName}
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-[#4FB39A]">
                            {fmt(row.stats.developmentLevel)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-[#6CC6FF]">
                            {fmt(row.stats.techLevel)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-[#E6E8EE]">
                            {fmt(row.stats.wealth)}
                          </td>
                          <td className="py-1.5 px-1.5 text-right text-[#E6E8EE]">
                            {fmt(row.stats.standardOfLiving)}
                          </td>
                          <td
                            className={`py-1.5 px-1.5 text-right ${
                              row.stats.security < 0
                                ? "text-[#F04E5E]"
                                : "text-[#E6E8EE]"
                            }`}
                          >
                            {fmt(row.stats.security)}
                          </td>
                          <td className="py-1.5 pl-1.5 text-right text-[#E6E8EE]">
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
        <section className="bg-[#101218] border border-[#242936]">
          <button
            type="button"
            onClick={() => sec.toggle("link_matrix")}
            className="w-full px-4 py-2.5 flex items-center justify-between border-b border-[#242936] hover:bg-[#161922]/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.16em] text-[#EDF2FA]">
              {sec.isCollapsed("link_matrix") ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
              )}
              <Network className="w-3.5 h-3.5 text-[#4FB39A]" />
              <span>
                Trailblazers Economy Link Matrix ({economyMatrix.length}{" "}
                {economyMatrix.length === 1 ? "Body" : "Bodies"})
              </span>
            </div>
            <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
              Strong (same body 0.4+) · Weak (system-wide 0.05) · Top-2 Protected
            </span>
          </button>

          {!sec.isCollapsed("link_matrix") && (
            <div className="p-3.5">
              {economyMatrix.length === 0 ? (
                <div className="bg-[#090A0D] border border-[#242936] p-3.5 text-xs font-mono-tabular text-[#8B93A7] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    No body slots staged in your active layer plan yet. Assign ports
                    and installations in Construction -&gt; Planning to model Strong/Weak
                    economy flows and cannibalization warnings across HIP 88323.
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveView("construction")}
                    className="px-2.5 py-1 border border-[#3B9EFF]/50 bg-[#3B9EFF]/12 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 text-[10px] uppercase cursor-pointer"
                  >
                    Open Construction
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                    <thead className="text-[10px] text-[#8B93A7] uppercase border-b border-[#242936]">
                      <tr>
                        <th className="py-1.5 pr-3">Body</th>
                        <th className="py-1.5 px-2 text-right w-24">Slots</th>
                        <th className="py-1.5 px-2 text-right w-28">Links (S / W)</th>
                        <th className="py-1.5 px-3">Predicted Market Mix</th>
                        <th className="py-1.5 pl-2 text-right w-24">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#242936]/50">
                      {economyMatrix.map((row) => (
                        <tr key={row.bodyId} className="hover:bg-[#161922]/40">
                          <td className="py-1.5 pr-3">
                            <button
                              type="button"
                              onClick={() => handleFocusBody(row.bodyId)}
                              title="Focus body in System Map"
                              className="inline-flex items-center gap-1.5 text-[#EDF2FA] hover:text-[#6CC6FF] font-semibold cursor-pointer"
                            >
                              <Crosshair className="w-3 h-3 text-[#3B9EFF]" />
                              <span>{row.bodyName.replace(/^HIP 88323\s*/i, "")}</span>
                            </button>
                          </td>
                          <td className="py-1.5 px-2 text-right text-[#8B93A7] whitespace-nowrap">
                            O:{row.orbitalCount} · S:{row.surfaceCount}
                          </td>
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            <span className="text-[#4FB39A]">{row.strongLinkCount}S</span>
                            <span className="text-[#5A6275]"> / </span>
                            <span className="text-[#6CC6FF]">{row.weakLinkCount}W</span>
                          </td>
                          <td className="py-1.5 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {row.topEconomies.map((ec) => (
                                <span
                                  key={ec.economy}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] bg-[#090A0D] border border-[#242936] text-[#E6E8EE]"
                                >
                                  <span
                                    className="w-1.5 h-1.5 rounded-full"
                                    style={{ backgroundColor: economyColor(ec.economy) }}
                                  />
                                  <span>
                                    {ec.economy} {ec.percent}%
                                  </span>
                                  {ec.protectedTopTwo && (
                                    <span className="text-[#4FB39A]">★</span>
                                  )}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-1.5 pl-2 text-right whitespace-nowrap">
                            {row.warningCount > 0 ? (
                              <span
                                title={row.warnings.join(" | ")}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[9px] border border-[#D99B38]/50 bg-[#D99B38]/12 text-[#F5C97B]"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                <span>{row.warningCount} Warn</span>
                              </span>
                            ) : (
                              <span className="text-[9px] text-[#4FB39A] uppercase">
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

        {/* Live Docked Station Economies & Services */}
        {economyTab === "markets" && (
        <StationEconomiesPanel
          stations={stations}
          collapsed={sec.isCollapsed("stations")}
          onToggleCollapse={() => sec.toggle("stations")}
        />
        )}

        {/* Personal Credits, Carrier Balance & Manual Vanguards Squadron Bank */}
        {economyTab === "finance" && <FinanceBankPanel />}
      </div>
    </div>
  );
}
