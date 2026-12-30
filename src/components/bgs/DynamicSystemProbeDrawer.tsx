import { useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  Download,
  Flag,
  Globe2,
  Loader2,
  Orbit,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { adoptManagedSystem, probeDynamicSystem } from "../../lib/ipc";
import type { DynamicSystemProbeResult } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

interface DynamicSystemProbeDrawerProps {
  systemName: string;
  systemAddress?: number | null;
  onClose: () => void;
}

export function DynamicSystemProbeDrawer({
  systemName,
  systemAddress,
  onClose,
}: DynamicSystemProbeDrawerProps) {
  const [loading, setLoading] = useState(true);
  const [adopting, setAdopting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DynamicSystemProbeResult | null>(null);
  const [tab, setTab] = useState<"bodies" | "stations" | "factions">("bodies");

  const snapshot = useAppStore((s) => s.snapshot);
  const applyAdoptedSnapshot = useAppStore((s) => s.applyAdoptedSnapshot);
  const switchManagedSystem = useAppStore((s) => s.switchManagedSystem);
  const setActiveView = useAppStore((s) => s.setActiveView);

  const managedMatch = (snapshot?.managedSystems ?? []).find(
    (m) =>
      (data && m.systemAddress === data.systemAddress) ||
      m.name.toLowerCase() === (data?.name ?? systemName).toLowerCase()
  );
  const isAlreadyActive =
    managedMatch != null &&
    snapshot?.systemAddress === managedMatch.systemAddress;

  const handleAdoptOrSwitch = async () => {
    if (!data) return;
    setError(null);
    if (managedMatch) {
      if (!isAlreadyActive) {
        await switchManagedSystem(managedMatch.systemAddress);
      }
      setActiveView("map3d");
      onClose();
      return;
    }
    setAdopting(true);
    try {
      const overseenMatch = data.factions.find((f) => f.overseenRole != null);
      const hint = overseenMatch?.name ?? (data.controllingFaction || null);
      const nextSnap = await adoptManagedSystem(
        data.name,
        data.systemAddress,
        hint
      );
      applyAdoptedSnapshot(nextSnap);
      setActiveView("map3d");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAdopting(false);
    }
  };

  const runProbe = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await probeDynamicSystem(systemName, systemAddress);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runProbe();
  }, [systemName, systemAddress]);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[1px] flex justify-end">
      <div className="w-full max-w-[760px] h-full bg-surface-canvas border-l border-hairline flex flex-col min-h-0 shadow-2xl">
        {/* Drawer Header */}
        <div className="px-4 py-3 border-b border-hairline bg-surface-panel flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-mono-tabular">
              <Globe2 className="w-4 h-4 text-accent shrink-0" />
              <h2 className="text-sm font-semibold text-ink truncate">
                Dynamic System Intake // {data?.name ?? systemName}
              </h2>
              {data && (
                <span className="px-1.5 py-0.5 text-micro border border-status-complete/45 bg-status-complete/12 text-status-complete uppercase">
                  Zero Hardcoded Stats
                </span>
              )}
            </div>
            <div className="text-micro font-mono-tabular text-ink-secondary mt-0.5">
              {data
                ? `id64: ${data.systemAddress} · ${data.distFromHip88323Ly.toFixed(2)} LY from HIP 88323 · ${data.sourceNotes.join(" · ")}`
                : "Read-only Spansh + Ardent dynamic system dump"}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {data && (
              <button
                type="button"
                disabled={adopting || loading}
                onClick={() => void handleAdoptOrSwitch()}
                className={`px-2.5 py-1 text-micro font-mono-tabular uppercase tracking-wider border inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                  managedMatch
                    ? "border-status-complete/60 bg-status-complete/15 text-status-complete hover:bg-status-complete/25"
                    : "border-accent/70 bg-accent/18 text-ink hover:bg-accent/28"
                }`}
              >
                {adopting ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : managedMatch ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <Download className="w-3 h-3" />
                )}
                <span>
                  {adopting
                    ? "Adopting..."
                    : isAlreadyActive
                      ? "View in 3D Map"
                      : managedMatch
                        ? "Switch to System"
                        : "Adopt into Workspace"}
                </span>
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void runProbe()}
              className="px-2 py-1 text-micro font-mono-tabular border border-hairline bg-surface-elevated text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
              <span>Re-Probe</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 border border-hairline bg-surface-elevated text-ink-secondary hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 font-mono-tabular">
          {loading && !data && (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-accent-hi">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Ingesting live telemetry for {systemName} from Spansh &amp; Ardent...</span>
            </div>
          )}

          {error && (
            <div className="p-3 border border-status-critical/60 bg-status-critical/12 text-xs text-status-critical">
              {error}
            </div>
          )}

          {data && (
            <>
              {/* Political & Economic Profile Strip */}
              <div className="bg-surface-panel border border-hairline p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-caption">
                <div>
                  <div className="text-micro uppercase text-ink-tertiary">Controlling Faction</div>
                  <div className="text-ink font-semibold truncate">
                    {data.controllingFaction || "Uninhabited"}
                  </div>
                </div>
                <div>
                  <div className="text-micro uppercase text-ink-tertiary">Population</div>
                  <div className="text-accent-hi font-semibold">
                    {data.population > 0 ? data.population.toLocaleString() : "0"}
                  </div>
                </div>
                <div>
                  <div className="text-micro uppercase text-ink-tertiary">Economy</div>
                  <div className="text-ink truncate">
                    {data.primaryEconomy}
                    {data.secondaryEconomy && data.secondaryEconomy !== "None"
                      ? ` / ${data.secondaryEconomy}`
                      : ""}
                  </div>
                </div>
                <div>
                  <div className="text-micro uppercase text-ink-tertiary">Security · Gov</div>
                  <div className="text-ink truncate">
                    {data.security} · {data.government}
                  </div>
                </div>
              </div>

              {/* Dynamic Astrometry KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { label: "Stars", val: String(data.starCount), tone: "text-status-active" },
                  { label: "Bodies", val: String(data.planetCount), tone: "text-ink" },
                  { label: "Landable", val: String(data.landableCount), tone: "text-status-complete" },
                  {
                    label: "Rings / Bio / Geo",
                    val: `${data.ringedCount}R · ${data.bioSignalTotal}B · ${data.geoSignalTotal}G`,
                    tone: "text-accent-hi",
                  },
                  {
                    label: "Max Span",
                    val: `${Math.round(data.maxDistanceLs).toLocaleString()} LS`,
                    tone: "text-ink",
                  },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="bg-surface-panel border border-hairline px-2.5 py-2"
                  >
                    <div className="text-micro uppercase text-ink-tertiary">{k.label}</div>
                    <div className={`text-xs font-semibold mt-0.5 ${k.tone}`}>{k.val}</div>
                  </div>
                ))}
              </div>

              {/* Sub-tab switcher */}
              <div className="flex items-center gap-1 border-b border-hairline text-micro uppercase">
                {(
                  [
                    ["bodies", `Bodies (${data.bodies.length})`, Orbit],
                    ["stations", `Stations (${data.stations.length})`, Building2],
                    ["factions", `Minor Factions (${data.factions.length})`, Flag],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`px-3 py-1.5 inline-flex items-center gap-1.5 border-b-2 cursor-pointer ${
                      tab === id
                        ? "border-accent bg-accent/12 text-ink"
                        : "border-transparent text-ink-secondary hover:text-ink"
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              {tab === "bodies" && (
                <div className="bg-surface-panel border border-hairline overflow-x-auto">
                  {data.bodies.length === 0 ? (
                    <div className="p-4 text-xs text-ink-secondary">
                      No scanned bodies recorded in Spansh yet. Fly through with FSS/DSS to populate journals.
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse text-micro">
                      <thead className="bg-surface-elevated text-ink-secondary uppercase text-micro border-b border-hairline">
                        <tr>
                          <th className="py-1.5 px-2.5">Body</th>
                          <th className="py-1.5 px-2">Type</th>
                          <th className="py-1.5 px-2 text-right">Dist LS</th>
                          <th className="py-1.5 px-2 text-right">Grav</th>
                          <th className="py-1.5 px-2">Traits</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {data.bodies.map((b) => (
                          <tr key={`${b.bodyId}-${b.name}`} className="hover:bg-surface-elevated/60">
                            <td className="py-1.5 px-2.5 text-ink font-medium whitespace-nowrap">
                              {b.name}
                            </td>
                            <td className="py-1.5 px-2 text-ink-secondary">
                              {b.subType || b.bodyType}
                            </td>
                            <td className="py-1.5 px-2 text-right text-ink-secondary whitespace-nowrap">
                              {Math.round(b.distanceToArrivalLs).toLocaleString()}
                            </td>
                            <td className="py-1.5 px-2 text-right text-ink-secondary whitespace-nowrap">
                              {b.gravityG != null ? `${b.gravityG.toFixed(2)}g` : "--"}
                            </td>
                            <td className="py-1.5 px-2">
                              <div className="flex flex-wrap gap-1 text-micro">
                                {b.landable && (
                                  <span className="px-1 border border-status-complete/45 text-status-complete bg-status-complete/10">
                                    LAND
                                  </span>
                                )}
                                {b.ringCount > 0 && (
                                  <span className="px-1 border border-status-active/45 text-status-active bg-status-active/10">
                                    {b.ringCount} RING
                                  </span>
                                )}
                                {b.bioSignals > 0 && (
                                  <span className="px-1 border border-status-complete/50 text-status-complete bg-status-complete/12">
                                    BIO {b.bioSignals}
                                  </span>
                                )}
                                {b.geoSignals > 0 && (
                                  <span className="px-1 border border-status-warning/45 text-status-critical bg-status-critical/10">
                                    GEO {b.geoSignals}
                                  </span>
                                )}
                                {b.volcanism && !b.volcanism.toLowerCase().includes("no volcanism") && (
                                  <span className="px-1 border border-status-critical/40 text-status-warning">
                                    VOLC
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {tab === "stations" && (
                <div className="bg-surface-panel border border-hairline overflow-x-auto">
                  {data.stations.length === 0 ? (
                    <div className="p-4 text-xs text-ink-secondary">
                      No permanent stations indexed in Spansh/Ardent yet.
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse text-micro">
                      <thead className="bg-surface-elevated text-ink-secondary uppercase text-micro border-b border-hairline">
                        <tr>
                          <th className="py-1.5 px-2.5">Station</th>
                          <th className="py-1.5 px-2">Type</th>
                          <th className="py-1.5 px-2">Economy</th>
                          <th className="py-1.5 px-2">Faction</th>
                          <th className="py-1.5 px-2 text-right">Dist LS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {data.stations.map((st) => (
                          <tr key={st.name} className="hover:bg-surface-elevated/60">
                            <td className="py-1.5 px-2.5 text-ink font-medium">
                              {st.name}
                              {st.largePads > 0 && (
                                <span className="ml-1.5 px-1 text-micro border border-status-complete/45 text-status-complete">
                                  L:{st.largePads}
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-2 text-ink-secondary">{st.stationType}</td>
                            <td className="py-1.5 px-2 text-status-active">{st.primaryEconomy}</td>
                            <td className="py-1.5 px-2 text-ink-secondary">
                              {st.controllingFaction || "--"}
                            </td>
                            <td className="py-1.5 px-2 text-right text-ink-secondary">
                              {st.distanceToArrivalLs != null
                                ? Math.round(st.distanceToArrivalLs).toLocaleString()
                                : "--"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {tab === "factions" && (
                <div className="bg-surface-panel border border-hairline divide-y divide-hairline">
                  {data.factions.length === 0 ? (
                    <div className="p-4 text-xs text-ink-secondary">
                      No minor factions listed in Spansh yet.
                    </div>
                  ) : (
                    data.factions.map((f) => (
                      <div
                        key={f.name}
                        className="p-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-ink font-medium">{f.name}</span>
                            {f.isControlling && (
                              <span className="px-1.5 py-0.25 text-micro uppercase border border-status-complete/50 bg-status-complete/12 text-status-complete inline-flex items-center gap-1">
                                <ShieldCheck className="w-2.5 h-2.5" />
                                <span>Controlling</span>
                              </span>
                            )}
                            {f.overseenRole && (
                              <span className="px-1.5 py-0.25 text-micro uppercase border border-accent/55 bg-accent/15 text-accent-hi">
                                Squadron · {f.overseenRole}
                              </span>
                            )}
                          </div>
                          <div className="text-micro text-ink-secondary mt-0.5">
                            {f.allegiance} · {f.government} · State: {f.state}
                          </div>
                        </div>
                        <div className="text-right font-semibold text-accent-hi shrink-0">
                          {(f.influence * 100).toFixed(1)}%
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
