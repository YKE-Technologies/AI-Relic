import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Network,
  RefreshCw,
  Wrench,
} from "lucide-react";
import { computeSystemEconomyMatrix } from "../../lib/trailblazers/planner";
import { computeBuiltVsPlannedStats } from "../../lib/status/factionsEconomy";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import {
  economyColor,
  KEY_SERVICE_LABELS,
  StationEconomiesPanel,
} from "./StationEconomiesPanel";
import { ColonySlidersPanel } from "./ColonySlidersPanel";

export function EconomyPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const triggerJournalRescan = useAppStore((s) => s.triggerJournalRescan);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const sec = useCollapsibleSet("economy_page_sections");
  const [scanning, setScanning] = useState(false);

  const bgs = snapshot?.systemBgs ?? null;
  const bodies = snapshot?.bodies ?? [];
  const stations = snapshot?.stations ?? [];
  const plans = snapshot?.plans ?? [];

  const statSplit = useMemo(
    () => computeBuiltVsPlannedStats(plans, catalog),
    [plans, catalog]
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
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#090A0D] px-4 py-3">
      <div className="max-w-[1480px] mx-auto w-full space-y-3">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242936] pb-2.5">
          <div>
            <h1 className="text-sm font-mono-tabular uppercase tracking-[0.18em] text-[#EDF2FA] flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#D99B38]" />
              <span>HIP 88323 // Colony Economy</span>
            </h1>
            <p className="text-xs text-[#8B93A7] mt-0.5">
              Trailblazers 6-stat development gauges, body-level Strong/Weak
              economy link matrix, and live station market splits.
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

        {/* 4-Card Economy Command Strip (Strictly Economic — Zero BGS Duplication) */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono-tabular">
          <div className="bg-[#101218] border border-[#D99B38]/40 px-3.5 py-3 space-y-1">
            <div className="text-[9px] uppercase tracking-[0.16em] text-[#F5C97B]">
              System Economy Profile
            </div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#EDF2FA]">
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

          <div className="bg-[#101218] border border-[#242936] px-3.5 py-3 space-y-1">
            <div className="text-[9px] uppercase tracking-[0.16em] text-[#8B93A7]">
              Ports &amp; Market Splits
            </div>
            <div className="text-sm font-semibold text-[#EDF2FA]">
              {stations.length} Station{stations.length === 1 ? "" : "s"}
            </div>
            <div className="text-[10px] text-[#8B93A7]">
              {serviceSummary.stationsWithSplits} with exact proportional splits
            </div>
          </div>

          <div className="bg-[#101218] border border-[#242936] px-3.5 py-3 space-y-1">
            <div className="text-[9px] uppercase tracking-[0.16em] text-[#8B93A7]">
              Dev &amp; Tech Readiness
            </div>
            <div className="flex items-center gap-3 text-sm font-semibold">
              <span className="text-[#4FB39A]">
                DEV {statSplit.projectedTotal.developmentLevel >= 0 ? "+" : ""}
                {statSplit.projectedTotal.developmentLevel}
              </span>
              <span className="text-[#6CC6FF]">
                TECH {statSplit.projectedTotal.techLevel >= 0 ? "+" : ""}
                {statSplit.projectedTotal.techLevel}
              </span>
            </div>
            <div className="text-[10px] text-[#8B93A7] truncate">
              {statSplit.projectedTotal.developmentLevel >= 15
                ? "Market supply throttle lifted"
                : "Target Dev 15+ to lift stock caps"}
            </div>
          </div>

          <div className="bg-[#101218] border border-[#242936] px-3.5 py-3 space-y-1">
            <div className="text-[9px] uppercase tracking-[0.16em] text-[#8B93A7] flex items-center gap-1">
              <Wrench className="w-3 h-3 text-[#6CC6FF]" />
              <span>Colony Services Online</span>
            </div>
            {serviceSummary.onlineLabels.length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-0.5">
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
              <div className="text-[10px] text-[#5A6275] pt-0.5">
                Dock at HIP 88323 stations to verify active services
              </div>
            )}
          </div>
        </section>

        {/* Trailblazers 6-Stat Bipolar Gauges */}
        <ColonySlidersPanel
          statSplit={statSplit}
          collapsed={sec.isCollapsed("summary")}
          onToggleCollapse={() => sec.toggle("summary")}
        />

        {/* System-Wide Economy Link Matrix (Strong 0.4+ vs Weak 0.05 Links) */}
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

        {/* Live Docked Station Economies & Services */}
        <StationEconomiesPanel
          stations={stations}
          collapsed={sec.isCollapsed("stations")}
          onToggleCollapse={() => sec.toggle("stations")}
        />
      </div>
    </div>
  );
}
