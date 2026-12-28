import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Compass,
  Download,
  Globe2,
  Layers,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import {
  hydrateRegionSystems,
  importAllControlledSystems,
  updateColonyRegion,
} from "../../lib/ipc";
import type { ColonyRegion, ManagedSystem } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

const REGION_COLOR_SWATCHES = [
  "#3B9EFF",
  "#4FB39A",
  "#D99B38",
  "#F04E5E",
  "#6CC6FF",
  "#E879F9",
  "#A78BFA",
  "#F59E0B",
];

const HIP_88323_POS: [number, number, number] = [-253.4375, 138.15625, 47.375];

function distLy(a: [number, number, number], b: [number, number, number]): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function formatCompactPop(pop: number): string {
  if (pop >= 1_000_000_000) return `${(pop / 1_000_000_000).toFixed(2)}B`;
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(1)}M`;
  if (pop >= 1_000) return `${(pop / 1_000).toFixed(0)}K`;
  return String(pop);
}

interface GalacticRegionsPanelProps {
  canEditRegions?: boolean;
  onProbeSystem?: (sys: { name: string; address: number }) => void;
}

export function GalacticRegionsPanel({
  canEditRegions = true,
  onProbeSystem,
}: GalacticRegionsPanelProps) {
  const snapshot = useAppStore((s) => s.snapshot);
  const loadSnapshot = useAppStore((s) => s.loadSnapshot);
  const switchManagedSystem = useAppStore((s) => s.switchManagedSystem);
  const setActiveView = useAppStore((s) => s.setActiveView);

  const localOnlyMode = snapshot?.localOnlyMode ?? false;
  const managedSystems = snapshot?.managedSystems ?? [];
  const colonyRegions = snapshot?.colonyRegions ?? [];
  const activeSystemAddress = snapshot?.systemAddress ?? 560182888811;

  const [plane, setPlane] = useState<"xz" | "xy">("xz");
  const [selectedRegionId, setSelectedRegionId] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [hoveredSys, setHoveredSys] = useState<ManagedSystem | null>(null);
  const [importing, setImporting] = useState(false);
  const [hydratingRegionId, setHydratingRegionId] = useState<string | null>(null);
  const [switchingAddr, setSwitchingAddr] = useState<number | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Interactive zoom & pan state for the SVG galactic map
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    panX: number;
    panY: number;
    moved: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      setZoom((z) => Math.min(7, Math.max(0.55, +(z * factor).toFixed(3))));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      svg.removeEventListener("wheel", onWheel);
    };
  }, []);

  // Inline region editor
  const [editingRegionId, setEditingRegionId] = useState<string | null>(null);
  const [regionDraft, setRegionDraft] = useState({ name: "", colorHex: "#3B9EFF", description: "" });
  const [savingRegion, setSavingRegion] = useState(false);

  const regionById = useMemo(
    () => new Map<string, ColonyRegion>(colonyRegions.map((r) => [r.id, r])),
    [colonyRegions]
  );

  const visibleSystems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return managedSystems.filter((s) => {
      if (selectedRegionId !== "all" && s.regionId !== selectedRegionId) return false;
      if (!q) return true;
      const regName = (s.regionId ? regionById.get(s.regionId)?.name : "") ?? "";
      return (
        s.name.toLowerCase().includes(q) ||
        s.overseenFaction.toLowerCase().includes(q) ||
        (s.primaryEconomy ?? "").toLowerCase().includes(q) ||
        regName.toLowerCase().includes(q)
      );
    });
  }, [managedSystems, selectedRegionId, search, regionById]);

  // Project 3D galactic LY coordinates onto a 960x420 SVG viewport
  const MAP_W = 960;
  const MAP_H = 420;

  const mapProjection = useMemo(() => {
    const pts = (managedSystems.length > 0 ? managedSystems : [
      {
        systemAddress: 560182888811,
        name: "HIP 88323",
        starPosLy: HIP_88323_POS,
        overseenFaction: "YKE Technologies",
        isHome: true,
        bodyCount: 38,
        regionId: "hip-88323-frontier",
        population: 105_705_662,
        primaryEconomy: "Refinery",
        hydrated: true,
        adoptedAt: "",
      },
    ]).map((s) => ({
      sys: s,
      gx: s.starPosLy[0],
      gy: plane === "xz" ? -s.starPosLy[2] : -s.starPosLy[1],
    }));

    let minX = Math.min(...pts.map((p) => p.gx));
    let maxX = Math.max(...pts.map((p) => p.gx));
    let minY = Math.min(...pts.map((p) => p.gy));
    let maxY = Math.max(...pts.map((p) => p.gy));

    const spanX = Math.max(40, maxX - minX);
    const spanY = Math.max(40, maxY - minY);
    const pad = 48;
    const scale = Math.min((MAP_W - pad * 2) / spanX, (MAP_H - pad * 2) / spanY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const toScreen = (gx: number, gy: number) => ({
      x: MAP_W / 2 + (gx - cx) * scale * zoom + pan.x,
      y: MAP_H / 2 + (gy - cy) * scale * zoom + pan.y,
    });

    const screenPts = pts.map((p) => ({
      sys: p.sys,
      ...toScreen(p.gx, p.gy),
    }));

    // Build 15 LY Trailblazers bridge links between neighboring systems
    const links: Array<{ x1: number; y1: number; x2: number; y2: number; color: string; dimmed: boolean }> = [];
    for (let i = 0; i < screenPts.length; i++) {
      for (let j = i + 1; j < screenPts.length; j++) {
        const a = screenPts[i];
        const b = screenPts[j];
        if (distLy(a.sys.starPosLy, b.sys.starPosLy) <= 15.0) {
          const col = (a.sys.regionId && regionById.get(a.sys.regionId)?.colorHex) || "#3B9EFF";
          const dimmed =
            selectedRegionId !== "all" &&
            a.sys.regionId !== selectedRegionId &&
            b.sys.regionId !== selectedRegionId;
          links.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: col, dimmed });
        }
      }
    }

    // Region visual halos (center + screen radius encompassing member systems)
    const regionHalos = colonyRegions
      .filter((r) => r.systemCount > 0)
      .map((reg) => {
        const members = screenPts.filter((p) => p.sys.regionId === reg.id);
        if (members.length === 0) return null;
        const rx = members.reduce((s, m) => s + m.x, 0) / members.length;
        const ry = members.reduce((s, m) => s + m.y, 0) / members.length;
        const maxR = Math.max(
          24,
          ...members.map((m) => Math.hypot(m.x - rx, m.y - ry) + 16)
        );
        return { reg, x: rx, y: ry, r: maxR };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);

    const homeScreen = toScreen(
      HIP_88323_POS[0],
      plane === "xz" ? -HIP_88323_POS[2] : -HIP_88323_POS[1]
    );

    return { screenPts, links, regionHalos, homeScreen, lyScale: scale * zoom };
  }, [managedSystems, colonyRegions, regionById, plane, zoom, pan, selectedRegionId]);

  const handleImportAll = async () => {
    setImporting(true);
    setErrorMsg(null);
    setStatusNote(null);
    try {
      const res = await importAllControlledSystems();
      await loadSnapshot();
      const facSummary = Object.entries(res.byFaction)
        .map(([k, v]) => `${k}: ${v}`)
        .join(" · ");
      setStatusNote(
        `Imported ${res.totalSystems} controlled systems (${res.newlyAdded} new) into ${res.regionsCount} spatial regions (${facSummary}).`
      );
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  const handleHydrateRegion = async (regionId: string) => {
    setHydratingRegionId(regionId);
    setErrorMsg(null);
    setStatusNote(null);
    try {
      const res = await hydrateRegionSystems(regionId, 10);
      await loadSnapshot();
      setStatusNote(
        `Hydrated ${res.hydratedNow} system${res.hydratedNow === 1 ? "" : "s"} in region (${res.remainingUnhydrated} still on-demand${res.failed > 0 ? `, ${res.failed} skipped` : ""}).`
      );
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setHydratingRegionId(null);
    }
  };

  const handleOpenSystemIn3D = async (addr: number) => {
    setSwitchingAddr(addr);
    setErrorMsg(null);
    try {
      const ok = await switchManagedSystem(addr);
      if (ok) {
        setActiveView("map3d");
      } else {
        const storeErr = useAppStore.getState().error;
        if (storeErr) setErrorMsg(storeErr);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSwitchingAddr(null);
    }
  };

  const handleSaveRegionEdit = async (regId: string) => {
    if (!regionDraft.name.trim()) return;
    setSavingRegion(true);
    setErrorMsg(null);
    try {
      await updateColonyRegion(
        regId,
        regionDraft.name.trim(),
        regionDraft.colorHex,
        regionDraft.description.trim()
      );
      await loadSnapshot();
      setEditingRegionId(null);
      setStatusNote(`Updated region '${regionDraft.name.trim()}'.`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingRegion(false);
    }
  };

  const totalPop = useMemo(
    () => managedSystems.reduce((s, m) => s + (m.population ?? 0), 0),
    [managedSystems]
  );
  const hydratedCount = useMemo(
    () => managedSystems.filter((m) => m.hydrated).length,
    [managedSystems]
  );

  return (
    <section className="bg-surface-panel border border-hairline p-4 space-y-4 font-mono-tabular">
      {/* Header & Bulk Import Action */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Layers className="w-4 h-4 text-accent" />
            <h2 className="text-xs uppercase tracking-[0.14em] text-ink font-semibold">
              Controlled Territory Regions &amp; Galactic Sector Map
            </h2>
            <span className="px-1.5 py-0.5 text-micro border border-accent/45 bg-accent/12 text-accent-hi uppercase">
              15 LY Trailblazers Clustering
            </span>
          </div>
          <p className="text-caption font-sans text-ink-secondary max-w-3xl">
            Imports all star systems controlled by active overseen minor factions and automatically clusters them by 15 LY jump-bridge topology. Click any star to open its 3D orbital system (auto-hydrating Keplerian bodies on demand).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-micro uppercase">
          <button
            type="button"
            onClick={() => setActiveView("galaxy")}
            className="px-3 py-1.5 border border-line-strong bg-surface-canvas text-accent-hi hover:border-accent inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Open in Galactic Map</span>
          </button>
          <button
            type="button"
            disabled={importing || localOnlyMode}
            onClick={() => void handleImportAll()}
            className="px-3 py-1.5 border border-accent/70 bg-accent/18 text-ink hover:bg-accent/28 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            {importing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>
              {importing
                ? "Importing YTEC Systems..."
                : "Import All Controlled Systems"}
            </span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-caption">
        <div className="bg-surface-canvas border border-hairline px-3 py-2">
          <div className="text-micro uppercase text-ink-tertiary">Managed Systems</div>
          <div className="text-sm font-semibold text-ink">
            {managedSystems.length}
          </div>
        </div>
        <div className="bg-surface-canvas border border-hairline px-3 py-2">
          <div className="text-micro uppercase text-ink-tertiary">Operational Regions</div>
          <div className="text-sm font-semibold text-accent-hi">
            {colonyRegions.filter((r) => r.systemCount > 0).length}
          </div>
        </div>
        <div className="bg-surface-canvas border border-hairline px-3 py-2">
          <div className="text-micro uppercase text-ink-tertiary">Combined Population</div>
          <div className="text-sm font-semibold text-status-complete">
            {formatCompactPop(totalPop)}
          </div>
        </div>
        <div className="bg-surface-canvas border border-hairline px-3 py-2">
          <div className="text-micro uppercase text-ink-tertiary">3D Hydrated / Cached</div>
          <div className="text-sm font-semibold text-status-active">
            {hydratedCount} / {managedSystems.length}
          </div>
        </div>
      </div>

      {statusNote && (
        <div className="p-2.5 border border-status-complete/50 bg-status-complete/10 text-caption text-status-complete">
          {statusNote}
        </div>
      )}
      {errorMsg && (
        <div className="p-2.5 border border-status-critical/60 bg-status-critical/12 text-caption text-status-critical">
          {errorMsg}
        </div>
      )}

      {/* Interactive Galactic Region Map */}
      <div className="bg-surface-canvas border border-hairline relative overflow-hidden">
        <div className="px-3 py-2 border-b border-hairline bg-surface-inset flex flex-wrap items-center justify-between gap-2 text-micro">
          <div className="flex items-center gap-2">
            <span className="uppercase tracking-wider text-ink-secondary">
              Galactic Projection:
            </span>
            <button
              type="button"
              onClick={() => setPlane("xz")}
              className={`px-2 py-0.5 border uppercase cursor-pointer ${
                plane === "xz"
                  ? "border-accent bg-accent/18 text-ink"
                  : "border-hairline text-ink-secondary hover:text-ink"
              }`}
            >
              Top-Down (X-Z)
            </button>
            <button
              type="button"
              onClick={() => setPlane("xy")}
              className={`px-2 py-0.5 border uppercase cursor-pointer ${
                plane === "xy"
                  ? "border-accent bg-accent/18 text-ink"
                  : "border-hairline text-ink-secondary hover:text-ink"
              }`}
            >
              Elevation (X-Y)
            </button>
          </div>
          <div className="flex items-center gap-2 text-ink-secondary">
            <span>Drag to pan · Scroll or +/- to zoom</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(6, +(z * 1.35).toFixed(2)))}
              className="px-1.5 py-0.5 border border-hairline bg-surface-panel text-ink cursor-pointer"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, +(z / 1.35).toFixed(2)))}
              className="px-1.5 py-0.5 border border-hairline bg-surface-panel text-ink cursor-pointer"
            >
              -
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="px-2 py-0.5 border border-hairline bg-surface-panel text-accent-hi uppercase cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

        <svg
          ref={svgRef}
          viewBox={`0 0 ${MAP_W} ${MAP_H}`}
          className="w-full h-[360px] select-none cursor-grab active:cursor-grabbing block"
          onMouseDown={(e) => {
            suppressNextClickRef.current = false;
            dragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              panX: pan.x,
              panY: pan.y,
              moved: false,
            };
          }}
          onMouseMove={(e) => {
            if (!dragRef.current) return;
            const dx = e.clientX - dragRef.current.startX;
            const dy = e.clientY - dragRef.current.startY;
            if (!dragRef.current.moved && Math.hypot(dx, dy) > 5) {
              dragRef.current.moved = true;
            }
            setPan({ x: dragRef.current.panX + dx, y: dragRef.current.panY + dy });
          }}
          onMouseUp={() => {
            if (dragRef.current?.moved) {
              suppressNextClickRef.current = true;
            }
            dragRef.current = null;
          }}
          onMouseLeave={() => {
            dragRef.current = null;
            setHoveredSys(null);
          }}
        >
          {/* Distance Rings from HIP 88323 */}
          {[50, 150, 250].map((ly) => (
            <g key={ly}>
              <circle
                cx={mapProjection.homeScreen.x}
                cy={mapProjection.homeScreen.y}
                r={ly * mapProjection.lyScale}
                fill="none"
                stroke="#1E2534"
                strokeDasharray="4 4"
                strokeWidth={1}
              />
              <text
                x={mapProjection.homeScreen.x + ly * mapProjection.lyScale + 4}
                y={mapProjection.homeScreen.y - 3}
                fill="#4C566E"
                fontSize={9}
              >
                {ly} LY
              </text>
            </g>
          ))}

          {/* Shaded Region Halos */}
          {mapProjection.regionHalos.map((h) => {
            const dimmed = selectedRegionId !== "all" && selectedRegionId !== h.reg.id;
            return (
              <g
                key={h.reg.id}
                opacity={dimmed ? 0.16 : 0.9}
                className="cursor-pointer"
                onClick={() =>
                  setSelectedRegionId((cur) => (cur === h.reg.id ? "all" : h.reg.id))
                }
              >
                <circle
                  cx={h.x}
                  cy={h.y}
                  r={Math.min(180, h.r)}
                  fill={h.reg.colorHex}
                  fillOpacity={0.07}
                  stroke={h.reg.colorHex}
                  strokeOpacity={0.35}
                  strokeDasharray="3 3"
                />
                <text
                  x={h.x}
                  y={h.y - Math.min(180, h.r) - 5}
                  textAnchor="middle"
                  fill={h.reg.colorHex}
                  fontSize={10}
                  fontWeight={600}
                >
                  {h.reg.name} ({h.reg.systemCount})
                </text>
              </g>
            );
          })}

          {/* 15 LY Trailblazers Jump-Bridge Links */}
          {mapProjection.links.map((l, idx) => (
            <line
              key={idx}
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              stroke={l.color}
              strokeOpacity={l.dimmed ? 0.06 : 0.28}
              strokeWidth={1}
            />
          ))}

          {/* Star Nodes */}
          {mapProjection.screenPts.map(({ sys, x, y }) => {
            const reg = sys.regionId ? regionById.get(sys.regionId) : undefined;
            const color = sys.isHome ? "#D99B38" : reg?.colorHex ?? "#3B9EFF";
            const dimmed =
              selectedRegionId !== "all" && sys.regionId !== selectedRegionId;
            const isActive = sys.systemAddress === activeSystemAddress;
            const pop = sys.population ?? 0;
            const radius = sys.isHome
              ? 6.5
              : pop > 50_000_000
                ? 5.2
                : pop > 1_000_000
                  ? 4.0
                  : 3.1;
            return (
              <g
                key={sys.systemAddress}
                opacity={dimmed ? 0.2 : 1}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredSys(sys)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextClickRef.current) {
                    suppressNextClickRef.current = false;
                    return;
                  }
                  void handleOpenSystemIn3D(sys.systemAddress);
                }}
              >
                {sys.hydrated && (
                  <circle
                    cx={x}
                    cy={y}
                    r={radius + 2.6}
                    fill="none"
                    stroke="#EDF2FA"
                    strokeOpacity={isActive ? 0.95 : 0.45}
                    strokeWidth={isActive ? 1.5 : 0.9}
                  />
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={radius}
                  fill={color}
                  stroke="#07080B"
                  strokeWidth={0.8}
                />
                {(sys.isHome || isActive || (pop > 150_000_000 && zoom >= 1.1)) && (
                  <text
                    x={x + radius + 5}
                    y={y + 3}
                    fill={sys.isHome ? "#F5C97B" : "#DCE3F0"}
                    fontSize={9.5}
                    fontWeight={sys.isHome || isActive ? 600 : 400}
                  >
                    {sys.isHome ? `★ ${sys.name}` : sys.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {/* Hover Telemetry Overlay */}
        {hoveredSys && (
          <div className="pointer-events-none absolute bottom-3 left-3 bg-surface-panel/95 border border-accent/55 px-3 py-2 text-micro shadow-xl max-w-xs space-y-0.5">
            <div className="flex items-center gap-1.5 text-ink font-semibold">
              {hoveredSys.isHome && <Star className="w-3 h-3 text-status-active fill-status-active" />}
              <span>{hoveredSys.name}</span>
              <span
                className={`ml-auto px-1 text-micro uppercase border ${
                  hoveredSys.hydrated
                    ? "border-status-complete/55 text-status-complete"
                    : "border-line-strong text-ink-secondary"
                }`}
              >
                {hoveredSys.hydrated ? "3D Ready" : "Click to Hydrate"}
              </span>
            </div>
            <div className="text-ink-secondary">
              {hoveredSys.overseenFaction} ·{" "}
              {hoveredSys.primaryEconomy || "Colony"}
            </div>
            <div className="text-accent-hi">
              Pop {formatCompactPop(hoveredSys.population ?? 0)} ·{" "}
              {distLy(hoveredSys.starPosLy, HIP_88323_POS).toFixed(1)} LY from HIP 88323
            </div>
            {hoveredSys.regionId && regionById.get(hoveredSys.regionId) && (
              <div className="text-micro text-ink-secondary">
                Region: {regionById.get(hoveredSys.regionId)!.name}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Region Command Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
        {colonyRegions
          .filter((r) => r.systemCount > 0)
          .map((reg) => {
            const isSelected = selectedRegionId === reg.id;
            const isEditing = editingRegionId === reg.id;
            const unhydrated = Math.max(0, reg.systemCount - reg.hydratedCount);
            return (
              <div
                key={reg.id}
                className={`bg-surface-canvas border p-3 space-y-2 transition-colors ${
                  isSelected ? "border-accent" : "border-hairline"
                }`}
                style={{ borderLeftWidth: 3, borderLeftColor: reg.colorHex }}
              >
                {isEditing ? (
                  <div className="space-y-2 text-caption">
                    <input
                      type="text"
                      value={regionDraft.name}
                      onChange={(e) =>
                        setRegionDraft((d) => ({ ...d, name: e.target.value }))
                      }
                      className="w-full px-2 py-1 bg-surface-panel border border-line-strong text-ink"
                    />
                    <input
                      type="text"
                      value={regionDraft.description}
                      onChange={(e) =>
                        setRegionDraft((d) => ({ ...d, description: e.target.value }))
                      }
                      placeholder="Region theatre notes..."
                      className="w-full px-2 py-1 bg-surface-panel border border-line-strong text-ink"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {REGION_COLOR_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              setRegionDraft((d) => ({ ...d, colorHex: hex }))
                            }
                            className={`w-4 h-4 rounded-full cursor-pointer border ${
                              regionDraft.colorHex === hex
                                ? "border-white scale-110"
                                : "border-transparent"
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-1 text-micro uppercase">
                        <button
                          type="button"
                          disabled={savingRegion}
                          onClick={() => void handleSaveRegionEdit(reg.id)}
                          className="px-2 py-0.5 border border-status-complete/60 bg-status-complete/15 text-status-complete inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRegionId(null)}
                          className="p-1 border border-hairline text-ink-secondary cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedRegionId((cur) =>
                            cur === reg.id ? "all" : reg.id
                          )
                        }
                        className="text-left min-w-0 cursor-pointer"
                      >
                        <div className="text-xs font-semibold text-ink truncate flex items-center gap-1.5">
                          <MapPin
                            className="w-3 h-3 shrink-0"
                            style={{ color: reg.colorHex }}
                          />
                          <span className="truncate">{reg.name}</span>
                        </div>
                        <div className="text-micro text-ink-secondary mt-0.5">
                          {reg.systemCount} systems · Pop{" "}
                          {formatCompactPop(reg.totalPopulation)} ·{" "}
                          {reg.distFromHomeLy < 15
                            ? "Home Sector"
                            : `${Math.round(reg.distFromHomeLy)} LY`}
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        {canEditRegions && (
                          <button
                            type="button"
                            title="Customize region name & color"
                            onClick={() => {
                              setEditingRegionId(reg.id);
                              setRegionDraft({
                                name: reg.name,
                                colorHex: reg.colorHex,
                                description: reg.description,
                              });
                            }}
                            className="p-1 border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                        {unhydrated > 0 && (
                          <button
                            type="button"
                            disabled={hydratingRegionId !== null || localOnlyMode}
                            onClick={() => void handleHydrateRegion(reg.id)}
                            title={`Pre-cache up to 10 unhydrated systems in ${reg.name} for offline 3D viewing`}
                            className="px-2 py-1 text-micro uppercase border border-accent/50 bg-accent/12 text-accent-hi hover:bg-accent/22 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            {hydratingRegionId === reg.id ? (
                              <Loader2 className="w-2.5 h-2.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-2.5 h-2.5" />
                            )}
                            <span>Cache ({unhydrated})</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-micro font-sans text-ink-secondary line-clamp-2">
                      {reg.description}
                    </p>
                    <div className="flex items-center justify-between text-micro text-ink-tertiary pt-0.5">
                      <span>Anchor: {reg.anchorSystemName || "--"}</span>
                      <span className="text-status-complete">
                        {reg.hydratedCount}/{reg.systemCount} 3D Ready
                      </span>
                    </div>
                  </>
                )}
              </div>
            );
          })}
      </div>

      {/* Filterable Region Systems Roster */}
      <div className="bg-surface-canvas border border-hairline space-y-2 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-micro uppercase text-ink">
            <Globe2 className="w-3.5 h-3.5 text-accent-hi" />
            <span>
              {selectedRegionId === "all"
                ? `All Managed Systems (${visibleSystems.length})`
                : `${regionById.get(selectedRegionId)?.name ?? "Region"} (${visibleSystems.length})`}
            </span>
            {selectedRegionId !== "all" && (
              <button
                type="button"
                onClick={() => setSelectedRegionId("all")}
                className="px-1.5 py-0.5 text-micro border border-hairline text-accent-hi hover:text-ink cursor-pointer"
              >
                Show All Regions
              </button>
            )}
          </div>
          <div className="relative">
            <Search className="w-3 h-3 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search system, region, economy..."
              className="w-56 pl-7 pr-2.5 py-1 bg-surface-panel border border-hairline text-caption text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="max-h-72 overflow-y-auto overflow-x-auto border-t border-hairline">
          <table className="w-full text-left border-collapse text-micro">
            <thead className="sticky top-0 bg-surface-panel text-ink-secondary uppercase text-micro border-b border-hairline">
              <tr>
                <th className="py-1.5 px-2.5">System</th>
                <th className="py-1.5 px-2">Region</th>
                <th className="py-1.5 px-2">Faction</th>
                <th className="py-1.5 px-2">Economy</th>
                <th className="py-1.5 px-2 text-right">Pop</th>
                <th className="py-1.5 px-2 text-right">Dist LY</th>
                <th className="py-1.5 px-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {visibleSystems.map((s) => {
                const reg = s.regionId ? regionById.get(s.regionId) : undefined;
                const dHome = distLy(s.starPosLy, HIP_88323_POS);
                const isActive = s.systemAddress === activeSystemAddress;
                return (
                  <tr
                    key={s.systemAddress}
                    className={`hover:bg-surface-elevated/70 ${
                      isActive ? "bg-accent/10" : ""
                    }`}
                  >
                    <td className="py-1.5 px-2.5 text-ink font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {s.isHome && (
                          <Star className="w-3 h-3 text-status-active fill-status-active" />
                        )}
                        <span>{s.name}</span>
                        {s.hydrated && (
                          <span className="px-1 text-micro border border-status-complete/45 text-status-complete">
                            3D
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">
                      {reg ? (
                        <span
                          className="inline-flex items-center gap-1 text-micro"
                          style={{ color: reg.colorHex }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: reg.colorHex }}
                          />
                          <span>{reg.name}</span>
                        </span>
                      ) : (
                        <span className="text-ink-tertiary">--</span>
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-ink-secondary whitespace-nowrap">
                      {s.overseenFaction || "--"}
                    </td>
                    <td className="py-1.5 px-2 text-status-active whitespace-nowrap">
                      {s.primaryEconomy || "--"}
                    </td>
                    <td className="py-1.5 px-2 text-right text-ink whitespace-nowrap">
                      {formatCompactPop(s.population ?? 0)}
                    </td>
                    <td className="py-1.5 px-2 text-right text-ink-secondary whitespace-nowrap">
                      {dHome < 0.1 ? "HOME" : `${dHome.toFixed(1)}`}
                    </td>
                    <td className="py-1.5 px-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {onProbeSystem && (
                          <button
                            type="button"
                            onClick={() =>
                              onProbeSystem({
                                name: s.name,
                                address: s.systemAddress,
                              })
                            }
                            className="px-1.5 py-0.5 text-micro uppercase border border-hairline text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Compass className="w-2.5 h-2.5" />
                            <span>Probe</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={switchingAddr !== null}
                          onClick={() => void handleOpenSystemIn3D(s.systemAddress)}
                          className={`px-2 py-0.5 text-micro uppercase border cursor-pointer disabled:opacity-40 ${
                            isActive
                              ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                              : "border-accent/55 bg-accent/14 text-accent-hi hover:bg-accent/24"
                          }`}
                        >
                          {switchingAddr === s.systemAddress
                            ? "Loading..."
                            : isActive
                              ? "Active"
                              : s.hydrated
                                ? "Open 3D"
                                : "Load 3D"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
