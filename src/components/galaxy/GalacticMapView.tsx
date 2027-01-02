import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Compass,
  Crosshair,
  Database,
  FileText,
  Flag,
  Globe,
  History,
  Layers,
  List,
  LocateFixed,
  Maximize2,
  MessageSquareLock,
  Minus,
  Navigation,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Radar,
  Ruler,
  Search,
  Shield,
  Sparkles,
  Target,
  Upload,
  Users,
  X,
} from "lucide-react";
import { buildSquadronPresenceIndex } from "../../lib/social/presenceIndex";
import { IS_DEV_BRIDGE_BUILD } from "../../lib/buildFlags";
import {
  registerViewFilterHandler,
  registerViewTelemetry,
} from "../../lib/bridge/viewTelemetry";
import { CommanderChip } from "../social/CommanderChip";
import { BookmarksDrawer } from "../maps/BookmarksDrawer";
import {
  getAstrometricCatalogSummary,
  getGalaxyBinaryCloud,
  getGalaxyBinaryJumps,
  getGalaxyEpochSummary,
  runAstrometricIngest,
  type AstrometricCatalogSummary,
  type GalaxyEpochSummary,
} from "../../lib/ipc";
import {
  unpackJumpTrackBinary,
  unpackStarCloudBinary,
  type GalaxyChartScope,
  type GalaxyRteLens,
  type UnpackedJumpTrack,
  type UnpackedStarCloud,
} from "../../lib/galaxy/rteCloud";
import { EpochScrubberBar } from "./EpochScrubberBar";
import { FlightHistoryImportModal } from "./FlightHistoryImportModal";
import { GalaxyOmnibox } from "./GalaxyOmnibox";
import { SystemDossierPanel } from "./SystemDossierPanel";
import {
  COLONY_REACH_COLONISED_COLOR,
  COLONY_REACH_IN_PROGRESS_COLOR,
  COLONY_REACH_LAYER_ID,
  COLONY_REACH_UNCOLONISED_COLOR,
} from "../../lib/galaxy/colonyReachLayer";
import {
  buildFactionLegend,
  resolveFactionColor,
} from "../../lib/galaxy/factionsLayer";
import {
  loadGalaxyCenterOnClickPref,
  saveGalaxyCenterOnClickPref,
} from "../../lib/galaxy/galaxyPrefs";
import type { GalaxySceneController } from "../../lib/galaxy/galaxyScene";
import {
  buildRecentJumpTrailSegments,
  mergeJournalOverlaysIntoNodes,
  resolveEconomyColorInt,
  resolvePowerplayColorInt,
  resolveSecurityColorInt,
} from "../../lib/galaxy/journalLayers";
import {
  compute15LyBridgeLinks,
  distanceLy3d,
  HIP_88323_ADDRESS,
  HIP_88323_POS_LY,
  SOL_ORIGIN_NODE,
} from "../../lib/galaxy/model";
import { galacticLayerRegistry } from "../../lib/galaxy/registry";
import { PLOTTED_ROUTE_LAYER_ID } from "../../lib/galaxy/routeLayer";
import {
  buildFormalRouteModel,
  type FormalRouteHop,
} from "../../lib/galaxy/routeSystem";
import type {
  ColonyReachResult,
  GalacticNode,
  GalaxyColorMode,
  GalaxyJournalContext,
} from "../../lib/galaxy/types";
import {
  getGalaxyJournalContext,
  isTauriRuntime,
  queryColonyReachCandidates,
} from "../../lib/ipc";
import type { ColonyRegion } from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { SystemSwitchOverlay } from "../map3d/SystemSwitchOverlay";
import { GalaxyMapCanvas } from "./GalaxyMapCanvas";
import { GalaxyRoutePanel } from "./GalaxyRoutePanel";
import { MapScaleBreadcrumb } from "./MapScaleBreadcrumb";

type InspectorTab = "selected" | "dossier" | "directory" | "route";

const COLOR_MODES: Array<{ id: GalaxyColorMode; label: string }> = [
  { id: "default", label: "Status" },
  { id: "regions", label: "Regions" },
  { id: "factions", label: "Factions" },
  { id: "economy", label: "Economy" },
  { id: "security", label: "Security" },
  { id: "powerplay", label: "Powerplay" },
];

function isOriginNode(node: GalacticNode): boolean {
  return node.kind === "origin_anchor";
}

function formatCompactPopulation(pop: number | null | undefined): string {
  if (!pop || pop <= 0) return "0";
  if (pop >= 1_000_000_000) return `${(pop / 1_000_000_000).toFixed(2)}B`;
  if (pop >= 1_000_000) return `${(pop / 1_000_000).toFixed(1)}M`;
  if (pop >= 1_000) return `${(pop / 1_000).toFixed(0)}K`;
  return String(pop);
}

function parseColorHex(hex: string | null | undefined, fallback: number): number {
  if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    return parseInt(hex.slice(1), 16);
  }
  return fallback;
}

