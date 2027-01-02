import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  computeGalacticBounds,
  eliteLyToScene,
  SOL_ORIGIN_NODE,
} from "./model";
import {
  ROUTE_COLOR_ACTIVE,
  ROUTE_COLOR_CARRIER,
  ROUTE_COLOR_COMPLETED,
  ROUTE_COLOR_REMAINING,
  type FormalRouteModel,
} from "./routeSystem";
import { PLOTTED_ROUTE_COLOR } from "./routeLayer";
import type {
  GalacticBounds,
  GalacticLink,
  GalacticNode,
  GalaxyCameraState,
} from "./types";
import { disposeObjectTree } from "../../components/map3d/sceneHelpers";
import { createGalacticRegionsOverlay } from "./galacticRegions";
import {
  createRteJumpTrackObject,
  createRteStarCloudObject,
  GalaxyKdTree,
  splitDoubleSingle,
  type GalaxyChartScope,
  type GalaxyRteLens,
  type RteJumpTrackHandle,
  type RteStarCloudHandle,
  type UnpackedJumpTrack,
  type UnpackedStarCloud,
} from "./rteCloud";

export interface GalaxyRteUniformState {
  minEpoch: number;
  maxEpoch: number;
  cursorEpoch: number;
  lensMode: GalaxyRteLens;
  scopeMode: GalaxyChartScope;
  showCloud: boolean;
  showTrack: boolean;
  showRegions: boolean;
}

export interface GalaxySceneVisualState {
  selectedNodeId: string;
  hoveredNodeId: string | null;
  activeSystemAddress: number;
  rulerPoints: readonly [string | null, string | null];
  rulerMode: boolean;
  /** Plan 79: When true, clicking a star/footprint/label smoothly centers the camera on it. */
  centerOnClick?: boolean;
  /** Optional node color resolver (hex integer, e.g. 0x3b9eff). Falls back to default theme/status colors. */
  resolveNodeColorHex?: (
    node: GalacticNode,
    ctx: {
      isActive: boolean;
      isRulerPt: boolean;
      accentHex: number;
      accentHiHex: number;
    }
  ) => number | null;
  /** Optional node visibility predicate (e.g. faction filter in Plan 50). */
  isNodeVisible?: (node: GalacticNode) => boolean;
}

export interface GalaxySceneCallbacks {
  onSelectNode: (nodeId: string) => void;
  onHoverNode: (nodeId: string | null) => void;
  onRulerPick: (nodeId: string) => void;
  onEnterSystem: (node: GalacticNode) => void;
  onPickCloudStar?: (systemAddress: number, posLy: [number, number, number]) => void;
  onCameraChangeEnd: (cam: GalaxyCameraState) => void;
  onContextRestored: () => void;
}

export interface GalaxySceneOptions {
  container: HTMLElement;
  labelsLayer: HTMLElement;
  nodes: readonly GalacticNode[];
  bounds?: GalacticBounds;
  initialCamera?: GalaxyCameraState | null;
  initialTopDown?: boolean;
  /** When true, permanently locks polar angle to top-down X-Z view (used by embeddable cards). */
  lockTopDown?: boolean;
  /** Maximum pooled DOM labels shown at once (default 32; compact cards can pass 10-14). */
  maxLabels?: number;
  /** Interaction mode for embeddable cards (default "full"). */
  interactive?: "full" | "pan_zoom" | "click_only";
  initialVisualState: GalaxySceneVisualState;
  callbacks: GalaxySceneCallbacks;
}

export interface GalaxySceneController {
  fitAll: (instant?: boolean) => void;
  fitColony: (instant?: boolean) => void;
  fitRoute: (
    positionsLy: readonly [number, number, number][],
    instant?: boolean
  ) => void;
  focusNode: (nodeId: string, instant?: boolean) => void;
  focusCoords: (
    posLy: [number, number, number],
    distHint?: number,
    instant?: boolean
  ) => void;
  zoomBy: (factor: number) => void;
  setTopDown: (locked: boolean) => void;
  setVisualState: (next: GalaxySceneVisualState) => void;
  setRoute: (
    links: readonly GalacticLink[],
    hopPositions: readonly [number, number, number][]
  ) => void;
  setFormalRoute: (
    model: FormalRouteModel | null,
    showRoute: boolean,
    showCarrierArcs?: boolean
  ) => void;
  setJumpTrail: (
    segments: readonly [[number, number, number], [number, number, number]][],
    visible: boolean
  ) => void;
  setBridges: (links: readonly GalacticLink[], visible: boolean) => void;
  setRteCloud: (
    cloud: UnpackedStarCloud | null,
    jumps: UnpackedJumpTrack | null
  ) => void;
  setRteUniforms: (next: GalaxyRteUniformState) => void;
  refreshTheme: () => void;
  captureCamera: () => GalaxyCameraState;
  requestRender: (extraDampingFrames?: number) => void;
  dispose: () => void;
}

const DEFAULT_LABEL_POOL_SIZE = 32;
const GLIDE_DURATION_MS = 280;

function isOriginNode(node: GalacticNode): boolean {
  return node.kind === "origin_anchor";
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

function clearGroup(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObjectTree(child);
  }
}

function defaultNodeRadius(node: GalacticNode): number {
  if (isOriginNode(node)) return 1.55;
  if (node.isHome) return 2.25;
  if (node.hasLiveShip || node.kind === "my_ship") return 1.9;
  if (node.kind === "mission_target") return 1.5;
  if (node.kind === "parked_asset") return 1.4;
  if (node.kind === "visited_system") return 0.9;
  if (node.kind === "colony_reach") return 0.95;
  if (node.hydrated) return 1.55;
  return 0.95;
}

/**
 * Pure Three.js scene controller for the Universal Galactic Map (full view + embeddable cards).
 * Uses InstancedMesh for star cores, footprints, hit volumes, and hydrated rings,
 * a fixed-size DOM label pool, in-place route/trail/bridge groups, live theme
 * updates, smooth camera glide (respecting prefers-reduced-motion), and render-on-demand
 * scheduling (0% idle CPU).
 */
