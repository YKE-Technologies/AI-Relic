import { useCallback, useEffect, useMemo, useState } from "react";
import { ActiveEventBanner } from "../social/ActiveEventBanner";
import {
  ArrowUpRight,
  Boxes,
  Compass,
  Crosshair,
  Gem,
  Pickaxe,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Wrench,
} from "lucide-react";
import {
  adoptManagedSystem,
  getMiningSnapshot,
  resetMiningSession,
  type MiningSnapshot,
} from "../../lib/ipc";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import { useAppStore } from "../../store/appStore";
import { MagnitudeBarRow } from "../ui";

type MiningSubTab = "active" | "sites" | "materials";
const MINING_TABS: readonly MiningSubTab[] = [
  "active",
  "sites",
  "materials",
];

const MATERIAL_CATEGORIES = [
  { id: "all", label: "All" },
  { id: "raw", label: "Raw" },
  { id: "manufactured", label: "Manufactured" },
  { id: "encoded", label: "Encoded" },
  { id: "locker_item", label: "Locker Items" },
  { id: "locker_component", label: "Components" },
  { id: "locker_data", label: "Data" },
] as const;

export function MiningPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const activeSystemName = snapshot?.systemName || "Active System";
  const activeSystemAddress = snapshot?.systemAddress ?? null;
  const pilotSystemName = snapshot?.pilot.currentSystem ?? null;
  const pilotSystemAddress = snapshot?.pilot.currentSystemAddress ?? null;
  const managedSystems = snapshot?.managedSystems ?? [];
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const switchManagedSystem = useAppStore((s) => s.switchManagedSystem);
  const applyAdoptedSnapshot = useAppStore((s) => s.applyAdoptedSnapshot);

  const [subTab, setSubTab] = usePersistedSubTab<MiningSubTab>(
    "mining",
    "active",
    MINING_TABS
  );
  const [mining, setMining] = useState<MiningSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [switchingSystem, setSwitchingSystem] = useState(false);
  const [systemSwitchErr, setSystemSwitchErr] = useState<string | null>(null);

  const [siteSearch, setSiteSearch] = useState("");
  const [onlyLowG, setOnlyLowG] = useState(false);
  const [onlyVolcanic, setOnlyVolcanic] = useState(false);

  const [matCat, setMatCat] = useState<string>("all");
  const [matSearch, setMatSearch] = useState("");

  useBridgeSubTab("mining", MINING_TABS, subTab, setSubTab);

  const loadMining = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getMiningSnapshot();
      setMining(data);
    } catch (err) {
      console.error("Failed to load mining snapshot", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMining();
  }, [loadMining, snapshot?.pilot.updatedAt]);

  const handleResetSession = async () => {
    await resetMiningSession();
    await loadMining();
  };

  const pilotDiffersFromActive = Boolean(
    pilotSystemName &&
      pilotSystemName.trim().toLowerCase() !== activeSystemName.trim().toLowerCase()
  );

  const pilotManagedMatch = useMemo(() => {
    if (!pilotSystemName) return null;
    return (
      managedSystems.find(
        (m) =>
          (pilotSystemAddress != null && m.systemAddress === pilotSystemAddress) ||
          m.name.toLowerCase() === pilotSystemName.toLowerCase()
      ) ?? null
    );
  }, [managedSystems, pilotSystemName, pilotSystemAddress]);

  const handleFollowPilotSystem = async () => {
    if (!pilotSystemName || switchingSystem) return;
    setSwitchingSystem(true);
    setSystemSwitchErr(null);
    try {
      if (pilotManagedMatch) {
        await switchManagedSystem(pilotManagedMatch.systemAddress);
      } else {
        const adopted = await adoptManagedSystem(
          pilotSystemName,
          pilotSystemAddress ?? undefined
        );
        applyAdoptedSnapshot(adopted);
      }
    } catch (err) {
      setSystemSwitchErr(
        err instanceof Error ? err.message : `Could not load ${pilotSystemName}`
      );
    } finally {
      setSwitchingSystem(false);
    }
  };

  // Cross-reference active system depot shortages dynamically
  const depotNeededMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of snapshot?.depots ?? []) {
      if (d.complete || d.failed) continue;
      for (const r of d.resources) {
        const rem = Math.max(0, r.required - r.provided);
        if (rem > 0) {
          m.set(r.symbol.toLowerCase(), (m.get(r.symbol.toLowerCase()) ?? 0) + rem);
        }
      }
    }
    return m;
  }, [snapshot?.depots]);

  const bodies = snapshot?.bodies ?? [];
  const ringedBodies = useMemo(
    () => bodies.filter((b) => b.rings.length > 0),
    [bodies]
  );
  const landableBodies = useMemo(() => {
    const q = siteSearch.trim().toLowerCase();
    return bodies
      .filter((b) => b.landable)
      .filter((b) => (!onlyLowG ? true : (b.gravityG ?? 9) <= 1.0))
      .filter((b) =>
        !onlyVolcanic
          ? true
          : Boolean(
              b.volcanismType &&
                !b.volcanismType.toLowerCase().includes("no volcanism")
            )
      )
      .filter((b) => {
        if (!q) return true;
        if (b.name.toLowerCase().includes(q)) return true;
        return (b.materials ?? []).some((m) =>
          m.name.toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          (a.distanceToArrivalLs ?? 999999) - (b.distanceToArrivalLs ?? 999999)
      );
  }, [bodies, siteSearch, onlyLowG, onlyVolcanic]);

  const filteredMaterials = useMemo(() => {
    const q = matSearch.trim().toLowerCase();
    return (mining?.materials ?? []).filter((m) => {
      if (matCat !== "all" && m.category !== matCat) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.symbol.toLowerCase().includes(q)
      );
    });
  }, [mining?.materials, matCat, matSearch]);

  const isRhinoActive = mining?.activeSrv?.toLowerCase() === "mev_rhino";
  const cargoCount = snapshot?.pilot.cargoCount ?? 0;
  const cargoCap = snapshot?.activeProfile?.shipCargoCapacity ?? 0;

  const focusBodyIn3D = (bodyId: number) => {
    setSelectedBodyId(bodyId);
    requestCameraFocus("selected_body", bodyId);
    setActiveView("map3d");
  };

  const openBodyInPlanetary = (bodyId: number) => {
    setSelectedBodyId(bodyId);
    setActiveView("planetary");
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      <ActiveEventBanner domain="mining" />
      {/* Page Header + Sub-Tab Bar */}
      <header className="border-b border-hairline bg-surface-panel/95 px-5 lg:px-7 pt-3.5 shrink-0">
        <div className="max-w-[1680px] mx-auto w-full space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5 flex-wrap">
                <Pickaxe className="w-4 h-4 text-status-active shrink-0" />
                <span>Mining &amp; Extraction</span>
                <span className="px-2 py-0.5 text-micro font-mono-tabular uppercase border border-accent/45 bg-accent/10 text-accent-hi">
                  {activeSystemName}
                </span>
                {pilotDiffersFromActive && pilotSystemName && (
                  <button
                    type="button"
                    disabled={switchingSystem}
                    onClick={() => void handleFollowPilotSystem()}
                    title={`Switch Mining workspace to your current in-game system (${pilotSystemName})`}
                    className="px-2 py-0.5 text-micro font-mono-tabular uppercase border border-status-active/60 bg-status-active/15 text-status-active hover:bg-status-active/25 cursor-pointer disabled:opacity-50"
                  >
                    {switchingSystem
                      ? `Loading ${pilotSystemName}...`
                      : `Ship in ${pilotSystemName} · Switch`}
                  </button>
                )}
                {isRhinoActive && (
                  <span className="px-2 py-0.5 text-micro font-mono-tabular uppercase border border-status-complete/60 bg-status-complete/15 text-status-complete">
                    Rhino Surface Mode
                    {mining?.activeBody ? ` · ${mining.activeBody}` : ""}
                  </span>
                )}
              </h1>
              <p className="text-xs text-ink-secondary mt-0.5">
                Live journal extraction telemetry, ring hotspots, and surface worlds across {pilotSystemName ? `${pilotSystemName} & ` : ""}{activeSystemName}.
              </p>
              {systemSwitchErr && (
                <div className="mt-1 text-micro font-mono-tabular text-status-warning">
                  {systemSwitchErr}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 font-mono-tabular text-micro">
              <button
                type="button"
                onClick={() => void handleResetSession()}
                className="px-2.5 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-status-active hover:border-status-active/60 inline-flex items-center gap-1.5 uppercase cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>New Session</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadMining()}
                className="px-2.5 py-1 border border-hairline bg-surface-canvas text-ink hover:border-accent/60 inline-flex items-center gap-1.5 uppercase cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <nav className="flex items-center gap-1 font-mono-tabular text-caption">
            {(
              [
                { id: "active", label: "Active Run", Icon: Pickaxe },
                { id: "sites", label: "Mining Sites", Icon: Compass },
                { id: "materials", label: "Materials & Locker", Icon: Boxes },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = subTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSubTab(id)}
                  className={`px-3 py-1.5 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border-b-2 ${
                    active
                      ? "border-status-active bg-status-active/12 text-ink"
                      : "border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 ${
                      active ? "text-status-active" : "text-ink-secondary"
                    }`}
                  />
                  <span>{label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setActiveView("engineering")}
              title="Open the dedicated Engineering Bench tab"
              className="ml-auto px-3 py-1.5 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors border-b-2 border-transparent text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
            >
              <Wrench className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Engineering</span>
              <ArrowUpRight className="w-3 h-3 text-ink-tertiary" />
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto relic-page-pad">
        <div className="max-w-[1680px] mx-auto w-full space-y-4">
          {subTab === "active" && (
            <>
              {/* 4-Card KPI Strip */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="relic-kpi border-t-2 border-t-status-active px-4 py-3.5 space-y-1">
                  <div className="text-caption font-display text-ink-secondary">
                    Session Refined Yield
                  </div>
                  <div className="text-2xl font-mono-tabular font-semibold text-status-active">
                    {(mining?.totalRefinedTons ?? 0).toLocaleString()} t
                  </div>
                  <div className="text-caption text-ink-tertiary">
                    {mining?.sessionRefined.length ?? 0} mineral types refined
                  </div>
                </div>

                <div className="relic-kpi border-t-2 border-t-accent px-4 py-3.5 space-y-1">
                  <div className="text-caption font-display text-ink-secondary">
                    Extraction Rate
                  </div>
                  <div className="text-2xl font-mono-tabular font-semibold text-accent-hi">
                    {(mining?.tonsPerHour ?? 0).toFixed(1)} t/hr
                  </div>
                  <div className="text-caption text-ink-tertiary">
                    {mining?.coresCracked ?? 0} asteroid cores cracked
                  </div>
                </div>

                <div className="relic-kpi border-t-2 border-t-status-complete px-4 py-3.5 space-y-1">
                  <div className="text-caption font-display text-ink-secondary">
                    Materials Collected
                  </div>
                  <div className="text-2xl font-mono-tabular font-semibold text-status-complete">
                    {(mining?.totalRawCollected ?? 0).toLocaleString()}
                  </div>
                  <div className="text-caption text-ink-tertiary">
                    {mining?.sessionRaw.length ?? 0} materials collected
                  </div>
                </div>

                <div className="relic-kpi border-t-2 border-t-line-strong px-4 py-3.5 space-y-1">
                  <div className="text-caption font-display text-ink-secondary">
                    Active Ship Cargo Hold
                  </div>
                  <div className="text-2xl font-mono-tabular font-semibold text-ink">
                    {cargoCount.toLocaleString()}
                    {cargoCap > 0 ? (
                      <span className="text-xs font-normal text-ink-secondary">
                        {" "}
                        / {cargoCap.toLocaleString()} t
                      </span>
                    ) : (
                      " t"
                    )}
                  </div>
                  <div className="text-caption text-ink-tertiary truncate">
                    {snapshot?.pilot.shipType ?? "Ship telemetry synced via journal"}
                  </div>
                </div>
              </section>

              {/* Two-Pane Active Yield Board */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                {/* Refined Commodities */}
                <section className="relic-panel relic-hud-frame p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
                      <Gem className="w-4 h-4 text-status-active" />
                      <span>Refined Minerals &amp; Ores</span>
                    </div>
                    <span className="text-micro font-mono-tabular text-ink-secondary">
                      {mining?.sessionRefined.length ?? 0} types
                    </span>
                  </div>

                  {!mining || mining.sessionRefined.length === 0 ? (
                    <div className="p-4 bg-surface-canvas border border-hairline text-xs text-ink-secondary">
                      No refined minerals logged in this session yet. Deploy the Rhino SRV or refine ore in a ring and yields will populate live from your journal.
                    </div>
                  ) : (
                    <div className="divide-y divide-hairline/70 border border-hairline bg-surface-canvas">
                      {(() => {
                        const maxQty = Math.max(
                          1,
                          ...mining.sessionRefined.map((x) => x.qty)
                        );
                        const totalQty = Math.max(
                          1,
                          mining.totalRefinedTons ||
                            mining.sessionRefined.reduce((a, x) => a + x.qty, 0)
                        );
                        return mining.sessionRefined.map((item) => {
                          const depotNeed =
                            depotNeededMap.get(item.symbol.toLowerCase()) ?? 0;
                          const barPct = Math.max(
                            4,
                            Math.round((item.qty / maxQty) * 100)
                          );
                          const sharePct = Math.round((item.qty / totalQty) * 100);
                          return (
                            <MagnitudeBarRow
                              key={item.symbol}
                              pct={barPct}
                              tone="active"
                              left={
                                <>
                                  <span className="text-ink font-medium truncate">
                                    {item.displayName}
                                  </span>
                                  {depotNeed > 0 && (
                                    <span className="px-1.5 py-0.5 text-micro uppercase border border-status-complete/50 bg-status-complete/15 text-status-complete shrink-0">
                                      Depot Need {depotNeed.toLocaleString()} t
                                    </span>
                                  )}
                                </>
                              }
                              right={
                                <>
                                  <span className="text-micro text-ink-secondary">
                                    {sharePct}%
                                  </span>
                                  <span className="text-status-active font-semibold w-12 text-right">
                                    {item.qty.toLocaleString()} t
                                  </span>
                                </>
                              }
                            />
                          );
                        });
                      })()}
                    </div>
                  )}
                </section>

                {/* Raw Materials + Prospector Feed */}
                <div className="space-y-4">
                  <section className="relic-panel relic-hud-frame p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
                        <Sparkles className="w-4 h-4 text-status-complete" />
                        <span>Materials Collected (Session)</span>
                      </div>
                      <span className="text-micro font-mono-tabular text-ink-secondary">
                        {mining?.totalRawCollected ?? 0} total
                      </span>
                    </div>

                    {!mining || mining.sessionRaw.length === 0 ? (
                      <div className="p-3.5 bg-surface-canvas border border-hairline text-xs text-ink-secondary">
                        Materials collected via Rhino, SRV, or ship scans appear here automatically.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {(() => {
                          const maxRaw = Math.max(
                            1,
                            ...mining.sessionRaw.map((x) => x.qty)
                          );
                          return mining.sessionRaw.map((m) => {
                            const pct = Math.max(
                              6,
                              Math.round((m.qty / maxRaw) * 100)
                            );
                            return (
                              <div
                                key={m.symbol}
                                title={`${m.displayName}: +${m.qty} collected this session`}
                                className="relative overflow-hidden px-2.5 py-1.5 bg-surface-canvas border border-hairline flex items-center justify-between gap-2 font-mono-tabular text-caption"
                              >
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-y-0 left-0 bg-status-complete/10"
                                  style={{ width: `${pct}%` }}
                                />
                                <span className="relative text-ink capitalize truncate">
                                  {m.displayName}
                                </span>
                                <span className="relative text-status-complete font-semibold shrink-0">
                                  +{m.qty}
                                </span>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    )}
                  </section>

                  {(mining?.recentProspects.length ?? 0) > 0 && (
                    <section className="relic-panel relic-hud-frame p-4 space-y-2.5">
                      <div className="text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
                        Recent Prospected Asteroids
                      </div>
                      <div className="space-y-1.5 max-h-60 overflow-y-auto">
                        {mining!.recentProspects.slice(0, 10).map((p) => (
                          <div
                            key={p.id}
                            className="p-2 bg-surface-canvas border border-hairline font-mono-tabular text-micro space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-ink-secondary">
                                {p.content ?? "Asteroid"}
                              </span>
                              {p.motherlode && (
                                <span className="px-1.5 py-0.25 border border-status-active/60 bg-status-active/15 text-status-active uppercase">
                                  Core: {p.motherlode}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2 text-ink">
                              {p.materials.map((m, idx) => (
                                <span key={idx}>
                                  {m.name}{" "}
                                  <strong className="text-accent-hi">
                                    {m.proportion.toFixed(1)}%
                                  </strong>
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </div>
            </>
          )}

          {subTab === "sites" && (
            <div className="space-y-4">
              {/* Ringed Worlds */}
              <section className="relic-panel relic-hud-frame p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
                    {activeSystemName} Ring Systems ({ringedBodies.length})
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro">
                    {managedSystems.length > 1 && (
                      <select
                        aria-label="Select system for mining sites"
                        value={activeSystemAddress ?? ""}
                        disabled={switchingSystem}
                        onChange={(e) => {
                          const addr = Number(e.target.value);
                          if (Number.isFinite(addr) && addr > 0) {
                            setSwitchingSystem(true);
                            setSystemSwitchErr(null);
                            void switchManagedSystem(addr)
                              .catch((err) =>
                                setSystemSwitchErr(
                                  err instanceof Error ? err.message : String(err)
                                )
                              )
                              .finally(() => setSwitchingSystem(false));
                          }
                        }}
                        className="bg-surface-canvas border border-hairline px-2 py-1 text-ink cursor-pointer max-w-[200px]"
                      >
                        {managedSystems.map((sys) => (
                          <option key={sys.systemAddress} value={sys.systemAddress}>
                            {sys.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="text-ink-secondary">
                      DSS Ring Hotspots auto-captured via SAASignalsFound
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  {ringedBodies.map((b) => (
                    <div
                      key={b.bodyId}
                      className="p-3 bg-surface-canvas border border-hairline space-y-2 font-mono-tabular"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink">
                          {b.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => focusBodyIn3D(b.bodyId)}
                          className="px-2 py-0.5 text-micro border border-accent/50 bg-accent/10 text-accent-hi hover:bg-accent/20 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Crosshair className="w-3 h-3" />
                          <span>3D</span>
                        </button>
                      </div>
                      <div className="text-micro text-ink-secondary">
                        {b.subType ?? b.bodyType} ·{" "}
                        {b.distanceToArrivalLs != null
                          ? `${Math.round(b.distanceToArrivalLs).toLocaleString()} LS`
                          : "--"}
                      </div>
                      <div className="space-y-1">
                        {b.rings.map((r, i) => (
                          <div
                            key={i}
                            className="text-micro text-ink flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{r.name}</span>
                            <span className="text-accent-hi shrink-0">
                              {r.ringType.replace(/^eRingClass_/, "")}
                            </span>
                          </div>
                        ))}
                      </div>
                      {(b.ringHotspots?.length ?? 0) > 0 ? (
                        <div className="pt-1 border-t border-hairline flex flex-wrap gap-1">
                          {b.ringHotspots!.map((h, i) => (
                            <span
                              key={i}
                              className="px-1.5 py-0.5 text-micro border border-status-active/50 bg-status-active/12 text-status-active"
                            >
                              {h.name} ×{h.count}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="pt-1 border-t border-hairline text-micro text-ink-tertiary">
                          No DSS ring hotspots logged yet.
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              {/* Landable Rhino Planetary Sites */}
              <section className="relic-panel relic-hud-frame p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-mono-tabular uppercase tracking-[0.14em] text-ink">
                    Landable Rhino Surface Worlds ({landableBodies.length})
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-micro">
                    <div className="relative">
                      <Search className="w-3 h-3 text-ink-tertiary absolute left-2 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={siteSearch}
                        onChange={(e) => setSiteSearch(e.target.value)}
                        placeholder="Filter body or element..."
                        className="pl-6 pr-2.5 py-1 bg-surface-canvas border border-hairline text-ink placeholder:text-ink-tertiary w-48 focus:outline-none focus:border-accent"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setOnlyLowG((v) => !v)}
                      className={`px-2 py-1 border uppercase cursor-pointer ${
                        onlyLowG
                          ? "border-status-complete bg-status-complete/15 text-status-complete"
                          : "border-hairline bg-surface-canvas text-ink-secondary"
                      }`}
                    >
                      &lt;= 1.0G
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnlyVolcanic((v) => !v)}
                      className={`px-2 py-1 border uppercase cursor-pointer ${
                        onlyVolcanic
                          ? "border-status-critical bg-status-critical/15 text-status-critical"
                          : "border-hairline bg-surface-canvas text-ink-secondary"
                      }`}
                    >
                      Volcanic
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {landableBodies.map((b) => (
                    <div
                      key={b.bodyId}
                      className="p-3 bg-surface-canvas border border-hairline space-y-1.5 font-mono-tabular"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink truncate">
                          {b.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => openBodyInPlanetary(b.bodyId)}
                          className="px-2 py-0.5 text-micro border border-status-complete/50 bg-status-complete/10 text-status-complete hover:bg-status-complete/20 cursor-pointer shrink-0"
                        >
                          Planetary Map
                        </button>
                      </div>
                      <div className="text-micro text-ink-secondary">
                        {b.gravityG != null ? `${b.gravityG.toFixed(2)}G` : "--"} ·{" "}
                        {b.distanceToArrivalLs != null
                          ? `${Math.round(b.distanceToArrivalLs).toLocaleString()} LS`
                          : "--"}
                        {b.volcanismType &&
                        !b.volcanismType.toLowerCase().includes("no volcanism")
                          ? ` · ${b.volcanismType}`
                          : ""}
                      </div>
                      {(b.materials?.length ?? 0) > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {[...b.materials!]
                            .sort((x, y) => y.percent - x.percent)
                            .slice(0, 5)
                            .map((m) => (
                              <span
                                key={m.name}
                                className="px-1.5 py-0.25 text-micro border border-hairline bg-surface-panel text-ink"
                              >
                                {m.name} {m.percent.toFixed(1)}%
                              </span>
                            ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {subTab === "materials" && (
            <section className="relic-panel relic-hud-frame p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 font-mono-tabular text-micro">
                  {MATERIAL_CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setMatCat(c.id)}
                      className={`px-2.5 py-1 border uppercase cursor-pointer ${
                        matCat === c.id
                          ? "border-accent bg-accent/15 text-accent-hi"
                          : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <div className="relative font-mono-tabular text-micro">
                  <Search className="w-3 h-3 text-ink-tertiary absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={matSearch}
                    onChange={(e) => setMatSearch(e.target.value)}
                    placeholder="Search material or locker item..."
                    className="pl-6 pr-2.5 py-1 bg-surface-canvas border border-hairline text-ink placeholder:text-ink-tertiary w-56 focus:outline-none focus:border-accent"
                  />
                </div>
              </div>

              {filteredMaterials.length === 0 ? (
                <div className="p-4 bg-surface-canvas border border-hairline text-xs text-ink-secondary">
                  No cached materials match this filter yet. Run a Full Re-Import in Settings -&gt; Journals &amp; Status or launch Elite Dangerous once to sync your Materials and ShipLocker inventory.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {filteredMaterials.map((m) => (
                    <div
                      key={`${m.category}:${m.symbol}`}
                      className="px-3 py-2 bg-surface-canvas border border-hairline flex items-center justify-between gap-2 font-mono-tabular text-caption"
                    >
                      <div className="min-w-0">
                        <div className="text-ink capitalize truncate">
                          {m.displayName}
                        </div>
                        <div className="text-micro text-ink-tertiary uppercase">
                          {m.category.replace("_", " ")}
                        </div>
                      </div>
                      <span className="text-accent-hi font-semibold shrink-0">
                        {m.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
