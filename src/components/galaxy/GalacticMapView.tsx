import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Crosshair,
  GitBranch,
  Navigation,
  Layers,
  Maximize2,
  Minus,
  Plus,
  Ruler,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  compute15LyBridgeLinks,
  computeGalacticBounds,
  distanceLy3d,
  eliteLyToScene,
  HIP_88323_ADDRESS,
  HIP_88323_POS_LY,
  SOL_ORIGIN_NODE,
} from "../../lib/galaxy/model";
import { galacticLayerRegistry } from "../../lib/galaxy/registry";
import {
  PLOTTED_ROUTE_COLOR,
  PLOTTED_ROUTE_LAYER_ID,
  plottedRouteHopPositions,
} from "../../lib/galaxy/routeLayer";
import type {
  GalacticLink,
  GalacticNode,
  GalaxyCameraState,
} from "../../lib/galaxy/types";
import type { ColonyRegion } from "../../lib/types";
import { useAppStore } from "../../store/appStore";
import { disposeObjectTree } from "../map3d/sceneHelpers";
import { SystemSwitchOverlay } from "../map3d/SystemSwitchOverlay";
import { MapScaleBreadcrumb } from "./MapScaleBreadcrumb";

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

function readCssHex(varName: string, fallback: number): number {
  if (typeof window === "undefined") return fallback;
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(varName)
    .trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
    return parseInt(raw.slice(1), 16);
  }
  return fallback;
}

function parseColorHex(hex: string | null | undefined, fallback: number): number {
  if (hex && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    return parseInt(hex.slice(1), 16);
  }
  return fallback;
}

interface ProjectedLabelItem {
  node: GalacticNode;
  scenePos: THREE.Vector3;
  el: HTMLButtonElement;
}

interface GalaxySceneRuntime {
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  fitAll: () => void;
  focusNode: (nodeId: string) => void;
  zoomBy: (factor: number) => void;
  setTopDown: (locked: boolean) => void;
  captureCamera: () => GalaxyCameraState;
  requestRender: () => void;
  updateVisualState: () => void;
}

