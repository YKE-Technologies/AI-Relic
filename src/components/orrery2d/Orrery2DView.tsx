import { useMemo } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { kelvinToHex } from "../../lib/orbital/blackbody";
import {
  distanceBetweenBodiesLs,
  propagateSystemAtEpoch,
} from "../../lib/orbital/kepler";
import {
  buildOrreryTopology,
  stripSystemPrefix,
  type OrreryLane,
} from "../../lib/orbital/orreryLayout";
import {
  buildObservedAssetsIndex,
  stripConstructionPrefix,
  type ObservedBodyAsset,
} from "../../lib/trailblazers/planner";
import { resolveSlotSurvey } from "../../lib/trailblazers/buildingSlots";
import type { SystemBody } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import { MapScaleBreadcrumb } from "../galaxy/MapScaleBreadcrumb";
import { BodyInspector } from "../map3d/BodyInspector";
import { SystemSwitchOverlay } from "../map3d/SystemSwitchOverlay";
import { EdIcon } from "../shell/EdIcon";

interface BodyConstructionSummary {
  orbitalActive: number;
  orbitalBuilt: number;
  surfaceActive: number;
  surfaceBuilt: number;
  names: string[];
}

interface BodyNodeProps {
  body: SystemBody;
  systemName: string;
  primaryStarId: number;
  selected: boolean;
  constructions: BodyConstructionSummary;
  hasCarrier?: boolean;
  pilotTag?: string | null;
  plannedOrbitalCount?: number;
  plannedSurfaceCount?: number;
  orbitalSlotCap?: number | null;
  surfaceSlotCap?: number | null;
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
  if (sub.includes("water")) return "#2E86DE";
  if (sub.includes("earth")) return "#3FA97E";
  if (sub.includes("ammonia")) return "#C49A45";
  if (sub.includes("gas giant")) return "#5D76B8";
  if (sub.includes("metal-rich")) return "#C97D56";
  if (sub.includes("high metal")) return "#B8936A";
  if (sub.includes("rocky ice")) return "#7FA9B8";
  if (sub.includes("icy")) return "#9ED8F5";
  if (sub.includes("rocky")) return "#9C8168";
  return "#7B8494";
}

function getVisualSize(
  body: SystemBody,
  primaryStarId: number,
  compact?: boolean
): number {
  if (body.bodyType === "Star") {
    return body.bodyId === primaryStarId ? 44 : 30;
  }
  const rKm = (body.radiusM ?? 2000_000) / 1000;
  if (rKm > 30_000) return compact ? 28 : 34;
  if (rKm > 6_000) return compact ? 20 : 24;
  if (rKm > 2_500) return compact ? 16 : 20;
  return compact ? 13 : 16;
}

