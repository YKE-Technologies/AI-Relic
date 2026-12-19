import { useMemo } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { kelvinToHex } from "../../lib/orbital/blackbody";
import {
  distanceBetweenBodiesLs,
  propagateSystemAtEpoch,
} from "../../lib/orbital/kepler";
import type { SystemBody } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import { BodyInspector } from "../map3d/BodyInspector";
import { EdIcon } from "../shell/EdIcon";

interface BodyNodeProps {
  body: SystemBody;
  selected: boolean;
  hasStation?: boolean;
  hasCarrier?: boolean;
  hasDepot?: boolean;
  pilotTag?: string | null;
  plannedOrbitalCount?: number;
  plannedSurfaceCount?: number;
  liveLs: number | null;
  onSelect: () => void;
  onFocus3D: () => void;
  compact?: boolean;
}

function getBodyFill(body: SystemBody): string {
  if (body.bodyType === "Star") {
    return kelvinToHex(body.surfaceTempK ?? 5500);
  }
  const sub = (body.subType ?? "").toLowerCase();
  if (sub.includes("water")) return "#3B82C4";
  if (sub.includes("gas giant")) return "#7F8AA4";
  if (sub.includes("metal-rich")) return "#A67E66";
  if (sub.includes("icy")) return "#8CB4D0";
  if (sub.includes("high metal")) return "#778294";
  return "#6B7280";
}

function getVisualSize(body: SystemBody, compact?: boolean): number {
  if (body.bodyType === "Star") {
    return body.bodyId === 1 ? 44 : 30;
  }
  const rKm = (body.radiusM ?? 2000_000) / 1000;
  if (rKm > 30_000) return compact ? 28 : 34;
  if (rKm > 6_000) return compact ? 20 : 24;
  if (rKm > 2_500) return compact ? 16 : 20;
  return compact ? 13 : 16;
}