export function GalacticMapView() {
  const snapshot = useAppStore((s) => s.snapshot);
  const mapNav = useAppStore((s) => s.mapNav);
  const pendingGalaxyPreset = useAppStore((s) => s.pendingGalaxyPreset);
  const consumeGalaxyPreset = useAppStore((s) => s.consumeGalaxyPreset);
  const enterSystemFromGalaxy = useAppStore((s) => s.enterSystemFromGalaxy);
  const setLastGalaxyCamera = useAppStore((s) => s.setLastGalaxyCamera);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);

  const managedSystems = snapshot?.managedSystems ?? [];
  const colonyRegions = snapshot?.colonyRegions ?? [];
  const activeSystemAddress = snapshot?.systemAddress ?? HIP_88323_ADDRESS;
  const localOnlyMode = snapshot?.localOnlyMode ?? false;
  const navRoute = snapshot?.navRoute?.active ? snapshot.navRoute : null;

  const regionById = useMemo(
    () => new Map<string, ColonyRegion>(colonyRegions.map((r) => [r.id, r])),
    [colonyRegions]
  );

  // Plan 79: Local journal cartography context (live ship, visited systems, trail, assets, missions)
  const [journalCtx, setJournalCtx] = useState<GalaxyJournalContext | null>(null);
  const loadJournalCtx = useCallback(async () => {
    try {
      const ctx = await getGalaxyJournalContext();
      setJournalCtx(ctx);
    } catch {
      // Non-blocking fallback
    }
  }, []);

  useEffect(() => {
    void loadJournalCtx();
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    listen("journal://updated", () => {
      void loadJournalCtx();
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
  }, [loadJournalCtx]);

  // View & layer state
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("selected");
  const [layersPopoverOpen, setLayersPopoverOpen] = useState<boolean>(false);
  const [centerOnClick, setCenterOnClick] = useState<boolean>(() =>
    loadGalaxyCenterOnClickPref()
  );
  const [topDownLocked, setTopDownLocked] = useState<boolean>(
    () => mapNav.lastGalaxyCamera?.topDownLocked ?? false
  );
  const [colorMode, setColorMode] = useState<GalaxyColorMode>("default");
  const [soloFactionKey, setSoloFactionKey] = useState<string | null>(null);
  const [factionLegendCollapsed, setFactionLegendCollapsed] = useState<boolean>(false);

  const [showRoute, setShowRoute] = useState<boolean>(true);
  const [showBridges, setShowBridges] = useState<boolean>(false);
  const [showVisited, setShowVisited] = useState<boolean>(false);
  const [showJumpTrail, setShowJumpTrail] = useState<boolean>(false);
  const [showMissions, setShowMissions] = useState<boolean>(true);
  const [showParkedAssets, setShowParkedAssets] = useState<boolean>(false);
  const [showColonyReach, setShowColonyReach] = useState<boolean>(false);
  const [showSquadron, setShowSquadron] = useState<boolean>(true);
  const [reachRadiusLy, setReachRadiusLy] = useState<number>(15);
  const [reachUncolonizedOnly, setReachUncolonizedOnly] = useState<boolean>(true);
  const [colonyReach, setColonyReach] = useState<ColonyReachResult | null>(null);
  const [reachLoading, setReachLoading] = useState<boolean>(false);
  const [reachError, setReachError] = useState<string | null>(null);
  const reachCacheRef = useRef<Map<string, ColonyReachResult>>(new Map());

  const [rulerMode, setRulerMode] = useState<boolean>(false);
  const [rulerPoints, setRulerPoints] = useState<[string | null, string | null]>([
    null,
    null,
  ]);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showUnknownList, setShowUnknownList] = useState<boolean>(false);

  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [astroSummary, setAstroSummary] = useState<AstrometricCatalogSummary | null>(null);
  const [ingestingAstro, setIngestingAstro] = useState(false);

  // Plan 84: Binary RTE Star Cloud, Jump Track, Epoch Scrubber, Omnibox, Dossier & Importer
  const [rteCloud, setRteCloud] = useState<UnpackedStarCloud | null>(null);
  const [rteJumps, setRteJumps] = useState<UnpackedJumpTrack | null>(null);
  const [epochSummary, setEpochSummary] = useState<GalaxyEpochSummary | null>(null);
  const [chartScope, setChartScope] = useState<GalaxyChartScope>("my_chart");
  const [rteLens, setRteLens] = useState<GalaxyRteLens>("tactical");
  const [showRteCloud, setShowRteCloud] = useState<boolean>(true);
  const [showRteTrack, setShowRteTrack] = useState<boolean>(true);
  const [showGalacticRegions, setShowGalacticRegions] = useState<boolean>(true);
  const [epochMin, setEpochMin] = useState<number>(0);
  const [epochMax, setEpochMax] = useState<number>(0);
  const [epochCursor, setEpochCursor] = useState<number>(0);
  const [omniboxOpen, setOmniboxOpen] = useState<boolean>(false);
  const [scrubberOpen, setScrubberOpen] = useState<boolean>(false);
  const [importModalOpen, setImportModalOpen] = useState<boolean>(false);
  const [dossierSystemAddr, setDossierSystemAddr] = useState<number | null>(null);
  const [dossierFallbackName, setDossierFallbackName] = useState<string | undefined>(undefined);

  const loadRteBinaryData = useCallback(async () => {
    try {
      const [cloudBuf, jumpsBuf, summary, astro] = await Promise.all([
        getGalaxyBinaryCloud(),
        getGalaxyBinaryJumps(),
        getGalaxyEpochSummary(),
        getAstrometricCatalogSummary(),
      ]);
      setRteCloud(unpackStarCloudBinary(cloudBuf));
      setRteJumps(unpackJumpTrackBinary(jumpsBuf));
      setEpochSummary(summary);
      setAstroSummary(astro);
    } catch {
      // Non-blocking fallback
    }
  }, []);

  useEffect(() => {
    void loadRteBinaryData();
  }, [loadRteBinaryData]);

  const rteUniforms = useMemo(
    () => ({
      minEpoch: epochMin,
      maxEpoch: epochMax,
      cursorEpoch: epochCursor,
      lensMode: rteLens,
      scopeMode: chartScope,
      showCloud: showRteCloud,
      showTrack: showRteTrack,
      showRegions: showGalacticRegions,
    }),
    [
      epochMin,
      epochMax,
      epochCursor,
      rteLens,
      chartScope,
      showRteCloud,
      showRteTrack,
      showGalacticRegions,
    ]
  );

  const handleRunAstrometricIngest = async () => {
    setIngestingAstro(true);
    try {
      const report = await runAstrometricIngest();
      setAstroSummary(report.summary);
      await loadRteBinaryData();
    } finally {
      setIngestingAstro(false);
    }
  };

  const controllerRef = useRef<GalaxySceneController | null>(null);

  const toggleCenterOnClick = () => {
    setCenterOnClick((prev) => {
      const next = !prev;
      saveGalaxyCenterOnClickPref(next);
      return next;
    });
  };

  // Evaluate GalacticLayerRegistry + real journal cartography overlays (zero hallucinated stars)
  const layerEval = useMemo(
    () =>
      galacticLayerRegistry.evaluate(
        {
          managedSystems,
          navRoute,
          colonyReach: showColonyReach ? colonyReach : null,
          colonyReachUncolonizedOnly: reachUncolonizedOnly,
        },
        {
          [PLOTTED_ROUTE_LAYER_ID]: showRoute,
          [COLONY_REACH_LAYER_ID]: showColonyReach,
        }
      ),
    [
      managedSystems,
      navRoute,
      showRoute,
      showColonyReach,
      colonyReach,
      reachUncolonizedOnly,
    ]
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
    const merged = mergeJournalOverlaysIntoNodes(layerEval.nodes, journalCtx, {
      showVisited,
      showShip: true,
      showMissions,
      showParkedAssets,
    });
    if (!showSquadron) return merged;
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
    layerEval.nodes,
    journalCtx,
    showVisited,
    showMissions,
    showParkedAssets,
    showSquadron,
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

  const jumpTrailSegments = useMemo(
    () =>
      showJumpTrail
        ? buildRecentJumpTrailSegments(journalCtx?.recentJumps ?? [])
        : [],
    [showJumpTrail, journalCtx?.recentJumps]
  );

  const bridgeLinks = useMemo(
    () => (showBridges ? compute15LyBridgeLinks(nodes, 15.0) : []),
    [nodes, showBridges]
  );

  const excludedUnknownCoords = layerEval.excludedUnknownCoords;
  const squadronCount = useMemo(
    () => nodes.filter((n) => n.kind === "squadron_system").length,
    [nodes]
  );
  const hydratedCount = useMemo(
    () => nodes.filter((n) => n.kind === "squadron_system" && n.hydrated).length,
    [nodes]
  );
  const reachNodeCount = useMemo(
    () => nodes.filter((n) => n.kind === "colony_reach").length,
    [nodes]
  );
  const factionLegend = useMemo(() => buildFactionLegend(nodes), [nodes]);
  const nodeById = useMemo(
    () => new Map<string, GalacticNode>(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  const [selectedNodeId, setSelectedNodeId] = useState<string>(() => {
    const active = nodes.find((n) => n.systemAddress === activeSystemAddress);
    if (active) return active.id;
    const home = nodes.find((n) => n.isHome);
    return home?.id ?? SOL_ORIGIN_NODE.id;
  });
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const selectedIdRef = useRef<string>(selectedNodeId);
  selectedIdRef.current = selectedNodeId;

  // Apply declarative preset handoff from an embeddable <GalaxyMapCard />
  useEffect(() => {
    if (!pendingGalaxyPreset) return;
    const preset = consumeGalaxyPreset();
    if (!preset) return;
    if (preset.lockTopDown != null) setTopDownLocked(preset.lockTopDown);
    if (preset.colorMode) setColorMode(preset.colorMode);
    if (preset.soloFactionKey !== undefined) setSoloFactionKey(preset.soloFactionKey);
    if (preset.showRoute != null) setShowRoute(preset.showRoute);
    if (preset.showBridges != null) setShowBridges(preset.showBridges);
    if (preset.showVisited != null) setShowVisited(preset.showVisited);
    if (preset.showJumpTrail != null) setShowJumpTrail(preset.showJumpTrail);
    if (preset.showMissions != null) setShowMissions(preset.showMissions);
    if (preset.showParkedAssets != null) setShowParkedAssets(preset.showParkedAssets);
    if (preset.showColonyReach != null) setShowColonyReach(preset.showColonyReach);
    if (preset.showSquadron != null) setShowSquadron(preset.showSquadron);
    if (preset.initialTab) setInspectorTab(preset.initialTab);
    const cam = preset.cameraPreset;
    if (cam) {
      window.setTimeout(() => {
        if (cam === "colony") controllerRef.current?.fitColony();
        else if (cam === "all") controllerRef.current?.fitAll();
        else if (cam === "route" && routeModel.active) {
          controllerRef.current?.fitRoute(routeModel.hops.map((h) => h.posLy));
        } else if (cam === "ship" && journalCtx?.liveShip) {
          controllerRef.current?.focusCoords(journalCtx.liveShip.posLy, 48);
        } else if (typeof cam === "object") {
          const match = nodes.find((n) => n.systemAddress === cam.focusSystemAddress);
          if (match) controllerRef.current?.focusNode(match.id);
        }
      }, 60);
    }
  }, [pendingGalaxyPreset, consumeGalaxyPreset, routeModel, journalCtx?.liveShip, nodes]);

  useEffect(() => {
    if (!nodeById.has(selectedNodeId)) {
      const active = nodes.find((n) => n.systemAddress === activeSystemAddress);
      const home = nodes.find((n) => n.isHome);
      setSelectedNodeId(active?.id ?? home?.id ?? SOL_ORIGIN_NODE.id);
    }
  }, [nodeById, selectedNodeId, nodes, activeSystemAddress]);

  const selectedNode = nodeById.get(selectedNodeId) ?? nodes[0] ?? SOL_ORIGIN_NODE;

  const reachAnchor = useMemo(() => {
    if (selectedNode.kind !== "colony_reach") return selectedNode;
    return nodes.find((n) => n.isHome) ?? nodes[0] ?? SOL_ORIGIN_NODE;
  }, [selectedNode, nodes]);

  useEffect(() => {
    if (!showColonyReach) return;
    const key = `${reachAnchor.id}:${reachRadiusLy}:${localOnlyMode ? "lo" : "net"}`;
    const cached = reachCacheRef.current.get(key);
    if (cached) {
      setColonyReach(cached);
      setReachError(null);
      return;
    }
    let cancelled = false;
    setReachLoading(true);
    setReachError(null);
    void queryColonyReachCandidates(
      reachAnchor.name,
      reachAnchor.posLy,
      reachRadiusLy,
      false
    )
      .then((res) => {
        if (cancelled) return;
        reachCacheRef.current.set(key, res);
        setColonyReach(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setReachError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setReachLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    showColonyReach,
    reachAnchor.id,
    reachAnchor.name,
    reachAnchor.posLy,
    reachRadiusLy,
    localOnlyMode,
  ]);

  const showRegionColors = colorMode === "regions";
  const showFactionColors = colorMode === "factions";

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return nodes.filter((n) => {
      if (
        showFactionColors &&
        soloFactionKey &&
        n.kind === "squadron_system" &&
        resolveFactionColor(n.overseenFaction).key !== soloFactionKey
      ) {
        return false;
      }
      if (!q) return true;
      const regName = (n.regionId ? regionById.get(n.regionId)?.name : "") ?? "";
      return (
        n.name.toLowerCase().includes(q) ||
        (n.overseenFaction ?? "").toLowerCase().includes(q) ||
        (n.primaryEconomy ?? "").toLowerCase().includes(q) ||
        (n.controllingPower ?? "").toLowerCase().includes(q) ||
        regName.toLowerCase().includes(q)
      );
    });
  }, [nodes, searchQuery, regionById, showFactionColors, soloFactionKey]);

  const handleRulerPick = useCallback((nodeId: string) => {
    setRulerPoints(([a, b]) => {
      if (!a || (a && b)) return [nodeId, null];
      if (a === nodeId) return [a, null];
      return [a, nodeId];
    });
  }, []);

  const handleEnterSystem = useCallback(
    async (node: GalacticNode) => {
      if (isOriginNode(node) || node.systemAddress == null) return;
      const camState = controllerRef.current?.captureCamera() ?? null;
      await enterSystemFromGalaxy(node.systemAddress, camState);
    },
    [enterSystemFromGalaxy]
  );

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
      if (isOriginNode(node) || ctx.isRulerPt || node.hasLiveShip || node.kind === "my_ship") {
        return null;
      }
      if (node.kind === "colony_reach") {
        if (node.isColonised) {
          return parseColorHex(COLONY_REACH_COLONISED_COLOR, 0x64748b);
        }
        if (node.isBeingColonised) {
          return parseColorHex(COLONY_REACH_IN_PROGRESS_COLOR, 0xf5b841);
        }
        return parseColorHex(COLONY_REACH_UNCOLONISED_COLOR, 0x34d399);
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
      if (!showFactionColors || !soloFactionKey) return true;
      if (node.kind !== "squadron_system") return true;
      return resolveFactionColor(node.overseenFaction).key === soloFactionKey;
    },
    [showFactionColors, soloFactionKey]
  );

  const visualState = useMemo(
    () => ({
      selectedNodeId,
      hoveredNodeId,
      activeSystemAddress,
      rulerPoints,
      rulerMode,
      centerOnClick,
      resolveNodeColorHex,
      isNodeVisible,
    }),
    [
      selectedNodeId,
      hoveredNodeId,
      activeSystemAddress,
      rulerPoints,
      rulerMode,
      centerOnClick,
      resolveNodeColorHex,
      isNodeVisible,
    ]
  );

  // Plan 86 M86.2: Register live Bridge v2 telemetry & structured filter controls (dev/lab only)
  useEffect(() => {
    if (!IS_DEV_BRIDGE_BUILD) return;
    const unregTel = registerViewTelemetry("galaxy", () => {
      const selNode =
        selectedNodeId != null
          ? nodes.find((n) => n.id === selectedNodeId) ?? null
          : null;
      const hovNode =
        hoveredNodeId != null
          ? nodes.find((n) => n.id === hoveredNodeId) ?? null
          : null;
      return {
        nodeCount: nodes.length,
        managedSystemCount: managedSystems.length,
        selectedSystem: selNode?.name ?? null,
        hoveredSystem: hovNode?.name ?? null,
        colorMode,
        centerOnClick,
        topDownLocked,
        sidebarOpen,
        inspectorTab,
        searchQuery,
        layers: {
          showRoute,
          showBridges,
          showVisited,
          showJumpTrail,
          showMissions,
          showParkedAssets,
          showColonyReach,
          showSquadron,
        },
        routeHops: routeModel.hops.length,
      };
    });
    const unregFilter = registerViewFilterHandler("galaxy", (patch) => {
      if (typeof patch.colorMode === "string") {
        const validModes: GalaxyColorMode[] = [
          "default",
          "factions",
          "regions",
          "economy",
          "security",
          "powerplay",
        ];
        if (validModes.includes(patch.colorMode as GalaxyColorMode)) {
          setColorMode(patch.colorMode as GalaxyColorMode);
        }
      }
      if (typeof patch.centerOnClick === "boolean") {
        setCenterOnClick(patch.centerOnClick);
        saveGalaxyCenterOnClickPref(patch.centerOnClick);
      }
      if (typeof patch.topDownLocked === "boolean") {
        setTopDownLocked(patch.topDownLocked);
      }
      if (typeof patch.sidebarOpen === "boolean") {
        setSidebarOpen(patch.sidebarOpen);
      }
      if (typeof patch.searchQuery === "string") {
        setSearchQuery(patch.searchQuery);
      }
      if (typeof patch.showRoute === "boolean") setShowRoute(patch.showRoute);
      if (typeof patch.showBridges === "boolean") setShowBridges(patch.showBridges);
      if (typeof patch.showVisited === "boolean") setShowVisited(patch.showVisited);
      if (typeof patch.showJumpTrail === "boolean") setShowJumpTrail(patch.showJumpTrail);
      if (typeof patch.showMissions === "boolean") setShowMissions(patch.showMissions);
      if (typeof patch.showParkedAssets === "boolean") setShowParkedAssets(patch.showParkedAssets);
      if (typeof patch.showColonyReach === "boolean") setShowColonyReach(patch.showColonyReach);
      if (typeof patch.showSquadron === "boolean") setShowSquadron(patch.showSquadron);
      if (typeof patch.focusSystem === "string" && patch.focusSystem.trim()) {
        const needle = patch.focusSystem.trim().toLowerCase();
        const match = nodes.find((n) => n.name.toLowerCase() === needle);
        if (match) {
          setSelectedNodeId(match.id);
          controllerRef.current?.focusNode(match.id, true);
        }
      }
      return { ok: true, appliedKeys: Object.keys(patch) };
    });
    return () => {
      unregTel();
      unregFilter();
    };
  }, [
    nodes,
    managedSystems.length,
    selectedNodeId,
    hoveredNodeId,
    colorMode,
    centerOnClick,
    topDownLocked,
    sidebarOpen,
    inspectorTab,
    searchQuery,
    showRoute,
    showBridges,
    showVisited,
    showJumpTrail,
    showMissions,
    showParkedAssets,
    showColonyReach,
    showSquadron,
    routeModel.hops.length,
  ]);

  // Keyboard navigation (arrows cycle systems, Enter enters unless a button/link has focus)
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (
        ev.target instanceof HTMLElement &&
        (ev.target.tagName === "INPUT" ||
          ev.target.tagName === "TEXTAREA" ||
          ev.target.tagName === "SELECT" ||
          ev.target.isContentEditable)
      ) {
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "f") {
        ev.preventDefault();
        setOmniboxOpen(true);
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

      if (ev.key === "/") {
        ev.preventDefault();
        setOmniboxOpen(true);
        return;
      }

      if (ev.key === "ArrowRight" || ev.key === "ArrowDown") {
        if (filteredNodes.length === 0) return;
        ev.preventDefault();
        const idx = filteredNodes.findIndex((n) => n.id === selectedIdRef.current);
        const next = filteredNodes[(idx + 1) % filteredNodes.length];
        setSelectedNodeId(next.id);
        if (centerOnClick) controllerRef.current?.focusNode(next.id);
      } else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") {
        if (filteredNodes.length === 0) return;
        ev.preventDefault();
        const idx = filteredNodes.findIndex((n) => n.id === selectedIdRef.current);
        const prev =
          filteredNodes[(idx - 1 + filteredNodes.length) % filteredNodes.length];
        setSelectedNodeId(prev.id);
        if (centerOnClick) controllerRef.current?.focusNode(prev.id);
      } else if (ev.key === "Enter") {
        if (
          ev.target instanceof HTMLElement &&
          (ev.target.tagName === "BUTTON" ||
            ev.target.tagName === "A" ||
            Boolean(ev.target.closest("button, a")))
        ) {
          return;
        }
        const cur = nodeById.get(selectedIdRef.current);
        if (cur && !isOriginNode(cur)) {
          ev.preventDefault();
          void handleEnterSystem(cur);
        }
      } else if (ev.key === "+" || ev.key === "=") {
        ev.preventDefault();
        controllerRef.current?.zoomBy(0.78);
      } else if (ev.key === "-" || ev.key === "_") {
        ev.preventDefault();
        controllerRef.current?.zoomBy(1.28);
      } else if (ev.key === "0") {
        ev.preventDefault();
        controllerRef.current?.fitAll();
      } else if (ev.key.toLowerCase() === "r") {
        ev.preventDefault();
        setRulerMode((v) => !v);
      } else if (ev.key.toLowerCase() === "t") {
        ev.preventDefault();
        setTopDownLocked((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filteredNodes, nodeById, handleEnterSystem, centerOnClick]);

  const rulerSummary = useMemo(() => {
    const [aId, bId] = rulerPoints;
    const a = aId ? (nodeById.get(aId) ?? null) : null;
    const b = bId ? (nodeById.get(bId) ?? null) : null;
    if (!a) return null;
    if (!b) return { a, b: null, distLy: null, delta: null };
    return {
      a,
      b,
      distLy: distanceLy3d(a.posLy, b.posLy),
      delta: [
        b.posLy[0] - a.posLy[0],
        b.posLy[1] - a.posLy[1],
        b.posLy[2] - a.posLy[2],
      ] as [number, number, number],
    };
  }, [rulerPoints, nodeById]);

  const handleFocusHop = useCallback(
    (hop: FormalRouteHop) => {
      const existing = nodes.find(
        (n) =>
          (n.systemAddress != null && n.systemAddress === hop.systemAddress) ||
          n.name.toLowerCase() === hop.starSystem.toLowerCase()
      );
      if (existing) {
        setSelectedNodeId(existing.id);
        controllerRef.current?.focusNode(existing.id);
      } else {
        controllerRef.current?.focusCoords(hop.posLy, 42);
      }
    },
    [nodes]
  );

  const selectedDistSol = distanceLy3d(selectedNode.posLy, SOL_ORIGIN_NODE.posLy);
  const selectedDistHome = distanceLy3d(selectedNode.posLy, HIP_88323_POS_LY);
  const selectedRegion = selectedNode.regionId
    ? (regionById.get(selectedNode.regionId) ?? null)
    : null;
  const selectedIsActive =
    selectedNode.systemAddress != null &&
    selectedNode.systemAddress === activeSystemAddress;
  const selectedBlockedOffline =
    !isOriginNode(selectedNode) &&
    localOnlyMode &&
    !selectedNode.hydrated &&
    !selectedIsActive;

  const activeLayerBadges =
    (showVisited ? 1 : 0) +
    (showJumpTrail ? 1 : 0) +
    (showMissions ? 1 : 0) +
    (showParkedAssets ? 1 : 0) +
    (showColonyReach ? 1 : 0) +
    (showBridges ? 1 : 0) +
    (colorMode !== "default" ? 1 : 0);

  const breadcrumbTelemetrySlot = (
    <div className="flex items-center gap-2 font-mono-tabular text-caption">
      <div className="px-2.5 py-0.5 border border-hairline bg-surface-inset text-ink-secondary flex items-center gap-2">
        <span className="inline-flex items-center gap-1">
          <Sparkles className="w-3.5 h-3.5 text-accent-hi" />
          <strong className="text-ink">{squadronCount}</strong>
          <span>SQUADRON + SOL</span>
        </span>
        <span>·</span>
        <span>
          <strong className="text-status-complete">{hydratedCount}</strong> CACHED
        </span>
        {journalCtx && journalCtx.visitedSystems.length > 0 && (
          <>
            <span className="hidden md:inline">·</span>
            <span className="hidden md:inline">
              <strong className="text-accent-hi">
                {journalCtx.visitedSystems.length}
              </strong>{" "}
              VISITED
            </span>
          </>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={ingestingAstro}
          onClick={() => void handleRunAstrometricIngest()}
          title={
            astroSummary
              ? `Astrometric Catalog: ${astroSummary.anchorCount} anchors · ${astroSummary.totalSystems} systems · ${astroSummary.totalJumps} jumps (Click to sweep journals)`
              : "Run Routine Astrometric Ingest (anchors + unbounded journal flight history)"
          }
          className="min-h-[28px] px-2 py-1 border border-hairline bg-surface-inset text-micro uppercase tracking-wider text-ink-secondary hover:text-accent-hi hover:border-accent inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
        >
          <Database className="w-3.5 h-3.5" />
          <span className="hidden md:inline">
            {ingestingAstro
              ? "Ingesting..."
              : astroSummary
                ? `Atlas ${astroSummary.totalSystems}`
                : "Ingest"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setBookmarksOpen((v) => !v)}
          title="Open Multi-Scale Astrometric Bookmarks (Plan 96)"
          className={`min-h-[28px] px-2 py-1 border inline-flex items-center gap-1 text-micro uppercase tracking-wider cursor-pointer ${
            bookmarksOpen
              ? "bg-surface-elevated border-accent text-accent-hi"
              : "bg-surface-inset border-hairline text-ink-secondary hover:text-ink"
          }`}
        >
          <Bookmark className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Bookmarks</span>
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen((v) => !v)}
          aria-expanded={sidebarOpen}
          title={
            sidebarOpen
              ? "Collapse Galactic Map inspector"
              : "Open Galactic Map inspector"
          }
          className={`min-h-[28px] px-2 py-1 border inline-flex items-center gap-1 text-micro uppercase tracking-wider cursor-pointer ${
            sidebarOpen
              ? "bg-surface-elevated border-accent text-accent-hi"
              : "bg-surface-inset border-hairline text-ink-secondary hover:text-ink"
          }`}
        >
          {sidebarOpen ? (
            <PanelRightClose className="w-3.5 h-3.5" />
          ) : (
            <PanelRightOpen className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">
            {sidebarOpen ? "Hide Panel" : "Inspector"}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas text-ink">
      <MapScaleBreadcrumb rightSlot={breadcrumbTelemetrySlot} />

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Main 3D Galactic Star-Space Viewport */}
        <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
          <GalaxyMapCanvas
            nodes={nodes}
            visualState={visualState}
            routeModel={routeModel}
            showRoute={showRoute}
            showCarrierArcs={true}
            bridgeLinks={bridgeLinks}
            showBridges={showBridges}
            jumpTrailSegments={jumpTrailSegments}
            showJumpTrail={showJumpTrail}
            rteCloud={rteCloud}
            rteJumps={rteJumps}
            rteUniforms={rteUniforms}
            initialCamera={mapNav.lastGalaxyCamera}
            topDownLocked={topDownLocked}
            liveShipPosLy={journalCtx?.liveShip?.posLy ?? null}
            controllerRef={controllerRef}
            onSelectNode={(id) => {
              setSelectedNodeId(id);
              const picked = nodeById.get(id);
              if (picked?.systemAddress != null) {
                setDossierSystemAddr(picked.systemAddress);
                setDossierFallbackName(picked.name);
              }
              if (inspectorTab === "route") setInspectorTab("selected");
            }}
            onPickCloudStar={(addr, posLy) => {
              setDossierSystemAddr(addr);
              setDossierFallbackName(undefined);
              setSidebarOpen(true);
              setInspectorTab("dossier");
              if (centerOnClick) {
                controllerRef.current?.focusCoords(posLy, 48);
              }
            }}
            onHoverNode={(id) => setHoveredNodeId(id)}
            onRulerPick={handleRulerPick}
            onEnterSystem={(node) => {
              void handleEnterSystem(node);
            }}
            onCameraChangeEnd={(cam) => setLastGalaxyCamera(cam)}
          />

          <SystemSwitchOverlay currentSystemName={snapshot?.systemName} />

          {/* Plan 84: In-Map Omnibox (Ctrl+F or /) */}
          <GalaxyOmnibox
            open={omniboxOpen}
            onClose={() => setOmniboxOpen(false)}
            onSelectSystem={(hit) => {
              setDossierSystemAddr(hit.systemAddress);
              setDossierFallbackName(hit.name);
              const existing = nodes.find((n) => n.systemAddress === hit.systemAddress);
              if (existing) setSelectedNodeId(existing.id);
              setSidebarOpen(true);
              setInspectorTab("dossier");
              controllerRef.current?.focusCoords(hit.posLy, 48);
            }}
            onSelectRegion={(reg) => {
              setShowGalacticRegions(true);
              controllerRef.current?.focusCoords(reg.centerLy, 14000);
            }}
          />

          {/* Plan 84: Collapsible Career Epoch Scrubber & Expedition Playback */}
          <EpochScrubberBar
            open={scrubberOpen}
            summary={epochSummary}
            minEpoch={epochMin}
            maxEpoch={epochMax}
            cursorEpoch={epochCursor}
            onRangeChange={(mn, mx, cur) => {
              setEpochMin(mn);
              setEpochMax(mx);
              setEpochCursor(cur);
            }}
            onFocusMilestone={(m) => {
              setDossierSystemAddr(m.systemAddress);
              setDossierFallbackName(m.systemName);
              setSidebarOpen(true);
              setInspectorTab("dossier");
              controllerRef.current?.focusCoords(m.posLy, 90);
            }}
            onSelectExpedition={(exp) => {
              if (exp.farthestSystemAddress != null) {
                setDossierSystemAddr(exp.farthestSystemAddress);
                setDossierFallbackName(exp.farthestSystemName ?? undefined);
              }
            }}
            onClose={() => setScrubberOpen(false)}
          />

          {/* Plan 84: Strictly-Inbound Multi-Source Flight History Importer */}
          <FlightHistoryImportModal
            open={importModalOpen}
            onClose={() => setImportModalOpen(false)}
            onImported={() => void loadRteBinaryData()}
          />

          {/* Icon-First Left Vertical Spatial Tool Rail + Side Popovers */}
          <div className="pointer-events-none absolute top-3 left-3 z-20 flex items-start gap-2.5">
            <div
              aria-label="Galactic Map tools and camera controls"
              className="pointer-events-auto flex flex-col items-center border border-hairline bg-surface-panel/95 font-mono-tabular shadow-md"
            >
              {/* Plan 84: Chart Scope Switcher (Territory | My Chart | YTEC Atlas) */}
              <button
                type="button"
                onClick={() => setChartScope("territory")}
                aria-pressed={chartScope === "territory"}
                aria-label="Territory Only Scope"
                title="Chart Scope: Territory Only (YTEC Sovereign & Anchors)"
                className={`w-9 h-9 inline-flex items-center justify-center cursor-pointer transition-colors ${
                  chartScope === "territory"
                    ? "bg-surface-elevated text-accent-hi"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <Shield className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setChartScope("my_chart")}
                aria-pressed={chartScope === "my_chart"}
                aria-label="My Chart Scope"
                title="Chart Scope: My Chart (Personal Lifetime Frontier + Flight Track)"
                className={`w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer transition-colors ${
                  chartScope === "my_chart"
                    ? "bg-surface-elevated text-accent-hi"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <Compass className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setChartScope("ytec_atlas")}
                aria-pressed={chartScope === "ytec_atlas"}
                aria-label="YTEC Living Atlas Scope"
                title="Chart Scope: YTEC Living Atlas (Survey Depth Frontier)"
                className={`w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer transition-colors ${
                  chartScope === "ytec_atlas"
                    ? "bg-surface-elevated text-accent-hi"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <Globe className="w-4 h-4" />
              </button>
              <div className="w-full h-px bg-line-strong" />

              {/* Plan 84: Omnibox, Epoch Scrubber, Importer & Primary Spatial Tools */}
              <button
                type="button"
                onClick={() => setOmniboxOpen((v) => !v)}
                aria-pressed={omniboxOpen}
                aria-label="Search Galactic Atlas"
                title="In-Map Omnibox: search 15,000+ stars & 42 regions (/ or Ctrl+F)"
                className={`w-9 h-9 inline-flex items-center justify-center cursor-pointer transition-colors ${
                  omniboxOpen
                    ? "bg-surface-elevated text-accent-hi"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <Search className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setScrubberOpen((v) => !v)}
                aria-pressed={scrubberOpen}
                aria-label="Career Epoch Scrubber"
                title="Career Epoch Scrubber & Expedition Playback"
                className={`w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer transition-colors ${
                  scrubberOpen
                    ? "bg-surface-elevated text-accent-hi"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <History className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                aria-label="Import Flight History"
                title="Inbound Flight History Importer (Archived Journals, EDSM, CSV, ImportStars)"
                className="w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer text-ink-secondary hover:text-ink hover:bg-surface-elevated/60 transition-colors"
              >
                <Upload className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLayersPopoverOpen((v) => !v)}
                aria-expanded={layersPopoverOpen}
                aria-label="Layers and Color Modes"
                title={`Layers & Color Modes${activeLayerBadges > 0 ? ` (${activeLayerBadges} active)` : ""}`}
                className={`relative w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer transition-colors ${
                  layersPopoverOpen || activeLayerBadges > 0
                    ? "bg-surface-elevated text-accent-hi"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <Layers className="w-4 h-4" />
                {activeLayerBadges > 0 && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-accent-hi" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRulerMode((v) => {
                    const next = !v;
                    if (!next) setRulerPoints([null, null]);
                    return next;
                  });
                }}
                aria-pressed={rulerMode}
                aria-label="Astrometric Baseline Ruler"
                title="Astrometric Baseline: click any two stars to measure exact f64 distance in LY (R)"
                className={`w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer transition-colors ${
                  rulerMode
                    ? "bg-surface-elevated text-status-active"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <Ruler className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={toggleCenterOnClick}
                aria-pressed={centerOnClick}
                aria-label="Center on Click"
                title={`Center on Click: ${centerOnClick ? "ON" : "OFF"} — clicking any star glides the camera to center on it`}
                className={`w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer transition-colors ${
                  centerOnClick
                    ? "bg-surface-elevated text-accent-hi"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <Crosshair className="w-4 h-4" />
              </button>

              {/* Camera Presets */}
              <div className="w-full h-px bg-line-strong" />
              <button
                type="button"
                onClick={() => setTopDownLocked((v) => !v)}
                aria-pressed={topDownLocked}
                aria-label="Top-Down Lock"
                title={`Top-Down Lock (T): ${topDownLocked ? "ON" : "OFF"} — lock camera to galactic X-Z plane`}
                className={`w-9 h-9 inline-flex items-center justify-center cursor-pointer transition-colors ${
                  topDownLocked
                    ? "bg-surface-elevated text-accent-hi"
                    : "text-ink-secondary hover:text-ink hover:bg-surface-elevated/60"
                }`}
              >
                <Compass className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => controllerRef.current?.fitColony()}
                aria-label="Frame Colony Cluster"
                title="Frame YTEC Colony Cluster"
                className="w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer text-ink-secondary hover:text-ink hover:bg-surface-elevated/60 transition-colors"
              >
                <Target className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => controllerRef.current?.fitAll()}
                aria-label="Fit All Systems"
                title="Fit Sol & All Plotted Systems (0)"
                className="w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer text-ink-secondary hover:text-ink hover:bg-surface-elevated/60 transition-colors"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
              {routeModel.active && (
                <button
                  type="button"
                  onClick={() => {
                    controllerRef.current?.fitRoute(
                      routeModel.hops.map((h) => h.posLy)
                    );
                    setInspectorTab("route");
                  }}
                  aria-label="Frame Active Route"
                  title="Frame Active Plotted Jump Route"
                  className="w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer text-status-active hover:bg-surface-elevated/60 transition-colors"
                >
                  <Navigation className="w-4 h-4" />
                </button>
              )}
              {journalCtx?.liveShip && (
                <button
                  type="button"
                  onClick={() => {
                    const ls = journalCtx.liveShip!;
                    const match = nodes.find(
                      (n) =>
                        (n.systemAddress != null &&
                          n.systemAddress === ls.systemAddress) ||
                        n.name.toLowerCase() === ls.systemName.toLowerCase()
                    );
                    if (match) setSelectedNodeId(match.id);
                    controllerRef.current?.focusCoords(ls.posLy, 46);
                  }}
                  aria-label="Focus My Ship"
                  title={`Center camera on your ship in ${journalCtx.liveShip.systemName}`}
                  className="w-9 h-9 border-t border-hairline inline-flex items-center justify-center cursor-pointer text-accent-hi hover:bg-surface-elevated/60 transition-colors"
                >
                  <LocateFixed className="w-4 h-4" />
                </button>
              )}

              {/* Zoom Step */}
              <div className="w-full h-px bg-line-strong" />
              <button
                type="button"
                aria-label="Zoom in"
                title="Zoom in (+)"
                onClick={() => controllerRef.current?.zoomBy(0.78)}
                className="w-9 h-8 inline-flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-surface-elevated/60 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Zoom out"
                title="Zoom out (-)"
                onClick={() => controllerRef.current?.zoomBy(1.28)}
                className="w-9 h-8 border-t border-hairline inline-flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-surface-elevated/60 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex flex-col items-start gap-2">
            {/* Collapsible Layers & Display Popover */}
            {layersPopoverOpen && (
              <div className="pointer-events-auto w-80 max-w-[92vw] border border-line-strong bg-surface-panel p-3 space-y-3 font-mono-tabular shadow-lg">
                <div className="flex items-center justify-between border-b border-hairline pb-1.5">
                  <span className="text-micro uppercase tracking-wider text-ink">
                    Layers &amp; Color Modes
                  </span>
                  <button
                    type="button"
                    aria-label="Close layers menu"
                    onClick={() => setLayersPopoverOpen(false)}
                    className="text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Color By */}
                <div className="space-y-1.5">
                  <div className="text-micro uppercase text-ink-tertiary">
                    Color Stars By
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-micro">
                    {COLOR_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSoloFactionKey(null);
                          setColorMode(m.id);
                        }}
                        className={`px-2 py-1 border uppercase cursor-pointer ${
                          colorMode === m.id
                            ? "border-accent bg-accent/15 text-accent-hi"
                            : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Real Data & Journal Layers */}
                <div className="space-y-1.5">
                  <div className="text-micro uppercase text-ink-tertiary">
                    Cartography &amp; Journal Layers
                  </div>
                  <div className="grid grid-cols-1 gap-1 text-micro">
                    {(
                      [
                        {
                          label: `RTE Career Star Cloud (${rteCloud?.count.toLocaleString() ?? 0} stars)`,
                          on: showRteCloud,
                          toggle: () => setShowRteCloud((v) => !v),
                        },
                        {
                          label: `RTE Lifetime Flight Track (${rteJumps?.count.toLocaleString() ?? 0} jumps)`,
                          on: showRteTrack,
                          toggle: () => setShowRteTrack((v) => !v),
                        },
                        {
                          label: "42 Galactic Regions Polar Grid",
                          on: showGalacticRegions,
                          toggle: () => setShowGalacticRegions((v) => !v),
                        },
                        {
                          label: `Squadron Pilots (${presenceIndex.onlinePilots.filter((p) => !p.isSelf).length} live)`,
                          on: showSquadron,
                          toggle: () => setShowSquadron((v) => !v),
                        },
                        {
                          label: "Plotted Jump Route & Carrier Arcs",
                          on: showRoute,
                          toggle: () => setShowRoute((v) => !v),
                        },
                        {
                          label: `Visited Systems (${journalCtx?.visitedSystems.length ?? 0} in journals)`,
                          on: showVisited,
                          toggle: () => setShowVisited((v) => !v),
                        },
                        {
                          label: `Recent Jump Trail (${jumpTrailSegments.length || Math.max(0, (journalCtx?.recentJumps.length ?? 1) - 1)} legs)`,
                          on: showJumpTrail,
                          toggle: () => setShowJumpTrail((v) => !v),
                        },
                        {
                          label: `Active Mission Targets (${journalCtx?.activeMissionTargets.length ?? 0})`,
                          on: showMissions,
                          toggle: () => setShowMissions((v) => !v),
                        },
                        {
                          label: `Parked Ships & Carriers (${journalCtx?.parkedAssets.length ?? 0})`,
                          on: showParkedAssets,
                          toggle: () => setShowParkedAssets((v) => !v),
                        },
                        {
                          label: `Colony Reach Bubble (${reachRadiusLy} LY)`,
                          on: showColonyReach,
                          toggle: () => setShowColonyReach((v) => !v),
                        },
                        {
                          label: "15 LY Trailblazers Bridges",
                          on: showBridges,
                          toggle: () => setShowBridges((v) => !v),
                        },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        aria-pressed={item.on}
                        onClick={item.toggle}
                        className={`px-2.5 py-1.5 border flex items-center justify-between cursor-pointer ${
                          item.on
                            ? "border-accent/60 bg-accent/12 text-ink"
                            : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        <span
                          className={`uppercase font-semibold ml-2 ${
                            item.on ? "text-accent-hi" : "text-ink-tertiary"
                          }`}
                        >
                          {item.on ? "ON" : "OFF"}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-hairline">
                    <div className="text-micro uppercase tracking-wider text-ink-tertiary mb-1">
                      RTE Star Cloud Lens
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-micro">
                      {(
                        [
                          { id: "tactical", label: "Tactical" },
                          { id: "survey_depth", label: "Survey Depth" },
                          { id: "thermal", label: "Thermal Density" },
                          { id: "chronology", label: "Chronology" },
                        ] as const
                      ).map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setRteLens(l.id)}
                          className={`px-2 py-1 border text-left cursor-pointer ${
                            rteLens === l.id
                              ? "border-accent bg-accent/15 text-accent-hi"
                              : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                          }`}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Colony Reach Status Pill */}
            {showColonyReach && (
              <div className="pointer-events-auto px-3 py-1.5 border border-status-complete bg-surface-panel font-mono-tabular text-caption flex flex-wrap items-center gap-2 shadow-md">
                <Radar className="w-3.5 h-3.5 text-status-complete shrink-0" />
                <span>
                  Reach from <strong>{reachAnchor.name}</strong>:{" "}
                  {reachLoading
                    ? "scanning Spansh..."
                    : `${reachNodeCount} candidates`}
                </span>
                <div className="inline-flex border border-hairline bg-surface-canvas text-micro">
                  {[15, 20, 30].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setReachRadiusLy(r)}
                      className={`px-1.5 py-0.5 cursor-pointer ${
                        reachRadiusLy === r
                          ? "bg-status-complete/20 text-status-complete"
                          : "text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {r} LY
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setReachUncolonizedOnly((v) => !v)}
                  aria-pressed={reachUncolonizedOnly}
                  className={`px-2 py-0.5 border text-micro uppercase cursor-pointer ${
                    reachUncolonizedOnly
                      ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                      : "border-hairline text-ink-secondary hover:text-ink"
                  }`}
                >
                  {reachUncolonizedOnly ? "Uncolonized Only" : "All Nearby"}
                </button>
                {colonyReach?.onlinePaused && (
                  <span className="text-micro text-status-active">
                    Local-Only Mode: online Spansh lookup paused
                  </span>
                )}
                {reachError && (
                  <span className="text-micro text-status-warning">
                    {reachError}
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Close colony reach overlay"
                  onClick={() => setShowColonyReach(false)}
                  className="p-0.5 text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* 3D Distance Ruler Readout Pill */}
            {(rulerMode || rulerSummary) && (
              <div className="pointer-events-auto px-3 py-1.5 border border-status-active bg-surface-panel font-mono-tabular text-caption flex flex-wrap items-center gap-2.5 shadow-md">
                <Ruler className="w-3.5 h-3.5 text-status-active shrink-0" />
                {!rulerSummary ? (
                  <span className="text-ink-secondary">
                    Ruler active: click Point A (any system or Sol)
                  </span>
                ) : !rulerSummary.b ? (
                  <span>
                    From{" "}
                    <strong className="text-status-active">
                      {rulerSummary.a.name}
                    </strong>{" "}
                    → click Point B…
                  </span>
                ) : (
                  <>
                    <span>
                      <strong className="text-status-active">
                        {rulerSummary.a.name}
                      </strong>{" "}
                      ↔{" "}
                      <strong className="text-status-active">
                        {rulerSummary.b.name}
                      </strong>
                    </span>
                    <span className="px-1.5 py-0.5 bg-status-active/15 border border-status-active/50 text-status-active font-semibold">
                      {rulerSummary.distLy!.toFixed(2)} LY
                    </span>
                    {rulerSummary.delta && (
                      <span className="text-micro text-ink-tertiary">
                        Δ({rulerSummary.delta[0] >= 0 ? "+" : ""}
                        {rulerSummary.delta[0].toFixed(1)},{" "}
                        {rulerSummary.delta[1] >= 0 ? "+" : ""}
                        {rulerSummary.delta[1].toFixed(1)},{" "}
                        {rulerSummary.delta[2] >= 0 ? "+" : ""}
                        {rulerSummary.delta[2].toFixed(1)})
                      </span>
                    )}
                  </>
                )}
                <button
                  type="button"
                  aria-label="Clear distance ruler"
                  onClick={() => {
                    setRulerPoints([null, null]);
                    setRulerMode(false);
                  }}
                  className="p-0.5 text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            </div>
          </div>

          {/* Collapsible Filterable Faction Legend HUD */}
          {showFactionColors && factionLegend.length > 0 && (
            <div className="absolute bottom-3 right-3 z-20 max-w-xs border border-line-strong bg-surface-panel font-mono-tabular text-micro shadow-md">
              <div className="px-2.5 py-1.5 border-b border-hairline flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setFactionLegendCollapsed((v) => !v)}
                  className="inline-flex items-center gap-1.5 uppercase tracking-wider cursor-pointer"
                >
                  <Flag className="w-3 h-3 text-accent-hi" />
                  <span>Factions ({factionLegend.length})</span>
                </button>
                {soloFactionKey && (
                  <button
                    type="button"
                    onClick={() => setSoloFactionKey(null)}
                    className="text-accent-hi hover:underline cursor-pointer uppercase"
                  >
                    Show All
                  </button>
                )}
              </div>
              {!factionLegendCollapsed && (
                <div className="p-1.5 max-h-48 overflow-y-auto space-y-0.5">
                  {factionLegend.map((entry) => {
                    const soloed = soloFactionKey === entry.key;
                    const dimmed = Boolean(soloFactionKey && !soloed);
                    return (
                      <button
                        key={entry.key}
                        type="button"
                        onClick={() =>
                          setSoloFactionKey((cur) =>
                            cur === entry.key ? null : entry.key
                          )
                        }
                        className={`w-full px-2 py-1 text-left flex items-center justify-between gap-2 cursor-pointer transition-opacity ${
                          soloed
                            ? "bg-accent/15 text-accent-hi"
                            : "hover:bg-surface-elevated/60 text-ink"
                        } ${dimmed ? "opacity-45" : ""}`}
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: entry.hex }}
                          />
                          <span className="truncate">{entry.label}</span>
                        </span>
                        <span className="text-ink-secondary shrink-0">
                          {entry.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Empty State Helper */}
          {squadronCount === 0 && (
            <div className="absolute bottom-12 left-3 z-20 max-w-sm p-3 border border-line-strong bg-surface-panel font-mono-tabular text-caption space-y-2">
              <div className="text-ink">
                No squadron-controlled systems imported yet. Showing Sol origin
                anchor only.
              </div>
              <button
                type="button"
                onClick={() => setActiveView("territory")}
                className="min-h-[28px] px-2.5 py-1 border border-accent bg-surface-elevated text-accent-hi uppercase tracking-wider cursor-pointer"
              >
                Open Territory to Import Systems
              </button>
            </div>
          )}

          {/* Bottom-Left Controls Hint */}
          <div className="pointer-events-none hidden xl:block absolute bottom-3 left-3 z-10 px-2.5 py-1 border border-hairline bg-surface-panel/90 font-mono-tabular text-caption text-ink-tertiary">
            DRAG ORBIT · RIGHT-DRAG PAN · SCROLL ZOOM · CLICK SELECT · DBL-CLICK
            ENTER · ARROWS CYCLE · R RULER
          </div>
        </div>

        {/* Collapsible 3-Tab Right Inspector (Selected | Directory | Route) */}
        {sidebarOpen && (
          <aside className="w-full lg:w-84 border-t lg:border-t-0 lg:border-l border-hairline bg-surface-panel flex flex-col min-h-0 max-h-[45vh] lg:max-h-none shrink-0 font-mono-tabular">
            {/* Inspector Tab Strip */}
            <div className="grid grid-cols-4 border-b border-hairline bg-surface-inset text-micro uppercase tracking-wider shrink-0">
              <button
                type="button"
                onClick={() => setInspectorTab("selected")}
                className={`py-2 px-1 inline-flex items-center justify-center gap-1 border-b-2 cursor-pointer whitespace-nowrap ${
                  inspectorTab === "selected"
                    ? "border-accent bg-surface-panel text-accent-hi"
                    : "border-transparent text-ink-secondary hover:text-ink"
                }`}
              >
                <Crosshair className="w-3 h-3 shrink-0" />
                <span>Selected</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab("dossier")}
                className={`py-2 px-1 inline-flex items-center justify-center gap-1 border-b-2 cursor-pointer whitespace-nowrap ${
                  inspectorTab === "dossier"
                    ? "border-accent bg-surface-panel text-accent-hi"
                    : "border-transparent text-ink-secondary hover:text-ink"
                }`}
              >
                <FileText className="w-3 h-3 shrink-0" />
                <span>Dossier</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab("directory")}
                className={`py-2 px-1 inline-flex items-center justify-center gap-1 border-b-2 cursor-pointer whitespace-nowrap ${
                  inspectorTab === "directory"
                    ? "border-accent bg-surface-panel text-accent-hi"
                    : "border-transparent text-ink-secondary hover:text-ink"
                }`}
              >
                <List className="w-3 h-3 shrink-0" />
                <span>({filteredNodes.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab("route")}
                className={`py-2 px-1 inline-flex items-center justify-center gap-1 border-b-2 cursor-pointer whitespace-nowrap ${
                  inspectorTab === "route"
                    ? "border-status-active bg-surface-panel text-status-active"
                    : "border-transparent text-ink-secondary hover:text-ink"
                }`}
              >
                <Navigation className="w-3 h-3 shrink-0" />
                <span>
                  Route{routeModel.active ? ` (${routeModel.jumpsRemaining})` : ""}
                </span>
              </button>
            </div>

            {/* Tab: Personal System Dossier (Plan 84) */}
            {inspectorTab === "dossier" && (
              <div className="flex-1 min-h-0 overflow-y-auto">
                <SystemDossierPanel
                  systemAddress={dossierSystemAddr ?? selectedNode.systemAddress}
                  fallbackName={dossierFallbackName ?? selectedNode.name}
                />
              </div>
            )}

            {/* Tab 1: Selected Node Inspector */}
            {inspectorTab === "selected" && (
              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-micro uppercase tracking-[0.16em] text-accent-hi">
                      {isOriginNode(selectedNode)
                        ? "Galactic Origin Anchor"
                        : selectedNode.hasLiveShip || selectedNode.kind === "my_ship"
                          ? "Current Ship Location"
                          : selectedNode.kind === "colony_reach"
                            ? "Colony Reach Candidate"
                            : selectedNode.kind === "visited_system"
                              ? "Journal Visited System"
                              : selectedNode.isHome
                                ? "Squadron Primary Home"
                                : selectedIsActive
                                  ? "Active Loaded System"
                                  : "Squadron Controlled System"}
                    </div>
                    <h2 className="text-base font-semibold tracking-wide truncate mt-0.5 text-ink">
                      {selectedNode.name}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => controllerRef.current?.focusNode(selectedNode.id)}
                    title="Center camera on selected star"
                    className="min-h-[26px] px-2 py-0.5 border border-line-strong bg-surface-elevated text-accent-hi text-caption uppercase inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>Center</span>
                  </button>
                </div>

                {/* Distances */}
                <div className="grid grid-cols-2 gap-1.5 text-caption">
                  <div className="px-2 py-1.5 border border-hairline bg-surface-canvas">
                    <div className="text-micro uppercase text-ink-tertiary">
                      Dist from Sol
                    </div>
                    <div className="font-semibold text-ink">
                      {selectedDistSol.toFixed(2)} LY
                    </div>
                  </div>
                  <div className="px-2 py-1.5 border border-hairline bg-surface-canvas">
                    <div className="text-micro uppercase text-ink-tertiary">
                      Dist from HIP 88323
                    </div>
                    <div className="font-semibold text-ink">
                      {selectedDistHome.toFixed(2)} LY
                    </div>
                  </div>
                </div>

                <div className="text-micro text-ink-secondary">
                  XYZ ({selectedNode.posLy[0].toFixed(2)},{" "}
                  {selectedNode.posLy[1].toFixed(2)},{" "}
                  {selectedNode.posLy[2].toFixed(2)})
                </div>

                {/* Plan 80: Live Squadron presence in selected system + System Comms */}
                {!isOriginNode(selectedNode) && (
                  <div className="p-2 border border-hairline bg-surface-canvas space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-micro uppercase text-ink-tertiary">
                        <Users className="w-3 h-3 text-status-complete" />
                        <span>
                          Squadron in System (
                          {presenceIndex.pilotsInSystem(selectedNode.systemAddress).length})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          openCommsDrawer({
                            roomId: "channel:colony-ops",
                            roomKind: "channel",
                            title: `#colony-ops · ${selectedNode.name}`,
                            subtitle: `Dispatch for ${selectedNode.name}`,
                            draft: `[${selectedNode.name}] `,
                          })
                        }
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-accent/55 bg-accent/15 text-micro uppercase text-accent-hi hover:bg-accent/25 cursor-pointer"
                      >
                        <MessageSquareLock className="w-3 h-3" />
                        <span>Comms</span>
                      </button>
                    </div>
                    {presenceIndex.pilotsInSystem(selectedNode.systemAddress).length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {presenceIndex
                          .pilotsInSystem(selectedNode.systemAddress)
                          .map((p) => (
                            <CommanderChip key={p.userId} pilot={p} compact />
                          ))}
                      </div>
                    ) : (
                      <div className="text-micro text-ink-tertiary">
                        No live squadron beacons reported in {selectedNode.name}.
                      </div>
                    )}
                  </div>
                )}

                {!isOriginNode(selectedNode) ? (
                  <div className="space-y-2 text-caption">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedNode.hasLiveShip && (
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-accent/60 bg-accent/15 text-accent-hi">
                          Your Ship Here
                        </span>
                      )}
                      {selectedNode.kind === "colony_reach" ? (
                        <>
                          <span
                            className={`px-1.5 py-0.5 text-micro uppercase border ${
                              selectedNode.isColonised
                                ? "border-hairline bg-surface-canvas text-ink-secondary"
                                : selectedNode.isBeingColonised
                                  ? "border-status-active/50 bg-status-active/15 text-status-active"
                                  : "border-status-complete/50 bg-status-complete/15 text-status-complete"
                            }`}
                          >
                            {selectedNode.isColonised
                              ? "Already Colonised"
                              : selectedNode.isBeingColonised
                                ? "Being Colonised"
                                : "Claimable / Uncolonized"}
                          </span>
                          {selectedNode.readinessScore != null && (
                            <span className="px-1.5 py-0.5 text-micro uppercase border border-accent/50 bg-accent/12 text-accent-hi">
                              Readiness {selectedNode.readinessScore}/100
                            </span>
                          )}
                        </>
                      ) : selectedNode.hydrated || selectedIsActive ? (
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-status-complete/50 bg-status-complete/15 text-status-complete">
                          3D Cached · {selectedNode.bodyCount} bodies
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 text-micro uppercase border border-line-strong bg-surface-canvas text-ink-secondary">
                          {localOnlyMode
                            ? "Not cached · Local-Only Mode"
                            : "On-Demand Spansh Import"}
                        </span>
                      )}
                      {selectedRegion && (
                        <span
                          className="px-1.5 py-0.5 text-micro uppercase border"
                          style={{
                            borderColor: selectedRegion.colorHex,
                            color: selectedRegion.colorHex,
                          }}
                        >
                          {selectedRegion.name}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-micro text-ink-secondary border border-hairline bg-surface-canvas p-2">
                      <div className="col-span-2 truncate" title={selectedNode.overseenFaction ?? undefined}>
                        Faction:{" "}
                        <span className="text-ink">
                          {selectedNode.overseenFaction ?? "--"}
                        </span>
                      </div>
                      <div className="truncate" title={selectedNode.primaryEconomy || "Uncharted"}>
                        Economy:{" "}
                        <span className="text-ink">
                          {selectedNode.primaryEconomy || "Uncharted"}
                        </span>
                      </div>
                      <div>
                        Pop:{" "}
                        <span className="text-ink">
                          {formatCompactPopulation(selectedNode.population)}
                        </span>
                      </div>
                      <div className="col-span-2 truncate" title={selectedNode.security ?? undefined}>
                        Security:{" "}
                        <span className="text-ink">
                          {selectedNode.security ?? "--"}
                        </span>
                      </div>
                      {selectedNode.controllingPower && (
                        <div className="col-span-2 truncate">
                          Powerplay:{" "}
                          <span className="text-accent-hi">
                            {selectedNode.controllingPower}
                            {selectedNode.powerplayState
                              ? ` (${selectedNode.powerplayState})`
                              : ""}
                          </span>
                        </div>
                      )}
                      {selectedNode.visitCount != null && selectedNode.visitCount > 0 && (
                        <div className="col-span-2">
                          Journal Visits:{" "}
                          <span className="text-ink">{selectedNode.visitCount}</span>
                        </div>
                      )}
                    </div>

                    {(selectedNode.missionCount ?? 0) > 0 && (
                      <div className="border border-status-active/45 bg-status-active/10 p-2 text-micro space-y-1">
                        <div className="text-status-active uppercase font-semibold">
                          {selectedNode.missionCount} Active Mission Target
                          {selectedNode.missionCount === 1 ? "" : "s"}
                        </div>
                        {(selectedNode.missionTitles ?? []).map((t) => (
                          <div key={t} className="text-ink truncate">
                            · {t}
                          </div>
                        ))}
                      </div>
                    )}

                    {(selectedNode.assetLabels ?? []).length > 0 && (
                      <div className="border border-accent/45 bg-accent/10 p-2 text-micro space-y-1">
                        <div className="text-accent-hi uppercase font-semibold">
                          Parked Assets Here
                        </div>
                        {(selectedNode.assetLabels ?? []).map((a) => (
                          <div key={a} className="text-ink truncate">
                            · {a}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-caption font-sans leading-relaxed text-ink-secondary">
                    Galactic coordinate origin (0, 0, 0). Reference anchor only; use
                    the 3D Distance Ruler to measure ranges from Sol.
                  </p>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {!isOriginNode(selectedNode) && (
                    <button
                      type="button"
                      disabled={selectedBlockedOffline || selectedNode.systemAddress == null}
                      onClick={() => void handleEnterSystem(selectedNode)}
                      className="flex-1 min-h-[30px] px-2.5 py-1 border border-accent bg-surface-elevated text-accent-hi text-caption font-semibold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <span>
                        {selectedBlockedOffline
                          ? "Not Cached (Local-Only)"
                          : selectedNode.kind === "colony_reach"
                            ? "Inspect / Adopt System"
                            : "Enter System"}
                      </span>
                      {!selectedBlockedOffline && (
                        <ArrowRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRulerMode(true);
                      setRulerPoints([selectedNode.id, null]);
                    }}
                    className="min-h-[30px] px-2.5 py-1 border border-line-strong bg-surface-canvas text-status-active text-caption uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Ruler className="w-3.5 h-3.5" />
                    <span>Measure</span>
                  </button>
                </div>
              </div>
            )}

            {/* Tab 2: Full-Height Searchable System Directory */}
            {inspectorTab === "directory" && (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="p-2 border-b border-hairline shrink-0">
                  <div className="flex items-center gap-1.5 px-2 py-1 border border-hairline bg-surface-inset">
                    <Search className="w-3.5 h-3.5 text-ink-tertiary shrink-0" />
                    <input
                      type="text"
                      aria-label="Filter plotted systems"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter system, faction, economy, power…"
                      className="w-full bg-transparent text-caption text-ink focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        aria-label="Clear filter"
                        onClick={() => setSearchQuery("")}
                        className="text-ink-tertiary hover:text-ink cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <div
                  role="listbox"
                  aria-label="Plotted galactic systems"
                  className="flex-1 min-h-0 overflow-y-auto divide-y divide-hairline/60"
                >
                  {filteredNodes.map((node) => {
                    const isSel = node.id === selectedNode.id;
                    const isAct =
                      node.systemAddress != null &&
                      node.systemAddress === activeSystemAddress;
                    const reg = node.regionId ? regionById.get(node.regionId) : null;
                    return (
                      <button
                        key={node.id}
                        type="button"
                        role="option"
                        aria-selected={isSel}
                        onClick={() => {
                          setSelectedNodeId(node.id);
                          if (rulerMode) handleRulerPick(node.id);
                          else if (centerOnClick)
                            controllerRef.current?.focusNode(node.id);
                        }}
                        onDoubleClick={() => {
                          if (!isOriginNode(node)) void handleEnterSystem(node);
                        }}
                        className={`w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          isSel
                            ? "bg-surface-elevated"
                            : "hover:bg-surface-elevated/40"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{
                                background: isOriginNode(node)
                                  ? "#EDF2FA"
                                  : node.hasLiveShip || node.kind === "my_ship"
                                    ? "#38BDF8"
                                    : node.kind === "colony_reach"
                                      ? node.isColonised
                                        ? COLONY_REACH_COLONISED_COLOR
                                        : node.isBeingColonised
                                          ? COLONY_REACH_IN_PROGRESS_COLOR
                                          : COLONY_REACH_UNCOLONISED_COLOR
                                      : showFactionColors
                                        ? resolveFactionColor(node.overseenFaction).hex
                                        : showRegionColors && reg
                                          ? reg.colorHex
                                          : node.isHome
                                            ? "var(--relic-accent-hi)"
                                            : node.hydrated
                                              ? "#4FB39A"
                                              : "var(--relic-text-muted)",
                              }}
                            />
                            <span
                              className={`text-caption font-medium truncate ${
                                isSel ? "text-accent-hi" : "text-ink"
                              }`}
                            >
                              {node.name}
                            </span>
                            {node.hasLiveShip && (
                              <span className="text-micro uppercase px-1 border border-accent text-accent-hi">
                                YOU
                              </span>
                            )}
                            {node.isHome && (
                              <span className="text-micro uppercase px-1 border border-accent text-accent-hi">
                                HOME
                              </span>
                            )}
                            {isAct && !node.isHome && (
                              <span className="text-micro uppercase px-1 border border-status-complete/50 text-status-complete">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <div className="text-micro truncate mt-0.5 text-ink-tertiary">
                            {isOriginNode(node)
                              ? "(0.00, 0.00, 0.00) · Reference"
                              : `${distanceLy3d(node.posLy, HIP_88323_POS_LY).toFixed(1)} LY from Home${reg ? ` · ${reg.name}` : ""}`}
                          </div>
                        </div>
                        <span className="text-micro shrink-0 text-ink-secondary">
                          {isOriginNode(node)
                            ? "REF"
                            : node.hydrated
                              ? `${node.bodyCount ?? 0}B`
                              : node.kind === "visited_system"
                                ? `${node.visitCount ?? 1}v`
                                : "LAZY"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Tab 3: Formalized Route Inspector */}
            {inspectorTab === "route" && (
              <GalaxyRoutePanel
                routeModel={routeModel}
                onFocusHop={handleFocusHop}
                onFitRoute={() =>
                  controllerRef.current?.fitRoute(routeModel.hops.map((h) => h.posLy))
                }
                onFocusCoords={(pos) => controllerRef.current?.focusCoords(pos, 42)}
              />
            )}

            {/* Unknown-Coordinates Excluded Notice */}
            {excludedUnknownCoords.length > 0 && (
              <div className="p-2.5 border-t border-hairline bg-surface-inset text-micro shrink-0 space-y-1.5 text-ink-secondary">
                <button
                  type="button"
                  onClick={() => setShowUnknownList((v) => !v)}
                  className="w-full flex items-center justify-between gap-1.5 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 text-status-active">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {excludedUnknownCoords.length} system
                      {excludedUnknownCoords.length === 1 ? "" : "s"} excluded
                      (missing coordinates)
                    </span>
                  </span>
                  <span>{showUnknownList ? "Hide" : "List"}</span>
                </button>
                {showUnknownList && (
                  <div className="max-h-24 overflow-y-auto space-y-0.5 pl-5">
                    {excludedUnknownCoords.map((name) => (
                      <div key={name} className="truncate">
                        {name}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>
      <BookmarksDrawer
        open={bookmarksOpen}
        onClose={() => setBookmarksOpen(false)}
      />
    </div>
  );
}