export function GalacticMapView() {
  const snapshot = useAppStore((s) => s.snapshot);
  const mapNav = useAppStore((s) => s.mapNav);
  const enterSystemFromGalaxy = useAppStore((s) => s.enterSystemFromGalaxy);
  const setLastGalaxyCamera = useAppStore((s) => s.setLastGalaxyCamera);
  const setActiveView = useAppStore((s) => s.setActiveView);

  const [rendererEpoch, setRendererEpoch] = useState(0);
  const managedSystems = snapshot?.managedSystems ?? [];
  const colonyRegions = snapshot?.colonyRegions ?? [];
  const activeSystemAddress = snapshot?.systemAddress ?? HIP_88323_ADDRESS;
  const localOnlyMode = snapshot?.localOnlyMode ?? false;
  // Plan 42: current plotted route (null when nothing is plotted in game).
  const navRoute = snapshot?.navRoute?.active ? snapshot.navRoute : null;

  const regionById = useMemo(
    () => new Map<string, ColonyRegion>(colonyRegions.map((r) => [r.id, r])),
    [colonyRegions]
  );

  // Evaluate Phase 1 GalacticLayerRegistry: strictly Sol + squadron managed_systems (zero fake stars)
  const [showRoute, setShowRoute] = useState<boolean>(true);

  const layerEval = useMemo(
    () =>
      galacticLayerRegistry.evaluate(
        { managedSystems, navRoute },
        { [PLOTTED_ROUTE_LAYER_ID]: showRoute }
      ),
    [managedSystems, navRoute, showRoute]
  );

  const nodes = layerEval.nodes;
  const excludedUnknownCoords = layerEval.excludedUnknownCoords;
  const squadronCount = useMemo(
    () => nodes.filter((n) => !isOriginNode(n)).length,
    [nodes]
  );
  const hydratedCount = useMemo(
    () => nodes.filter((n) => !isOriginNode(n) && n.hydrated).length,
    [nodes]
  );

  // Plan 39 F7: journal-driven snapshot refreshes hand down a new managedSystems
  // array even when nothing plotted changed. Rebuild the WebGL scene only when
  // the rendered content changes, not on every array identity change.
  const sceneSignature = useMemo(
    () =>
      JSON.stringify([
        nodes.map((n) => [
          n.id,
          n.kind,
          n.name,
          n.systemAddress ?? null,
          n.posLy[0],
          n.posLy[1],
          n.posLy[2],
          n.hydrated,
          n.isHome,
          n.regionId ?? null,
        ]),
      ]),
    [nodes]
  );

  const bounds = useMemo(() => computeGalacticBounds(nodes), [nodes]);
  const bridgeLinks = useMemo(() => compute15LyBridgeLinks(nodes, 15.0), [nodes]);

  // Plan 42: route links come from the plotted-route layer (empty when hidden or no route).
  const routeLinks = useMemo<GalacticLink[]>(
    () => layerEval.links.filter((l) => l.kind === "route"),
    [layerEval]
  );
  const routeHopPositions = useMemo(
    () => (showRoute ? plottedRouteHopPositions(navRoute) : []),
    [showRoute, navRoute]
  );
  const routeSignature = useMemo(
    () =>
      JSON.stringify([
        routeLinks.map((l) => [l.fromPosLy, l.toPosLy]),
        routeHopPositions,
      ]),
    [routeLinks, routeHopPositions]
  );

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
  const [topDownLocked, setTopDownLocked] = useState<boolean>(
    () => mapNav.lastGalaxyCamera?.topDownLocked ?? false
  );
  const [showRegionColors, setShowRegionColors] = useState<boolean>(false);
  const [showBridges, setShowBridges] = useState<boolean>(false);
  const [rulerMode, setRulerMode] = useState<boolean>(false);
  const [rulerPoints, setRulerPoints] = useState<[string | null, string | null]>([
    null,
    null,
  ]);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showUnknownList, setShowUnknownList] = useState<boolean>(false);

  // Keep selectedNodeId valid if managedSystems updates
  useEffect(() => {
    if (!nodeById.has(selectedNodeId)) {
      const active = nodes.find((n) => n.systemAddress === activeSystemAddress);
      const home = nodes.find((n) => n.isHome);
      setSelectedNodeId(active?.id ?? home?.id ?? SOL_ORIGIN_NODE.id);
    }
  }, [nodeById, selectedNodeId, nodes, activeSystemAddress]);

  const selectedNode = nodeById.get(selectedNodeId) ?? nodes[0] ?? SOL_ORIGIN_NODE;

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter((n) => {
      const regName = (n.regionId ? regionById.get(n.regionId)?.name : "") ?? "";
      return (
        n.name.toLowerCase().includes(q) ||
        (n.overseenFaction ?? "").toLowerCase().includes(q) ||
        (n.primaryEconomy ?? "").toLowerCase().includes(q) ||
        regName.toLowerCase().includes(q)
      );
    });
  }, [nodes, searchQuery, regionById]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<GalaxySceneRuntime | null>(null);

  // Live refs read by Three.js event/render handlers without tearing down the WebGL context
  const selectedIdRef = useRef<string>(selectedNodeId);
  selectedIdRef.current = selectedNodeId;
  const hoveredIdRef = useRef<string | null>(hoveredNodeId);
  hoveredIdRef.current = hoveredNodeId;
  const activeAddressRef = useRef<number>(activeSystemAddress);
  activeAddressRef.current = activeSystemAddress;
  const showRegionColorsRef = useRef<boolean>(showRegionColors);
  showRegionColorsRef.current = showRegionColors;
  const showBridgesRef = useRef<boolean>(showBridges);
  showBridgesRef.current = showBridges;
  const rulerModeRef = useRef<boolean>(rulerMode);
  rulerModeRef.current = rulerMode;
  const rulerPointsRef = useRef<[string | null, string | null]>(rulerPoints);
  rulerPointsRef.current = rulerPoints;
  const topDownRef = useRef<boolean>(topDownLocked);
  topDownRef.current = topDownLocked;
  const regionByIdRef = useRef(regionById);
  regionByIdRef.current = regionById;

  const handleRulerPick = useCallback((nodeId: string) => {
    setRulerPoints(([a, b]) => {
      if (!a || (a && b)) return [nodeId, null];
      if (a === nodeId) return [a, null];
      return [a, nodeId];
    });
  }, []);
  const handleRulerPickRef = useRef(handleRulerPick);
  handleRulerPickRef.current = handleRulerPick;

  const handleEnterSystem = useCallback(
    async (node: GalacticNode) => {
      if (isOriginNode(node) || node.systemAddress == null) return;
      const camState = runtimeRef.current?.captureCamera() ?? null;
      await enterSystemFromGalaxy(node.systemAddress, camState);
    },
    [enterSystemFromGalaxy]
  );
  const handleEnterSystemRef = useRef(handleEnterSystem);
  handleEnterSystemRef.current = handleEnterSystem;

  // Build & manage Three.js star space (render-on-demand: zero continuous idle RAF loop)
  useEffect(() => {
    const container = containerRef.current;
    const labelsLayer = labelsLayerRef.current;
    if (!container || !labelsLayer) return;

    const voidHex = readCssHex("--relic-void", 0x090a0d);
    const accentHex = readCssHex("--relic-accent", 0x3b9eff);
    const accentHiHex = readCssHex("--relic-accent-hi", 0x6cc6ff);
    const borderHex = readCssHex("--relic-border", 0x242936);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(voidHex);

    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    const span = Math.max(80, bounds.radiusLy * 2.2);

    const camera = new THREE.PerspectiveCamera(45, initW / initH, 0.5, span * 16);
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    const onContextLost = (ev: Event) => {
      // Allow the browser to restore the context instead of leaving a dead canvas.
      ev.preventDefault();
    };
    const onContextRestored = () => {
      setRendererEpoch((n) => n + 1);
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.minDistance = 8;
    controls.maxDistance = span * 5;
    controls.maxPolarAngle = Math.PI * 0.92;

    const scenePosById = new Map<string, THREE.Vector3>();
    for (const node of nodes) {
      const [sx, sy, sz] = eliteLyToScene(node.posLy, bounds.centroidLy);
      scenePosById.set(node.id, new THREE.Vector3(sx, sy, sz));
    }

    // 1. Horizontal Galactic Reference Plane (Y = 0 centroid plane)
    const gridExtent = Math.max(160, Math.ceil((bounds.radiusLy * 1.45) / 50) * 50 * 2);
    const gridDivs = Math.min(40, Math.max(10, Math.round(gridExtent / 25)));
    const gridHelper = new THREE.GridHelper(gridExtent, gridDivs, borderHex, 0x161a24);
    const gridMats = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material];
    for (const m of gridMats) {
      m.transparent = true;
      m.opacity = 0.42;
    }
    scene.add(gridHelper);

    // 5. Star Nodes + Pickable Hit Spheres (declared early so grid footprints can join)
    const pickables: THREE.Object3D[] = [];

    // 2. Vertical height drop-stems & footprint markers on the reference plane
    const stemPositions: number[] = [];
    const stemColors: number[] = [];
    const stemColorObj = new THREE.Color();
    const footprintGeo = new THREE.RingGeometry(0.55, 0.85, 16);
    footprintGeo.rotateX(-Math.PI / 2);
    const footprintMat = new THREE.MeshBasicMaterial({
      color: borderHex,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });

    for (const node of nodes) {
      const p = scenePosById.get(node.id)!;
      if (Math.abs(p.y) > 0.2) {
        stemPositions.push(p.x, 0, p.z, p.x, p.y, p.z);
        stemColorObj.setHex(isOriginNode(node) ? 0x9aa3b8 : node.isHome ? accentHiHex : 0x3b455e);
        stemColors.push(
          stemColorObj.r,
          stemColorObj.g,
          stemColorObj.b,
          stemColorObj.r,
          stemColorObj.g,
          stemColorObj.b
        );
      }
      const fp = new THREE.Mesh(footprintGeo, footprintMat);
      fp.position.set(p.x, 0.02, p.z);
      fp.userData = { nodeId: node.id };
      scene.add(fp);
      // Plan 39 F6: grid footprints are clickable (section 4h).
      pickables.push(fp);
    }

    if (stemPositions.length > 0) {
      const stemGeo = new THREE.BufferGeometry();
      stemGeo.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(stemPositions, 3)
      );
      stemGeo.setAttribute("color", new THREE.Float32BufferAttribute(stemColors, 3));
      const stemMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.4,
      });
      scene.add(new THREE.LineSegments(stemGeo, stemMat));
    }

    // 3. Sol Origin Anchor Glyph (distinct hollow reticle + faint X/Y/Z axis ticks)
    const solPos = scenePosById.get(SOL_ORIGIN_NODE.id);
    if (solPos) {
      const solGroup = new THREE.Group();
      solGroup.position.copy(solPos);

      const solRingGeo = new THREE.RingGeometry(2.6, 3.2, 32);
      const solRingMat = new THREE.MeshBasicMaterial({
        color: 0xedf2fa,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      });
      const solRing = new THREE.Mesh(solRingGeo, solRingMat);
      solRing.rotation.x = -Math.PI / 2;
      solGroup.add(solRing);

      const solVertRing = new THREE.Mesh(solRingGeo, solRingMat);
      solGroup.add(solVertRing);

      // Subtle origin coordinate ticks
      const tickLen = 7.5;
      const tickGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-tickLen, 0, 0),
        new THREE.Vector3(tickLen, 0, 0),
        new THREE.Vector3(0, -tickLen, 0),
        new THREE.Vector3(0, tickLen, 0),
        new THREE.Vector3(0, 0, -tickLen),
        new THREE.Vector3(0, 0, tickLen),
      ]);
      const tickMat = new THREE.LineBasicMaterial({
        color: 0x9aa3b8,
        transparent: true,
        opacity: 0.55,
      });
      solGroup.add(new THREE.LineSegments(tickGeo, tickMat));
      scene.add(solGroup);

      // Faint Sol -> HIP 88323 primary home reference axis (D11)
      const homeNode = nodes.find((n) => n.isHome);
      const homePos = homeNode ? scenePosById.get(homeNode.id) : null;
      if (homePos) {
        const refGeo = new THREE.BufferGeometry().setFromPoints([
          solPos.clone(),
          homePos.clone(),
        ]);
        const refMat = new THREE.LineDashedMaterial({
          color: accentHex,
          dashSize: 5,
          gapSize: 4,
          transparent: true,
          opacity: 0.35,
        });
        const refLine = new THREE.Line(refGeo, refMat);
        refLine.computeLineDistances();
        scene.add(refLine);
      }
    }

    // 4. Optional 15 LY Bridge Links (hidden by default per D11)
    let bridgesLine: THREE.LineSegments | null = null;
    if (bridgeLinks.length > 0) {
      const bPos: number[] = [];
      for (const link of bridgeLinks) {
        const [ax, ay, az] = eliteLyToScene(link.fromPosLy, bounds.centroidLy);
        const [bx, by, bz] = eliteLyToScene(link.toPosLy, bounds.centroidLy);
        bPos.push(ax, ay, az, bx, by, bz);
      }
      if (bPos.length > 0) {
        const bGeo = new THREE.BufferGeometry();
        bGeo.setAttribute("position", new THREE.Float32BufferAttribute(bPos, 3));
        const bMat = new THREE.LineBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.28,
        });
        bridgesLine = new THREE.LineSegments(bGeo, bMat);
        bridgesLine.visible = showBridgesRef.current;
        scene.add(bridgesLine);
      }
    }

    // 4b. Plan 42: plotted route jump line + hop markers (toggleable plotted-route layer).
    if (routeLinks.length > 0) {
      const rPos: number[] = [];
      for (const link of routeLinks) {
        const [ax, ay, az] = eliteLyToScene(link.fromPosLy, bounds.centroidLy);
        const [bx, by, bz] = eliteLyToScene(link.toPosLy, bounds.centroidLy);
        rPos.push(ax, ay, az, bx, by, bz);
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute("position", new THREE.Float32BufferAttribute(rPos, 3));
      const rMat = new THREE.LineBasicMaterial({
        color: parseColorHex(routeLinks[0].colorHex, parseColorHex(PLOTTED_ROUTE_COLOR, 0xf0b44d)),
        transparent: true,
        opacity: routeLinks[0].opacity ?? 0.85,
      });
      scene.add(new THREE.LineSegments(rGeo, rMat));
    }
    if (routeHopPositions.length > 0) {
      const hPos: number[] = [];
      for (const pos of routeHopPositions) {
        const [hx, hy, hz] = eliteLyToScene(pos, bounds.centroidLy);
        hPos.push(hx, hy, hz);
      }
      const hGeo = new THREE.BufferGeometry();
      hGeo.setAttribute("position", new THREE.Float32BufferAttribute(hPos, 3));
      const hMat = new THREE.PointsMaterial({
        color: parseColorHex(PLOTTED_ROUTE_COLOR, 0xf0b44d),
        size: 5,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.9,
      });
      scene.add(new THREE.Points(hGeo, hMat));
    }

    // 5. Star Nodes + Pickable Hit Spheres (pickables declared above, before footprints)
    const starMeshById = new Map<
      string,
      {
        core: THREE.Mesh;
        coreMat: THREE.MeshBasicMaterial;
        ring: THREE.Mesh | null;
      }
    >();
    const starGeo = new THREE.SphereGeometry(1, 16, 12);
    const hitGeo = new THREE.SphereGeometry(4.4, 10, 8);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hydratedRingGeo = new THREE.RingGeometry(1.9, 2.35, 24);
    hydratedRingGeo.rotateX(-Math.PI / 2);

    for (const node of nodes) {
      const pos = scenePosById.get(node.id)!;
      const radius = isOriginNode(node)
        ? 1.55
        : node.isHome
          ? 2.15
          : node.hydrated
            ? 1.45
            : 1.05;
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xedf2fa });
      const core = new THREE.Mesh(starGeo, coreMat);
      core.scale.setScalar(radius);
      core.position.copy(pos);
      core.userData = { nodeId: node.id };
      scene.add(core);

      let ring: THREE.Mesh | null = null;
      if (node.isHome || node.hydrated) {
        const ringMat = new THREE.MeshBasicMaterial({
          color: node.isHome ? accentHiHex : 0x4fb39a,
          transparent: true,
          opacity: node.isHome ? 0.85 : 0.55,
          side: THREE.DoubleSide,
        });
        ring = new THREE.Mesh(hydratedRingGeo, ringMat);
        ring.scale.setScalar(node.isHome ? 1.75 : 1.05);
        ring.position.copy(pos);
        scene.add(ring);
      }

      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.position.copy(pos);
      hit.userData = { nodeId: node.id };
      scene.add(hit);
      pickables.push(hit);

      starMeshById.set(node.id, { core, coreMat, ring });
    }

    // 6. Selection & Hover Reticles
    const selReticleGeo = new THREE.RingGeometry(3.5, 4.1, 32);
    selReticleGeo.rotateX(-Math.PI / 2);
    const selReticleMat = new THREE.MeshBasicMaterial({
      color: accentHiHex,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
    });
    const selReticle = new THREE.Mesh(selReticleGeo, selReticleMat);
    scene.add(selReticle);

    const hoverReticleGeo = new THREE.RingGeometry(2.8, 3.2, 24);
    hoverReticleGeo.rotateX(-Math.PI / 2);
    const hoverReticleMat = new THREE.MeshBasicMaterial({
      color: 0xedf2fa,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
    });
    const hoverReticle = new THREE.Mesh(hoverReticleGeo, hoverReticleMat);
    hoverReticle.visible = false;
    scene.add(hoverReticle);

    // 7. 3D Distance Ruler Line
    const rulerGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const rulerMat = new THREE.LineBasicMaterial({
      color: 0xf5c97b,
      transparent: true,
      opacity: 0.95,
    });
    const rulerLine = new THREE.Line(rulerGeo, rulerMat);
    rulerLine.visible = false;
    scene.add(rulerLine);

    // 8. HTML Projected Labels (rendered with Plan 36 tokens, >= 11px)
    labelsLayer.innerHTML = "";
    const labelItems: ProjectedLabelItem[] = [];
    for (const node of nodes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "pointer-events-auto absolute top-0 left-0 -translate-x-1/2 -translate-y-full px-1.5 py-0.5 text-caption font-mono-tabular leading-tight border whitespace-nowrap cursor-pointer transition-opacity";
      btn.style.display = "none";
      btn.textContent = isOriginNode(node) ? "SOL · ORIGIN (0, 0, 0)" : node.name;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (rulerModeRef.current) {
          handleRulerPickRef.current(node.id);
        }
        setSelectedNodeId(node.id);
      });
      btn.addEventListener("dblclick", (ev) => {
        ev.stopPropagation();
        if (!isOriginNode(node)) {
          void handleEnterSystemRef.current(node);
        }
      });
      labelsLayer.appendChild(btn);
      labelItems.push({
        node,
        scenePos: scenePosById.get(node.id)!,
        el: btn,
      });
    }

    const updateVisualState = () => {
      const selId = selectedIdRef.current;
      const hovId = hoveredIdRef.current;
      const actAddr = activeAddressRef.current;
      const useRegions = showRegionColorsRef.current;
      const [rA, rB] = rulerPointsRef.current;

      if (bridgesLine) {
        bridgesLine.visible = showBridgesRef.current;
      }

      for (const node of nodes) {
        const entry = starMeshById.get(node.id);
        if (!entry) continue;
        const isActive =
          node.systemAddress != null && node.systemAddress === actAddr;
        const isRulerPt = node.id === rA || node.id === rB;

        let colorHex = 0x9aa8c4;
        if (isOriginNode(node)) {
          colorHex = 0xedf2fa;
        } else if (isRulerPt) {
          colorHex = 0xf5c97b;
        } else if (useRegions && node.regionId) {
          colorHex = parseColorHex(
            regionByIdRef.current.get(node.regionId)?.colorHex,
            accentHex
          );
        } else if (node.isHome) {
          colorHex = accentHiHex;
        } else if (isActive) {
          colorHex = 0x4fb39a;
        } else if (node.hydrated) {
          colorHex = 0xdbe7ff;
        }
        entry.coreMat.color.setHex(colorHex);
      }

      const selPos = scenePosById.get(selId);
      if (selPos) {
        selReticle.visible = true;
        selReticle.position.copy(selPos);
      } else {
        selReticle.visible = false;
      }

      const hovPos = hovId && hovId !== selId ? scenePosById.get(hovId) : null;
      if (hovPos) {
        hoverReticle.visible = true;
        hoverReticle.position.copy(hovPos);
      } else {
        hoverReticle.visible = false;
      }

      if (rA && rB) {
        const pA = scenePosById.get(rA);
        const pB = scenePosById.get(rB);
        if (pA && pB) {
          const posAttr = rulerLine.geometry.getAttribute(
            "position"
          ) as THREE.BufferAttribute;
          posAttr.setXYZ(0, pA.x, pA.y, pA.z);
          posAttr.setXYZ(1, pB.x, pB.y, pB.z);
          posAttr.needsUpdate = true;
          rulerLine.visible = true;
        } else {
          rulerLine.visible = false;
        }
      } else {
        rulerLine.visible = false;
      }
    };

    const projVec = new THREE.Vector3();
    const projectLabels = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;

      const camDist = camera.position.distanceTo(controls.target);
      const selId = selectedIdRef.current;
      const hovId = hoveredIdRef.current;
      const actAddr = activeAddressRef.current;
      const [rA, rB] = rulerPointsRef.current;

      type Candidate = {
        item: ProjectedLabelItem;
        sx: number;
        sy: number;
        estW: number;
        priority: number;
        always: boolean;
      };
      const candidates: Candidate[] = [];

      for (const item of labelItems) {
        const { node, scenePos, el } = item;
        const isSel = node.id === selId;
        const isHov = node.id === hovId;
        const isAct = node.systemAddress != null && node.systemAddress === actAddr;
        const isRuler = node.id === rA || node.id === rB;
        const always =
          isOriginNode(node) || node.isHome || isSel || isHov || isAct || isRuler;

        // Progressive density reveal on zoom-in
        const showDynamic = camDist < span * 0.65 || (node.hydrated && camDist < span * 0.95);
        if (!always && !showDynamic) {
          el.style.display = "none";
          continue;
        }

        projVec.copy(scenePos).project(camera);
        if (projVec.z < -1 || projVec.z > 1) {
          el.style.display = "none";
          continue;
        }
        const sx = (projVec.x * 0.5 + 0.5) * w;
        const sy = (-projVec.y * 0.5 + 0.5) * h;
        if (sx < -40 || sx > w + 40 || sy < -10 || sy > h + 30) {
          el.style.display = "none";
          continue;
        }

        const labelText = isOriginNode(node)
          ? "SOL · ORIGIN (0, 0, 0)"
          : node.isHome
            ? `${node.name} · HOME`
            : node.name;
        if (el.textContent !== labelText) el.textContent = labelText;

        let priority = 10;
        if (isSel) priority = 100;
        else if (isHov) priority = 95;
        else if (isRuler) priority = 90;
        else if (node.isHome) priority = 85;
        else if (isOriginNode(node)) priority = 80;
        else if (isAct) priority = 75;
        else if (node.hydrated) priority = 40;

        candidates.push({
          item,
          sx,
          sy: sy - 10,
          estW: Math.max(58, labelText.length * 7 + 14),
          priority,
          always,
        });
      }

      candidates.sort((a, b) => b.priority - a.priority);
      const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

      for (const c of candidates) {
        const halfW = c.estW / 2;
        const box = {
          x1: c.sx - halfW - 3,
          y1: c.sy - 22,
          x2: c.sx + halfW + 3,
          y2: c.sy + 2,
        };
        const overlaps = placed.some(
          (p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2)
        );
        if (overlaps && !c.always) {
          c.item.el.style.display = "none";
          continue;
        }
        placed.push(box);

        const el = c.item.el;
        const isSel = c.item.node.id === selId;
        const isOrigin = isOriginNode(c.item.node);
        const isHome = c.item.node.isHome;
        el.style.display = "block";
        el.style.transform = `translate3d(${Math.round(c.sx)}px, ${Math.round(c.sy)}px, 0) translate(-50%, -100%)`;
        el.style.background = isSel
          ? "var(--relic-elevated)"
          : "color-mix(in srgb, var(--relic-panel relic-hud-frame) 88%, transparent)";
        el.style.borderColor = isSel
          ? "var(--relic-accent)"
          : isHome
            ? "var(--relic-accent-hi)"
            : isOrigin
              ? "var(--relic-text)"
              : "var(--relic-border)";
        el.style.color = isSel || isHome
          ? "var(--relic-accent-hi)"
          : isOrigin
            ? "var(--relic-text)"
            : "var(--relic-text-dim)";
      }
    };

    // Render-on-demand scheduler (runs only during interaction/damping, then stops completely)
    let rafId: number | null = null;
    let dampingTicksLeft = 0;

    const renderFrame = () => {
      rafId = null;
      const moved = controls.update();
      updateVisualState();
      renderer.render(scene, camera);
      projectLabels();
      if (moved || dampingTicksLeft > 0) {
        if (!moved) dampingTicksLeft = Math.max(0, dampingTicksLeft - 1);
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const requestRender = (extraDampingFrames = 0) => {
      dampingTicksLeft = Math.max(dampingTicksLeft, extraDampingFrames);
      if (rafId === null) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const applyTopDownMode = (locked: boolean) => {
      if (locked) {
        const dist = Math.max(20, camera.position.distanceTo(controls.target));
        camera.position.set(controls.target.x, controls.target.y + dist, controls.target.z + 0.01);
        controls.minPolarAngle = 0;
        controls.maxPolarAngle = 0.002;
      } else {
        controls.minPolarAngle = 0.05;
        controls.maxPolarAngle = Math.PI * 0.92;
        if (Math.abs(camera.position.z - controls.target.z) < 0.5 && Math.abs(camera.position.x - controls.target.x) < 0.5) {
          const dist = Math.max(20, camera.position.distanceTo(controls.target));
          camera.position.set(
            controls.target.x + dist * 0.45,
            controls.target.y + dist * 0.58,
            controls.target.z + dist * 0.68
          );
        }
      }
      controls.update();
      requestRender(4);
    };

    const fitAll = () => {
      const dist = Math.max(90, bounds.radiusLy * 2.15);
      controls.target.set(0, 0, 0);
      if (topDownRef.current) {
        camera.position.set(0, dist, 0.01);
      } else {
        camera.position.set(dist * 0.44, dist * 0.56, dist * 0.7);
      }
      controls.update();
      requestRender(6);
    };

    const focusNode = (nodeId: string) => {
      const p = scenePosById.get(nodeId);
      if (!p) return;
      const offset = camera.position.clone().sub(controls.target);
      const targetDist = Math.min(offset.length(), Math.max(36, bounds.radiusLy * 0.6));
      if (offset.lengthSq() < 1) offset.set(0.45, 0.56, 0.7);
      offset.normalize().multiplyScalar(targetDist);
      controls.target.copy(p);
      camera.position.copy(p).add(offset);
      controls.update();
      requestRender(6);
    };

    const zoomBy = (factor: number) => {
      const offset = camera.position.clone().sub(controls.target);
      const nextLen = Math.min(
        controls.maxDistance,
        Math.max(controls.minDistance, offset.length() * factor)
      );
      offset.normalize().multiplyScalar(nextLen);
      camera.position.copy(controls.target).add(offset);
      controls.update();
      requestRender(4);
    };

    const captureCamera = (): GalaxyCameraState => ({
      position: [camera.position.x, camera.position.y, camera.position.z],
      target: [controls.target.x, controls.target.y, controls.target.z],
      topDownLocked: topDownRef.current,
    });

    // Initial camera placement (restore lastGalaxyCamera if returning from System Map)
    const savedCam = useAppStore.getState().mapNav.lastGalaxyCamera;
    if (savedCam) {
      camera.position.set(...savedCam.position);
      controls.target.set(...savedCam.target);
      if (savedCam.topDownLocked) {
        controls.minPolarAngle = 0;
        controls.maxPolarAngle = 0.002;
      }
      controls.update();
    } else {
      fitAll();
    }

    const onControlsChange = () => requestRender(2);
    const onControlsEnd = () => {
      setLastGalaxyCamera(captureCamera());
    };
    controls.addEventListener("change", onControlsChange);
    controls.addEventListener("end", onControlsEnd);

    // Raycasting with > 5px drag suppression
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const pickNodeAt = (ev: MouseEvent): GalacticNode | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length === 0) return null;
      const nodeId = hits[0].object.userData.nodeId as string | undefined;
      return nodeId ? (nodeById.get(nodeId) ?? null) : null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      downPos = { x: ev.clientX, y: ev.clientY };
    };
    const onPointerMove = (ev: PointerEvent) => {
      if (ev.buttons !== 0) return;
      const hit = pickNodeAt(ev);
      const nextId = hit?.id ?? null;
      if (nextId !== hoveredIdRef.current) {
        hoveredIdRef.current = nextId;
        setHoveredNodeId(nextId);
        renderer.domElement.style.cursor = nextId ? "pointer" : "grab";
        requestRender();
      }
    };
    const onClick = (ev: MouseEvent) => {
      const moved = Math.hypot(ev.clientX - downPos.x, ev.clientY - downPos.y);
      if (moved > 5) return;
      const hit = pickNodeAt(ev);
      if (!hit) return;
      if (rulerModeRef.current) {
        handleRulerPickRef.current(hit.id);
      }
      setSelectedNodeId(hit.id);
    };
    const onDblClick = (ev: MouseEvent) => {
      const hit = pickNodeAt(ev);
      if (!hit) return;
      setSelectedNodeId(hit.id);
      if (!isOriginNode(hit)) {
        void handleEnterSystemRef.current(hit);
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("click", onClick);
    renderer.domElement.addEventListener("dblclick", onDblClick);

    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    runtimeRef.current = {
      camera,
      controls,
      fitAll,
      focusNode,
      zoomBy,
      setTopDown: applyTopDownMode,
      captureCamera,
      requestRender: () => requestRender(),
      updateVisualState: () => {
        updateVisualState();
        requestRender();
      },
    };

    requestRender(2);

    // Plan 53 F3: bridge capture asks idle (render-on-demand) WebGL views to redraw.
    const onBridgeRedraw = () => requestRender(2);
    window.addEventListener("ai-relic:redraw-webgl", onBridgeRedraw);

    return () => {
      window.removeEventListener("ai-relic:redraw-webgl", onBridgeRedraw);
      setLastGalaxyCamera(captureCamera());
      runtimeRef.current = null;
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener("change", onControlsChange);
      controls.removeEventListener("end", onControlsEnd);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("click", onClick);
      renderer.domElement.removeEventListener("dblclick", onDblClick);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      controls.dispose();
      disposeObjectTree(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      container.innerHTML = "";
      labelsLayer.innerHTML = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneSignature, routeSignature, setLastGalaxyCamera, rendererEpoch]);

  // Trigger lightweight re-render whenever reactive visual state changes
  useEffect(() => {
    runtimeRef.current?.updateVisualState();
  }, [
    selectedNodeId,
    hoveredNodeId,
    activeSystemAddress,
    showRegionColors,
    showBridges,
    rulerPoints,
  ]);

  // Apply Top-Down Lock toggle
  useEffect(() => {
    runtimeRef.current?.setTopDown(topDownLocked);
  }, [topDownLocked]);

  // Keyboard navigation for Galactic Map (arrows cycle systems, Enter enters, +/- zoom, 0 fit, R ruler, T top-down)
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
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

      if (ev.key === "ArrowRight" || ev.key === "ArrowDown") {
        if (filteredNodes.length === 0) return;
        ev.preventDefault();
        const idx = filteredNodes.findIndex((n) => n.id === selectedIdRef.current);
        const next = filteredNodes[(idx + 1) % filteredNodes.length];
        setSelectedNodeId(next.id);
        runtimeRef.current?.focusNode(next.id);
      } else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") {
        if (filteredNodes.length === 0) return;
        ev.preventDefault();
        const idx = filteredNodes.findIndex((n) => n.id === selectedIdRef.current);
        const prev =
          filteredNodes[(idx - 1 + filteredNodes.length) % filteredNodes.length];
        setSelectedNodeId(prev.id);
        runtimeRef.current?.focusNode(prev.id);
      } else if (ev.key === "Enter") {
        const cur = nodeById.get(selectedIdRef.current);
        if (cur && !isOriginNode(cur)) {
          ev.preventDefault();
          void handleEnterSystem(cur);
        }
      } else if (ev.key === "+" || ev.key === "=") {
        ev.preventDefault();
        runtimeRef.current?.zoomBy(0.78);
      } else if (ev.key === "-" || ev.key === "_") {
        ev.preventDefault();
        runtimeRef.current?.zoomBy(1.28);
      } else if (ev.key === "0") {
        ev.preventDefault();
        runtimeRef.current?.fitAll();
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
  }, [filteredNodes, nodeById, handleEnterSystem]);

  // 3D Ruler computation (exact f64 Euclidean distance in LY)
  const rulerSummary = useMemo(() => {
    const [aId, bId] = rulerPoints;
    const a = aId ? nodeById.get(aId) ?? null : null;
    const b = bId ? nodeById.get(bId) ?? null : null;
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

  const selectedDistSol = distanceLy3d(selectedNode.posLy, SOL_ORIGIN_NODE.posLy);
  const selectedDistHome = distanceLy3d(selectedNode.posLy, HIP_88323_POS_LY);
  const selectedRegion = selectedNode.regionId
    ? regionById.get(selectedNode.regionId) ?? null
    : null;
  const selectedIsActive =
    selectedNode.systemAddress != null &&
    selectedNode.systemAddress === activeSystemAddress;
  const selectedBlockedOffline =
    !isOriginNode(selectedNode) &&
    localOnlyMode &&
    !selectedNode.hydrated &&
    !selectedIsActive;

  return (
    <div
      className="flex-1 min-h-0 flex flex-col overflow-hidden"
      style={{ background: "var(--relic-void)", color: "var(--relic-text)" }}
    >
      <MapScaleBreadcrumb />

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Main 3D Galactic Star-Space Viewport */}
        <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
          <div ref={containerRef} className="w-full h-full" />
          <div
            ref={labelsLayerRef}
            className="pointer-events-none absolute inset-0 overflow-hidden"
          />

          {/* Shared Plan 38 / 39 Transition Overlay for lazy Spansh hydration */}
          <SystemSwitchOverlay currentSystemName={snapshot?.systemName} />

          {/* Top-Left Compact Controls Bar */}
          <div className="pointer-events-none absolute top-3 inset-x-3 z-20 flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
              <div
                className="flex items-center border"
                style={{
                  background: "var(--relic-panel relic-hud-frame)",
                  borderColor: "var(--relic-border)",
                }}
              >
                <button
                  type="button"
                  onClick={() => setTopDownLocked((v) => !v)}
                  aria-pressed={topDownLocked}
                  title="Lock camera to Top-Down galactic X-Z plane (T)"
                  className="min-h-[28px] px-2.5 py-1 inline-flex items-center gap-1.5 text-caption font-mono-tabular uppercase tracking-wider cursor-pointer"
                  style={{
                    background: topDownLocked
                      ? "var(--relic-elevated)"
                      : "transparent",
                    color: topDownLocked
                      ? "var(--relic-accent-hi)"
                      : "var(--relic-text-dim)",
                  }}
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>Top-Down</span>
                </button>
                <button
                  type="button"
                  onClick={() => runtimeRef.current?.fitAll()}
                  title="Fit Sol and all squadron systems (0)"
                  className="min-h-[28px] px-2.5 py-1 inline-flex items-center gap-1.5 text-caption font-mono-tabular uppercase tracking-wider cursor-pointer border-l"
                  style={{
                    borderColor: "var(--relic-border)",
                    color: "var(--relic-text-dim)",
                  }}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Fit All</span>
                </button>
                <button
                  type="button"
                  aria-label="Zoom in"
                  title="Zoom in (+)"
                  onClick={() => runtimeRef.current?.zoomBy(0.78)}
                  className="min-h-[28px] px-2 py-1 border-l cursor-pointer"
                  style={{
                    borderColor: "var(--relic-border)",
                    color: "var(--relic-text-dim)",
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Zoom out"
                  title="Zoom out (-)"
                  onClick={() => runtimeRef.current?.zoomBy(1.28)}
                  className="min-h-[28px] px-2 py-1 border-l cursor-pointer"
                  style={{
                    borderColor: "var(--relic-border)",
                    color: "var(--relic-text-dim)",
                  }}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Optional Phase 1 Overlays (D11: off by default) */}
              <div
                className="flex items-center border"
                style={{
                  background: "var(--relic-panel relic-hud-frame)",
                  borderColor: "var(--relic-border)",
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowRegionColors((v) => !v)}
                  aria-pressed={showRegionColors}
                  title="Color stars by colony region"
                  className="min-h-[28px] px-2.5 py-1 inline-flex items-center gap-1.5 text-caption font-mono-tabular uppercase tracking-wider cursor-pointer"
                  style={{
                    background: showRegionColors
                      ? "var(--relic-elevated)"
                      : "transparent",
                    color: showRegionColors
                      ? "var(--relic-accent-hi)"
                      : "var(--relic-text-dim)",
                  }}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Regions</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowBridges((v) => !v)}
                  aria-pressed={showBridges}
                  title="Show 15 LY Trailblazers bridge links between squadron systems"
                  className="min-h-[28px] px-2.5 py-1 inline-flex items-center gap-1.5 text-caption font-mono-tabular uppercase tracking-wider cursor-pointer border-l"
                  style={{
                    borderColor: "var(--relic-border)",
                    background: showBridges
                      ? "var(--relic-elevated)"
                      : "transparent",
                    color: showBridges
                      ? "var(--relic-accent-hi)"
                      : "var(--relic-text-dim)",
                  }}
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  <span>15 LY</span>
                </button>
                {navRoute && (
                  <button
                    type="button"
                    onClick={() => setShowRoute((v) => !v)}
                    aria-pressed={showRoute}
                    title="Show or hide the plotted route on the Galactic Map"
                    className="min-h-[28px] px-2.5 py-1 inline-flex items-center gap-1.5 text-caption font-mono-tabular uppercase tracking-wider cursor-pointer border-l"
                    style={{
                      borderColor: "var(--relic-border)",
                      background: showRoute ? "var(--relic-elevated)" : "transparent",
                      color: showRoute ? PLOTTED_ROUTE_COLOR : "var(--relic-text-dim)",
                    }}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Route</span>
                  </button>
                )}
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
                  title="3D Distance Ruler: click any two stars (or Sol) to measure exact f64 distance in LY (R)"
                  className="min-h-[28px] px-2.5 py-1 inline-flex items-center gap-1.5 text-caption font-mono-tabular uppercase tracking-wider cursor-pointer border-l"
                  style={{
                    borderColor: "var(--relic-border)",
                    background: rulerMode
                      ? "var(--relic-elevated)"
                      : "transparent",
                    color: rulerMode ? "#F5C97B" : "var(--relic-text-dim)",
                  }}
                >
                  <Ruler className="w-3.5 h-3.5" />
                  <span>Ruler</span>
                </button>
              </div>
            </div>

            {/* Top-Right Compact Telemetry Summary */}
            <div
              className="pointer-events-auto px-2.5 py-1 border font-mono-tabular text-caption flex items-center gap-2.5"
              style={{
                background: "var(--relic-panel relic-hud-frame)",
                borderColor: "var(--relic-border)",
                color: "var(--relic-text-dim)",
              }}
            >
              <span className="inline-flex items-center gap-1">
                <Sparkles
                  className="w-3.5 h-3.5"
                  style={{ color: "var(--relic-accent-hi)" }}
                />
                <strong style={{ color: "var(--relic-text)" }}>
                  {squadronCount}
                </strong>
                <span>SQUADRON + SOL</span>
              </span>
              <span>·</span>
              <span>
                <strong style={{ color: "#4FB39A" }}>{hydratedCount}</strong>{" "}
                CACHED
              </span>
            </div>
          </div>

          {/* 3D Distance Ruler Readout Pill (Section 4i) */}
          {(rulerMode || rulerSummary) && (
            <div
              className="absolute top-14 left-3 z-20 px-3 py-2 border font-mono-tabular text-caption flex flex-wrap items-center gap-2.5 shadow-md"
              style={{
                background: "var(--relic-panel relic-hud-frame)",
                borderColor: "#F5C97B",
                color: "var(--relic-text)",
              }}
            >
              <Ruler className="w-3.5 h-3.5 text-status-active shrink-0" />
              {!rulerSummary ? (
                <span style={{ color: "var(--relic-text-dim)" }}>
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
                    <span
                      className="text-micro"
                      style={{ color: "var(--relic-text-muted)" }}
                    >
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
                className="p-0.5 cursor-pointer"
                style={{ color: "var(--relic-text-dim)" }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Empty State Helper (when 0 squadron systems imported yet; Sol still plots cleanly) */}
          {squadronCount === 0 && (
            <div
              className="absolute bottom-12 left-3 z-20 max-w-sm p-3 border font-mono-tabular text-caption space-y-2"
              style={{
                background: "var(--relic-panel relic-hud-frame)",
                borderColor: "var(--relic-border-strong)",
              }}
            >
              <div style={{ color: "var(--relic-text)" }}>
                No squadron-controlled systems imported yet. Showing Sol origin
                anchor only.
              </div>
              <button
                type="button"
                onClick={() => setActiveView("territory")}
                className="min-h-[28px] px-2.5 py-1 border uppercase tracking-wider cursor-pointer"
                style={{
                  background: "var(--relic-elevated)",
                  borderColor: "var(--relic-accent)",
                  color: "var(--relic-accent-hi)",
                }}
              >
                Open Territory to Import Systems
              </button>
            </div>
          )}

          {/* Bottom-Left Controls Hint */}
          <div
            className="pointer-events-none hidden xl:block absolute bottom-3 left-3 z-10 px-2.5 py-1 border font-mono-tabular text-caption"
            style={{
              background: "color-mix(in srgb, var(--relic-panel relic-hud-frame) 88%, transparent)",
              borderColor: "var(--relic-border)",
              color: "var(--relic-text-muted)",
            }}
          >
            DRAG ORBIT · RIGHT-DRAG PAN · SCROLL ZOOM · CLICK SELECT · DBL-CLICK
            ENTER SYSTEM · ARROWS CYCLE · R RULER
          </div>
        </div>

        {/* Right Side Panel: Selection Card + Searchable Accessible System Index */}
        <aside
          className="w-full lg:w-84 border-t lg:border-t-0 lg:border-l flex flex-col min-h-0 max-h-[42vh] lg:max-h-none shrink-0 font-mono-tabular"
          style={{
            background: "var(--relic-panel relic-hud-frame)",
            borderColor: "var(--relic-border)",
          }}
        >
          {/* Selected Node Card */}
          <div
            className="p-3.5 border-b space-y-3 shrink-0"
            style={{
              background: "var(--relic-inset)",
              borderColor: "var(--relic-border)",
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div
                  className="text-micro uppercase tracking-[0.18em]"
                  style={{
                    color: isOriginNode(selectedNode)
                      ? "var(--relic-text-muted)"
                      : selectedNode.isHome
                        ? "var(--relic-accent-hi)"
                        : "var(--relic-text-dim)",
                  }}
                >
                  {isOriginNode(selectedNode)
                    ? "Galactic Origin Anchor"
                    : selectedNode.isHome
                      ? "Squadron Primary Home"
                      : selectedIsActive
                        ? "Active Loaded System"
                        : "Squadron Controlled System"}
                </div>
                <h2 className="text-base font-semibold tracking-wide truncate mt-0.5">
                  {selectedNode.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => runtimeRef.current?.focusNode(selectedNode.id)}
                title="Center camera on selected star"
                className="min-h-[28px] px-2 py-1 border text-caption uppercase inline-flex items-center gap-1 cursor-pointer shrink-0"
                style={{
                  background: "var(--relic-elevated)",
                  borderColor: "var(--relic-border-strong)",
                  color: "var(--relic-accent-hi)",
                }}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>Focus</span>
              </button>
            </div>

            {/* Coordinates & Exact f64 Distances */}
            <div className="grid grid-cols-2 gap-1.5 text-caption">
              <div
                className="p-2 border"
                style={{
                  background: "var(--relic-panel relic-hud-frame)",
                  borderColor: "var(--relic-border)",
                }}
              >
                <div
                  className="text-micro uppercase"
                  style={{ color: "var(--relic-text-muted)" }}
                >
                  Dist from Sol
                </div>
                <div className="font-semibold">
                  {selectedDistSol.toFixed(2)} LY
                </div>
              </div>
              <div
                className="p-2 border"
                style={{
                  background: "var(--relic-panel relic-hud-frame)",
                  borderColor: "var(--relic-border)",
                }}
              >
                <div
                  className="text-micro uppercase"
                  style={{ color: "var(--relic-text-muted)" }}
                >
                  Dist from HIP 88323
                </div>
                <div className="font-semibold">
                  {selectedDistHome.toFixed(2)} LY
                </div>
              </div>
            </div>

            <div
              className="text-caption flex flex-wrap items-center gap-x-3 gap-y-1"
              style={{ color: "var(--relic-text-dim)" }}
            >
              <span>
                XYZ ({selectedNode.posLy[0].toFixed(2)},{" "}
                {selectedNode.posLy[1].toFixed(2)},{" "}
                {selectedNode.posLy[2].toFixed(2)})
              </span>
            </div>

            {/* Squadron System Metadata (hidden for Sol origin anchor) */}
            {!isOriginNode(selectedNode) ? (
              <div className="space-y-2 text-caption">
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedNode.hydrated || selectedIsActive ? (
                    <span className="px-1.5 py-0.5 text-micro uppercase border border-status-complete/50 bg-status-complete/15 text-status-complete">
                      3D Cached · {selectedNode.bodyCount} bodies
                    </span>
                  ) : (
                    <span
                      className="px-1.5 py-0.5 text-micro uppercase border"
                      style={{
                        borderColor: "var(--relic-border-strong)",
                        background: "var(--relic-panel relic-hud-frame)",
                        color: "var(--relic-text-dim)",
                      }}
                    >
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

                <div
                  className="grid grid-cols-2 gap-x-2 gap-y-1 text-caption"
                  style={{ color: "var(--relic-text-dim)" }}
                >
                  <div className="truncate">
                    Faction:{" "}
                    <span style={{ color: "var(--relic-text)" }}>
                      {selectedNode.overseenFaction ?? "—"}
                    </span>
                  </div>
                  <div className="truncate">
                    Economy:{" "}
                    <span style={{ color: "var(--relic-text)" }}>
                      {selectedNode.primaryEconomy || "Uncharted"}
                    </span>
                  </div>
                  <div>
                    Pop:{" "}
                    <span style={{ color: "var(--relic-text)" }}>
                      {formatCompactPopulation(selectedNode.population)}
                    </span>
                  </div>
                  <div>
                    Status:{" "}
                    <span style={{ color: "var(--relic-text)" }}>
                      {selectedNode.controlStatus ?? "controlled"}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <p
                className="text-caption font-sans leading-relaxed"
                style={{ color: "var(--relic-text-dim)" }}
              >
                Galactic coordinate origin (0, 0, 0). Reference anchor only; use
                the 3D Distance Ruler to measure ranges from Sol to any YTEC
                system.
              </p>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {!isOriginNode(selectedNode) && (
                <button
                  type="button"
                  disabled={selectedBlockedOffline}
                  onClick={() => void handleEnterSystem(selectedNode)}
                  title={
                    selectedBlockedOffline
                      ? "System bodies are not cached locally while Local-Only Mode is active"
                      : `Enter ${selectedNode.name} in ${mapNav.preferredSystemMap === "orrery2d" ? "2D Orrery" : "3D Map"}`
                  }
                  className="flex-1 min-h-[32px] px-3 py-1.5 border text-caption font-semibold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{
                    background: "var(--relic-elevated)",
                    borderColor: "var(--relic-accent)",
                    color: "var(--relic-accent-hi)",
                  }}
                >
                  <span>
                    {selectedBlockedOffline
                      ? "Not Cached (Local-Only)"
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
                title="Start 3D Distance Ruler measurement from this point"
                className="min-h-[32px] px-2.5 py-1.5 border text-caption uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
                style={{
                  background: "var(--relic-panel relic-hud-frame)",
                  borderColor: "var(--relic-border-strong)",
                  color: "#F5C97B",
                }}
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>Measure</span>
              </button>
            </div>
          </div>

          {/* Search & Accessible System Directory */}
          <div className="p-2.5 border-b shrink-0" style={{ borderColor: "var(--relic-border)" }}>
            <div
              className="flex items-center gap-1.5 px-2 py-1 border"
              style={{
                background: "var(--relic-inset)",
                borderColor: "var(--relic-border)",
              }}
            >
              <Search
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: "var(--relic-text-muted)" }}
              />
              <input
                type="text"
                aria-label="Filter squadron systems"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter system, faction, region…"
                className="w-full bg-transparent text-caption focus:outline-none"
                style={{ color: "var(--relic-text)" }}
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setSearchQuery("")}
                  className="cursor-pointer"
                  style={{ color: "var(--relic-text-muted)" }}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div
            role="listbox"
            aria-label="Plotted galactic systems"
            className="flex-1 min-h-0 overflow-y-auto divide-y"
            style={{ borderColor: "var(--relic-border)" }}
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
                    runtimeRef.current?.focusNode(node.id);
                  }}
                  onDoubleClick={() => {
                    if (!isOriginNode(node)) void handleEnterSystem(node);
                  }}
                  className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  style={{
                    background: isSel ? "var(--relic-elevated)" : "transparent",
                    borderColor: "var(--relic-border)",
                  }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          background: isOriginNode(node)
                            ? "#EDF2FA"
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
                        className="text-caption font-medium truncate"
                        style={{
                          color: isSel
                            ? "var(--relic-accent-hi)"
                            : "var(--relic-text)",
                        }}
                      >
                        {node.name}
                      </span>
                      {isOriginNode(node) && (
                        <span
                          className="text-micro uppercase px-1 border"
                          style={{
                            borderColor: "var(--relic-border-strong)",
                            color: "var(--relic-text-muted)",
                          }}
                        >
                          ORIGIN
                        </span>
                      )}
                      {node.isHome && (
                        <span
                          className="text-micro uppercase px-1 border"
                          style={{
                            borderColor: "var(--relic-accent)",
                            color: "var(--relic-accent-hi)",
                          }}
                        >
                          HOME
                        </span>
                      )}
                      {isAct && !node.isHome && (
                        <span className="text-micro uppercase px-1 border border-status-complete/50 text-status-complete">
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <div
                      className="text-micro truncate mt-0.5"
                      style={{ color: "var(--relic-text-muted)" }}
                    >
                      {isOriginNode(node)
                        ? "(0.00, 0.00, 0.00) · Reference"
                        : `${distanceLy3d(node.posLy, HIP_88323_POS_LY).toFixed(1)} LY from Home${reg ? ` · ${reg.name}` : ""}`}
                    </div>
                  </div>
                  <span
                    className="text-micro shrink-0"
                    style={{
                      color: isOriginNode(node)
                        ? "var(--relic-text-muted)"
                        : node.hydrated
                          ? "#4FB39A"
                          : "var(--relic-text-muted)",
                    }}
                  >
                    {isOriginNode(node)
                      ? "REF"
                      : node.hydrated
                        ? `${node.bodyCount ?? 0}B`
                        : "LAZY"}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Unknown-Coordinates Excluded Notice (D4) */}
          {excludedUnknownCoords.length > 0 && (
            <div
              className="p-2.5 border-t text-micro shrink-0 space-y-1.5"
              style={{
                background: "var(--relic-inset)",
                borderColor: "var(--relic-border)",
                color: "var(--relic-text-dim)",
              }}
            >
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
      </div>
    </div>
  );
}
