import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Boxes,
  Compass,
  Crosshair,
  Gem,
  Pickaxe,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
} from "lucide-react";
import {
  getMiningSnapshot,
  resetMiningSession,
  type MiningSnapshot,
} from "../../lib/ipc";
import { reportActiveSubTab } from "../../lib/telemetry/appContext";
import { useAppStore } from "../../store/appStore";

type MiningSubTab = "active" | "sites" | "materials";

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
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);

  const [subTab, setSubTab] = useState<MiningSubTab>("active");
  const [mining, setMining] = useState<MiningSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const [siteSearch, setSiteSearch] = useState("");
  const [onlyLowG, setOnlyLowG] = useState(false);
  const [onlyVolcanic, setOnlyVolcanic] = useState(false);

  const [matCat, setMatCat] = useState<string>("all");
  const [matSearch, setMatSearch] = useState("");

  useEffect(() => {
    reportActiveSubTab("mining", subTab);
  }, [subTab]);

  const loadMining = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getMiningSnapshot();
      setMining(data);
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

  // Cross-reference active HIP 88323 depot shortages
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
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#07080B]">
      {/* Page Header + Sub-Tab Bar */}
      <header className="border-b border-[#262D3D] bg-[#11141C]/95 px-5 lg:px-7 pt-3.5 shrink-0">
        <div className="max-w-[1680px] mx-auto w-full space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5 flex-wrap">
                <Pickaxe className="w-4 h-4 text-[#D99B38] shrink-0" />
                <span>HIP 88323 Mining &amp; Extraction</span>
                {isRhinoActive && (
                  <span className="px-2 py-0.5 text-[10px] font-mono-tabular uppercase border border-[#4FB39A]/60 bg-[#4FB39A]/15 text-[#4FB39A]">
                    Rhino Surface Mode
                    {mining?.activeBody ? ` · ${mining.activeBody}` : ""}
                  </span>
                )}
              </h1>
              <p className="text-xs text-[#9AA3B8] mt-0.5">
                Rhino planetary mining, ring extraction hotspots, and engineering materials linked to HIP 88323 depots.
              </p>
            </div>

            <div className="flex items-center gap-2 font-mono-tabular text-[10px]">
              <button
                type="button"
                onClick={() => void handleResetSession()}
                className="px-2.5 py-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#F5C97B] hover:border-[#D99B38]/60 inline-flex items-center gap-1.5 uppercase cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>New Session</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadMining()}
                className="px-2.5 py-1 border border-[#242936] bg-[#090A0D] text-[#E6E8EE] hover:border-[#3B9EFF]/60 inline-flex items-center gap-1.5 uppercase cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          <nav className="flex items-center gap-1 font-mono-tabular text-[11px]">
            {(
              [
                { id: "active", label: "Active Run", Icon: Pickaxe },
                { id: "sites", label: "HIP 88323 Sites", Icon: Compass },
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
                      ? "border-[#D99B38] bg-[#D99B38]/12 text-[#EDF2FA]"
                      : "border-transparent text-[#8B93A7] hover:text-[#E6E8EE] hover:bg-[#161922]/60"
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 ${
                      active ? "text-[#F5C97B]" : "text-[#8B93A7]"
                    }`}
                  />
                  <span>{label}</span>
                </button>
              );
            })}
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
                <div className="relic-kpi border-t-2 border-t-[#D99B38] px-4 py-3.5 space-y-1">
                  <div className="text-[11px] font-display text-[#9AA3B8]">
                    Session Refined Yield
                  </div>
                  <div className="text-2xl font-mono-tabular font-semibold text-[#F5C97B]">
                    {(mining?.totalRefinedTons ?? 0).toLocaleString()} t
                  </div>
                  <div className="text-[11px] text-[#656E85]">
                    {mining?.sessionRefined.length ?? 0} mineral types refined
                  </div>
                </div>

                <div className="relic-kpi border-t-2 border-t-[#3B9EFF] px-4 py-3.5 space-y-1">
                  <div className="text-[11px] font-display text-[#9AA3B8]">
                    Extraction Rate
                  </div>
                  <div className="text-2xl font-mono-tabular font-semibold text-[#6CC6FF]">
                    {(mining?.tonsPerHour ?? 0).toFixed(1)} t/hr
                  </div>
                  <div className="text-[11px] text-[#656E85]">
                    {mining?.coresCracked ?? 0} asteroid cores cracked
                  </div>
                </div>

                <div className="relic-kpi border-t-2 border-t-[#4FB39A] px-4 py-3.5 space-y-1">
                  <div className="text-[11px] font-display text-[#9AA3B8]">
                    Raw Elements Collected
                  </div>
                  <div className="text-2xl font-mono-tabular font-semibold text-[#4FB39A]">
                    {(mining?.totalRawCollected ?? 0).toLocaleString()}
                  </div>
                  <div className="text-[11px] text-[#656E85]">
                    {mining?.sessionRaw.length ?? 0} surface raw materials
                  </div>
                </div>

                <div className="relic-kpi border-t-2 border-t-[#3A445B] px-4 py-3.5 space-y-1">
                  <div className="text-[11px] font-display text-[#9AA3B8]">
                    Active Ship Cargo Hold
                  </div>
                  <div className="text-2xl font-mono-tabular font-semibold text-[#EEF1F7]">
                    {cargoCount.toLocaleString()}
                    {cargoCap > 0 ? (
                      <span className="text-xs font-normal text-[#8B93A7]">
                        {" "}
                        / {cargoCap.toLocaleString()} t
                      </span>
                    ) : (
                      " t"
                    )}
                  </div>
                  <div className="text-[11px] text-[#656E85] truncate">
                    {snapshot?.pilot.shipType ?? "Ship telemetry synced via journal"}
                  </div>
                </div>
              </section>

              {/* Two-Pane Active Yield Board */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                {/* Refined Commodities */}
                <section className="relic-panel p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
                      <Gem className="w-4 h-4 text-[#F5C97B]" />
                      <span>Refined Minerals &amp; Ores</span>
                    </div>
                    <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
                      {mining?.sessionRefined.length ?? 0} types
                    </span>
                  </div>

                  {!mining || mining.sessionRefined.length === 0 ? (
                    <div className="p-4 bg-[#090A0D] border border-[#242936] text-xs text-[#8B93A7]">
                      No refined minerals logged in this session yet. Deploy the Rhino SRV or refine ore in a ring and yields will populate live from your journal.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#242936]/70 border border-[#242936] bg-[#090A0D]">
                      {mining.sessionRefined.map((item) => {
                        const depotNeed = depotNeededMap.get(item.symbol.toLowerCase()) ?? 0;
                        return (
                          <div
                            key={item.symbol}
                            className="px-3 py-2 flex items-center justify-between gap-2 font-mono-tabular text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[#EDF2FA] truncate">
                                {item.displayName}
                              </span>
                              {depotNeed > 0 && (
                                <span className="px-1.5 py-0.5 text-[9px] uppercase border border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A] shrink-0">
                                  Depot Need {depotNeed.toLocaleString()} t
                                </span>
                              )}
                            </div>
                            <span className="text-[#F5C97B] font-semibold shrink-0">
                              {item.qty.toLocaleString()} t
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Raw Materials + Prospector Feed */}
                <div className="space-y-4">
                  <section className="relic-panel p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
                        <Sparkles className="w-4 h-4 text-[#4FB39A]" />
                        <span>Surface Raw Materials Collected</span>
                      </div>
                      <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
                        {mining?.totalRawCollected ?? 0} total
                      </span>
                    </div>

                    {!mining || mining.sessionRaw.length === 0 ? (
                      <div className="p-3.5 bg-[#090A0D] border border-[#242936] text-xs text-[#8B93A7]">
                        Raw elements collected via Rhino or SRV (`MaterialCollected`) appear here automatically.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {mining.sessionRaw.map((m) => (
                          <div
                            key={m.symbol}
                            className="px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] flex items-center justify-between gap-2 font-mono-tabular text-[11px]"
                          >
                            <span className="text-[#C8D0E0] capitalize truncate">
                              {m.displayName}
                            </span>
                            <span className="text-[#4FB39A] font-semibold shrink-0">
                              +{m.qty}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {(mining?.recentProspects.length ?? 0) > 0 && (
                    <section className="relic-panel p-4 space-y-2.5">
                      <div className="text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
                        Recent Prospected Asteroids
                      </div>
                      <div className="space-y-1.5 max-h-60 overflow-y-auto">
                        {mining!.recentProspects.slice(0, 10).map((p) => (
                          <div
                            key={p.id}
                            className="p-2 bg-[#090A0D] border border-[#242936] font-mono-tabular text-[10px] space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#8B93A7]">
                                {p.content ?? "Asteroid"}
                              </span>
                              {p.motherlode && (
                                <span className="px-1.5 py-0.25 border border-[#D99B38]/60 bg-[#D99B38]/15 text-[#F5C97B] uppercase">
                                  Core: {p.motherlode}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2 text-[#C8D0E0]">
                              {p.materials.map((m, idx) => (
                                <span key={idx}>
                                  {m.name}{" "}
                                  <strong className="text-[#6CC6FF]">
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
              <section className="relic-panel p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
                    HIP 88323 Ring Systems ({ringedBodies.length})
                  </div>
                  <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
                    DSS Ring Hotspots auto-captured via SAASignalsFound
                  </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  {ringedBodies.map((b) => (
                    <div
                      key={b.bodyId}
                      className="p-3 bg-[#090A0D] border border-[#242936] space-y-2 font-mono-tabular"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#EDF2FA]">
                          {b.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => focusBodyIn3D(b.bodyId)}
                          className="px-2 py-0.5 text-[10px] border border-[#3B9EFF]/50 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Crosshair className="w-3 h-3" />
                          <span>3D</span>
                        </button>
                      </div>
                      <div className="text-[10px] text-[#8B93A7]">
                        {b.subType ?? b.bodyType} ·{" "}
                        {b.distanceToArrivalLs != null
                          ? `${Math.round(b.distanceToArrivalLs).toLocaleString()} LS`
                          : "--"}
                      </div>
                      <div className="space-y-1">
                        {b.rings.map((r, i) => (
                          <div
                            key={i}
                            className="text-[10px] text-[#C8D0E0] flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{r.name}</span>
                            <span className="text-[#6CC6FF] shrink-0">
                              {r.ringType.replace(/^eRingClass_/, "")}
                            </span>
                          </div>
                        ))}
                      </div>
                      {(b.ringHotspots?.length ?? 0) > 0 ? (
                        <div className="pt-1 border-t border-[#242936] flex flex-wrap gap-1">
                          {b.ringHotspots!.map((h, i) => (
                            <span
                              key={i}
                              className="px-1.5 py-0.5 text-[9px] border border-[#D99B38]/50 bg-[#D99B38]/12 text-[#F5C97B]"
                            >
                              {h.name} ×{h.count}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="pt-1 border-t border-[#242936] text-[10px] text-[#5A6275]">
                          No DSS ring hotspots logged yet.
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              {/* Landable Rhino Planetary Sites */}
              <section className="relic-panel p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
                    Landable Rhino Surface Worlds ({landableBodies.length})
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[10px]">
                    <div className="relative">
                      <Search className="w-3 h-3 text-[#5A6275] absolute left-2 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={siteSearch}
                        onChange={(e) => setSiteSearch(e.target.value)}
                        placeholder="Filter body or element..."
                        className="pl-6 pr-2.5 py-1 bg-[#090A0D] border border-[#242936] text-[#E6E8EE] placeholder:text-[#5A6275] w-48 focus:outline-none focus:border-[#3B9EFF]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setOnlyLowG((v) => !v)}
                      className={`px-2 py-1 border uppercase cursor-pointer ${
                        onlyLowG
                          ? "border-[#4FB39A] bg-[#4FB39A]/15 text-[#4FB39A]"
                          : "border-[#242936] bg-[#090A0D] text-[#8B93A7]"
                      }`}
                    >
                      &lt;= 1.0G
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnlyVolcanic((v) => !v)}
                      className={`px-2 py-1 border uppercase cursor-pointer ${
                        onlyVolcanic
                          ? "border-[#D93848] bg-[#D93848]/15 text-[#FF8A95]"
                          : "border-[#242936] bg-[#090A0D] text-[#8B93A7]"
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
                      className="p-3 bg-[#090A0D] border border-[#242936] space-y-1.5 font-mono-tabular"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#EDF2FA] truncate">
                          {b.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => openBodyInPlanetary(b.bodyId)}
                          className="px-2 py-0.5 text-[9.5px] border border-[#4FB39A]/50 bg-[#4FB39A]/10 text-[#4FB39A] hover:bg-[#4FB39A]/20 cursor-pointer shrink-0"
                        >
                          Planetary Map
                        </button>
                      </div>
                      <div className="text-[10px] text-[#8B93A7]">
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
                                className="px-1.5 py-0.25 text-[9px] border border-[#242936] bg-[#101218] text-[#C8D0E0]"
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
            <section className="relic-panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 font-mono-tabular text-[10px]">
                  {MATERIAL_CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setMatCat(c.id)}
                      className={`px-2.5 py-1 border uppercase cursor-pointer ${
                        matCat === c.id
                          ? "border-[#3B9EFF] bg-[#3B9EFF]/15 text-[#6CC6FF]"
                          : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <div className="relative font-mono-tabular text-[10px]">
                  <Search className="w-3 h-3 text-[#5A6275] absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={matSearch}
                    onChange={(e) => setMatSearch(e.target.value)}
                    placeholder="Search material or locker item..."
                    className="pl-6 pr-2.5 py-1 bg-[#090A0D] border border-[#242936] text-[#E6E8EE] placeholder:text-[#5A6275] w-56 focus:outline-none focus:border-[#3B9EFF]"
                  />
                </div>
              </div>

              {filteredMaterials.length === 0 ? (
                <div className="p-4 bg-[#090A0D] border border-[#242936] text-xs text-[#8B93A7]">
                  No cached materials match this filter yet. Run a Full Re-Import in Settings -&gt; Journals &amp; Status or launch Elite Dangerous once to sync your Materials and ShipLocker inventory.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {filteredMaterials.map((m) => (
                    <div
                      key={`${m.category}:${m.symbol}`}
                      className="px-3 py-2 bg-[#090A0D] border border-[#242936] flex items-center justify-between gap-2 font-mono-tabular text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="text-[#E6E8EE] capitalize truncate">
                          {m.displayName}
                        </div>
                        <div className="text-[9px] text-[#5A6275] uppercase">
                          {m.category.replace("_", " ")}
                        </div>
                      </div>
                      <span className="text-[#6CC6FF] font-semibold shrink-0">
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
