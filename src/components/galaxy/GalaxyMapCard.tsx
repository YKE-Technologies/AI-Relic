import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import { resolveFactionColor } from "../../lib/galaxy/factionsLayer";
import {
  buildRecentJumpTrailSegments,
  mergeJournalOverlaysIntoNodes,
  resolveEconomyColorInt,
  resolvePowerplayColorInt,
  resolveSecurityColorInt,
} from "../../lib/galaxy/journalLayers";
import {
  compute15LyBridgeLinks,
  HIP_88323_ADDRESS,
  SOL_ORIGIN_NODE,
} from "../../lib/galaxy/model";
import { galacticLayerRegistry } from "../../lib/galaxy/registry";
import { buildFormalRouteModel } from "../../lib/galaxy/routeSystem";
import type {
  GalacticNode,
  GalaxyJournalContext,
  GalaxyMapPreset,
} from "../../lib/galaxy/types";
import { getGalaxyJournalContext, isTauriRuntime } from "../../lib/ipc";
import { buildSquadronPresenceIndex } from "../../lib/social/presenceIndex";
import type { ColonyRegion } from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { GalaxyMapCanvas } from "./GalaxyMapCanvas";

export interface GalaxyMapCardProps {
  title: string;
  subtitle?: string;
  preset: GalaxyMapPreset;
  height?: number;
  defaultCollapsed?: boolean;
  interactive?: "full" | "pan_zoom" | "click_only";
  showOpenFullButton?: boolean;
}

function parseColorHex(hex: string | null | undefined, fallback: number): number {
  if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    return parseInt(hex.slice(1), 16);
  }
  return fallback;
}

/**
 * Plan 79: Universal Embeddable Galaxy Map Card.
 * Shares `<GalaxyMapCanvas />` & `galaxyScene.ts` with the full Galactic Map view,
 * supports locked presets (e.g. top-down Factions view, Missions target map, live
 * ship/route Dashboard card), lazy-mounts WebGL only when expanded & visible, and
 * hands its exact preset straight into the full Galactic Map on click.
 */