function BodyNode({
  body,
  systemName,
  primaryStarId,
  selected,
  constructions,
  hasCarrier,
  pilotTag,
  plannedOrbitalCount = 0,
  plannedSurfaceCount = 0,
  orbitalSlotCap,
  surfaceSlotCap,
  liveLs,
  onSelect,
  onFocus3D,
  compact,
}: BodyNodeProps) {
  const activeLayer = useAppStore((s) => s.activeLayer);
  const accentHex = activeLayer === "global" ? "#3B9EFF" : "#D93848";
  const fill = getBodyFill(body);
  const size = getVisualSize(body, primaryStarId, compact);
  const svgSize = size + 28;
  const cx = svgSize / 2;
  const cy = svgSize / 2;
  const r = size / 2;
  const shortName = stripSystemPrefix(body.name, systemName);
  const totalOrb = constructions.orbitalBuilt + constructions.orbitalActive;
  const totalSurf = constructions.surfaceBuilt + constructions.surfaceActive;
  const titleLines = [
    `${body.name} (${body.subType ?? body.bodyType})`,
    constructions.names.length > 0
      ? `Constructions: ${constructions.names.join(", ")}`
      : null,
    body.bodyType === "Planet" && body.landable
      ? "Double-click to open Planetary Map"
      : "Double-click to focus in 3D",
  ]
    .filter(Boolean)
    .join(" — ");

  return (
    <button
      type="button"
      onClick={onSelect}
      onDoubleClick={onFocus3D}
      title={titleLines}
      className={`group relative flex flex-col items-center p-1.5 transition-colors cursor-pointer shrink-0 ${
        selected
          ? "bg-surface-elevated border"
          : "border border-transparent hover:bg-surface-elevated/60 hover:border-hairline"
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

        {/* Orbital construction markers (top-right): diamond = complete, amber diamond = active */}
        {constructions.orbitalBuilt > 0 && (
          <polygon
            points={`${cx + r + 5},${cy - r - 2} ${cx + r + 9},${cy - r + 2} ${cx + r + 5},${cy - r + 6} ${cx + r + 1},${cy - r + 2}`}
            fill="#4FB39A"
          />
        )}
        {constructions.orbitalActive > 0 && (
          <polygon
            points={`${cx + r + 5},${cy - 3} ${cx + r + 9},${cy + 1} ${cx + r + 5},${cy + 5} ${cx + r + 1},${cy + 1}`}
            fill="#F5B841"
          />
        )}

        {/* Parked Fleet / Squadron Carrier beacon (top-left) */}
        {hasCarrier && (
          <polygon
            points={`${cx - r - 5},${cy - r - 2} ${cx - r - 1},${cy - r + 2} ${cx - r - 5},${cy - r + 6} ${cx - r - 9},${cy - r + 2}`}
            fill="#3B9EFF"
          />
        )}

        {/* Planetary surface construction markers (bottom): square = complete (emerald) / active (amber) */}
        {constructions.surfaceBuilt > 0 && (
          <rect
            x={cx - r - 7}
            y={cy + r - 3}
            width="6"
            height="6"
            fill="#4FB39A"
          />
        )}
        {constructions.surfaceActive > 0 && (
          <rect
            x={cx + r + 2}
            y={cy + r - 3}
            width="6"
            height="6"
            fill="#F5B841"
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
        <span className="px-1 text-micro font-mono-tabular uppercase bg-accent-hi/15 border border-accent-hi/55 text-accent-hi mb-0.5 whitespace-nowrap">
          ▲ {pilotTag}
        </span>
      )}

      <span className="text-caption font-mono-tabular font-medium text-ink leading-tight mt-0.5">
        {shortName}
      </span>

      <span className="text-micro font-mono-tabular text-ink-secondary leading-tight">
        {body.bodyType === "Star"
          ? `${Math.round(body.surfaceTempK ?? 0)} K`
          : liveLs !== null
            ? `${liveLs.toLocaleString(undefined, { maximumFractionDigits: 0 })} LS`
            : "--"}
      </span>

      {/* Active & Complete Construction Badges (Orbital & Planetary) */}
      {(totalOrb > 0 || totalSurf > 0) && (
        <div className="flex items-center gap-1 mt-0.5 flex-wrap justify-center">
          {totalOrb > 0 && (
            <span
              className={`px-1 text-micro font-mono-tabular border ${
                constructions.orbitalActive > 0
                  ? "border-status-active/60 bg-status-active/12 text-status-active"
                  : "border-status-complete/50 bg-status-complete/12 text-status-complete"
              }`}
              title={`Orbital constructions: ${constructions.orbitalBuilt} complete, ${constructions.orbitalActive} active`}
            >
              ORB {totalOrb}
            </span>
          )}
          {totalSurf > 0 && (
            <span
              className={`px-1 text-micro font-mono-tabular border ${
                constructions.surfaceActive > 0
                  ? "border-status-active/60 bg-status-active/12 text-status-active"
                  : "border-status-complete/50 bg-status-complete/12 text-status-complete"
              }`}
              title={`Planetary constructions: ${constructions.surfaceBuilt} complete, ${constructions.surfaceActive} active`}
            >
              SURF {totalSurf}
            </span>
          )}
        </div>
      )}

      {/* Slot readiness & planned assignment badges */}
      {(body.bodyType === "Planet" ||
        (body.bodyType === "Star" && (orbitalSlotCap ?? body.orbitalSlots ?? 0) > 0)) && (
        <div className="flex items-center gap-1 mt-1">
          <span
            className={`px-1 text-micro font-mono-tabular border ${
              plannedOrbitalCount > 0
                ? "border-accent/50 text-accent-hi bg-accent/10"
                : "border-hairline text-ink-secondary"
            }`}
            title="Planned / capacity orbital construction slots"
          >
            O:{plannedOrbitalCount}/{orbitalSlotCap ?? body.orbitalSlots ?? "?"}
          </span>
          {body.landable && (
            <span
              className={`px-1 text-micro font-mono-tabular border ${
                plannedSurfaceCount > 0
                  ? "border-status-complete/60 text-status-complete bg-status-complete/15"
                  : "border-status-complete/35 text-status-complete"
              }`}
              title="Planned / capacity surface construction slots"
            >
              S:{plannedSurfaceCount}/{surfaceSlotCap ?? body.surfaceSlots ?? "?"}
            </span>
          )}
        </div>
      )}
    </button>
  );
}

export function Orrery2DView() {
  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const selectedBodyId = useAppStore((s) => s.selectedBodyId);
  const epochUtcS = useAppStore((s) => s.epochUtcS);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const enterBodyFromSystem = useAppStore((s) => s.enterBodyFromSystem);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);

  const bodies = snapshot?.bodies ?? [];
  const activeSystemName = snapshot?.systemName ?? "HIP 88323";
  const activeSystemUpper = activeSystemName.toUpperCase();
  const isHip88323 = (snapshot?.systemAddress ?? 560182888811) === 560182888811;
  const laneCollapse = useCollapsibleSet("orrery.lanes");

  const topology = useMemo(
    () => buildOrreryTopology(bodies, activeSystemName),
    [bodies, activeSystemName]
  );
  const { primaryStarId, childrenMap, allLaneIds } = topology;
  const allLanesMin = laneCollapse.allCollapsed(allLaneIds);

  const quantizedEpoch = Math.floor(epochUtcS);
  const worldPositions = useMemo(
    () => propagateSystemAtEpoch(bodies, quantizedEpoch),
    [bodies, quantizedEpoch]
  );

  const liveLsFor = (id: number) =>
    distanceBetweenBodiesLs(worldPositions, primaryStarId, id);

  const handleBodyDoubleClick = (body: SystemBody) => {
    if (body.bodyType === "Planet" && body.landable) {
      enterBodyFromSystem(body.bodyId);
      return;
    }
    setSelectedBodyId(body.bodyId);
    setActiveView("map3d");
    requestCameraFocus("selected_body", body.bodyId);
  };

  const slotCapByBody = useMemo(() => {
    if (!isHip88323) {
      return new Map<number, ReturnType<typeof resolveSlotSurvey>[number]>();
    }
    const resolved = resolveSlotSurvey(bodies);
    return new Map(resolved.map((e) => [e.bodyId, e]));
  }, [bodies, isHip88323]);

  const constructionsByBody = useMemo(() => {
    const observed = buildObservedAssetsIndex(
      bodies,
      snapshot?.stations ?? [],
      snapshot?.depots ?? [],
      snapshot?.signals ?? [],
      snapshot?.surfacePois ?? [],
      catalog
    );
    const out = new Map<number, BodyConstructionSummary>();
    const ensure = (bodyId: number) => {
      let cur = out.get(bodyId);
      if (!cur) {
        cur = {
          orbitalActive: 0,
          orbitalBuilt: 0,
          surfaceActive: 0,
          surfaceBuilt: 0,
          names: [],
        };
        out.set(bodyId, cur);
      }
      return cur;
    };
    const seenNamesByBody = new Map<number, Set<string>>();
    const addAsset = (
      bodyId: number,
      slotKind: "orbital" | "surface",
      state: "active" | "built",
      label: string
    ) => {
      const norm = stripConstructionPrefix(label).toLowerCase();
      let set = seenNamesByBody.get(bodyId);
      if (!set) {
        set = new Set<string>();
        seenNamesByBody.set(bodyId, set);
      }
      if (norm && set.has(norm)) return;
      if (norm) set.add(norm);
      const cur = ensure(bodyId);
      if (slotKind === "orbital") {
        if (state === "active") cur.orbitalActive += 1;
        else cur.orbitalBuilt += 1;
      } else {
        if (state === "active") cur.surfaceActive += 1;
        else cur.surfaceBuilt += 1;
      }
      cur.names.push(`${label} (${slotKind}, ${state})`);
    };

    for (const [bodyId, list] of observed.byBody.entries()) {
      for (const a of list as ObservedBodyAsset[]) {
        addAsset(bodyId, a.slotKind, a.state, a.cleanName);
      }
    }
    for (const p of snapshot?.plans ?? []) {
      if (p.status !== "built" && p.status !== "active") continue;
      const label = p.customName || p.facilityKey;
      addAsset(p.bodyId, p.slotKind, p.status, label);
    }
    return out;
  }, [bodies, snapshot?.stations, snapshot?.depots, snapshot?.signals, snapshot?.surfacePois, snapshot?.plans, catalog]);

  const EMPTY_CONSTRUCTIONS: BodyConstructionSummary = {
    orbitalActive: 0,
    orbitalBuilt: 0,
    surfaceActive: 0,
    surfaceBuilt: 0,
    names: [],
  };

  const constructionsFor = (bodyId: number) =>
    constructionsByBody.get(bodyId) ?? EMPTY_CONSTRUCTIONS;

  const hasCarrierAt = (bodyId: number) =>
    (snapshot?.carriers ?? []).some(
      (c) =>
        c.currentSystem?.toUpperCase() === activeSystemUpper &&
        c.parkedBodyId === bodyId
    );

  const pilotTagAt = (bodyId: number): string | null => {
    if (!liveTelemetry) return null;
    const all = [
      ...(liveTelemetry.selfAnchor ? [liveTelemetry.selfAnchor] : []),
      ...liveTelemetry.remoteAnchors,
    ].filter((a) => {
      if (a.mode === "offline") return false;
      if (isHip88323) return a.inHip88323;
      return (
        snapshot?.pilot?.currentSystemAddress === snapshot?.systemAddress &&
        a.isSelf
      );
    });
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

  const renderBodyNode = (body: SystemBody, compact = false) => (
    <BodyNode
      key={body.bodyId}
      body={body}
      systemName={activeSystemName}
      primaryStarId={primaryStarId}
      selected={selectedBodyId === body.bodyId}
      constructions={constructionsFor(body.bodyId)}
      hasCarrier={hasCarrierAt(body.bodyId)}
      pilotTag={pilotTagAt(body.bodyId)}
      plannedOrbitalCount={countPlanned(body.bodyId, "orbital")}
      plannedSurfaceCount={countPlanned(body.bodyId, "surface")}
      orbitalSlotCap={slotCapByBody.get(body.bodyId)?.orbital ?? body.orbitalSlots}
      surfaceSlotCap={slotCapByBody.get(body.bodyId)?.planetary ?? body.surfaceSlots}
      liveLs={liveLsFor(body.bodyId)}
      onSelect={() => setSelectedBodyId(body.bodyId)}
      onFocus3D={() => handleBodyDoubleClick(body)}
      compact={compact}
    />
  );

  // Recursive moon/binary-pair renderer with depth cap (handles arbitrary moon-of-moon and nested barycentres)
  const renderSubNode = (node: SystemBody, depth: number) => {
    if (node.bodyType === "Barycentre") {
      const subPair = childrenMap.get(node.bodyId) ?? [];
      return (
        <div
          key={node.bodyId}
          className="border border-dashed border-line-strong bg-surface-canvas/70 p-1.5 flex flex-col items-center gap-1 shrink-0"
        >
          <button
            type="button"
            onClick={() => setSelectedBodyId(node.bodyId)}
            className={`text-micro font-mono-tabular uppercase cursor-pointer px-1 ${
              selectedBodyId === node.bodyId
                ? "text-accent-hi bg-accent/15"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            BARY #{node.bodyId}
          </button>
          <div className="flex items-start gap-1">
            {subPair.map((m) => renderSubNode(m, depth + 1))}
          </div>
        </div>
      );
    }

    const subChildren = depth < 4 ? childrenMap.get(node.bodyId) ?? [] : [];
    if (subChildren.length === 0) {
      return renderBodyNode(node, depth > 0);
    }

    return (
      <div key={node.bodyId} className="flex flex-col items-center shrink-0">
        {renderBodyNode(node, depth > 0)}
        <div className="flex flex-col items-center mt-1">
          <div className="w-px h-2.5 bg-line-strong" />
          <div className="flex flex-col items-center gap-1 border-l border-hairline pl-2 ml-2">
            {subChildren.map((sc) => renderSubNode(sc, depth + 1))}
          </div>
        </div>
      </div>
    );
  };

  // Renders a horizontal orbital lane starting from any star or barycentre
  const renderLane = (lane: OrreryLane) => {
    const { id: laneId, title, subtitle, anchorBody, directChildren, layout } = lane;
    const minimized = laneCollapse.isCollapsed(laneId);
    return (
      <section
        key={laneId}
        className="bg-surface-panel/90 border border-hairline p-3.5 space-y-2.5 flex flex-col"
      >
        <button
          type="button"
          onClick={() => laneCollapse.toggle(laneId)}
          className="w-full flex items-center justify-between text-left cursor-pointer group"
        >
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            {minimized ? (
              <ChevronRight className="w-3.5 h-3.5 text-ink-secondary group-hover:text-ink shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-ink-secondary group-hover:text-ink shrink-0" />
            )}
            <span className="text-xs font-mono-tabular uppercase tracking-[0.16em] text-ink">
              {title}
            </span>
            {subtitle && (
              <span className="text-micro font-mono-tabular text-ink-secondary">
                {subtitle}
              </span>
            )}
          </div>
          <span className="text-micro font-mono-tabular text-ink-tertiary shrink-0 ml-2">
            {minimized ? "EXPAND" : "CLICK TO INSPECT · DOUBLE-CLICK FOR 3D"}
          </span>
        </button>

        {!minimized && (
          <div className="border-t border-hairline pt-3 flex items-start gap-3 overflow-x-auto pb-1 flex-1">
            {anchorBody && anchorBody.bodyType !== "Barycentre" && (
              <div className="flex items-center shrink-0">
                {renderBodyNode(anchorBody, false)}
                {directChildren.length > 0 && (
                  <div className="w-5 h-px bg-line-strong" />
                )}
              </div>
            )}

            {directChildren.length === 0 ? (
              <div className="text-micro font-mono-tabular text-ink-tertiary self-center px-2">
                No orbiting bodies catalogued in this lane.
              </div>
            ) : layout === "horizontal_moons" ? (
              <div className="flex flex-col gap-2.5 min-w-0">
                {directChildren.map((child) => {
                  const moons = childrenMap.get(child.bodyId) ?? [];
                  return (
                    <div
                      key={child.bodyId}
                      className="flex items-center gap-2 border-b border-hairline/60 last:border-b-0 pb-2 last:pb-0"
                    >
                      {renderBodyNode(child, false)}
                      {moons.length > 0 && (
                        <>
                          <div className="w-3.5 h-px bg-line-strong shrink-0" />
                          <div className="flex items-center gap-1.5 min-w-0">
                            {moons.map((moon) => renderSubNode(moon, 1))}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-start gap-2.5 min-w-0">
                {directChildren.map((child) => renderSubNode(child, 0))}
              </div>
            )}
          </div>
        )}
      </section>
    );
  };

  const carriersInSystemCount = (snapshot?.carriers ?? []).filter(
    (c) => c.currentSystem?.toUpperCase() === activeSystemUpper
  ).length;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <MapScaleBreadcrumb />
      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        <SystemSwitchOverlay currentSystemName={activeSystemName} />
        <div className="flex-1 min-w-0 overflow-y-auto p-4">
        <div className="w-full space-y-3.5">
          {/* Legend Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-surface-panel border border-hairline text-micro font-mono-tabular text-ink-secondary">
            <div className="flex items-center gap-4 flex-wrap">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full border border-dashed border-status-complete" />
                <span>LANDABLE ({topology.landableCount})</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-1.5 rounded-full border border-accent-hi" />
                <span>RING SYSTEM ({topology.ringedCount})</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rotate-45 bg-status-complete inline-block" />
                <span>ORBITAL COMPLETE</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 bg-status-complete inline-block" />
                <span>PLANETARY COMPLETE</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 bg-status-active inline-block" />
                <span>ACTIVE CONSTRUCTION</span>
              </span>
              <span className="flex items-center gap-1.5">
                <EdIcon name="squadrons" size={13} className="opacity-90" />
                <span>CARRIER ({carriersInSystemCount})</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="px-1 border border-dashed border-line-strong text-micro">
                  BARY
                </span>
                <span>BINARY BARYCENTRE ({topology.barycentreCount})</span>
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span>O: ORBITAL · S: SURFACE SLOTS</span>
              <button
                type="button"
                onClick={() =>
                  allLanesMin
                    ? laneCollapse.expandAll()
                    : laneCollapse.collapseAll(allLaneIds)
                }
                className="px-2 py-0.5 uppercase border border-hairline bg-surface-canvas text-accent-hi hover:border-accent cursor-pointer"
              >
                {allLanesMin ? "Expand All" : "Minimize All"}
              </button>
            </div>
          </div>

          {topology.items.length === 0 ? (
            <div className="bg-surface-panel border border-hairline p-6 text-xs font-mono-tabular text-ink-secondary">
              No celestial bodies loaded for {activeSystemName}. Scan in-game or re-adopt from Spansh to populate the 2D orrery.
            </div>
          ) : (
            topology.items.map((item) => {
              if (item.kind === "lane") {
                return renderLane(item.lane);
              }
              const { group } = item;
              return (
                <div
                  key={group.id}
                  className="relative pl-4 space-y-3 border-l-2 border-accent/40"
                >
                  <div className="text-micro font-mono-tabular uppercase tracking-[0.16em] text-accent-hi pl-1">
                    {group.title} {group.subtitle}
                  </div>
                  {group.pairTopTwo && group.lanes.length >= 2 ? (
                    <>
                      <div className="grid grid-cols-1 xl:grid-cols-[minmax(320px,auto)_minmax(0,1fr)] gap-3.5 items-start">
                        {renderLane(group.lanes[0])}
                        {renderLane(group.lanes[1])}
                      </div>
                      {group.lanes.slice(2).map((l) => renderLane(l))}
                    </>
                  ) : (
                    group.lanes.map((l) => renderLane(l))
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <BodyInspector />
      </div>
    </div>
  );
}