function BodyNode({
  body,
  selected,
  hasStation,
  hasCarrier,
  hasDepot,
  pilotTag,
  plannedOrbitalCount = 0,
  plannedSurfaceCount = 0,
  liveLs,
  onSelect,
  onFocus3D,
  compact,
}: BodyNodeProps) {
  const activeLayer = useAppStore((s) => s.activeLayer);
  const accentHex = activeLayer === "global" ? "#3B9EFF" : "#D93848";
  const fill = getBodyFill(body);
  const size = getVisualSize(body, compact);
  const svgSize = size + 28;
  const cx = svgSize / 2;
  const cy = svgSize / 2;
  const r = size / 2;
  const shortName = body.name.replace("HIP 88323 ", "");

  return (
    <button
      type="button"
      onClick={onSelect}
      onDoubleClick={onFocus3D}
      title={`${body.name} (${body.subType ?? body.bodyType}) — Double-click to focus in 3D`}
      className={`group relative flex flex-col items-center p-1.5 transition-colors cursor-pointer shrink-0 ${
        selected
          ? "bg-[#161922] border"
          : "border border-transparent hover:bg-[#161922]/60 hover:border-[#242936]"
      }`}
      style={{
        borderColor: selected ? accentHex : undefined,
        minWidth: compact ? 68 : 82,
      }}
    >
      <svg
        width={svgSize}
        height={svgSize}
        viewBox={`0 0 ${svgSize} ${svgSize}`}
        className="overflow-visible"
      >
        {/* Star thermal halo */}
        {body.bodyType === "Star" && (
          <circle
            cx={cx}
            cy={cy}
            r={r + 8}
            fill={fill}
            opacity={0.18}
          />
        )}

        {/* Back ring arc */}
        {body.rings.length > 0 && (
          <ellipse
            cx={cx}
            cy={cy}
            rx={r + 10}
            ry={Math.max(4, r * 0.36)}
            transform={`rotate(-18 ${cx} ${cy})`}
            fill="none"
            stroke="#6CC6FF"
            strokeWidth={body.rings.length > 1 ? 2.2 : 1.3}
            opacity={0.55}
          />
        )}

        {/* Landable crescent (Elite Dangerous signature indicator) */}
        {body.landable && (
          <path
            d={`M ${cx - r - 4} ${cy} A ${r + 4} ${r + 4} 0 0 1 ${cx + r + 4} ${cy}`}
            fill="none"
            stroke="#4FB39A"
            strokeWidth="1.5"
            strokeDasharray="3 2"
          />
        )}

        {/* Body sphere */}
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill={fill}
          stroke={selected ? accentHex : "#242936"}
          strokeWidth={selected ? 1.8 : 1}
        />

        {/* Existing station marker */}
        {hasStation && (
          <polygon
            points={`${cx + r + 5},${cy - r - 2} ${cx + r + 9},${cy - r + 2} ${cx + r + 5},${cy - r + 6} ${cx + r + 1},${cy - r + 2}`}
            fill="#4FB39A"
          />
        )}

        {/* Parked Fleet / Squadron Carrier beacon */}
        {hasCarrier && (
          <polygon
            points={`${cx - r - 5},${cy - r - 2} ${cx - r - 1},${cy - r + 2} ${cx - r - 5},${cy - r + 6} ${cx - r - 9},${cy - r + 2}`}
            fill="#3B9EFF"
          />
        )}

        {/* Active Construction Depot beacon */}
        {hasDepot && (
          <rect
            x={cx + r + 2}
            y={cy + r - 3}
            width="6"
            height="6"
            fill="#D99B38"
          />
        )}

        {/* Live Commander Ship Marker */}
        {pilotTag && (
          <polygon
            points={`${cx},${cy - r - 11} ${cx + 4},${cy - r - 4} ${cx - 4},${cy - r - 4}`}
            fill="#38D9F5"
          />
        )}
      </svg>

      {pilotTag && (
        <span className="px-1 text-[8px] font-mono-tabular uppercase bg-[#38D9F5]/15 border border-[#38D9F5]/55 text-[#38D9F5] mb-0.5 whitespace-nowrap">
          ▲ {pilotTag}
        </span>
      )}

      <span className="text-[11px] font-mono-tabular font-medium text-[#E6E8EE] leading-tight mt-0.5">
        {shortName}
      </span>

      <span className="text-[9px] font-mono-tabular text-[#8B93A7] leading-tight">
        {body.bodyType === "Star"
          ? `${Math.round(body.surfaceTempK ?? 0)} K`
          : liveLs !== null
            ? `${liveLs.toLocaleString(undefined, { maximumFractionDigits: 0 })} LS`
            : "--"}
      </span>

      {/* Slot readiness & planned assignment badges */}
      {(body.bodyType === "Planet" ||
        (body.bodyType === "Star" && (body.orbitalSlots ?? 0) > 0)) && (
        <div className="flex items-center gap-1 mt-1">
          <span
            className={`px-1 text-[8px] font-mono-tabular border ${
              plannedOrbitalCount > 0
                ? "border-[#3B9EFF]/50 text-[#6CC6FF] bg-[#3B9EFF]/10"
                : "border-[#242936] text-[#8B93A7]"
            }`}
            title="Planned / capacity orbital construction slots"
          >
            O:{plannedOrbitalCount}/{body.orbitalSlots ?? "?"}
          </span>
          {body.landable && (
            <span
              className={`px-1 text-[8px] font-mono-tabular border ${
                plannedSurfaceCount > 0
                  ? "border-[#4FB39A]/60 text-[#4FB39A] bg-[#4FB39A]/15"
                  : "border-[#4FB39A]/35 text-[#4FB39A]"
              }`}
              title="Planned / capacity surface construction slots"
            >
              S:{plannedSurfaceCount}/{body.surfaceSlots ?? "?"}
            </span>
          )}
        </div>
      )}
    </button>
  );
}