export function GalaxyMapCard({
  title,
  subtitle,
  preset,
  height = 260,
  defaultCollapsed = false,
  interactive = "pan_zoom",
  showOpenFullButton = true,
}: GalaxyMapCardProps) {
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const openGalaxyWithPreset = useAppStore((s) => s.openGalaxyWithPreset);

  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [inView, setInView] = useState(true);
  const [journalCtx, setJournalCtx] = useState<GalaxyJournalContext | null>(null);
  const [selectedId, setSelectedId] = useState<string>(SOL_ORIGIN_NODE.id);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((e) => e.isIntersecting));
      },
      { rootMargin: "120px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const loadJournal = useCallback(async () => {
    try {
      const ctx = await getGalaxyJournalContext();
      setJournalCtx(ctx);
    } catch {
      // Non-blocking: card still renders managed systems cleanly
    }
  }, []);

  useEffect(() => {
    if (collapsed) return;
    void loadJournal();
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen("journal://updated", () => {
      void loadJournal();
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, [collapsed, loadJournal]);

  const managedSystems = snapshot?.managedSystems ?? [];
  const colonyRegions = snapshot?.colonyRegions ?? [];
  const activeSystemAddress = snapshot?.systemAddress ?? HIP_88323_ADDRESS;
  const navRoute = snapshot?.navRoute?.active ? snapshot.navRoute : null;

  const regionById = useMemo(
    () => new Map<string, ColonyRegion>(colonyRegions.map((r) => [r.id, r])),
    [colonyRegions]
  );

  const baseEval = useMemo(
    () => galacticLayerRegistry.evaluate({ managedSystems, navRoute }),
    [managedSystems, navRoute]
  );

  const presenceIndex = useMemo(
    () =>
      buildSquadronPresenceIndex({
        roster: snapshot?.roster,
        remoteAnchors: liveTelemetry?.remoteAnchors,
        selfAnchor: liveTelemetry?.selfAnchor,
        activeProfile: snapshot?.activeProfile,
        managedSystems: snapshot?.managedSystems,
        activeWing: liveTelemetry?.activeWing,
      }),
    [
      snapshot?.roster,
      snapshot?.activeProfile,
      snapshot?.managedSystems,
      liveTelemetry?.remoteAnchors,
      liveTelemetry?.selfAnchor,
      liveTelemetry?.activeWing,
    ]
  );

  const nodes = useMemo(() => {
    const merged = mergeJournalOverlaysIntoNodes(baseEval.nodes, journalCtx, {
      showVisited: preset.showVisited,
      showShip: true,
      showMissions: preset.showMissions,
      showParkedAssets: preset.showParkedAssets,
    });
    if (preset.showSquadron === false) return merged;
    return merged.map((node) => {
      if (node.systemAddress == null) return node;
      const pilots = presenceIndex
        .pilotsInSystem(node.systemAddress)
        .filter((p) => !p.isSelf)
        .map((p) => p.cmdrName);
      if (pilots.length === 0) return node;
      return { ...node, squadronPilotNames: pilots };
    });
  }, [
    baseEval.nodes,
    journalCtx,
    preset.showVisited,
    preset.showMissions,
    preset.showParkedAssets,
    preset.showSquadron,
    presenceIndex,
  ]);

  const routeModel = useMemo(
    () =>
      buildFormalRouteModel(
        navRoute,
        journalCtx?.liveShip,
        journalCtx?.carrierJumpArcs ?? []
      ),
    [navRoute, journalCtx?.liveShip, journalCtx?.carrierJumpArcs]
  );

  const bridgeLinks = useMemo(
    () => (preset.showBridges ? compute15LyBridgeLinks(nodes, 15.0) : []),
    [nodes, preset.showBridges]
  );

  const jumpTrailSegments = useMemo(
    () =>
      preset.showJumpTrail
        ? buildRecentJumpTrailSegments(journalCtx?.recentJumps ?? [])
        : [],
    [preset.showJumpTrail, journalCtx?.recentJumps]
  );

  const colorMode = preset.colorMode ?? "default";
  const soloFactionKey = preset.soloFactionKey ?? null;

  const resolveNodeColorHex = useCallback(
    (
      node: GalacticNode,
      ctx: {
        isActive: boolean;
        isRulerPt: boolean;
        accentHex: number;
        accentHiHex: number;
      }
    ): number | null => {
      if (node.kind === "origin_anchor" || node.hasLiveShip || node.kind === "my_ship") {
        return null;
      }
      if (colorMode === "factions" && node.kind === "squadron_system") {
        return resolveFactionColor(node.overseenFaction).hexInt;
      }
      if (colorMode === "regions" && node.regionId) {
        return parseColorHex(regionById.get(node.regionId)?.colorHex, ctx.accentHex);
      }
      if (colorMode === "economy") {
        return resolveEconomyColorInt(node.primaryEconomy);
      }
      if (colorMode === "security") {
        return resolveSecurityColorInt(node.security);
      }
      if (colorMode === "powerplay") {
        return resolvePowerplayColorInt(node.controllingPower);
      }
      return null;
    },
    [colorMode, regionById]
  );

  const isNodeVisible = useCallback(
    (node: GalacticNode): boolean => {
      if (!soloFactionKey || node.kind !== "squadron_system") return true;
      return resolveFactionColor(node.overseenFaction).key === soloFactionKey;
    },
    [soloFactionKey]
  );

  const visualState = useMemo(
    () => ({
      selectedNodeId: selectedId,
      hoveredNodeId: hoveredId,
      activeSystemAddress,
      rulerPoints: [null, null] as readonly [string | null, string | null],
      rulerMode: false,
      centerOnClick: true,
      resolveNodeColorHex,
      isNodeVisible,
    }),
    [
      selectedId,
      hoveredId,
      activeSystemAddress,
      resolveNodeColorHex,
      isNodeVisible,
    ]
  );

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedId) ?? null,
    [nodes, selectedId]
  );

  return (
    <section
      ref={hostRef}
      className="bg-surface-panel border border-hairline overflow-hidden font-mono-tabular"
    >
      <div className="px-3.5 py-2 border-b border-hairline flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex items-center gap-2 text-left cursor-pointer min-w-0"
        >
          {collapsed ? (
            <ChevronRight className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-ink-secondary shrink-0" />
          )}
          <Sparkles className="w-3.5 h-3.5 text-accent-hi shrink-0" />
          <span className="text-xs uppercase tracking-[0.14em] text-ink truncate">
            {title}
          </span>
          {subtitle && (
            <span className="hidden sm:inline text-micro text-ink-tertiary truncate">
              · {subtitle}
            </span>
          )}
        </button>

        <div className="flex items-center gap-2 text-micro shrink-0">
          {routeModel.active && (
            <span className="px-1.5 py-0.5 border border-status-active/50 bg-status-active/12 text-status-active">
              Route: {routeModel.jumpsRemaining}j · {routeModel.remainingDistanceLy.toFixed(0)} LY
            </span>
          )}
          {journalCtx?.liveShip && (
            <span className="hidden md:inline text-ink-secondary">
              Ship: <strong className="text-accent-hi">{journalCtx.liveShip.systemName}</strong>
            </span>
          )}
          {showOpenFullButton && (
            <button
              type="button"
              onClick={() => openGalaxyWithPreset(preset)}
              className="px-2 py-0.5 border border-accent/55 bg-accent/12 text-accent-hi hover:bg-accent/20 inline-flex items-center gap-1 uppercase cursor-pointer"
            >
              <span>Open in Galactic Map</span>
              <ArrowUpRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="relative" style={{ height: `${height}px` }}>
          {inView ? (
            <GalaxyMapCanvas
              nodes={nodes}
              visualState={visualState}
              routeModel={routeModel}
              showRoute={preset.showRoute ?? true}
              showCarrierArcs={true}
              bridgeLinks={bridgeLinks}
              showBridges={Boolean(preset.showBridges)}
              jumpTrailSegments={jumpTrailSegments}
              showJumpTrail={Boolean(preset.showJumpTrail)}
              lockTopDown={preset.lockTopDown ?? true}
              cameraPreset={preset.cameraPreset ?? "colony"}
              liveShipPosLy={journalCtx?.liveShip?.posLy ?? null}
              maxLabels={12}
              interactive={interactive}
              onSelectNode={(id) => setSelectedId(id)}
              onHoverNode={(id) => setHoveredId(id)}
            />
          ) : (
            <div className="w-full h-full bg-surface-canvas flex items-center justify-center text-micro text-ink-tertiary">
              Scroll into view to render Galactic Map preview
            </div>
          )}

          {/* Compact Selected Star Caption Bar */}
          {selectedNode && selectedNode.kind !== "origin_anchor" && (
            <div className="pointer-events-none absolute bottom-2 left-2 z-10 px-2 py-1 border border-hairline bg-surface-panel/90 text-micro text-ink flex items-center gap-2">
              <span className="font-semibold text-accent-hi">{selectedNode.name}</span>
              {selectedNode.overseenFaction && (
                <span className="text-ink-secondary">· {selectedNode.overseenFaction}</span>
              )}
              {(selectedNode.missionCount ?? 0) > 0 && (
                <span className="text-status-active">
                  · {selectedNode.missionCount} active mission{selectedNode.missionCount === 1 ? "" : "s"}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