export function createGalaxyScene(
  opts: GalaxySceneOptions
): GalaxySceneController {
  const { container, labelsLayer, nodes, callbacks } = opts;
  const bounds = opts.bounds ?? computeGalacticBounds(nodes);
  const labelPoolSize = Math.max(4, Math.min(48, opts.maxLabels ?? DEFAULT_LABEL_POOL_SIZE));
  const lockTopDown = Boolean(opts.lockTopDown);
  const interactive = opts.interactive ?? "full";

  let voidHex = readCssHex("--relic-void", 0x090a0d);
  let accentHex = readCssHex("--relic-accent", 0x3b9eff);
  let accentHiHex = readCssHex("--relic-accent-hi", 0x6cc6ff);
  let borderHex = readCssHex("--relic-border", 0x242936);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(voidHex);

  const initW = Math.max(1, container.clientWidth);
  const initH = Math.max(1, container.clientHeight);
  const span = Math.max(80, bounds.radiusLy * 2.2);

  const camera = new THREE.PerspectiveCamera(45, initW / initH, 0.5, Math.max(span * 16, 180_000));
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH);

  const onContextLost = (ev: Event) => {
    ev.preventDefault();
  };
  const onContextRestored = () => {
    callbacks.onContextRestored();
  };
  renderer.domElement.addEventListener("webglcontextlost", onContextLost);
  renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

  container.innerHTML = "";
  container.appendChild(renderer.domElement);

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !prefersReducedMotion;
  controls.dampingFactor = 0.09;
  controls.minDistance = 8;
  controls.maxDistance = Math.max(span * 5, 95_000);
  controls.maxPolarAngle = Math.PI * 0.92;
  if (interactive === "click_only") {
    controls.enableRotate = false;
    controls.enablePan = false;
    controls.enableZoom = false;
  } else if (interactive === "pan_zoom" || lockTopDown) {
    controls.enableRotate = !lockTopDown;
  }

  let topDownLocked = lockTopDown || Boolean(opts.initialTopDown);
  let visualState: GalaxySceneVisualState = opts.initialVisualState;

  const nodeById = new Map<string, GalacticNode>();
  const scenePosById = new Map<string, THREE.Vector3>();

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    nodeById.set(node.id, node);
    const [sx, sy, sz] = eliteLyToScene(node.posLy, bounds.centroidLy);
    scenePosById.set(node.id, new THREE.Vector3(sx, sy, sz));
  }

  // 1. Horizontal Galactic Reference Plane (Y = 0 centroid plane)
  const gridExtent = Math.max(
    160,
    Math.ceil((bounds.radiusLy * 1.45) / 50) * 50 * 2
  );
  const gridDivs = Math.min(40, Math.max(10, Math.round(gridExtent / 25)));
  const buildGrid = (centerColor: number): THREE.GridHelper => {
    const gh = new THREE.GridHelper(gridExtent, gridDivs, centerColor, 0x161a24);
    const mats = Array.isArray(gh.material) ? gh.material : [gh.material];
    for (const m of mats) {
      m.transparent = true;
      m.opacity = 0.42;
    }
    return gh;
  };
  let gridHelper = buildGrid(borderHex);
  scene.add(gridHelper);

  // 2. Vertical drop-stems (single LineSegments draw call) + Instanced Footprints
  const stemPositions: number[] = [];
  const stemColors: number[] = [];
  const stemColorObj = new THREE.Color();

  for (const node of nodes) {
    const p = scenePosById.get(node.id)!;
    if (Math.abs(p.y) > 0.2) {
      stemPositions.push(p.x, 0, p.z, p.x, p.y, p.z);
      stemColorObj.setHex(
        isOriginNode(node)
          ? 0x9aa3b8
          : node.isHome
            ? accentHiHex
            : node.hasLiveShip || node.kind === "my_ship"
              ? 0x38bdf8
              : node.kind === "colony_reach" || node.kind === "visited_system"
                ? 0x263144
                : 0x3b455e
      );
      stemColors.push(
        stemColorObj.r,
        stemColorObj.g,
        stemColorObj.b,
        stemColorObj.r,
        stemColorObj.g,
        stemColorObj.b
      );
    }
  }

  let stemMat: THREE.LineBasicMaterial | null = null;
  if (stemPositions.length > 0) {
    const stemGeo = new THREE.BufferGeometry();
    stemGeo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(stemPositions, 3)
    );
    stemGeo.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(stemColors, 3)
    );
    stemMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.38,
    });
    scene.add(new THREE.LineSegments(stemGeo, stemMat));
  }

  // Plan 84: Dual-Tier RTE Star Cloud, Jump Track, KD-Tree & 42 Galactic Regions overlay
  const regionsOverlay = createGalacticRegionsOverlay(bounds.centroidLy, borderHex);
  regionsOverlay.visible = false;
  scene.add(regionsOverlay);

  let rteStarCloud: RteStarCloudHandle | null = null;
  let rteJumpTrack: RteJumpTrackHandle | null = null;
  let rteCloudData: UnpackedStarCloud | null = null;
  let rteKdTree: GalaxyKdTree | null = null;
  let rteUniformState: GalaxyRteUniformState = {
    minEpoch: 0,
    maxEpoch: 0,
    cursorEpoch: 0,
    lensMode: "tactical",
    scopeMode: "my_chart",
    showCloud: true,
    showTrack: true,
    showRegions: false,
  };

  const applyRteUniforms = () => {
    const lensIdx =
      rteUniformState.lensMode === "survey_depth"
        ? 1
        : rteUniformState.lensMode === "thermal"
          ? 2
          : rteUniformState.lensMode === "chronology"
            ? 3
            : 0;
    const scopeIdx =
      rteUniformState.scopeMode === "territory"
        ? 0
        : rteUniformState.scopeMode === "ytec_atlas"
          ? 2
          : 1;
    regionsOverlay.visible = rteUniformState.showRegions;
    if (rteStarCloud) {
      rteStarCloud.points.visible = rteUniformState.showCloud;
      rteStarCloud.material.uniforms.uMinEpoch.value = rteUniformState.minEpoch;
      rteStarCloud.material.uniforms.uMaxEpoch.value = rteUniformState.maxEpoch;
      rteStarCloud.material.uniforms.uLensMode.value = lensIdx;
      rteStarCloud.material.uniforms.uScopeMode.value = scopeIdx;
    }
    if (rteJumpTrack) {
      rteJumpTrack.lines.visible =
        rteUniformState.showTrack && rteUniformState.scopeMode !== "territory";
      rteJumpTrack.material.uniforms.uMinEpoch.value = rteUniformState.minEpoch;
      rteJumpTrack.material.uniforms.uMaxEpoch.value = rteUniformState.maxEpoch;
      rteJumpTrack.material.uniforms.uCursorEpoch.value = rteUniformState.cursorEpoch;
    }
  };

  const syncRteCameraUniforms = () => {
    if (!rteStarCloud && !rteJumpTrack) return;
    // Camera true galactic coordinates in Three.js axes (x, y, -z)
    const camGx = camera.position.x + bounds.centroidLy[0];
    const camGy = camera.position.y + bounds.centroidLy[1];
    const camGz = camera.position.z - bounds.centroidLy[2];
    const [xHi, xLo] = splitDoubleSingle(camGx);
    const [yHi, yLo] = splitDoubleSingle(camGy);
    const [zHi, zLo] = splitDoubleSingle(camGz);
    if (rteStarCloud) {
      rteStarCloud.material.uniforms.uCameraHi.value.set(xHi, yHi, zHi);
      rteStarCloud.material.uniforms.uCameraLo.value.set(xLo, yLo, zLo);
    }
    if (rteJumpTrack) {
      rteJumpTrack.material.uniforms.uCameraHi.value.set(xHi, yHi, zHi);
      rteJumpTrack.material.uniforms.uCameraLo.value.set(xLo, yLo, zLo);
    }
  };

  const nodeCount = Math.max(1, nodes.length);
  const dummy = new THREE.Object3D();

  const footprintGeo = new THREE.RingGeometry(0.55, 0.85, 16);
  footprintGeo.rotateX(-Math.PI / 2);
  const footprintMat = new THREE.MeshBasicMaterial({
    color: borderHex,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
  });
  const footprintMesh = new THREE.InstancedMesh(
    footprintGeo,
    footprintMat,
    nodeCount
  );
  footprintMesh.count = nodes.length;
  footprintMesh.frustumCulled = false;

  // 3. Instanced Star Cores + Instanced Invisible Hit Volumes + Instanced Hydrated Rings
  const starGeo = new THREE.SphereGeometry(1, 16, 12);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const starMesh = new THREE.InstancedMesh(starGeo, starMat, nodeCount);
  starMesh.count = nodes.length;
  starMesh.frustumCulled = false;

  const hitGeo = new THREE.SphereGeometry(4.4, 10, 8);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitMesh = new THREE.InstancedMesh(hitGeo, hitMat, nodeCount);
  hitMesh.count = nodes.length;
  hitMesh.frustumCulled = false;

  const ringNodeIndices: number[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const pos = scenePosById.get(node.id)!;

    dummy.position.set(pos.x, 0.02, pos.z);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    footprintMesh.setMatrixAt(i, dummy.matrix);

    const radius = defaultNodeRadius(node);
    dummy.position.copy(pos);
    dummy.scale.setScalar(radius);
    dummy.updateMatrix();
    starMesh.setMatrixAt(i, dummy.matrix);

    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    hitMesh.setMatrixAt(i, dummy.matrix);

    if (
      node.isHome ||
      node.hydrated ||
      (node.missionCount ?? 0) > 0 ||
      (node.squadronPilotNames?.length ?? 0) > 0
    ) {
      ringNodeIndices.push(i);
    }
  }
  footprintMesh.instanceMatrix.needsUpdate = true;
  starMesh.instanceMatrix.needsUpdate = true;
  hitMesh.instanceMatrix.needsUpdate = true;
  scene.add(footprintMesh);
  scene.add(starMesh);
  scene.add(hitMesh);

  let ringMesh: THREE.InstancedMesh | null = null;
  if (ringNodeIndices.length > 0) {
    const ringGeo = new THREE.RingGeometry(1.9, 2.38, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    ringMesh = new THREE.InstancedMesh(
      ringGeo,
      ringMat,
      ringNodeIndices.length
    );
    ringMesh.frustumCulled = false;
    const rc = new THREE.Color();
    for (let r = 0; r < ringNodeIndices.length; r++) {
      const node = nodes[ringNodeIndices[r]];
      const pos = scenePosById.get(node.id)!;
      dummy.position.copy(pos);
      dummy.scale.setScalar(
        node.isHome
          ? 1.8
          : (node.squadronPilotNames?.length ?? 0) > 0
            ? 1.48
            : 1.12
      );
      dummy.updateMatrix();
      ringMesh.setMatrixAt(r, dummy.matrix);
      rc.setHex(
        (node.squadronPilotNames?.length ?? 0) > 0
          ? 0x22c55e
          : node.isHome
            ? accentHiHex
            : (node.missionCount ?? 0) > 0
              ? 0xf5b841
              : 0x4fb39a
      );
      ringMesh.setColorAt(r, rc);
    }
    ringMesh.instanceMatrix.needsUpdate = true;
    if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;
    scene.add(ringMesh);
  }

  // 3b. Live Ship Beacon Marker (always highlights commander's current StarPos)
  const shipBeaconGroup = new THREE.Group();
  const shipInnerRingGeo = new THREE.RingGeometry(2.6, 3.1, 4);
  shipInnerRingGeo.rotateX(-Math.PI / 2);
  const shipInnerRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
  });
  shipBeaconGroup.add(new THREE.Mesh(shipInnerRingGeo, shipInnerRingMat));
  const shipOuterRingGeo = new THREE.RingGeometry(3.8, 4.15, 24);
  shipOuterRingGeo.rotateX(-Math.PI / 2);
  const shipOuterRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
  });
  shipBeaconGroup.add(new THREE.Mesh(shipOuterRingGeo, shipOuterRingMat));
  shipBeaconGroup.visible = false;
  scene.add(shipBeaconGroup);

  // 4. Sol Origin Anchor Glyph + faint Sol -> Home reference axis
  let refLineMat: THREE.LineDashedMaterial | null = null;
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

    const homeNode = nodes.find((n) => n.isHome);
    const homePos = homeNode ? scenePosById.get(homeNode.id) : null;
    if (homePos) {
      const refGeo = new THREE.BufferGeometry().setFromPoints([
        solPos.clone(),
        homePos.clone(),
      ]);
      refLineMat = new THREE.LineDashedMaterial({
        color: accentHex,
        dashSize: 5,
        gapSize: 4,
        transparent: true,
        opacity: 0.35,
      });
      const refLine = new THREE.Line(refGeo, refLineMat);
      refLine.computeLineDistances();
      scene.add(refLine);
    }
  }

  // 5. Dedicated Dynamic Groups (Route, Jump Trail, 15 LY Bridges) updated in place
  const bridgesGroup = new THREE.Group();
  bridgesGroup.visible = false;
  scene.add(bridgesGroup);
  let bridgesMat: THREE.LineBasicMaterial | null = null;
  let lastBridgesSig = "";

  const routeGroup = new THREE.Group();
  scene.add(routeGroup);
  let lastRouteSig = "";

  const trailGroup = new THREE.Group();
  trailGroup.visible = false;
  scene.add(trailGroup);
  let lastTrailSig = "";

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

  // 8. Pooled HTML Projected Labels
  labelsLayer.innerHTML = "";
  const labelPool: HTMLButtonElement[] = [];
  for (let i = 0; i < labelPoolSize; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      "pointer-events-auto absolute top-0 left-0 -translate-x-1/2 -translate-y-full px-1.5 py-0.5 text-caption font-mono-tabular leading-tight border whitespace-nowrap cursor-pointer transition-opacity";
    btn.style.display = "none";
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const id = btn.dataset.nodeId;
      if (!id) return;
      if (visualState.rulerMode) {
        callbacks.onRulerPick(id);
      } else if (visualState.centerOnClick) {
        focusNode(id);
      }
      callbacks.onSelectNode(id);
    });
    btn.addEventListener("dblclick", (ev) => {
      ev.stopPropagation();
      const id = btn.dataset.nodeId;
      if (!id) return;
      const node = nodeById.get(id);
      if (node && !isOriginNode(node)) {
        callbacks.onEnterSystem(node);
      }
    });
    labelsLayer.appendChild(btn);
    labelPool.push(btn);
  }

  const tmpColor = new THREE.Color();

  const applyVisualState = () => {
    const {
      selectedNodeId: selId,
      hoveredNodeId: hovId,
      activeSystemAddress: actAddr,
      rulerPoints: [rA, rB],
      resolveNodeColorHex,
      isNodeVisible,
    } = visualState;

    let shipPos: THREE.Vector3 | null = null;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const pos = scenePosById.get(node.id)!;
      const visible = isNodeVisible ? isNodeVisible(node) : true;
      const isActive =
        node.systemAddress != null && node.systemAddress === actAddr;
      const isRulerPt = node.id === rA || node.id === rB;

      if (visible && (node.hasLiveShip || node.kind === "my_ship")) {
        shipPos = pos;
      }

      const customHex = resolveNodeColorHex?.(node, {
        isActive,
        isRulerPt,
        accentHex,
        accentHiHex,
      });

      let colorHex = 0x7b89a6;
      if (customHex != null) {
        colorHex = customHex;
      } else if (isOriginNode(node)) {
        colorHex = 0xedf2fa;
      } else if (isRulerPt) {
        colorHex = 0xf5c97b;
      } else if (node.hasLiveShip || node.kind === "my_ship") {
        colorHex = 0x38bdf8;
      } else if (node.isHome) {
        colorHex = accentHiHex;
      } else if (isActive) {
        colorHex = 0x4fb39a;
      } else if (node.kind === "mission_target") {
        colorHex = 0xf5b841;
      } else if (node.kind === "parked_asset") {
        colorHex = 0xc084fc;
      } else if (node.kind === "visited_system") {
        colorHex = 0x64748b;
      } else if (node.kind === "colony_reach") {
        colorHex = 0x586b86;
      } else if (node.hydrated) {
        colorHex = 0xe8f3ff;
      }
      tmpColor.setHex(colorHex);
      starMesh.setColorAt(i, tmpColor);

      const scale = visible ? defaultNodeRadius(node) : 0;
      dummy.position.copy(pos);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      starMesh.setMatrixAt(i, dummy.matrix);

      dummy.scale.setScalar(visible ? 1 : 0);
      dummy.updateMatrix();
      hitMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.set(pos.x, 0.02, pos.z);
      dummy.scale.setScalar(visible ? 1 : 0);
      dummy.updateMatrix();
      footprintMesh.setMatrixAt(i, dummy.matrix);
    }

    if (starMesh.instanceColor) starMesh.instanceColor.needsUpdate = true;
    starMesh.instanceMatrix.needsUpdate = true;
    hitMesh.instanceMatrix.needsUpdate = true;
    footprintMesh.instanceMatrix.needsUpdate = true;

    if (shipPos) {
      shipBeaconGroup.visible = true;
      shipBeaconGroup.position.copy(shipPos);
    } else {
      shipBeaconGroup.visible = false;
    }

    if (ringMesh) {
      const rc = new THREE.Color();
      for (let r = 0; r < ringNodeIndices.length; r++) {
        const node = nodes[ringNodeIndices[r]];
        const pos = scenePosById.get(node.id)!;
        const visible = isNodeVisible ? isNodeVisible(node) : true;
        dummy.position.copy(pos);
        dummy.scale.setScalar(
          visible
            ? node.isHome
              ? 1.8
              : (node.squadronPilotNames?.length ?? 0) > 0
                ? 1.48
                : 1.12
            : 0
        );
        dummy.updateMatrix();
        ringMesh.setMatrixAt(r, dummy.matrix);
        rc.setHex(
          (node.squadronPilotNames?.length ?? 0) > 0
            ? 0x22c55e
            : node.isHome
              ? accentHiHex
              : (node.missionCount ?? 0) > 0
                ? 0xf5b841
                : 0x4fb39a
        );
        ringMesh.setColorAt(r, rc);
      }
      ringMesh.instanceMatrix.needsUpdate = true;
      if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;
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
    const {
      selectedNodeId: selId,
      hoveredNodeId: hovId,
      activeSystemAddress: actAddr,
      rulerPoints: [rA, rB],
      isNodeVisible,
    } = visualState;

    type Candidate = {
      node: GalacticNode;
      labelText: string;
      sx: number;
      sy: number;
      estW: number;
      priority: number;
      always: boolean;
    };
    const candidates: Candidate[] = [];

    for (const node of nodes) {
      if (isNodeVisible && !isNodeVisible(node)) continue;
      const isSel = node.id === selId;
      const isHov = node.id === hovId;
      const isAct =
        node.systemAddress != null && node.systemAddress === actAddr;
      const isRuler = node.id === rA || node.id === rB;
      const isShip = Boolean(node.hasLiveShip || node.kind === "my_ship");
      const always =
        isOriginNode(node) ||
        node.isHome ||
        isShip ||
        isSel ||
        isHov ||
        isAct ||
        isRuler;

      const showDynamic =
        node.kind === "colony_reach" || node.kind === "visited_system"
          ? camDist < span * 0.32
          : camDist < span * 0.65 || (node.hydrated && camDist < span * 0.95);
      if (!always && !showDynamic) continue;

      const scenePos = scenePosById.get(node.id)!;
      projVec.copy(scenePos).project(camera);
      if (projVec.z < -1 || projVec.z > 1) continue;

      const sx = (projVec.x * 0.5 + 0.5) * w;
      const sy = (-projVec.y * 0.5 + 0.5) * h;
      if (sx < -40 || sx > w + 40 || sy < -10 || sy > h + 30) continue;

      const labelText = isOriginNode(node)
        ? "SOL · ORIGIN (0, 0, 0)"
        : isShip
          ? `${node.name} · YOU`
          : node.isHome
            ? `${node.name} · HOME`
            : node.name;

      let priority = 10;
      if (isSel) priority = 105;
      else if (isShip) priority = 100;
      else if (isHov) priority = 95;
      else if (isRuler) priority = 90;
      else if (node.isHome) priority = 85;
      else if (isOriginNode(node)) priority = 80;
      else if (isAct) priority = 75;
      else if ((node.missionCount ?? 0) > 0) priority = 60;
      else if (node.hydrated) priority = 40;
      else if (node.kind === "colony_reach" || node.kind === "visited_system") priority = 5;

      candidates.push({
        node,
        labelText,
        sx,
        sy: sy - 10,
        estW: Math.max(58, labelText.length * 7 + 14),
        priority,
        always,
      });
    }

    candidates.sort((a, b) => b.priority - a.priority);
    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    let poolIdx = 0;

    for (const c of candidates) {
      if (poolIdx >= labelPoolSize) break;
      const halfW = c.estW / 2;
      const box = {
        x1: c.sx - halfW - 3,
        y1: c.sy - 22,
        x2: c.sx + halfW + 3,
        y2: c.sy + 2,
      };
      const overlaps = placed.some(
        (p) =>
          !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2)
      );
      if (overlaps && !c.always) continue;
      placed.push(box);

      const el = labelPool[poolIdx++];
      const isSel = c.node.id === selId;
      const isOrigin = isOriginNode(c.node);
      const isHome = c.node.isHome;
      const isShip = Boolean(c.node.hasLiveShip || c.node.kind === "my_ship");
      el.dataset.nodeId = c.node.id;
      if (el.textContent !== c.labelText) el.textContent = c.labelText;
      el.style.display = "block";
      el.style.transform = `translate3d(${Math.round(c.sx)}px, ${Math.round(c.sy)}px, 0) translate(-50%, -100%)`;
      el.style.background = isSel
        ? "var(--relic-elevated)"
        : "color-mix(in srgb, var(--relic-panel) 88%, transparent)";
      el.style.borderColor = isSel
        ? "var(--relic-accent)"
        : isShip
          ? "#38BDF8"
          : isHome
            ? "var(--relic-accent-hi)"
            : isOrigin
              ? "var(--relic-text)"
              : "var(--relic-border)";
      el.style.color =
        isSel || isHome
          ? "var(--relic-accent-hi)"
          : isShip
            ? "#38BDF8"
            : isOrigin
              ? "var(--relic-text)"
              : "var(--relic-text-dim)";
    }

    for (let i = poolIdx; i < labelPoolSize; i++) {
      labelPool[i].style.display = "none";
      delete labelPool[i].dataset.nodeId;
    }
  };

  // Smooth Camera Glide State (zero idle CPU once complete; instant when reduced-motion is ON)
  interface CameraGlide {
    startMs: number;
    durationMs: number;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
  }
  let activeGlide: CameraGlide | null = null;

  let rafId: number | null = null;
  let dampingTicksLeft = 0;

  const renderFrame = (nowMs: number) => {
    rafId = null;
    let glideActive = false;

    if (activeGlide) {
      const elapsed = nowMs - activeGlide.startMs;
      const rawT = Math.min(1, Math.max(0, elapsed / activeGlide.durationMs));
      const eased = 1 - Math.pow(1 - rawT, 3);
      controls.target.lerpVectors(activeGlide.fromTarget, activeGlide.toTarget, eased);
      camera.position.lerpVectors(activeGlide.fromPos, activeGlide.toPos, eased);
      if (rawT >= 1) {
        activeGlide = null;
        callbacks.onCameraChangeEnd(captureCamera());
      } else {
        glideActive = true;
      }
    }

    const moved = controls.update();
    // Adaptive LOD: fade vertical drop-stems smoothly above 2,500 LY Galactic zoom
    if (stemMat) {
      const camDist = camera.position.distanceTo(controls.target);
      const fade = camDist > 2500 ? Math.max(0, 1 - (camDist - 2500) / 3000) : 1;
      stemMat.opacity = 0.38 * fade;
    }
    syncRteCameraUniforms();
    applyVisualState();
    renderer.render(scene, camera);
    projectLabels();

    if (glideActive || moved || dampingTicksLeft > 0) {
      if (!moved && !glideActive) {
        dampingTicksLeft = Math.max(0, dampingTicksLeft - 1);
      }
      rafId = requestAnimationFrame(renderFrame);
    }
  };

  const requestRender = (extraDampingFrames = 0) => {
    dampingTicksLeft = Math.max(
      dampingTicksLeft,
      prefersReducedMotion ? 0 : extraDampingFrames
    );
    if (rafId === null) {
      rafId = requestAnimationFrame(renderFrame);
    }
  };

  const moveCameraTo = (
    nextTarget: THREE.Vector3,
    nextPos: THREE.Vector3,
    instant = false
  ) => {
    if (instant || prefersReducedMotion) {
      activeGlide = null;
      controls.target.copy(nextTarget);
      camera.position.copy(nextPos);
      controls.update();
      requestRender(2);
      return;
    }
    activeGlide = {
      startMs: performance.now(),
      durationMs: GLIDE_DURATION_MS,
      fromTarget: controls.target.clone(),
      toTarget: nextTarget.clone(),
      fromPos: camera.position.clone(),
      toPos: nextPos.clone(),
    };
    requestRender();
  };

  const setTopDown = (locked: boolean) => {
    const effective = lockTopDown || locked;
    topDownLocked = effective;
    activeGlide = null;
    if (effective) {
      const dist = Math.max(20, camera.position.distanceTo(controls.target));
      camera.position.set(
        controls.target.x,
        controls.target.y + dist,
        controls.target.z + 0.01
      );
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = 0.002;
      controls.enableRotate = false;
    } else {
      controls.minPolarAngle = 0.05;
      controls.maxPolarAngle = Math.PI * 0.92;
      controls.enableRotate = interactive === "full";
      if (
        Math.abs(camera.position.z - controls.target.z) < 0.5 &&
        Math.abs(camera.position.x - controls.target.x) < 0.5
      ) {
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

  const cameraPosForTarget = (target: THREE.Vector3, dist: number): THREE.Vector3 => {
    if (topDownLocked) {
      return new THREE.Vector3(target.x, target.y + dist, target.z + 0.01);
    }
    return new THREE.Vector3(
      target.x + dist * 0.44,
      target.y + dist * 0.56,
      target.z + dist * 0.7
    );
  };

  const fitAll = (instant = false) => {
    const dist = Math.max(90, bounds.radiusLy * 2.15);
    const target = new THREE.Vector3(0, 0, 0);
    moveCameraTo(target, cameraPosForTarget(target, dist), instant);
  };

  const fitColony = (instant = false) => {
    const colonyNodes = nodes.filter(
      (n) => n.kind === "squadron_system"
    );
    if (colonyNodes.length === 0) {
      fitAll(instant);
      return;
    }
    const home = colonyNodes.find((n) => n.isHome) ?? colonyNodes[0];
    const anchorPos = scenePosById.get(home.id) ?? new THREE.Vector3();
    const dists = colonyNodes
      .map((n) => scenePosById.get(n.id)!.distanceTo(anchorPos))
      .sort((a, b) => a - b);
    const p90Idx = Math.min(dists.length - 1, Math.floor(dists.length * 0.9));
    const clusterRadius = Math.max(18, dists[p90Idx] ?? 24);
    const inCluster = colonyNodes.filter(
      (n) => scenePosById.get(n.id)!.distanceTo(anchorPos) <= clusterRadius * 1.15
    );
    const center = new THREE.Vector3();
    for (const n of inCluster) {
      center.add(scenePosById.get(n.id)!);
    }
    if (inCluster.length > 0) center.divideScalar(inCluster.length);

    const dist = Math.max(38, clusterRadius * 2.35);
    moveCameraTo(center, cameraPosForTarget(center, dist), instant);
  };

  const fitRoute = (
    positionsLy: readonly [number, number, number][],
    instant = false
  ) => {
    if (positionsLy.length === 0) {
      fitColony(instant);
      return;
    }
    const pts = positionsLy.map((p) => {
      const [x, y, z] = eliteLyToScene(p, bounds.centroidLy);
      return new THREE.Vector3(x, y, z);
    });
    const center = new THREE.Vector3();
    for (const p of pts) center.add(p);
    center.divideScalar(pts.length);
    let maxR = 16;
    for (const p of pts) {
      const d = p.distanceTo(center);
      if (d > maxR) maxR = d;
    }
    const dist = Math.max(36, maxR * 2.4);
    moveCameraTo(center, cameraPosForTarget(center, dist), instant);
  };

  const focusCoords = (
    posLy: [number, number, number],
    distHint?: number,
    instant = false
  ) => {
    const [sx, sy, sz] = eliteLyToScene(posLy, bounds.centroidLy);
    const p = new THREE.Vector3(sx, sy, sz);
    const curOffset = camera.position.clone().sub(controls.target);
    const targetDist =
      distHint ?? Math.min(curOffset.length(), Math.max(36, bounds.radiusLy * 0.55));
    const nextPos = topDownLocked
      ? new THREE.Vector3(p.x, p.y + targetDist, p.z + 0.01)
      : (() => {
          const dir = curOffset.lengthSq() < 1
            ? new THREE.Vector3(0.45, 0.56, 0.7)
            : curOffset.clone();
          dir.normalize().multiplyScalar(targetDist);
          return p.clone().add(dir);
        })();
    moveCameraTo(p, nextPos, instant);
  };

  const focusNode = (nodeId: string, instant = false) => {
    const node = nodeById.get(nodeId);
    if (!node) return;
    focusCoords(node.posLy, undefined, instant);
  };

  const zoomBy = (factor: number) => {
    activeGlide = null;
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
    topDownLocked,
  });

  const setRoute = (
    links: readonly GalacticLink[],
    hopPositions: readonly [number, number, number][]
  ) => {
    const sig = JSON.stringify([
      "legacy",
      links.map((l) => [l.fromPosLy, l.toPosLy, l.colorHex ?? null]),
      hopPositions,
    ]);
    if (sig === lastRouteSig) return;
    lastRouteSig = sig;
    clearGroup(routeGroup);

    if (links.length > 0) {
      const rPos: number[] = [];
      for (const link of links) {
        const [ax, ay, az] = eliteLyToScene(link.fromPosLy, bounds.centroidLy);
        const [bx, by, bz] = eliteLyToScene(link.toPosLy, bounds.centroidLy);
        rPos.push(ax, ay, az, bx, by, bz);
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute("position", new THREE.Float32BufferAttribute(rPos, 3));
      const rMat = new THREE.LineBasicMaterial({
        color: parseColorHex(
          links[0].colorHex,
          parseColorHex(PLOTTED_ROUTE_COLOR, 0xf0b44d)
        ),
        transparent: true,
        opacity: links[0].opacity ?? 0.85,
      });
      routeGroup.add(new THREE.LineSegments(rGeo, rMat));
    }

    if (hopPositions.length > 0) {
      const hPos: number[] = [];
      for (const pos of hopPositions) {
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
      routeGroup.add(new THREE.Points(hGeo, hMat));
    }
    requestRender();
  };

  /** Plan 79: Formalized multi-segment route + per-hop fuel-class markers + scheduled carrier jump arcs. */
  const setFormalRoute = (
    model: FormalRouteModel | null,
    showRoute: boolean,
    showCarrierArcs = true
  ) => {
    const sig = JSON.stringify([
      "formal",
      showRoute,
      showCarrierArcs,
      model?.active ?? false,
      model?.currentHopIndex ?? 0,
      model?.hops.map((h) => [h.systemAddress, h.colorHex]),
      model?.carrierJumpArcs.map((a) => [a.carrierId, a.fromPosLy, a.toPosLy]),
    ]);
    if (sig === lastRouteSig) return;
    lastRouteSig = sig;
    clearGroup(routeGroup);
    if (!model) {
      requestRender();
      return;
    }

    const addSegments = (
      legs: readonly { fromPosLy: [number, number, number]; toPosLy: [number, number, number] }[],
      colorHex: string,
      opacity: number,
      dashed = false
    ) => {
      if (legs.length === 0) return;
      const positions: number[] = [];
      for (const leg of legs) {
        const [ax, ay, az] = eliteLyToScene(leg.fromPosLy, bounds.centroidLy);
        const [bx, by, bz] = eliteLyToScene(leg.toPosLy, bounds.centroidLy);
        positions.push(ax, ay, az, bx, by, bz);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      if (dashed) {
        const mat = new THREE.LineDashedMaterial({
          color: parseColorHex(colorHex, 0xf0b44d),
          dashSize: 3.5,
          gapSize: 2.5,
          transparent: true,
          opacity,
        });
        const seg = new THREE.LineSegments(geo, mat);
        seg.computeLineDistances();
        routeGroup.add(seg);
      } else {
        const mat = new THREE.LineBasicMaterial({
          color: parseColorHex(colorHex, 0xf0b44d),
          transparent: true,
          opacity,
        });
        routeGroup.add(new THREE.LineSegments(geo, mat));
      }
    };

    if (showRoute && model.active) {
      addSegments(model.completedLegs, ROUTE_COLOR_COMPLETED, 0.45, true);
      if (model.activeLeg) {
        addSegments([model.activeLeg], ROUTE_COLOR_ACTIVE, 0.98, false);
      }
      addSegments(model.remainingLegs, ROUTE_COLOR_REMAINING, 0.88, false);

      if (model.hops.length > 0) {
        const hPos: number[] = [];
        const hColors: number[] = [];
        const hc = new THREE.Color();
        for (const hop of model.hops) {
          const [hx, hy, hz] = eliteLyToScene(hop.posLy, bounds.centroidLy);
          hPos.push(hx, hy, hz);
          hc.setHex(
            hop.status === "completed"
              ? parseColorHex(ROUTE_COLOR_COMPLETED, 0x56647e)
              : hop.status === "next"
                ? parseColorHex(ROUTE_COLOR_ACTIVE, 0x6cc6ff)
                : parseColorHex(hop.colorHex, 0xf0b44d)
          );
          hColors.push(hc.r, hc.g, hc.b);
        }
        const hGeo = new THREE.BufferGeometry();
        hGeo.setAttribute("position", new THREE.Float32BufferAttribute(hPos, 3));
        hGeo.setAttribute("color", new THREE.Float32BufferAttribute(hColors, 3));
        const hMat = new THREE.PointsMaterial({
          vertexColors: true,
          size: 7,
          sizeAttenuation: false,
          transparent: true,
          opacity: 0.95,
        });
        routeGroup.add(new THREE.Points(hGeo, hMat));
      }
    }

    if (showCarrierArcs && model.carrierJumpArcs.length > 0) {
      addSegments(model.carrierJumpArcs, ROUTE_COLOR_CARRIER, 0.82, true);
    }

    requestRender();
  };

  const setJumpTrail = (
    segments: readonly [[number, number, number], [number, number, number]][],
    visible: boolean
  ) => {
    trailGroup.visible = visible;
    if (!visible) {
      requestRender();
      return;
    }
    const sig = `${segments.length}:${segments[0]?.[0]?.[0] ?? 0}:${segments[segments.length - 1]?.[1]?.[0] ?? 0}`;
    if (sig !== lastTrailSig) {
      lastTrailSig = sig;
      clearGroup(trailGroup);
      if (segments.length > 0) {
        const pos: number[] = [];
        for (const [a, b] of segments) {
          const [ax, ay, az] = eliteLyToScene(a, bounds.centroidLy);
          const [bx, by, bz] = eliteLyToScene(b, bounds.centroidLy);
          pos.push(ax, ay, az, bx, by, bz);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        const mat = new THREE.LineBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.42,
        });
        trailGroup.add(new THREE.LineSegments(geo, mat));
      }
    }
    requestRender();
  };

  const setBridges = (links: readonly GalacticLink[], visible: boolean) => {
    bridgesGroup.visible = visible;
    if (!visible) {
      requestRender();
      return;
    }
    const sig = `${links.length}:${links[0]?.id ?? ""}:${links[links.length - 1]?.id ?? ""}`;
    if (sig !== lastBridgesSig) {
      lastBridgesSig = sig;
      clearGroup(bridgesGroup);
      bridgesMat = null;
      if (links.length > 0) {
        const bPos: number[] = [];
        for (const link of links) {
          const [ax, ay, az] = eliteLyToScene(link.fromPosLy, bounds.centroidLy);
          const [bx, by, bz] = eliteLyToScene(link.toPosLy, bounds.centroidLy);
          bPos.push(ax, ay, az, bx, by, bz);
        }
        if (bPos.length > 0) {
          const bGeo = new THREE.BufferGeometry();
          bGeo.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(bPos, 3)
          );
          bridgesMat = new THREE.LineBasicMaterial({
            color: accentHex,
            transparent: true,
            opacity: 0.28,
          });
          bridgesGroup.add(new THREE.LineSegments(bGeo, bridgesMat));
        }
      }
    }
    requestRender();
  };

  const refreshTheme = () => {
    const nextVoid = readCssHex("--relic-void", 0x090a0d);
    const nextAccent = readCssHex("--relic-accent", 0x3b9eff);
    const nextAccentHi = readCssHex("--relic-accent-hi", 0x6cc6ff);
    const nextBorder = readCssHex("--relic-border", 0x242936);
    if (
      nextVoid === voidHex &&
      nextAccent === accentHex &&
      nextAccentHi === accentHiHex &&
      nextBorder === borderHex
    ) {
      return;
    }
    voidHex = nextVoid;
    accentHex = nextAccent;
    accentHiHex = nextAccentHi;
    borderHex = nextBorder;

    scene.background = new THREE.Color(voidHex);
    selReticleMat.color.setHex(accentHiHex);
    footprintMat.color.setHex(borderHex);
    if (refLineMat) refLineMat.color.setHex(accentHex);
    if (bridgesMat) bridgesMat.color.setHex(accentHex);

    scene.remove(gridHelper);
    disposeObjectTree(gridHelper);
    gridHelper = buildGrid(borderHex);
    scene.add(gridHelper);

    requestRender();
  };

  const themeObserver =
    typeof MutationObserver !== "undefined"
      ? new MutationObserver(() => refreshTheme())
      : null;
  themeObserver?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [
      "class",
      "style",
      "data-ui-palette",
      "data-relic-theme",
      "data-theme",
    ],
  });

  // Initial camera placement
  if (opts.initialCamera && !lockTopDown) {
    camera.position.set(...opts.initialCamera.position);
    controls.target.set(...opts.initialCamera.target);
    if (opts.initialCamera.topDownLocked) {
      topDownLocked = true;
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = 0.002;
      controls.enableRotate = false;
    }
    controls.update();
  } else {
    if (topDownLocked) {
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = 0.002;
      controls.enableRotate = false;
    }
    fitAll(true);
  }

  const onControlsStart = () => {
    activeGlide = null;
  };
  const onControlsChange = () => requestRender(2);
  const onControlsEnd = () => callbacks.onCameraChangeEnd(captureCamera());
  controls.addEventListener("start", onControlsStart);
  controls.addEventListener("change", onControlsChange);
  controls.addEventListener("end", onControlsEnd);

  // Raycasting against InstancedMeshes (hitMesh + footprintMesh) with >5px drag suppression
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const pickTargets: THREE.Object3D[] = [hitMesh, footprintMesh];
  let downPos = { x: 0, y: 0 };

  const pickNodeAt = (ev: MouseEvent): GalacticNode | null => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pickTargets, false);
    for (const h of hits) {
      if (h.instanceId != null && h.instanceId >= 0 && h.instanceId < nodes.length) {
        const node = nodes[h.instanceId];
        if (!visualState.isNodeVisible || visualState.isNodeVisible(node)) {
          return node;
        }
      }
    }
    return null;
  };

  let lastHoveredId: string | null = visualState.hoveredNodeId;
  const onPointerDown = (ev: PointerEvent) => {
    downPos = { x: ev.clientX, y: ev.clientY };
  };
  const onPointerMove = (ev: PointerEvent) => {
    if (ev.buttons !== 0) return;
    const hit = pickNodeAt(ev);
    const nextId = hit?.id ?? null;
    if (nextId !== lastHoveredId) {
      lastHoveredId = nextId;
      visualState = { ...visualState, hoveredNodeId: nextId };
      callbacks.onHoverNode(nextId);
      renderer.domElement.style.cursor = nextId ? "pointer" : interactive === "click_only" ? "default" : "grab";
      requestRender();
    }
  };
  const onClick = (ev: MouseEvent) => {
    const moved = Math.hypot(ev.clientX - downPos.x, ev.clientY - downPos.y);
    if (moved > 5) return;
    const hit = pickNodeAt(ev);
    if (!hit) {
      // Fallback: sub-millisecond KD-tree picking on RTE background star cloud
      if (rteKdTree && rteCloudData && rteUniformState.showCloud && callbacks.onPickCloudStar) {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const ox = raycaster.ray.origin.x + bounds.centroidLy[0];
          const oy = raycaster.ray.origin.y + bounds.centroidLy[1];
          const oz = raycaster.ray.origin.z - bounds.centroidLy[2];
          const d = raycaster.ray.direction;
          const idx = rteKdTree.pickRay(ox, oy, oz, d.x, d.y, d.z, 0.02);
          if (idx >= 0 && idx < rteCloudData.count) {
            const addr = rteCloudData.systemAddresses[idx];
            const posLy: [number, number, number] = [
              rteCloudData.positionsF64[idx * 3],
              rteCloudData.positionsF64[idx * 3 + 1],
              rteCloudData.positionsF64[idx * 3 + 2],
            ];
            if (visualState.centerOnClick) {
              focusCoords(posLy);
            }
            callbacks.onPickCloudStar(addr, posLy);
          }
        }
      }
      return;
    }
    if (visualState.rulerMode) {
      callbacks.onRulerPick(hit.id);
    } else if (visualState.centerOnClick) {
      focusNode(hit.id);
    }
    callbacks.onSelectNode(hit.id);
  };
  const onDblClick = (ev: MouseEvent) => {
    const hit = pickNodeAt(ev);
    if (!hit) {
      // Fallback: sub-millisecond KD-tree picking on RTE background star cloud
      if (rteKdTree && rteCloudData && rteUniformState.showCloud && callbacks.onPickCloudStar) {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const ox = raycaster.ray.origin.x + bounds.centroidLy[0];
          const oy = raycaster.ray.origin.y + bounds.centroidLy[1];
          const oz = raycaster.ray.origin.z - bounds.centroidLy[2];
          const d = raycaster.ray.direction;
          const idx = rteKdTree.pickRay(ox, oy, oz, d.x, d.y, d.z, 0.02);
          if (idx >= 0 && idx < rteCloudData.count) {
            const addr = rteCloudData.systemAddresses[idx];
            const posLy: [number, number, number] = [
              rteCloudData.positionsF64[idx * 3],
              rteCloudData.positionsF64[idx * 3 + 1],
              rteCloudData.positionsF64[idx * 3 + 2],
            ];
            if (visualState.centerOnClick) {
              focusCoords(posLy);
            }
            callbacks.onPickCloudStar(addr, posLy);
          }
        }
      }
      return;
    }
    callbacks.onSelectNode(hit.id);
    if (!isOriginNode(hit)) {
      callbacks.onEnterSystem(hit);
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

  const onBridgeRedraw = () => requestRender(2);
  window.addEventListener("ai-relic:redraw-webgl", onBridgeRedraw);

  // Plan 84: Scale-adaptive WASD + Q/E free-flight camera pan
  const fwdVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const deltaVec = new THREE.Vector3();
  const onKeyDown = (ev: KeyboardEvent) => {
    if (interactive === "click_only") return;
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (ev.target as HTMLElement | null)?.isContentEditable) {
      return;
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const k = ev.key.toLowerCase();
    if (k !== "w" && k !== "a" && k !== "s" && k !== "d" && k !== "q" && k !== "e") return;
    const camDist = Math.max(4, camera.position.distanceTo(controls.target));
    const step = camDist * 0.09;
    camera.getWorldDirection(fwdVec);
    fwdVec.y = 0;
    if (fwdVec.lengthSq() < 1e-6) fwdVec.set(0, 0, -1);
    fwdVec.normalize();
    rightVec.crossVectors(fwdVec, upVec).normalize();
    deltaVec.set(0, 0, 0);
    if (k === "w") deltaVec.addScaledVector(fwdVec, step);
    else if (k === "s") deltaVec.addScaledVector(fwdVec, -step);
    else if (k === "d") deltaVec.addScaledVector(rightVec, step);
    else if (k === "a") deltaVec.addScaledVector(rightVec, -step);
    else if (k === "e") deltaVec.y += step * 0.7;
    else if (k === "q") deltaVec.y -= step * 0.7;
    activeGlide = null;
    camera.position.add(deltaVec);
    controls.target.add(deltaVec);
    controls.update();
    requestRender(2);
  };
  if (interactive === "full") {
    window.addEventListener("keydown", onKeyDown);
  }

  const setRteCloud = (
    cloud: UnpackedStarCloud | null,
    jumps: UnpackedJumpTrack | null
  ) => {
    if (rteStarCloud) {
      scene.remove(rteStarCloud.points);
      rteStarCloud.dispose();
      rteStarCloud = null;
    }
    if (rteJumpTrack) {
      scene.remove(rteJumpTrack.lines);
      rteJumpTrack.dispose();
      rteJumpTrack = null;
    }
    rteCloudData = cloud;
    rteKdTree = cloud && cloud.count > 0 ? new GalaxyKdTree(cloud.positionsF64) : null;
    if (cloud && cloud.count > 0) {
      rteStarCloud = createRteStarCloudObject(
        cloud,
        Math.min(window.devicePixelRatio || 1, 2)
      );
      scene.add(rteStarCloud.points);
      if (jumps && jumps.count > 0) {
        rteJumpTrack = createRteJumpTrackObject(cloud, jumps);
        scene.add(rteJumpTrack.lines);
      }
    }
    applyRteUniforms();
    requestRender(2);
  };

  const setRteUniforms = (next: GalaxyRteUniformState) => {
    rteUniformState = next;
    applyRteUniforms();
    requestRender();
  };

  requestRender(2);

  return {
    fitAll,
    fitColony,
    fitRoute,
    focusNode,
    focusCoords,
    zoomBy,
    setTopDown,
    setVisualState(next) {
      visualState = next;
      lastHoveredId = next.hoveredNodeId;
      requestRender();
    },
    setRoute,
    setFormalRoute,
    setJumpTrail,
    setBridges,
    setRteCloud,
    setRteUniforms,
    refreshTheme,
    captureCamera,
    requestRender,
    dispose() {
      themeObserver?.disconnect();
      window.removeEventListener("ai-relic:redraw-webgl", onBridgeRedraw);
      if (interactive === "full") {
        window.removeEventListener("keydown", onKeyDown);
      }
      if (rteStarCloud) {
        scene.remove(rteStarCloud.points);
        rteStarCloud.dispose();
        rteStarCloud = null;
      }
      if (rteJumpTrack) {
        scene.remove(rteJumpTrack.lines);
        rteJumpTrack.dispose();
        rteJumpTrack = null;
      }
      callbacks.onCameraChangeEnd(captureCamera());
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener("start", onControlsStart);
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
    },
  };
}