export function Orrery2DView() {
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const selectedBodyId = useAppStore((s) => s.selectedBodyId);
  const epochUtcS = useAppStore((s) => s.epochUtcS);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);

  const bodies = snapshot?.bodies ?? [];
  const laneCollapse = useCollapsibleSet("orrery.lanes");
  const LANE_IDS = ["cluster_a", "star_b", "cluster_bc", "star_c"] as const;
  const allLanesMin = laneCollapse.allCollapsed(LANE_IDS);
  const byId = useMemo(
    () => new Map(bodies.map((b) => [b.bodyId, b])),
    [bodies]
  );

  const childrenMap = useMemo(() => {
    const m = new Map<number, SystemBody[]>();
    for (const b of bodies) {
      const list = m.get(b.parentId) ?? [];
      list.push(b);
      m.set(b.parentId, list);
    }
    for (const list of m.values()) {
      list.sort((a, b) => (a.semiMajorAxisM ?? 0) - (b.semiMajorAxisM ?? 0));
    }
    return m;
  }, [bodies]);

  const quantizedEpoch = Math.floor(epochUtcS);
  const worldPositions = useMemo(
    () => propagateSystemAtEpoch(bodies, quantizedEpoch),
    [bodies, quantizedEpoch]
  );

  const liveLsFor = (id: number) =>
    distanceBetweenBodiesLs(worldPositions, 1, id);

  const focusIn3D = (bodyId: number) => {
    setSelectedBodyId(bodyId);
    setActiveView("map3d");
    requestCameraFocus("selected_body", bodyId);
  };

  const hasStationNear = (b: SystemBody) =>
    (snapshot?.stations ?? []).some(
      (st) =>
        st.distanceToArrivalLs != null &&
        b.distanceToArrivalLs != null &&
        Math.abs(st.distanceToArrivalLs - b.distanceToArrivalLs) < 5
    );

  const hasCarrierAt = (bodyId: number) =>
    (snapshot?.carriers ?? []).some(
      (c) =>
        c.currentSystem?.toUpperCase() === "HIP 88323" &&
        c.parkedBodyId === bodyId
    );

  const hasDepotAt = (bodyId: number) =>
    (snapshot?.depots ?? []).some((d) => d.bodyId === bodyId);

  const pilotTagAt = (bodyId: number): string | null => {
    if (!liveTelemetry) return null;
    const all = [
      ...(liveTelemetry.selfAnchor ? [liveTelemetry.selfAnchor] : []),
      ...liveTelemetry.remoteAnchors,
    ].filter((a) => a.inHip88323 && a.mode !== "offline");
    const here = all.filter((a) => {
      const bid = a.latLonAlt?.bodyId ?? a.originBodyId;
      return bid === bodyId;
    });
    if (here.length > 0) {
      const hasSelf = here.some((a) => a.isSelf);
      if (hasSelf && here.length > 1) return `YOU +${here.length - 1}`;
      if (hasSelf) return "YOU";
      return here.length === 1
        ? here[0].handle
          ? `@${here[0].handle}`
          : here[0].cmdrName.slice(0, 8)
        : `${here.length} CMDRS`;
    }
    const inbound = all.filter(
      (a) => a.mode === "supercruise_transit" && a.destBodyId === bodyId
    );
    if (inbound.length > 0) {
      return inbound.some((a) => a.isSelf) ? "→ YOU" : `→ ${inbound.length}`;
    }
    return null;
  };

  const countPlanned = (bodyId: number, kind: "orbital" | "surface") =>
    (snapshot?.plans ?? []).filter(
      (p) => p.bodyId === bodyId && p.slotKind === kind
    ).length;

  // Renders a horizontal orbital lane starting from a parent star or barycentre
  const renderLane = (
    laneId: string,
    title: string,
    subtitle: string,
    anchorBody: SystemBody | undefined,
    directChildren: SystemBody[]
  ) => {
    const minimized = laneCollapse.isCollapsed(laneId);
    return (
      <section className="bg-[#101218]/90 border border-[#242936] p-4 space-y-3">
        <button
          type="button"
          onClick={() => laneCollapse.toggle(laneId)}
          className="w-full flex items-center justify-between text-left cursor-pointer group"
        >
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            {minimized ? (
              <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7] group-hover:text-[#EDF2FA] shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7] group-hover:text-[#EDF2FA] shrink-0" />
            )}
            <span className="text-xs font-mono-tabular uppercase tracking-[0.16em] text-[#EDF2FA]">
              {title}
            </span>
            <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
              {subtitle}
            </span>
          </div>
          <span className="text-[10px] font-mono-tabular text-[#5A6275] shrink-0 ml-2">
            {minimized ? "EXPAND" : "CLICK TO INSPECT · DOUBLE-CLICK FOR 3D"}
          </span>
        </button>

        {!minimized && (
        <div className="border-t border-[#242936] pt-3 flex items-start gap-3 overflow-x-auto pb-2">
        {anchorBody && (
          <div className="flex items-center shrink-0">
            <BodyNode
              body={anchorBody}
              selected={selectedBodyId === anchorBody.bodyId}
              pilotTag={pilotTagAt(anchorBody.bodyId)}
              liveLs={liveLsFor(anchorBody.bodyId)}
              onSelect={() => setSelectedBodyId(anchorBody.bodyId)}
              onFocus3D={() => focusIn3D(anchorBody.bodyId)}
            />
            <div className="w-6 h-px bg-[#32394B]" />
          </div>
        )}

        <div className="flex items-start gap-2.5">
          {directChildren.map((child) => {
            // Binary barycentre pair (e.g. barycentre 9 -> A4/A5, barycentre 41 -> C5/C6)
            if (child.bodyType === "Barycentre") {
              const pair = childrenMap.get(child.bodyId) ?? [];
              return (
                <div
                  key={child.bodyId}
                  className="flex flex-col items-center border border-dashed border-[#32394B] bg-[#090A0D]/70 p-2 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedBodyId(child.bodyId)}
                    className={`text-[9px] font-mono-tabular uppercase tracking-wider mb-1.5 px-1.5 py-0.5 cursor-pointer ${
                      selectedBodyId === child.bodyId
                        ? "text-[#6CC6FF] bg-[#3B9EFF]/15"
                        : "text-[#8B93A7] hover:text-[#E6E8EE]"
                    }`}
                  >
                    BARY #{child.bodyId}
                  </button>
                  <div className="flex items-start gap-1">
                    {pair.map((member) => (
                      <BodyNode
                        key={member.bodyId}
                        body={member}
                        selected={selectedBodyId === member.bodyId}
                        hasStation={hasStationNear(member)}
                        hasCarrier={hasCarrierAt(member.bodyId)}
                        hasDepot={hasDepotAt(member.bodyId)}
                        pilotTag={pilotTagAt(member.bodyId)}
                        plannedOrbitalCount={countPlanned(member.bodyId, "orbital")}
                        plannedSurfaceCount={countPlanned(member.bodyId, "surface")}
                        liveLs={liveLsFor(member.bodyId)}
                        onSelect={() => setSelectedBodyId(member.bodyId)}
                        onFocus3D={() => focusIn3D(member.bodyId)}
                        compact
                      />
                    ))}
                  </div>
                </div>
              );
            }

            const moons = childrenMap.get(child.bodyId) ?? [];
            return (
              <div
                key={child.bodyId}
                className="flex flex-col items-center shrink-0"
              >
                <BodyNode
                  body={child}
                  selected={selectedBodyId === child.bodyId}
                  hasStation={hasStationNear(child)}
                  hasCarrier={hasCarrierAt(child.bodyId)}
                  hasDepot={hasDepotAt(child.bodyId)}
                  pilotTag={pilotTagAt(child.bodyId)}
                  plannedOrbitalCount={countPlanned(child.bodyId, "orbital")}
                  plannedSurfaceCount={countPlanned(child.bodyId, "surface")}
                  liveLs={liveLsFor(child.bodyId)}
                  onSelect={() => setSelectedBodyId(child.bodyId)}
                  onFocus3D={() => focusIn3D(child.bodyId)}
                />

                {/* Vertical moon hierarchy beneath planet */}
                {moons.length > 0 && (
                  <div className="flex flex-col items-center mt-1">
                    <div className="w-px h-3 bg-[#32394B]" />
                    <div className="flex flex-col items-center gap-1 border-l border-[#242936] pl-2 ml-2">
                      {moons.map((moon) => {
                        if (moon.bodyType === "Barycentre") {
                          const subPair = childrenMap.get(moon.bodyId) ?? [];
                          return (
                            <div
                              key={moon.bodyId}
                              className="border border-dashed border-[#32394B] bg-[#090A0D]/70 p-1.5 flex flex-col items-center gap-1"
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedBodyId(moon.bodyId)}
                                className="text-[8px] font-mono-tabular uppercase text-[#8B93A7] hover:text-[#E6E8EE] cursor-pointer"
                              >
                                BARY #{moon.bodyId}
                              </button>
                              <div className="flex items-center gap-1">
                                {subPair.map((m) => (
                                  <BodyNode
                                    key={m.bodyId}
                                    body={m}
                                    selected={selectedBodyId === m.bodyId}
                                    hasCarrier={hasCarrierAt(m.bodyId)}
                                    hasDepot={hasDepotAt(m.bodyId)}
                                    pilotTag={pilotTagAt(m.bodyId)}
                                    plannedOrbitalCount={countPlanned(m.bodyId, "orbital")}
                                    plannedSurfaceCount={countPlanned(m.bodyId, "surface")}
                                    liveLs={liveLsFor(m.bodyId)}
                                    onSelect={() => setSelectedBodyId(m.bodyId)}
                                    onFocus3D={() => focusIn3D(m.bodyId)}
                                    compact
                                  />
                                ))}
                              </div>
                            </div>
                          );
                        }
                        return (
                          <BodyNode
                            key={moon.bodyId}
                            body={moon}
                            selected={selectedBodyId === moon.bodyId}
                            hasCarrier={hasCarrierAt(moon.bodyId)}
                            hasDepot={hasDepotAt(moon.bodyId)}
                            pilotTag={pilotTagAt(moon.bodyId)}
                            plannedOrbitalCount={countPlanned(moon.bodyId, "orbital")}
                            plannedSurfaceCount={countPlanned(moon.bodyId, "surface")}
                            liveLs={liveLsFor(moon.bodyId)}
                            onSelect={() => setSelectedBodyId(moon.bodyId)}
                            onFocus3D={() => focusIn3D(moon.bodyId)}
                            compact
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </div>
        )}
      </section>
    );
  };

  const starA = byId.get(1);
  const starAChildren = childrenMap.get(1) ?? [];

  const starB = byId.get(3);
  const starBChildren = childrenMap.get(3) ?? [];

  const starC = byId.get(4);
  const starCChildren = childrenMap.get(4) ?? [];

  const bary2 = byId.get(2);
  const bcCircumbinary = (childrenMap.get(2) ?? []).filter(
    (b) => b.bodyType !== "Star"
  );

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden">
      <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-4">
        {/* Legend Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#101218] border border-[#242936] text-[10px] font-mono-tabular text-[#8B93A7]">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border border-dashed border-[#4FB39A]" />
              <span>LANDABLE (27)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-1.5 rounded-full border border-[#6CC6FF]" />
              <span>RING SYSTEM (3)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <EdIcon name="surface-port" size={13} className="opacity-85" />
              <span>STATION</span>
            </span>
            <span className="flex items-center gap-1.5">
              <EdIcon name="squadrons" size={13} className="opacity-90" />
              <span>CARRIER ({(snapshot?.carriers ?? []).filter((c) => c.currentSystem?.toUpperCase() === "HIP 88323").length})</span>
            </span>
            <span className="flex items-center gap-1.5">
              <EdIcon name="hauling" size={13} className="opacity-85" />
              <span>DEPOT ({(snapshot?.depots ?? []).length})</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="px-1 border border-dashed border-[#32394B] text-[8px]">
                BARY
              </span>
              <span>BINARY BARYCENTRE (4)</span>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span>O: ORBITAL · S: SURFACE SLOTS</span>
            <button
              type="button"
              onClick={() =>
                allLanesMin
                  ? laneCollapse.expandAll()
                  : laneCollapse.collapseAll(LANE_IDS)
              }
              className="px-2 py-0.5 uppercase border border-[#242936] bg-[#090A0D] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
            >
              {allLanesMin ? "Expand All" : "Minimize All"}
            </button>
          </div>
        </div>

        {renderLane(
          "cluster_a",
          "Cluster A — Primary F-Class White Star",
          "0 – 3,496 LS · 10 bodies · 1 binary pair",
          starA,
          starAChildren
        )}

        {/* Binary Cluster BC bracket: Star B (top), Circumbinary Barycentre BC (middle), Star C (bottom) */}
        <div className="relative pl-4 space-y-3 border-l-2 border-[#3B9EFF]/40">
          <div className="text-[10px] font-mono-tabular uppercase tracking-[0.16em] text-[#6CC6FF] pl-1">
            Binary Sub-System BC · Barycentre #2 (~26,148 – 28,679 LS from Star A)
          </div>

          {renderLane(
            "star_b",
            "Star B (M Red Dwarf)",
            "~26,220 LS from Star A · 3 landable worlds · Kuleshov Mines nearby",
            starB,
            starBChildren
          )}

          {renderLane(
            "cluster_bc",
            "Cluster BC · Circumbinary Gas Giants (B–C Barycentre)",
            "~27,718 – 28,679 LS from Star A · BC 1 (6 moons) & BC 2 (5 moons, -86.9° tilt)",
            bary2,
            bcCircumbinary
          )}

          {renderLane(
            "star_c",
            "Star C (M Red Dwarf)",
            "~26,250 LS from Star A · 9 landable worlds · tightest binary C 5 / C 6",
            starC,
            starCChildren
          )}
        </div>
      </div>

      <BodyInspector />
    </div>
  );
}
