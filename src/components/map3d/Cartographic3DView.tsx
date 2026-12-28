import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  Box,
  Flag,
  Flame,
  GitCommitVertical,
  Grid3x3,
  Layers,
  Magnet,
  Maximize2,
  Minimize2,
  Navigation,
  Swords,
  Tag,
} from "lucide-react";
import {
  bodyMassKg,
  computeLagrangePoints3D,
  evaluateSpacetimeWell,
  HIP_88323_LAGRANGE_PAIRS,
  spacetimeDragColorRgb,
  type GravityPotentialSource,
} from "../../lib/orbital/gravity";
import { summarizeSystemBgsStates } from "../../lib/status/factionsEconomy";
import {
  kelvinToRgb,
  thermalRampRgb,
} from "../../lib/orbital/blackbody";
import {
  orbitalSpeedMps,
  propagateSystemAtEpoch,
  sampleLocalOrbitMeters,
  type Vec3,
} from "../../lib/orbital/kepler";
import { stripSystemPrefix } from "../../lib/orbital/orreryLayout";
import {
  evaluatePilotTrack,
  projectPilotToCompressedScene,
} from "../../lib/orbital/kinematics";
import {
  buildCompressedLayout,
  floatingOriginFloat32,
  propagateCompressedPositions,
  sampleCompressedOrbit,
} from "../../lib/orbital/projection";
import {
  buildObservedAssetsIndex,
  stripConstructionPrefix,
} from "../../lib/trailblazers/planner";
import { reportRenderFps } from "../../lib/telemetry/appContext";
import type { SystemBody } from "../../lib/types";
import {
  useAppStore,
  type CameraFocusPreset,
} from "../../store/appStore";
import { BodyInspector } from "./BodyInspector";
import { MapScaleBreadcrumb } from "../galaxy/MapScaleBreadcrumb";
import {
  createAdaptiveGridMesh,
  createStarGlowTexture,
  disposeObjectTree,
  getPlanetColorHex,
  OrientationCubeIcon,
  type CameraAnglePreset,
} from "./sceneHelpers";
import { TimeController } from "./TimeController";
import { SystemSwitchOverlay } from "./SystemSwitchOverlay";

const TRUE_SCALE_METERS_PER_UNIT = 1e6; // 1 scene unit = 1,000 km (so C 4 a = 0.638 units, Star A = 1,589 units, 30k LS = 9,000,000 units)

interface BodySceneHandle {
  body: SystemBody;
  group: THREE.Group;
  carrierGroup: THREE.Group;
  depotGroup: THREE.Group;
  meshRadius: number;
  hostExtent: number;
  pickMesh: THREE.Mesh;
  orbitLine: THREE.Line | null;
  orbitMaterial: THREE.LineBasicMaterial | null;
  stemLine: THREE.Line | null;
  stemPositions: Float32Array | null;
}

export interface Cartographic3DViewProps {
  /** Compact embedded mode for Construction -> Planning (hides BodyInspector, TimeController, and bottom HUD pills). */
  embedded?: boolean;
  /** Optional callback fired whenever a body is clicked in the 3D scene or label layer. */
  onSelectBody?: (bodyId: number) => void;
}

export function Cartographic3DView({
  embedded = false,
  onSelectBody,
}: Cartographic3DViewProps = {}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);
  // Plan 38: the WebGL renderer + canvas live for the whole component lifetime,
  // not per system, so switching systems never rebuilds the WebGL context.
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const [rendererEpoch, setRendererEpoch] = useState(0);
  const [emptySystemNotice, setEmptySystemNotice] = useState<string | null>(null);
  const onSelectBodyRef = useRef(onSelectBody);
  onSelectBodyRef.current = onSelectBody;

  const snapshot = useAppStore((s) => s.snapshot);
  const catalog = useAppStore((s) => s.catalog);
  const selectedBodyId = useAppStore((s) => s.selectedBodyId);
  const projectionMode = useAppStore((s) => s.projectionMode);
  const cameraMode = useAppStore((s) => s.cameraMode);
  const showDropStems = useAppStore((s) => s.showDropStems);
  const showThermalVelocity = useAppStore((s) => s.showThermalVelocity);
  const showLabels = useAppStore((s) => s.showLabels);
  const showGrid = useAppStore((s) => s.showGrid);
  const showPilots = useAppStore((s) => s.showPilots);
  const followingOwnShip = useAppStore((s) => s.followingOwnShip);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const gridOpacity = useAppStore((s) => s.gridOpacity);
  const focusRequest = useAppStore((s) => s.focusRequest);
  const activeLayer = useAppStore((s) => s.activeLayer);
  const transitionPhase = useAppStore((s) => s.systemTransition.phase);

  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setProjectionMode = useAppStore((s) => s.setProjectionMode);
  const setCameraMode = useAppStore((s) => s.setCameraMode);
  const setShowDropStems = useAppStore((s) => s.setShowDropStems);
  const setShowThermalVelocity = useAppStore((s) => s.setShowThermalVelocity);
  const setShowLabels = useAppStore((s) => s.setShowLabels);
  const setShowGrid = useAppStore((s) => s.setShowGrid);
  const setShowPilots = useAppStore((s) => s.setShowPilots);
  const setFollowingOwnShip = useAppStore((s) => s.setFollowingOwnShip);
  const setGridOpacity = useAppStore((s) => s.setGridOpacity);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);

  const [showGravityWells, setShowGravityWells] = useState(false);
  const showGravityWellsRef = useRef(showGravityWells);
  showGravityWellsRef.current = showGravityWells;

  const bgsSummary = useMemo(
    () => summarizeSystemBgsStates(snapshot?.systemBgs),
    [snapshot?.systemBgs]
  );

  const activeSystemAddress = snapshot?.systemAddress ?? 560182888811;
  const activeSystemName = snapshot?.systemName ?? "HIP 88323";
  const activeSystemUpper = activeSystemName.toUpperCase();
  const isHip88323 = activeSystemAddress === 560182888811;

  const bodies = snapshot?.bodies ?? [];
  const bodiesTopologyKey = useMemo(
    () => `${activeSystemAddress}:${bodies.map((b) => b.bodyId).join(",")}`,
    [activeSystemAddress, bodies]
  );

  const hipCarriers = useMemo(
    () =>
      (snapshot?.carriers ?? []).filter(
        (c) =>
          c.currentSystem?.toUpperCase() === activeSystemUpper &&
          c.parkedBodyId !== null
      ),
    [snapshot?.carriers, activeSystemUpper]
  );
  const carriersKey = useMemo(
    () =>
      hipCarriers
        .map((c) => `${c.marketId}:${c.parkedBodyId}`)
        .sort()
        .join(","),
    [hipCarriers]
  );

  const bodyConstructions = useMemo(() => {
    const observed = buildObservedAssetsIndex(
      bodies,
      snapshot?.stations ?? [],
      snapshot?.depots ?? [],
      snapshot?.signals ?? [],
      snapshot?.surfacePois ?? [],
      catalog
    );
    const out = new Map<
      number,
      Array<{
        name: string;
        slotKind: "orbital" | "surface";
        state: "active" | "built";
      }>
    >();
    const seenByBody = new Map<number, Set<string>>();
    const push = (
      bodyId: number,
      name: string,
      slotKind: "orbital" | "surface",
      state: "active" | "built"
    ) => {
      const norm = stripConstructionPrefix(name).toLowerCase();
      let seen = seenByBody.get(bodyId);
      if (!seen) {
        seen = new Set<string>();
        seenByBody.set(bodyId, seen);
      }
      if (norm && seen.has(norm)) return;
      if (norm) seen.add(norm);
      const list = out.get(bodyId) ?? [];
      list.push({ name, slotKind, state });
      out.set(bodyId, list);
    };

    for (const [bodyId, assets] of observed.byBody.entries()) {
      for (const a of assets) {
        push(bodyId, a.cleanName, a.slotKind, a.state);
      }
    }
    for (const p of snapshot?.plans ?? []) {
      if (p.status !== "built" && p.status !== "active") continue;
      push(p.bodyId, p.customName || p.facilityKey, p.slotKind, p.status);
    }
    return out;
  }, [
    bodies,
    snapshot?.stations,
    snapshot?.depots,
    snapshot?.signals,
    snapshot?.surfacePois,
    snapshot?.plans,
    catalog,
  ]);

  const constructionsKey = useMemo(() => {
    const parts: string[] = [];
    for (const [bodyId, list] of bodyConstructions.entries()) {
      parts.push(
        `${bodyId}:${list.map((c) => `${c.slotKind[0]}${c.state[0]}:${c.name}`).sort().join("|")}`
      );
    }
    return parts.sort().join(";");
  }, [bodyConstructions]);

  const compressedLayout = useMemo(
    () => buildCompressedLayout(bodies),
    // Only recompute orbital layout when structural body list changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bodiesTopologyKey]
  );

  const bodiesRef = useRef(bodies);
  bodiesRef.current = bodies;
  const hipCarriersRef = useRef(hipCarriers);
  hipCarriersRef.current = hipCarriers;
  const bodyConstructionsRef = useRef(bodyConstructions);
  bodyConstructionsRef.current = bodyConstructions;

  // Precompute normalized log orbital velocity [0..1] per body for thermal overlay
  const velocityNormMap = useMemo(() => {
    const speeds = new Map<number, number>();
    let minLog = Infinity;
    let maxLog = -Infinity;
    for (const b of bodies) {
      const s = orbitalSpeedMps(b, b.epochUtc);
      if (s && s > 0) {
        const lv = Math.log10(s);
        speeds.set(b.bodyId, lv);
        if (lv < minLog) minLog = lv;
        if (lv > maxLog) maxLog = lv;
      }
    }
    const norm = new Map<number, number>();
    const span = Math.max(0.001, maxLog - minLog);
    for (const [id, lv] of speeds.entries()) {
      norm.set(id, (lv - minLog) / span);
    }
    return norm;
  }, [bodies]);
  const velocityNormMapRef = useRef(velocityNormMap);
  velocityNormMapRef.current = velocityNormMap;

  // Ref holding live camera/scene handles for focus jumps, camera mode swap, & carrier beacon sync without rebuilding WebGL
  const runtimeRef = useRef<{
    perspCam: THREE.PerspectiveCamera;
    orthoCam: THREE.OrthographicCamera;
    getActiveCamera: () => THREE.PerspectiveCamera | THREE.OrthographicCamera;
    setCameraModeLive: (mode: "perspective" | "isometric") => void;
    orientCamera: (angle: CameraAnglePreset) => void;
    frameCameraAt: (
      target: THREE.Vector3,
      offsetDir: THREE.Vector3,
      distance: number
    ) => void;
    controls: OrbitControls;
    handles: Map<number, BodySceneHandle>;
    isTrue: boolean;
    trackedBodyId: number | null;
    lastTrackedPos: THREE.Vector3 | null;
    lastOwnShipPos: THREE.Vector3 | null;
    resolveOwnShipFrame: (
      posMap: Map<number, Vec3>
    ) => { target: THREE.Vector3; distance: number; hostBodyId: number | null } | null;
    computeDisplayPositions: (epoch: number) => Map<number, Vec3>;
  } | null>(null);

  // Update parked carrier beacons in-place whenever carrier locations change (zero camera reset!)
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const activeCarriers = hipCarriersRef.current;

    for (const handle of rt.handles.values()) {
      disposeObjectTree(handle.carrierGroup);
      handle.carrierGroup.clear();

      const bodyCarriers = activeCarriers.filter(
        (c) => c.parkedBodyId === handle.body.bodyId
      );
      if (bodyCarriers.length === 0) continue;

      const orbitR = handle.hostExtent * (rt.isTrue ? 1.65 : 1.48);
      const beaconSize = rt.isTrue
        ? Math.max(0.18, handle.meshRadius * 0.14)
        : Math.min(0.014, Math.max(0.008, handle.meshRadius * 0.2));

      const parkPts: THREE.Vector3[] = [];
      for (let seg = 0; seg <= 40; seg++) {
        const ang = (seg / 40) * Math.PI * 2;
        parkPts.push(
          new THREE.Vector3(Math.cos(ang) * orbitR, 0, Math.sin(ang) * orbitR)
        );
      }
      const parkRing = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(parkPts),
        new THREE.LineBasicMaterial({
          color: 0x3b9eff,
          transparent: true,
          opacity: 0.65,
        })
      );
      handle.carrierGroup.add(parkRing);

      bodyCarriers.forEach((_, idx) => {
        const ang = (idx / bodyCarriers.length) * Math.PI * 2 + 0.65;
        const carrierBeacon = new THREE.Mesh(
          new THREE.OctahedronGeometry(beaconSize, 0),
          new THREE.MeshBasicMaterial({ color: 0x6cc6ff })
        );
        carrierBeacon.position.set(
          Math.cos(ang) * orbitR,
          beaconSize * 0.5,
          Math.sin(ang) * orbitR
        );
        handle.carrierGroup.add(carrierBeacon);
      });
    }
  }, [carriersKey, bodiesTopologyKey, projectionMode]);

  // Update active & complete orbital + planetary construction markers in-place (zero camera reset!)
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    const allConstructions = bodyConstructionsRef.current;

    for (const handle of rt.handles.values()) {
      disposeObjectTree(handle.depotGroup);
      handle.depotGroup.clear();

      const items = allConstructions.get(handle.body.bodyId) ?? [];
      if (items.length === 0) continue;

      const orbitalItems = items.filter((c) => c.slotKind === "orbital");
      const surfaceItems = items.filter((c) => c.slotKind === "surface");

      // Orbital constructions (active = amber cube, complete = emerald octahedron)
      if (orbitalItems.length > 0) {
        const orbitR = handle.hostExtent * (rt.isTrue ? 1.42 : 1.3);
        const beaconSize = rt.isTrue
          ? Math.max(0.16, handle.meshRadius * 0.13)
          : Math.min(0.015, Math.max(0.0085, handle.meshRadius * 0.22));
        const hasActiveOrb = orbitalItems.some((c) => c.state === "active");

        const ringPts: THREE.Vector3[] = [];
        for (let seg = 0; seg <= 72; seg++) {
          const ang = (seg / 72) * Math.PI * 2;
          ringPts.push(
            new THREE.Vector3(Math.cos(ang) * orbitR, 0, Math.sin(ang) * orbitR)
          );
        }
        handle.depotGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(ringPts),
            new THREE.LineBasicMaterial({
              color: hasActiveOrb ? 0xd99b38 : 0x4fb39a,
              transparent: true,
              opacity: hasActiveOrb ? 0.68 : 0.45,
            })
          )
        );

        orbitalItems.forEach((item, idx) => {
          const ang = (idx / orbitalItems.length) * Math.PI * 2 + 2.3;
          const isAct = item.state === "active";
          const geo = isAct
            ? new THREE.BoxGeometry(beaconSize, beaconSize, beaconSize)
            : new THREE.OctahedronGeometry(beaconSize * 0.72, 0);
          const mesh = new THREE.Mesh(
            geo,
            new THREE.MeshBasicMaterial({
              color: isAct ? 0xf5b841 : 0x4fb39a,
            })
          );
          if (isAct) {
            mesh.rotation.set(Math.PI / 4, Math.PI / 4, 0);
          }
          mesh.position.set(
            Math.cos(ang) * orbitR,
            beaconSize * 0.45,
            Math.sin(ang) * orbitR
          );
          handle.depotGroup.add(mesh);
        });
      }

      // Planetary surface constructions anchored radially on the upper hemisphere
      if (surfaceItems.length > 0 && handle.body.bodyType === "Planet") {
        const pinSize = rt.isTrue
          ? Math.max(0.12, handle.meshRadius * 0.11)
          : Math.min(0.013, Math.max(0.007, handle.meshRadius * 0.19));
        const lat = 0.58; // ~33° N so surface markers stay readable from default angled/top views
        const cosLat = Math.cos(lat);
        const sinLat = Math.sin(lat);
        const surfR = handle.meshRadius + pinSize * 0.55;
        const upVec = new THREE.Vector3(0, 1, 0);

        surfaceItems.forEach((item, idx) => {
          const lon = (idx / surfaceItems.length) * Math.PI * 2 + 0.85;
          const dir = new THREE.Vector3(
            Math.cos(lon) * cosLat,
            sinLat,
            Math.sin(lon) * cosLat
          ).normalize();
          const isAct = item.state === "active";
          const geo = isAct
            ? new THREE.ConeGeometry(pinSize * 0.55, pinSize * 1.4, 6)
            : new THREE.CylinderGeometry(pinSize * 0.48, pinSize * 0.62, pinSize * 0.9, 6);
          const mesh = new THREE.Mesh(
            geo,
            new THREE.MeshBasicMaterial({
              color: isAct ? 0xf5b841 : 0x4fb39a,
            })
          );
          mesh.position.copy(dir).multiplyScalar(surfR);
          mesh.quaternion.setFromUnitVectors(upVec, dir);
          handle.depotGroup.add(mesh);
        });
      }
    }
  }, [constructionsKey, bodiesTopologyKey, projectionMode]);

  // Seamless Perspective <-> Isometric (Orthographic) camera toggle without resetting view
  useEffect(() => {
    runtimeRef.current?.setCameraModeLive(cameraMode);
  }, [cameraMode]);

  // Handle focus preset requests cleanly
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || bodies.length === 0) return;

    const epoch = useAppStore.getState().epochUtcS;
    const posMap = rt.computeDisplayPositions(epoch);

    const focusOn = (
      targetBodyId: number | null,
      offsetDir: THREE.Vector3,
      distance: number
    ) => {
      const raw =
        targetBodyId !== null
          ? posMap.get(targetBodyId) ?? { x: 0, y: 0, z: 0 }
          : { x: 0, y: 0, z: 0 };
      const target = new THREE.Vector3(raw.x, raw.y, raw.z);
      rt.frameCameraAt(target, offsetDir, distance);
      rt.trackedBodyId = targetBodyId;
      rt.lastTrackedPos = target.clone();
      rt.lastOwnShipPos = null;
    };

    const preset = focusRequest.preset;
    const isTrue = projectionMode === "true_scale";

    if (preset === "my_ship") {
      const shipFrame = rt.resolveOwnShipFrame(posMap);
      if (shipFrame) {
        if (shipFrame.hostBodyId !== null) {
          useAppStore.getState().setSelectedBodyId(shipFrame.hostBodyId);
        }
        // Re-evaluate after potential Floating Origin anchor update in 1:1 mode
        const refreshedMap = rt.computeDisplayPositions(epoch);
        const refreshedShip = rt.resolveOwnShipFrame(refreshedMap) ?? shipFrame;
        rt.frameCameraAt(
          refreshedShip.target,
          new THREE.Vector3(0.58, 0.52, 0.78),
          refreshedShip.distance
        );
        rt.trackedBodyId = null;
        rt.lastTrackedPos = null;
        rt.lastOwnShipPos = refreshedShip.target.clone();
        if (!useAppStore.getState().showPilots) {
          useAppStore.getState().setShowPilots(true);
        }
      }
      return;
    }

    if (preset === "whole_system") {
      const dist = isTrue
        ? 9_500_000
        : Math.max(12, compressedLayout.rootExtentVis * 1.65);
      focusOn(null, new THREE.Vector3(0.55, 0.58, 0.8), dist);
    } else if (preset === "star_a") {
      const node = compressedLayout.nodes.get(1);
      const dist = isTrue
        ? 1_600_000
        : Math.max(9, (node?.subtreeExtentVis ?? 10) * 1.9);
      focusOn(1, new THREE.Vector3(0.5, 0.62, 0.78), dist);
    } else if (preset === "cluster_bc") {
      const node = compressedLayout.nodes.get(2);
      const dist = isTrue
        ? 1_800_000
        : Math.max(12, (node?.subtreeExtentVis ?? 14) * 1.8);
      focusOn(2, new THREE.Vector3(0.55, 0.58, 0.75), dist);
    } else if (preset === "gas_giants") {
      const node = compressedLayout.nodes.get(54);
      const dist = isTrue
        ? 18_000
        : Math.max(3.5, (node?.subtreeExtentVis ?? 2.8) * 2.6);
      focusOn(54, new THREE.Vector3(0.65, 0.42, 0.75), dist);
    } else if (preset === "selected_body") {
      const targetId = focusRequest.bodyId ?? useAppStore.getState().selectedBodyId ?? 1;
      const targetBody = bodies.find((b) => b.bodyId === targetId);
      const node = compressedLayout.nodes.get(targetId);
      const trueRadiusUnits =
        (targetBody?.radiusM ?? 2_000_000) / TRUE_SCALE_METERS_PER_UNIT;
      const dist = isTrue
        ? Math.max(4.5, trueRadiusUnits * 14)
        : Math.max(1.2, (node?.subtreeExtentVis ?? 0.8) * 3.0);
      focusOn(targetId, new THREE.Vector3(0.6, 0.45, 0.75), dist);
    }
  }, [focusRequest, bodies.length, compressedLayout, projectionMode]);

  // Plan 38: create the persistent renderer lazily; reused by every scene rebuild.
  const ensureRenderer = (
    container: HTMLDivElement,
    width: number,
    height: number
  ): THREE.WebGLRenderer => {
    const existing = rendererRef.current;
    if (existing) {
      if (existing.domElement.parentElement !== container) {
        container.appendChild(existing.domElement);
      }
      existing.setSize(width, height);
      return existing;
    }
    const created = new THREE.WebGLRenderer({
      antialias: true,
      logarithmicDepthBuffer: true,
      powerPreference: "high-performance",
    });
    created.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    created.setSize(width, height);
    created.domElement.addEventListener("webglcontextlost", (ev) => {
      // Allow the browser to restore the context instead of leaving a dead canvas.
      ev.preventDefault();
    });
    created.domElement.addEventListener("webglcontextrestored", () => {
      setRendererEpoch((n) => n + 1);
    });
    container.appendChild(created.domElement);
    rendererRef.current = created;
    return created;
  };

  // Plan 38: full renderer disposal only on component unmount.
  useEffect(() => {
    return () => {
      const renderer = rendererRef.current;
      if (!renderer) return;
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      rendererRef.current = null;
    };
  }, []);

  // Plan 38: systems adopted outside switchManagedSystem (adoption/import/journal)
  // still get a transition. Declared before the scene effect so the scene build
  // that follows sees the transition and can report settling.
  const prevSystemAddressRef = useRef<number | null>(null);
  const snapshotSystemAddress = snapshot?.systemAddress ?? null;
  useEffect(() => {
    const addr = snapshotSystemAddress;
    const prev = prevSystemAddressRef.current;
    if (addr != null) prevSystemAddressRef.current = addr;
    if (addr == null || prev == null || prev === addr) return;
    const store = useAppStore.getState();
    const t = store.systemTransition;
    if (t.phase === "idle") {
      const seq = store.beginSystemTransition(
        addr,
        store.snapshot?.systemName ?? null,
        prev
      );
      store.markSystemTransitionPhase(seq, "building-scene");
    } else if (
      t.phase === "switching" &&
      (t.toAddress == null || t.toAddress === addr)
    ) {
      store.markSystemTransitionPhase(t.seq, "building-scene");
    }
  }, [snapshotSystemAddress]);

  // Main Three.js Scene lifecycle (rebuilt ONLY when body topology or projectionMode changes — never on journal updates!)
  useEffect(() => {
    const container = containerRef.current;
    const labelsLayer = labelsLayerRef.current;
    const activeBodies = bodiesRef.current;
    if (!container || !labelsLayer) return;
    if (activeBodies.length === 0) {
      // Plan 38: keep the canvas mounted; clear only labels and show a notice.
      ensureRenderer(
        container,
        container.clientWidth || 800,
        container.clientHeight || 600
      );
      labelsLayer.innerHTML = "";
      runtimeRef.current = null;
      const snap = useAppStore.getState().snapshot;
      const name = snap?.systemName || activeSystemName;
      const notice = "No orbital bodies recorded for " + name;
      setEmptySystemNotice(notice);
      const t = useAppStore.getState().systemTransition;
      if (
        snap &&
        t.phase !== "idle" &&
        t.phase !== "error" &&
        (t.toAddress == null || t.toAddress === snap.systemAddress)
      ) {
        useAppStore.getState().markSystemTransitionPhase(t.seq, "error", notice);
      }
      return () => {
        setEmptySystemNotice(null);
      };
    }

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090a0d);

    const isTrue = projectionMode === "true_scale";
    const fovDeg = 46;
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5));
    const aspect = width / height;

    const perspCam = new THREE.PerspectiveCamera(
      fovDeg,
      aspect,
      isTrue ? 0.1 : 0.02,
      isTrue ? 80_000_000 : 2_000_000
    );

    const initDist = isTrue
      ? 9_500_000
      : Math.max(32, compressedLayout.rootExtentVis * 1.48);
    const orthoBaseHalfH = initDist * tanHalfFov;
    const initOrthoStandOff = Math.max(initDist * 3.5, isTrue ? 120 : 20);
    const orthoCam = new THREE.OrthographicCamera(
      -orthoBaseHalfH * aspect,
      orthoBaseHalfH * aspect,
      orthoBaseHalfH,
      -orthoBaseHalfH,
      Math.max(0.05, initOrthoStandOff * 0.02),
      initOrthoStandOff * 4.5
    );

    let activeCameraMode: "perspective" | "isometric" =
      useAppStore.getState().cameraMode;
    let activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera =
      activeCameraMode === "isometric" ? orthoCam : perspCam;

    const renderer = ensureRenderer(container, width, height);

    const controls = new OrbitControls(activeCam, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = isTrue ? 1.2 : 0.18;
    controls.maxDistance = isTrue ? 28_000_000 : 320;
    controls.minZoom = 0.02;
    controls.maxZoom = isTrue ? 800_000 : 500;

    const getEffectiveViewDist = (): number => {
      if (activeCameraMode === "isometric") {
        const halfH = orthoCam.top / Math.max(1e-5, orthoCam.zoom);
        return Math.max(0.2, halfH / tanHalfFov);
      }
      return Math.max(0.2, perspCam.position.distanceTo(controls.target));
    };

    const frameCameraAt = (
      target: THREE.Vector3,
      offsetDir: THREE.Vector3,
      distance: number
    ) => {
      const dir = offsetDir.clone().normalize();
      controls.target.copy(target);
      perspCam.position.copy(target).addScaledVector(dir, distance);
      const orthoStandOff = Math.max(distance * 3.5, isTrue ? 120 : 20);
      orthoCam.position.copy(target).addScaledVector(dir, orthoStandOff);
      orthoCam.near = Math.max(0.05, orthoStandOff * 0.02);
      orthoCam.far = orthoStandOff * 4.5;
      const desiredHalfH = Math.max(0.12, distance * tanHalfFov);
      orthoCam.zoom = Math.max(
        controls.minZoom,
        Math.min(controls.maxZoom, orthoBaseHalfH / desiredHalfH)
      );
      orthoCam.updateProjectionMatrix();
      controls.update();
    };

    const setCameraModeLive = (nextMode: "perspective" | "isometric") => {
      if (nextMode === activeCameraMode) return;
      const curTarget = controls.target.clone();
      const curPos = activeCam.position.clone();
      const lookDir = curPos.sub(curTarget);
      if (lookDir.lengthSq() < 1e-6) {
        lookDir.set(0.55, 0.58, 0.8);
      }
      const effDist = getEffectiveViewDist();
      activeCameraMode = nextMode;
      activeCam = nextMode === "isometric" ? orthoCam : perspCam;
      controls.object = activeCam;
      frameCameraAt(curTarget, lookDir, effDist);
    };

    const orientCamera = (angle: CameraAnglePreset) => {
      const curTarget = controls.target.clone();
      const effDist = getEffectiveViewDist();
      // Keep tiny non-zero horizontal component on poles so OrbitControls lookAt never hits gimbal lock
      let dir: THREE.Vector3;
      switch (angle) {
        case "top":
          dir = new THREE.Vector3(0, 1, 0.002);
          break;
        case "bottom":
          dir = new THREE.Vector3(0, -1, 0.002);
          break;
        case "front":
          dir = new THREE.Vector3(0, 0.015, 1);
          break;
        case "side":
          dir = new THREE.Vector3(1, 0.015, 0);
          break;
        case "angle":
        default:
          dir = new THREE.Vector3(0.48, 0.72, 0.56);
          break;
      }
      frameCameraAt(curTarget, dir, effDist);
    };

    // Subtle ambient + directional containment lighting
    scene.add(new THREE.AmbientLight(0x9fb0cc, 0.65));
    const starALight = new THREE.PointLight(0xedf2fa, 2.2, 0, 0);
    scene.add(starALight);
    const starBLight = new THREE.PointLight(0xff7855, 1.3, 0, 0);
    scene.add(starBLight);

    // Zoom-adaptive circular-fade polar + cartesian cartographic grid
    const adaptiveGrid = createAdaptiveGridMesh();
    scene.add(adaptiveGrid.mesh);

    // Subtle starfield dust backdrop (unit-shell scaled dynamically around camera target;
    // sizeAttenuation: false guarantees crisp 2px stars in both Isometric and Perspective at 1:1 scale)
    const starGeo = new THREE.BufferGeometry();
    const starCount = 900;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2 * Math.PI;
      const phi = Math.acos(2 * v - 1);
      const r = 0.78 + Math.random() * 0.42;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const starField = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0x7b879e,
        size: 1.8,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      })
    );
    starField.frustumCulled = false;
    starField.renderOrder = -2;
    scene.add(starField);

    // Shared selection reticle (smooth high-segment orbital ring)
    const reticleGeo = new THREE.RingGeometry(1.36, 1.48, 128);
    reticleGeo.rotateX(-Math.PI / 2);
    const reticleMat = new THREE.MeshBasicMaterial({
      color: 0x3b9eff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const reticleMesh = new THREE.Mesh(reticleGeo, reticleMat);
    scene.add(reticleMesh);

    // Elite-style camera focus / pan cursor tied directly to OrbitControls target
    const cameraCursorGroup = new THREE.Group();
    const cursorRingGeo = new THREE.RingGeometry(0.9, 0.98, 128);
    cursorRingGeo.rotateX(-Math.PI / 2);
    const cursorRingMat = new THREE.MeshBasicMaterial({
      color: 0x38d9f5,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    cameraCursorGroup.add(new THREE.Mesh(cursorRingGeo, cursorRingMat));
    const cursorCrossPts = [
      new THREE.Vector3(-0.24, 0, 0),
      new THREE.Vector3(0.24, 0, 0),
      new THREE.Vector3(0, 0, -0.24),
      new THREE.Vector3(0, 0, 0.24),
    ];
    cameraCursorGroup.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(cursorCrossPts),
        new THREE.LineBasicMaterial({
          color: 0x38d9f5,
          transparent: true,
          opacity: 0.4,
        })
      )
    );
    scene.add(cameraCursorGroup);

    const sphereGeo = new THREE.SphereGeometry(1, 48, 32);
    const baryGeo = new THREE.OctahedronGeometry(0.055, 0);
    const pilotConeGeo = new THREE.ConeGeometry(0.42, 1.32, 4);
    pilotConeGeo.rotateX(Math.PI / 2); // Point forward along +Z so lookAt aims nose along velocity
    const pilotHaloGeo = new THREE.RingGeometry(0.84, 0.94, 128);
    pilotHaloGeo.rotateX(-Math.PI / 2);

    interface PilotSceneHandle {
      chevron: THREE.Mesh;
      halo: THREE.Mesh;
      haloMat: THREE.MeshBasicMaterial;
      corridorLine: THREE.Line;
      corridorPositions: Float32Array;
      labelEl: HTMLButtonElement;
    }

    const pilotGroup = new THREE.Group();
    scene.add(pilotGroup);
    const pilotHandles = new Map<string, PilotSceneHandle>();
    const selfShipPickables: THREE.Object3D[] = [];
    const pilotLookTarget = new THREE.Vector3();

    // NASA-style Warped Spacetime Gravitational Potential Fabric + Lagrange Points (L1-L5)
    const SPACETIME_SEGMENTS = 88;
    const spacetimeGeo = new THREE.PlaneGeometry(
      1,
      1,
      SPACETIME_SEGMENTS,
      SPACETIME_SEGMENTS
    );
    spacetimeGeo.rotateX(-Math.PI / 2);
    const stVertCount = spacetimeGeo.attributes.position.count;
    const stColors = new Float32Array(stVertCount * 3);
    spacetimeGeo.setAttribute("color", new THREE.BufferAttribute(stColors, 3));
    const spacetimeFillMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const spacetimeWireMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      wireframe: true,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const spacetimeGroup = new THREE.Group();
    spacetimeGroup.add(new THREE.Mesh(spacetimeGeo, spacetimeFillMat));
    spacetimeGroup.add(new THREE.Mesh(spacetimeGeo, spacetimeWireMat));
    spacetimeGroup.visible = showGravityWellsRef.current;
    scene.add(spacetimeGroup);
    const spacetimeSources: GravityPotentialSource[] = [];
    let lastStEpoch = Number.NaN;
    let lastStCx = Number.NaN;
    let lastStCz = Number.NaN;
    let lastStSpan = Number.NaN;
    const lagrangeGroup = new THREE.Group();
    lagrangeGroup.visible = showGravityWellsRef.current;
    scene.add(lagrangeGroup);
    const lagrangeGeo = new THREE.OctahedronGeometry(1, 0);
    const lagrangeSaddleMat = new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.9,
    });
    const lagrangeTrojanMat = new THREE.MeshBasicMaterial({
      color: 0x4fb39a,
      transparent: true,
      opacity: 0.9,
    });
    const lagrangeUnstableTrojanMat = new THREE.MeshBasicMaterial({
      color: 0xf5b841,
      transparent: true,
      opacity: 0.85,
    });
    const lagrangeMarkerPool: THREE.Mesh[] = [];
    for (let i = 0; i < HIP_88323_LAGRANGE_PAIRS.length * 5; i++) {
      const m = new THREE.Mesh(lagrangeGeo, lagrangeSaddleMat);
      m.visible = false;
      lagrangeGroup.add(m);
      lagrangeMarkerPool.push(m);
    }
    const bodyMassMap = new Map<number, number>();
    for (const b of activeBodies) {
      bodyMassMap.set(b.bodyId, bodyMassKg(b));
    }
    // Barycentre #2 (B–C) combined mass for HIP 88323 BC–BC 1 / BC–BC 2 Lagrange calculations
    if (isHip88323) {
      bodyMassMap.set(
        2,
        (bodyMassMap.get(3) ?? 0) + (bodyMassMap.get(4) ?? 0)
      );
    }

    const getOrCreatePilotHandle = (
      userId: string,
      isSelf: boolean
    ): PilotSceneHandle => {
      const existing = pilotHandles.get(userId);
      if (existing) return existing;

      const colorHex = isSelf ? 0x38d9f5 : 0x6cc6ff;
      const chevron = new THREE.Mesh(
        pilotConeGeo,
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      chevron.userData.pilotIsSelf = isSelf;
      const haloMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(pilotHaloGeo, haloMat);
      halo.userData.pilotIsSelf = isSelf;
      if (isSelf) {
        selfShipPickables.push(chevron, halo);
      }
      const corridorPositions = new Float32Array(6);
      const corridorGeo = new THREE.BufferGeometry();
      corridorGeo.setAttribute(
        "position",
        new THREE.BufferAttribute(corridorPositions, 3)
      );
      const corridorLine = new THREE.Line(
        corridorGeo,
        new THREE.LineBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.65,
        })
      );
      corridorLine.visible = false;
      pilotGroup.add(chevron, halo, corridorLine);

      const labelEl = document.createElement("button");
      labelEl.type = "button";
      labelEl.className =
        "absolute top-0 left-0 px-1.5 py-0.5 text-micro font-mono-tabular tracking-wider pointer-events-auto cursor-pointer border whitespace-nowrap";
      labelEl.style.transform = "translate3d(-9999px, -9999px, 0)";
      labelEl.style.zIndex = "26";
      labelsLayer.appendChild(labelEl);

      const h: PilotSceneHandle = {
        chevron,
        halo,
        haloMat,
        corridorLine,
        corridorPositions,
        labelEl,
      };
      pilotHandles.set(userId, h);
      return h;
    };
    const handles = new Map<number, BodySceneHandle>();
    const pickables: THREE.Object3D[] = [];
    const labelEls = new Map<number, HTMLButtonElement>();
    labelsLayer.innerHTML = "";

    for (const body of activeBodies) {
      const layoutNode = compressedLayout.nodes.get(body.bodyId);
      const group = new THREE.Group();
      scene.add(group);

      const meshRadius = isTrue
        ? Math.max(0.5, (body.radiusM ?? 1_000_000) / TRUE_SCALE_METERS_PER_UNIT)
        : layoutNode?.bodyRadiusVis ?? 0.06;

      let pickMesh: THREE.Mesh;

      if (body.bodyType === "Barycentre") {
        const mat = new THREE.MeshBasicMaterial({
          color: 0x62708a,
          wireframe: true,
          transparent: true,
          opacity: 0.75,
        });
        pickMesh = new THREE.Mesh(baryGeo, mat);
        if (isTrue) pickMesh.scale.setScalar(120);
        group.add(pickMesh);
      } else if (body.bodyType === "Star") {
        const rgb = kelvinToRgb(body.surfaceTempK ?? 5800);
        const col = new THREE.Color(rgb.r, rgb.g, rgb.b);
        const mat = new THREE.MeshBasicMaterial({ color: col });
        pickMesh = new THREE.Mesh(sphereGeo, mat);
        pickMesh.scale.setScalar(meshRadius);
        group.add(pickMesh);

        // Volumetric blackbody halo sprite
        const glowTex = createStarGlowTexture(rgb.r, rgb.g, rgb.b);
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glowTex,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            transparent: true,
            opacity: 0.9,
          })
        );
        sprite.scale.setScalar(meshRadius * 4.4);
        group.add(sprite);
      } else {
        const mat = new THREE.MeshStandardMaterial({
          color: getPlanetColorHex(body),
          roughness: 0.78,
          metalness: 0.14,
          emissive: body.landable ? 0x102824 : 0x0b0e14,
          emissiveIntensity: 0.45,
        });
        pickMesh = new THREE.Mesh(sphereGeo, mat);
        pickMesh.scale.setScalar(meshRadius);
        group.add(pickMesh);

        // Landable equator accent ring
        if (body.landable) {
          const landRingGeo = new THREE.RingGeometry(
            meshRadius * 1.16,
            meshRadius * 1.22,
            96
          );
          landRingGeo.rotateX(-Math.PI / 2);
          const landRing = new THREE.Mesh(
            landRingGeo,
            new THREE.MeshBasicMaterial({
              color: 0x4fb39a,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: 0.45,
              depthWrite: false,
            })
          );
          group.add(landRing);
        }

        // Planetary Rings (tilted by real axialTiltRad!)
        if (body.rings.length > 0 && layoutNode) {
          const ringGroup = new THREE.Group();
          if (body.axialTiltRad !== null) {
            ringGroup.rotation.z = body.axialTiltRad;
          }
          for (let rIdx = 0; rIdx < body.rings.length; rIdx++) {
            const visRing = layoutNode.ringsVis[rIdx];
            const innerR = isTrue
              ? body.rings[rIdx].innerRadiusM / TRUE_SCALE_METERS_PER_UNIT
              : visRing?.innerVis ?? meshRadius * 1.4;
            const outerR = isTrue
              ? body.rings[rIdx].outerRadiusM / TRUE_SCALE_METERS_PER_UNIT
              : visRing?.outerVis ?? meshRadius * 2.2;
            const rGeo = new THREE.RingGeometry(innerR, outerR, 48);
            rGeo.rotateX(-Math.PI / 2);
            const rMat = new THREE.MeshBasicMaterial({
              color: rIdx === 1 ? 0x8cc8f0 : 0x9aa6bd,
              side: THREE.DoubleSide,
              transparent: true,
              opacity: rIdx === 1 ? 0.34 : 0.28,
              depthWrite: false,
            });
            ringGroup.add(new THREE.Mesh(rGeo, rMat));
          }
          group.add(ringGroup);
        }
      }

      pickMesh.userData.bodyId = body.bodyId;
      pickables.push(pickMesh);

      // Dedicated carrier & construction depot groups populated dynamically without resetting the camera
      const carrierGroup = new THREE.Group();
      group.add(carrierGroup);
      const depotGroup = new THREE.Group();
      group.add(depotGroup);
      const hostExtent = isTrue
        ? meshRadius
        : Math.max(meshRadius, layoutNode?.selfExtentVis ?? meshRadius);

      // Orbital path ribbon (attached to scene, shifted to parent's live position each frame)
      let orbitLine: THREE.Line | null = null;
      let orbitMaterial: THREE.LineBasicMaterial | null = null;
      const orbitPts = isTrue
        ? sampleLocalOrbitMeters(body, 256).map((p) => ({
            x: p.x / TRUE_SCALE_METERS_PER_UNIT,
            y: p.y / TRUE_SCALE_METERS_PER_UNIT,
            z: p.z / TRUE_SCALE_METERS_PER_UNIT,
          }))
        : sampleCompressedOrbit(body, compressedLayout, 96);

      if (orbitPts.length > 1) {
        const arr = new Float32Array(orbitPts.length * 3);
        for (let i = 0; i < orbitPts.length; i++) {
          arr[i * 3] = orbitPts[i].x;
          arr[i * 3 + 1] = orbitPts[i].y;
          arr[i * 3 + 2] = orbitPts[i].z;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
        orbitMaterial = new THREE.LineBasicMaterial({
          color:
            body.bodyType === "Star" || body.bodyId === 2 ? 0x52607d : 0x333c52,
          transparent: true,
          opacity:
            body.bodyId === 2
              ? 0.58
              : body.bodyType === "Barycentre"
                ? 0.32
                : 0.62,
        });
        orbitLine = new THREE.Line(geo, orbitMaterial);
        scene.add(orbitLine);
      }

      // Vertical depth drop-stem from body down to parent's horizontal plane (Y = parent.y)
      let stemLine: THREE.Line | null = null;
      let stemPositions: Float32Array | null = null;
      if (body.bodyType !== "Barycentre") {
        stemPositions = new Float32Array(6);
        const sGeo = new THREE.BufferGeometry();
        sGeo.setAttribute(
          "position",
          new THREE.BufferAttribute(stemPositions, 3)
        );
        const sMat = new THREE.LineBasicMaterial({
          color:
            Math.abs((body.inclinationRad * 180) / Math.PI) > 10
              ? 0xd93848
              : 0x3a435a,
          transparent: true,
          opacity: 0.55,
        });
        stemLine = new THREE.Line(sGeo, sMat);
        scene.add(stemLine);
      }

      handles.set(body.bodyId, {
        body,
        group,
        carrierGroup,
        depotGroup,
        meshRadius,
        hostExtent,
        pickMesh,
        orbitLine,
        orbitMaterial,
        stemLine,
        stemPositions,
      });

      // Lightweight screen-projected HTML label (for stars, planets, and selected/notable moons)
      if (body.bodyType !== "Barycentre") {
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = stripSystemPrefix(body.name, activeSystemName);
        el.className =
          "absolute top-0 left-0 px-1.5 py-0.5 text-micro font-mono-tabular tracking-wider pointer-events-auto cursor-pointer border transition-colors whitespace-nowrap";
        el.style.transform = "translate3d(-9999px, -9999px, 0)";
        el.onclick = (ev) => {
          ev.stopPropagation();
          useAppStore.getState().setSelectedBodyId(body.bodyId);
          onSelectBodyRef.current?.(body.bodyId);
        };
        el.ondblclick = (ev) => {
          ev.stopPropagation();
          // Plan 39 F4: same D8 rule as the canvas double-click — a landable
          // planet opens Planetary unless embedded; everything else focuses.
          if (!embedded && body.bodyType === "Planet" && body.landable) {
            useAppStore.getState().setSelectedBodyId(body.bodyId);
            useAppStore.getState().enterBodyFromSystem(body.bodyId);
            return;
          }
          useAppStore
            .getState()
            .requestCameraFocus("selected_body", body.bodyId);
        };
        labelsLayer.appendChild(el);
        labelEls.set(body.bodyId, el);
      }
    }

    // Floating Origin anchor for True 1:1 Scale with seamless camera rebasing on anchor switch
    let currentAnchorId = useAppStore.getState().selectedBodyId ?? 1;
    let lastAnchorWorldM: Vec3 | null = null;

    const computeDisplayPositions = (epoch: number): Map<number, Vec3> => {
      const liveBodies = bodiesRef.current;
      if (!isTrue) {
        return propagateCompressedPositions(liveBodies, compressedLayout, epoch);
      }
      const worldM = propagateSystemAtEpoch(liveBodies, epoch);
      const nextAnchorId = useAppStore.getState().selectedBodyId ?? 1;
      const anchorM =
        worldM.get(nextAnchorId) ?? worldM.get(1) ?? { x: 0, y: 0, z: 0 };

      // Rebase camera & target smoothly whenever the Floating Origin anchor switches bodies
      if (lastAnchorWorldM && nextAnchorId !== currentAnchorId) {
        const dx = (anchorM.x - lastAnchorWorldM.x) / TRUE_SCALE_METERS_PER_UNIT;
        const dy = (anchorM.y - lastAnchorWorldM.y) / TRUE_SCALE_METERS_PER_UNIT;
        const dz = (anchorM.z - lastAnchorWorldM.z) / TRUE_SCALE_METERS_PER_UNIT;
        perspCam.position.set(
          perspCam.position.x - dx,
          perspCam.position.y - dy,
          perspCam.position.z - dz
        );
        orthoCam.position.set(
          orthoCam.position.x - dx,
          orthoCam.position.y - dy,
          orthoCam.position.z - dz
        );
        controls.target.set(
          controls.target.x - dx,
          controls.target.y - dy,
          controls.target.z - dz
        );
      }
      currentAnchorId = nextAnchorId;
      lastAnchorWorldM = anchorM;

      const out = new Map<number, Vec3>();
      out.set(0, {
        x: -anchorM.x / TRUE_SCALE_METERS_PER_UNIT,
        y: -anchorM.y / TRUE_SCALE_METERS_PER_UNIT,
        z: -anchorM.z / TRUE_SCALE_METERS_PER_UNIT,
      });
      for (const [id, posM] of worldM.entries()) {
        const f32 = floatingOriginFloat32(
          posM,
          anchorM,
          TRUE_SCALE_METERS_PER_UNIT
        );
        out.set(id, { x: f32[0], y: f32[1], z: f32[2] });
      }
      return out;
    };

    const anchorInThisSystem = (a: {
      systemAddress?: number | null;
      inHip88323: boolean;
    }): boolean => {
      if (a.systemAddress != null) return a.systemAddress === activeSystemAddress;
      return isHip88323 && a.inHip88323;
    };

    const resolveOwnShipFrame = (
      posMap: Map<number, Vec3>
    ): { target: THREE.Vector3; distance: number; hostBodyId: number | null } | null => {
      const selfAnchor = useAppStore.getState().liveTelemetry?.selfAnchor;
      if (
        !selfAnchor ||
        !anchorInThisSystem(selfAnchor) ||
        selfAnchor.mode === "offline"
      ) {
        return null;
      }
      const realNowS = Date.now() / 1000;
      const liveWorldM = propagateSystemAtEpoch(bodiesRef.current, realNowS);
      const track = evaluatePilotTrack(
        selfAnchor,
        bodiesRef.current,
        realNowS,
        liveWorldM
      );
      if (!track) return null;

      const hostBodyId =
        selfAnchor.latLonAlt?.bodyId ?? selfAnchor.originBodyId ?? 1;

      if (!isTrue) {
        const proj = projectPilotToCompressedScene(
          track,
          posMap,
          compressedLayout
        );
        const hostNode = compressedLayout.nodes.get(hostBodyId);
        const corridorVisLen =
          proj.corridorStartVis && proj.corridorEndVis
            ? Math.hypot(
                proj.corridorEndVis.x - proj.corridorStartVis.x,
                proj.corridorEndVis.y - proj.corridorStartVis.y,
                proj.corridorEndVis.z - proj.corridorStartVis.z
              )
            : 6.0;
        const dist =
          track.corridorProgress !== null
            ? Math.max(4.5, Math.min(12.0, corridorVisLen * 0.55))
            : Math.max(1.8, (hostNode?.selfExtentVis ?? 0.22) * 6.5);
        return {
          target: new THREE.Vector3(proj.posVis.x, proj.posVis.y, proj.posVis.z),
          distance: dist,
          hostBodyId,
        };
      }

      const anchorId = useAppStore.getState().selectedBodyId ?? hostBodyId;
      const trueAnchorM =
        liveWorldM.get(anchorId) ??
        liveWorldM.get(1) ?? { x: 0, y: 0, z: 0 };
      const f32 = floatingOriginFloat32(
        track.worldPosM,
        trueAnchorM,
        TRUE_SCALE_METERS_PER_UNIT
      );
      const hostBody = bodiesRef.current.find((b) => b.bodyId === hostBodyId);
      const trueRadiusUnits =
        (hostBody?.radiusM ?? 2_000_000) / TRUE_SCALE_METERS_PER_UNIT;
      const dist =
        track.corridorProgress !== null
          ? Math.max(200, Math.min(2_500_000, Math.max(track.remainingLs ?? 500, 150) * 140))
          : Math.max(8.0, trueRadiusUnits * 5.5);
      return {
        target: new THREE.Vector3(f32[0], f32[1], f32[2]),
        distance: dist,
        hostBodyId,
      };
    };

    // Initial camera framing — honor pending focusRequest if mounted via cross-tab jump (e.g. Comms / Carriers / Relic)
    const initFocus = useAppStore.getState().focusRequest;
    const initEpoch = useAppStore.getState().epochUtcS;
    let initTrackedId: number | null = null;
    let initTrackedPos: THREE.Vector3 | null = null;
    let initOwnShipPos: THREE.Vector3 | null = null;
    if (initFocus.nonce > 0 && initFocus.preset === "my_ship") {
      const initPositions = computeDisplayPositions(initEpoch);
      const shipFrame = resolveOwnShipFrame(initPositions);
      if (shipFrame) {
        frameCameraAt(
          shipFrame.target,
          new THREE.Vector3(0.58, 0.52, 0.78),
          shipFrame.distance
        );
        initOwnShipPos = shipFrame.target.clone();
      } else {
        frameCameraAt(
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0.48, 0.72, 0.56),
          initDist
        );
      }
    } else if (initFocus.nonce > 0 && initFocus.preset === "selected_body") {
      const targetId =
        initFocus.bodyId ?? useAppStore.getState().selectedBodyId ?? 1;
      const initPositions = computeDisplayPositions(initEpoch);
      const raw = initPositions.get(targetId) ?? { x: 0, y: 0, z: 0 };
      const target = new THREE.Vector3(raw.x, raw.y, raw.z);
      const targetBody = activeBodies.find((b) => b.bodyId === targetId);
      const node = compressedLayout.nodes.get(targetId);
      const trueRadiusUnits =
        (targetBody?.radiusM ?? 2_000_000) / TRUE_SCALE_METERS_PER_UNIT;
      const focusDist = isTrue
        ? Math.max(4.5, trueRadiusUnits * 14)
        : Math.max(1.2, (node?.subtreeExtentVis ?? 0.8) * 3.0);
      frameCameraAt(target, new THREE.Vector3(0.6, 0.45, 0.75), focusDist);
      initTrackedId = targetId;
      initTrackedPos = target.clone();
    } else {
      frameCameraAt(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.48, 0.72, 0.56),
        initDist
      );
    }

    runtimeRef.current = {
      perspCam,
      orthoCam,
      getActiveCamera: () => activeCam,
      setCameraModeLive,
      orientCamera,
      frameCameraAt,
      controls,
      handles,
      isTrue,
      trackedBodyId: initTrackedId,
      lastTrackedPos: initTrackedPos,
      lastOwnShipPos: initOwnShipPos,
      resolveOwnShipFrame,
      computeDisplayPositions,
    };

    // Populate initial parked carrier beacons immediately on scene mount
    for (const handle of handles.values()) {
      const bodyCarriers = hipCarriersRef.current.filter(
        (c) => c.parkedBodyId === handle.body.bodyId
      );
      if (bodyCarriers.length === 0) continue;
      const orbitR = handle.hostExtent * (isTrue ? 1.65 : 1.48);
      const beaconSize = isTrue
        ? Math.max(0.18, handle.meshRadius * 0.14)
        : Math.min(0.014, Math.max(0.008, handle.meshRadius * 0.2));
      const parkPts: THREE.Vector3[] = [];
      for (let seg = 0; seg <= 40; seg++) {
        const ang = (seg / 40) * Math.PI * 2;
        parkPts.push(new THREE.Vector3(Math.cos(ang) * orbitR, 0, Math.sin(ang) * orbitR));
      }
      handle.carrierGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(parkPts),
          new THREE.LineBasicMaterial({ color: 0x3b9eff, transparent: true, opacity: 0.65 })
        )
      );
      bodyCarriers.forEach((_, idx) => {
        const ang = (idx / bodyCarriers.length) * Math.PI * 2 + 0.65;
        const carrierBeacon = new THREE.Mesh(
          new THREE.OctahedronGeometry(beaconSize, 0),
          new THREE.MeshBasicMaterial({ color: 0x6cc6ff })
        );
        carrierBeacon.position.set(
          Math.cos(ang) * orbitR,
          beaconSize * 0.5,
          Math.sin(ang) * orbitR
        );
        handle.carrierGroup.add(carrierBeacon);
      });
    }

    // Populate initial active & complete orbital + planetary construction beacons on scene mount
    for (const handle of handles.values()) {
      const items = bodyConstructionsRef.current.get(handle.body.bodyId) ?? [];
      if (items.length === 0) continue;

      const orbitalItems = items.filter((c) => c.slotKind === "orbital");
      const surfaceItems = items.filter((c) => c.slotKind === "surface");

      if (orbitalItems.length > 0) {
        const orbitR = handle.hostExtent * (isTrue ? 1.42 : 1.3);
        const beaconSize = isTrue
          ? Math.max(0.16, handle.meshRadius * 0.13)
          : Math.min(0.015, Math.max(0.0085, handle.meshRadius * 0.22));
        const hasActiveOrb = orbitalItems.some((c) => c.state === "active");
        const ringPts: THREE.Vector3[] = [];
        for (let seg = 0; seg <= 72; seg++) {
          const ang = (seg / 72) * Math.PI * 2;
          ringPts.push(
            new THREE.Vector3(Math.cos(ang) * orbitR, 0, Math.sin(ang) * orbitR)
          );
        }
        handle.depotGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(ringPts),
            new THREE.LineBasicMaterial({
              color: hasActiveOrb ? 0xd99b38 : 0x4fb39a,
              transparent: true,
              opacity: hasActiveOrb ? 0.68 : 0.45,
            })
          )
        );
        orbitalItems.forEach((item, idx) => {
          const ang = (idx / orbitalItems.length) * Math.PI * 2 + 2.3;
          const isAct = item.state === "active";
          const geo = isAct
            ? new THREE.BoxGeometry(beaconSize, beaconSize, beaconSize)
            : new THREE.OctahedronGeometry(beaconSize * 0.72, 0);
          const mesh = new THREE.Mesh(
            geo,
            new THREE.MeshBasicMaterial({
              color: isAct ? 0xf5b841 : 0x4fb39a,
            })
          );
          if (isAct) {
            mesh.rotation.set(Math.PI / 4, Math.PI / 4, 0);
          }
          mesh.position.set(
            Math.cos(ang) * orbitR,
            beaconSize * 0.45,
            Math.sin(ang) * orbitR
          );
          handle.depotGroup.add(mesh);
        });
      }

      if (surfaceItems.length > 0 && handle.body.bodyType === "Planet") {
        const pinSize = isTrue
          ? Math.max(0.12, handle.meshRadius * 0.11)
          : Math.min(0.013, Math.max(0.007, handle.meshRadius * 0.19));
        const lat = 0.58;
        const cosLat = Math.cos(lat);
        const sinLat = Math.sin(lat);
        const surfR = handle.meshRadius + pinSize * 0.55;
        const upVec = new THREE.Vector3(0, 1, 0);

        surfaceItems.forEach((item, idx) => {
          const lon = (idx / surfaceItems.length) * Math.PI * 2 + 0.85;
          const dir = new THREE.Vector3(
            Math.cos(lon) * cosLat,
            sinLat,
            Math.sin(lon) * cosLat
          ).normalize();
          const isAct = item.state === "active";
          const geo = isAct
            ? new THREE.ConeGeometry(pinSize * 0.55, pinSize * 1.4, 6)
            : new THREE.CylinderGeometry(pinSize * 0.48, pinSize * 0.62, pinSize * 0.9, 6);
          const mesh = new THREE.Mesh(
            geo,
            new THREE.MeshBasicMaterial({
              color: isAct ? 0xf5b841 : 0x4fb39a,
            })
          );
          mesh.position.copy(dir).multiplyScalar(surfR);
          mesh.quaternion.setFromUnitVectors(upVec, dir);
          handle.depotGroup.add(mesh);
        });
      }
    }

    // Raycasting for 3D click selection & double-click focus
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const pickBodyAtEvent = (ev: MouseEvent): number | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, activeCam);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0 && typeof hits[0].object.userData.bodyId === "number") {
        return hits[0].object.userData.bodyId;
      }
      return null;
    };

    const pickSelfShipAtEvent = (ev: MouseEvent): boolean => {
      if (selfShipPickables.length === 0 || !useAppStore.getState().showPilots) {
        return false;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, activeCam);
      const hits = raycaster.intersectObjects(selfShipPickables, false);
      return hits.some((h) => h.object.visible && h.object.userData.pilotIsSelf);
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };
    const onClick = (ev: MouseEvent) => {
      const moved = Math.hypot(
        ev.clientX - pointerDownPos.x,
        ev.clientY - pointerDownPos.y
      );
      if (moved > 5) return;
      if (pickSelfShipAtEvent(ev)) {
        useAppStore.getState().requestCameraFocus("my_ship");
        return;
      }
      const hitId = pickBodyAtEvent(ev);
      if (hitId !== null) {
        useAppStore.getState().setSelectedBodyId(hitId);
        onSelectBodyRef.current?.(hitId);
      }
    };
    const onDblClick = (ev: MouseEvent) => {
      if (pickSelfShipAtEvent(ev)) {
        useAppStore.getState().requestCameraFocus("my_ship");
        return;
      }
      const hitId = pickBodyAtEvent(ev);
      if (hitId !== null) {
        if (!embedded) {
          const hitBody = bodiesRef.current.find((b) => b.bodyId === hitId);
          if (hitBody && hitBody.bodyType === "Planet" && hitBody.landable) {
            useAppStore.getState().enterBodyFromSystem(hitId);
            return;
          }
        }
        useAppStore.getState().requestCameraFocus("selected_body", hitId);
      }
    };

    let zoomOutStreak = 0;
    let lastZoomOutMs = 0;
    const onWheelStepUp = (ev: WheelEvent) => {
      if (embedded) return;
      const st = useAppStore.getState();
      if (!st.mapNav.zoomOutStepUpEnabled || ev.deltaY <= 0) {
        zoomOutStreak = 0;
        return;
      }
      const atMaxOut =
        activeCam === perspCam
          ? perspCam.position.distanceTo(controls.target) >=
            controls.maxDistance * 0.94
          : orthoCam.zoom <= controls.minZoom * 1.06;
      if (atMaxOut) {
        const now = performance.now();
        zoomOutStreak = now - lastZoomOutMs < 900 ? zoomOutStreak + 1 : 1;
        lastZoomOutMs = now;
        if (zoomOutStreak >= 3) {
          zoomOutStreak = 0;
          st.stepUpMapScale();
        }
      } else {
        zoomOutStreak = 0;
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("click", onClick);
    renderer.domElement.addEventListener("dblclick", onDblClick);
    renderer.domElement.addEventListener("wheel", onWheelStepUp, { passive: true });

    // Keyboard camera flight controls (WASD horizontal, Q/E vertical, Shift boost)
    const keysDown = new Set<string>();
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      );
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (isTypingTarget(ev.target)) return;
      const code = ev.code;
      if (
        code === "KeyW" ||
        code === "KeyA" ||
        code === "KeyS" ||
        code === "KeyD" ||
        code === "KeyQ" ||
        code === "KeyE" ||
        code === "ShiftLeft" ||
        code === "ShiftRight"
      ) {
        keysDown.add(code);
      }
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      keysDown.delete(ev.code);
    };
    const onWindowBlur = () => keysDown.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onWindowBlur);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      const nextAspect = w / h;
      perspCam.aspect = nextAspect;
      perspCam.updateProjectionMatrix();
      orthoCam.left = -orthoBaseHalfH * nextAspect;
      orthoCam.right = orthoBaseHalfH * nextAspect;
      orthoCam.top = orthoBaseHalfH;
      orthoCam.bottom = -orthoBaseHalfH;
      orthoCam.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // 60 FPS Animation & 4D Epoch Propagation Loop
    let rafId = 0;
    let lastTimeMs = performance.now();
    let fpsFrames = 0;
    let fpsWindowStartMs = lastTimeMs;
    const projVec = new THREE.Vector3();
    const camForward = new THREE.Vector3();
    const camRight = new THREE.Vector3();
    const moveVec = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);

    const animate = (nowMs: number) => {
      rafId = requestAnimationFrame(animate);
      const dtSec = Math.min(0.1, (nowMs - lastTimeMs) / 1000);
      lastTimeMs = nowMs;
      fpsFrames += 1;
      if (nowMs - fpsWindowStartMs >= 1000) {
        reportRenderFps((fpsFrames * 1000) / (nowMs - fpsWindowStartMs));
        fpsFrames = 0;
        fpsWindowStartMs = nowMs;
      }

      const state = useAppStore.getState();
      state.advanceEpoch(dtSec);
      const epoch = useAppStore.getState().epochUtcS;

      const posMap = computeDisplayPositions(epoch);
      const accentHex = state.activeLayer === "global" ? 0x3b9eff : 0xd93848;
      reticleMat.color.setHex(accentHex);

      // Update star light sources (supports both HIP 88323 and dynamically adopted single/multi-star systems)
      const starsInScene = bodies.filter((b) => b.bodyType === "Star");
      const pStarA = posMap.get(1) ?? (starsInScene[0] ? posMap.get(starsInScene[0].bodyId) : undefined);
      if (pStarA) starALight.position.set(pStarA.x, pStarA.y, pStarA.z);
      const pStarB = posMap.get(3) ?? (starsInScene[1] ? posMap.get(starsInScene[1].bodyId) : undefined);
      if (pStarB) starBLight.position.set(pStarB.x, pStarB.y, pStarB.z);

      // Update all body positions, parent-attached orbit paths, and depth drop-stems
      for (const handle of handles.values()) {
        const b = handle.body;
        const pos = posMap.get(b.bodyId);
        const parentPos = posMap.get(b.parentId) ?? { x: 0, y: 0, z: 0 };
        if (!pos) continue;

        handle.group.position.set(pos.x, pos.y, pos.z);

        if (handle.orbitLine && handle.orbitMaterial) {
          handle.orbitLine.position.set(parentPos.x, parentPos.y, parentPos.z);
          if (state.showThermalVelocity) {
            const vNorm = velocityNormMapRef.current.get(b.bodyId) ?? 0.3;
            const c = thermalRampRgb(vNorm);
            handle.orbitMaterial.color.setRGB(c.r, c.g, c.b);
            handle.orbitMaterial.opacity = 0.78;
          } else if (state.selectedBodyId === b.bodyId) {
            handle.orbitMaterial.color.setHex(accentHex);
            handle.orbitMaterial.opacity = 0.92;
          } else {
            const isHipBcBary = isHip88323 && b.bodyId === 2;
            handle.orbitMaterial.color.setHex(
              b.bodyType === "Star" || isHipBcBary ? 0x52607d : 0x30384c
            );
            handle.orbitMaterial.opacity = isHipBcBary
              ? 0.56
              : b.bodyType === "Barycentre"
                ? 0.3
                : 0.55;
          }
        }

        if (handle.stemLine && handle.stemPositions) {
          const dy = Math.abs(pos.y - parentPos.y);
          handle.stemLine.visible = state.showDropStems && dy > 0.04;
          if (handle.stemLine.visible) {
            handle.stemPositions[0] = pos.x;
            handle.stemPositions[1] = pos.y;
            handle.stemPositions[2] = pos.z;
            handle.stemPositions[3] = pos.x;
            handle.stemPositions[4] = parentPos.y;
            handle.stemPositions[5] = pos.z;
            handle.stemLine.geometry.attributes.position.needsUpdate = true;
          }
        }
      }

      // WASD + Q/E camera flight (distance-adaptive speed, Shift boost)
      const rt = runtimeRef.current;
      if (keysDown.size > 0) {
        const fwd = (keysDown.has("KeyW") ? 1 : 0) - (keysDown.has("KeyS") ? 1 : 0);
        const strafe = (keysDown.has("KeyD") ? 1 : 0) - (keysDown.has("KeyA") ? 1 : 0);
        const vert = (keysDown.has("KeyE") ? 1 : 0) - (keysDown.has("KeyQ") ? 1 : 0);

        if (fwd !== 0 || strafe !== 0 || vert !== 0) {
          activeCam.getWorldDirection(camForward);
          camForward.y = 0;
          if (camForward.lengthSq() < 1e-6) {
            camForward.set(0, 0, -1);
          } else {
            camForward.normalize();
          }
          camRight.crossVectors(camForward, upAxis).normalize();

          moveVec
            .set(0, 0, 0)
            .addScaledVector(camForward, fwd)
            .addScaledVector(camRight, strafe)
            .addScaledVector(upAxis, vert);
          if (moveVec.lengthSq() > 0) {
            moveVec.normalize();
            const distNow = Math.max(0.5, getEffectiveViewDist());
            const boost =
              keysDown.has("ShiftLeft") || keysDown.has("ShiftRight") ? 2.6 : 1.0;
            const step = distNow * 0.78 * boost * dtSec;
            perspCam.position.addScaledVector(moveVec, step);
            orthoCam.position.addScaledVector(moveVec, step);
            controls.target.addScaledVector(moveVec, step);
            if (rt) {
              rt.trackedBodyId = null;
              rt.lastTrackedPos = null;
              rt.lastOwnShipPos = null;
            }
            if (useAppStore.getState().followingOwnShip) {
              useAppStore.getState().setFollowingOwnShip(false);
            }
          }
        }
      }

      // Smoothly follow tracked body if active
      if (rt && rt.trackedBodyId !== null) {
        const pTrack = posMap.get(rt.trackedBodyId);
        if (pTrack) {
          const cur = new THREE.Vector3(pTrack.x, pTrack.y, pTrack.z);
          if (rt.lastTrackedPos) {
            const delta = cur.clone().sub(rt.lastTrackedPos);
            perspCam.position.add(delta);
            orthoCam.position.add(delta);
            controls.target.add(delta);
          }
          rt.lastTrackedPos = cur;
        }
      }

      // Update zoom-adaptive cartographic coordinate grid, ortho depth frustum, & starfield shell
      const camDist = getEffectiveViewDist();

      // Keep OrthographicCamera standoff and near/far tightly scaled to camDist so 24-bit linear
      // depth precision stays sharp from 1 km moon closeups up to 30,000 LS system overviews.
      if (activeCameraMode === "isometric") {
        const desiredStandOff = Math.max(camDist * 3.5, isTrue ? 120 : 20);
        const curOffset = camForward.copy(orthoCam.position).sub(controls.target);
        const curLen = curOffset.length();
        if (curLen > 1e-6 && Math.abs(curLen - desiredStandOff) / desiredStandOff > 0.05) {
          curOffset.multiplyScalar(desiredStandOff / curLen);
          orthoCam.position.copy(controls.target).add(curOffset);
        }
        const desiredNear = Math.max(0.05, desiredStandOff * 0.02);
        const desiredFar = desiredStandOff * 4.5;
        if (
          Math.abs(orthoCam.near - desiredNear) / Math.max(desiredNear, 1e-5) > 0.05 ||
          Math.abs(orthoCam.far - desiredFar) / Math.max(desiredFar, 1e-5) > 0.05
        ) {
          orthoCam.near = desiredNear;
          orthoCam.far = desiredFar;
          orthoCam.updateProjectionMatrix();
        }
      }

      // Keep backdrop starfield shell safely inside camera far plane at all zoom scales
      starField.position.copy(controls.target);
      starField.scale.setScalar(Math.max(12, camDist * 2.1));

      cameraCursorGroup.visible = !state.followingOwnShip;
      cameraCursorGroup.position.copy(controls.target);
      cameraCursorGroup.scale.setScalar(Math.max(0.025, camDist * 0.015));
      adaptiveGrid.mesh.visible = state.showGrid && state.gridOpacity > 0.005;
      if (adaptiveGrid.mesh.visible) {
        const anchorPos =
          state.followingOwnShip && rt?.lastOwnShipPos
            ? rt.lastOwnShipPos
            : rt && rt.trackedBodyId !== null
              ? posMap.get(rt.trackedBodyId) ?? { x: 0, y: 0, z: 0 }
              : { x: 0, y: 0, z: 0 };
        const fadeRadius = Math.max(2.0, camDist * 2.1);
        const logScale = Math.log10(Math.max(1e-3, camDist * 0.14));
        const floorLog = Math.floor(logScale);
        const minorStep = Math.pow(10, floorLog);
        const majorStep = minorStep * 10;

        // Compute grid phase mod majorStep in f64 so shader coordinates stay O(fadeRadius)
        const dx = controls.target.x - anchorPos.x;
        const dz = controls.target.z - anchorPos.z;
        const phaseX = ((dx % majorStep) + majorStep) % majorStep;
        const phaseZ = ((dz % majorStep) + majorStep) % majorStep;

        adaptiveGrid.mesh.position.set(controls.target.x, anchorPos.y, controls.target.z);
        adaptiveGrid.mesh.scale.set(fadeRadius, 1, fadeRadius);
        adaptiveGrid.uniforms.uMinorStep.value = minorStep;
        adaptiveGrid.uniforms.uMajorStep.value = majorStep;
        adaptiveGrid.uniforms.uBlend.value = logScale - floorLog;
        adaptiveGrid.uniforms.uFadeRadius.value = fadeRadius;
        adaptiveGrid.uniforms.uOpacity.value = state.gridOpacity;
        adaptiveGrid.uniforms.uPhaseXZ.value.set(phaseX, phaseZ);
        adaptiveGrid.uniforms.uOriginOffsetXZ.value.set(
          anchorPos.x - controls.target.x,
          anchorPos.z - controls.target.z
        );
      }

      // Update Warped Spacetime Potential Fabric & live f64 Lagrange Points (L1-L5)
      const gravOn = showGravityWellsRef.current;
      spacetimeGroup.visible = gravOn;
      lagrangeGroup.visible = gravOn;
      if (gravOn) {
        const fabricSpan = isTrue
          ? Math.max(20, Math.min(4_000_000, camDist * 2.5))
          : Math.max(8, Math.min(130, camDist * 2.4));
        const cx = controls.target.x;
        const cz = controls.target.z;
        const stDirty =
          Math.abs(epoch - lastStEpoch) > 0.5 ||
          Math.abs(cx - lastStCx) > fabricSpan * 0.002 ||
          Math.abs(cz - lastStCz) > fabricSpan * 0.002 ||
          Math.abs(fabricSpan - lastStSpan) > fabricSpan * 0.005;

        if (stDirty) {
          lastStEpoch = epoch;
          lastStCx = cx;
          lastStCz = cz;
          lastStSpan = fabricSpan;

          const maxWellDepth = fabricSpan * 0.125;
          const baseY = -fabricSpan * 0.012;
          const halfSpan = fabricSpan * 0.5;
          const softBase = Math.max(
            0.28,
            (fabricSpan / SPACETIME_SEGMENTS) * 1.45
          );

          spacetimeSources.length = 0;
          for (const [id, handle] of handles.entries()) {
            if (handle.body.bodyType === "Barycentre") continue;
            const pos = posMap.get(id);
            if (!pos) continue;
            if (
              Math.abs(pos.x - cx) > halfSpan * 1.75 ||
              Math.abs(pos.z - cz) > halfSpan * 1.75
            ) {
              continue;
            }
            const mKg = bodyMassMap.get(id) ?? 0;
            const logM = mKg > 0 ? Math.log10(mKg) : 21.5;
            const tMass = Math.max(0.08, Math.min(1, (logM - 20.5) / 10));
            const isStar = handle.body.bodyType === "Star";
            const weight =
              (isStar ? 1.85 : 0.25 + tMass * tMass * 1.15) *
              (fabricSpan * 0.065);
            const softening = isStar
              ? softBase * 1.5
              : softBase * (0.75 + tMass * 0.5);
            spacetimeSources.push({
              x: pos.x,
              z: pos.z,
              weight,
              softening,
            });
          }

          const posAttr = spacetimeGeo.attributes
            .position as THREE.BufferAttribute;
          const colAttr = spacetimeGeo.attributes
            .color as THREE.BufferAttribute;
          const refPhi = fabricSpan * 0.095;
          const step = fabricSpan / SPACETIME_SEGMENTS;
          let idx = 0;
          for (let iz = 0; iz <= SPACETIME_SEGMENTS; iz++) {
            const wz = cz - halfSpan + iz * step;
            for (let ix = 0; ix <= SPACETIME_SEGMENTS; ix++) {
              const wx = cx - halfSpan + ix * step;
              const { depth, dragNorm } = evaluateSpacetimeWell(
                wx,
                wz,
                spacetimeSources,
                maxWellDepth,
                refPhi
              );
              posAttr.setXYZ(idx, wx, baseY + depth, wz);
              const rgb = spacetimeDragColorRgb(dragNorm);
              colAttr.setXYZ(idx, rgb.r, rgb.g, rgb.b);
              idx += 1;
            }
          }
          posAttr.needsUpdate = true;
          colAttr.needsUpdate = true;
        }

        let poolIdx = 0;
        const lMarkerScale = isTrue
          ? Math.max(0.25, camDist * 0.008)
          : Math.min(0.22, Math.max(0.02, camDist * 0.0065));
        const isHip88323Scene =
          (state.snapshot?.systemAddress ?? 560182888811) === 560182888811;
        for (const pair of isHip88323Scene ? HIP_88323_LAGRANGE_PAIRS : []) {
          const p1 = posMap.get(pair.primaryId);
          const p2 = posMap.get(pair.secondaryId);
          const m1 = bodyMassMap.get(pair.primaryId) ?? 0;
          const m2 = bodyMassMap.get(pair.secondaryId) ?? 0;
          if (!p1 || !p2 || m1 <= 0 || m2 <= 0) continue;
          const pts = computeLagrangePoints3D(p1, p2, m1, m2);
          for (const pt of pts) {
            if (poolIdx >= lagrangeMarkerPool.length) break;
            const marker = lagrangeMarkerPool[poolIdx++];
            marker.visible = true;
            marker.position.set(pt.pos.x, pt.pos.y, pt.pos.z);
            marker.scale.setScalar(lMarkerScale);
            marker.material =
              pt.id === "L4" || pt.id === "L5"
                ? pt.stable
                  ? lagrangeTrojanMat
                  : lagrangeUnstableTrojanMat
                : lagrangeSaddleMat;
          }
        }
        for (; poolIdx < lagrangeMarkerPool.length; poolIdx++) {
          lagrangeMarkerPool[poolIdx].visible = false;
        }
      }

      // Update selection reticle
      const selId = state.selectedBodyId;
      const selPos = selId !== null ? posMap.get(selId) : undefined;
      if (selId !== null && selPos) {
        reticleMesh.visible = true;
        reticleMesh.position.set(selPos.x, selPos.y, selPos.z);
        const layoutNode = compressedLayout.nodes.get(selId);
        const selBody = bodiesRef.current.find((b) => b.bodyId === selId);
        const trueR = (selBody?.radiusM ?? 2_000_000) / TRUE_SCALE_METERS_PER_UNIT;
        const rBase = isTrue
          ? Math.max(trueR * 1.35, camDist * 0.012)
          : Math.max(0.08, layoutNode?.selfExtentVis ?? 0.1);
        reticleMesh.scale.setScalar(rBase);
        reticleMesh.rotation.y += dtSec * 0.6;
      } else {
        reticleMesh.visible = false;
      }

      // Update live ship & multi-commander kinematic tracks (Phase 10A)
      const viewW = container.clientWidth;
      const viewH = container.clientHeight;
      const liveTel = state.liveTelemetry;
      const activeAnchors =
        state.showPilots && liveTel
          ? [
              ...(liveTel.selfAnchor ? [liveTel.selfAnchor] : []),
              ...liveTel.remoteAnchors,
            ].filter((a) => anchorInThisSystem(a) && a.mode !== "offline")
          : [];

      const seenPilotIds = new Set<string>();
      if (activeAnchors.length > 0) {
        const realNowS = Date.now() / 1000;
        const liveWorldM = propagateSystemAtEpoch(bodiesRef.current, realNowS);
        const trueAnchorM = isTrue
          ? liveWorldM.get(state.selectedBodyId ?? 1) ??
            liveWorldM.get(1) ?? { x: 0, y: 0, z: 0 }
          : null;
        const pulse = 0.72 + 0.28 * Math.sin(nowMs * 0.006);

        for (const anchor of activeAnchors) {
          const track = evaluatePilotTrack(
            anchor,
            bodiesRef.current,
            realNowS,
            liveWorldM
          );
          if (!track) continue;
          seenPilotIds.add(anchor.userId);
          const ph = getOrCreatePilotHandle(anchor.userId, anchor.isSelf);

          let px = 0;
          let py = 0;
          let pz = 0;
          let fx = track.forwardDir.x;
          let fy = track.forwardDir.y;
          let fz = track.forwardDir.z;
          let cStart: Vec3 | null = null;
          let cEnd: Vec3 | null = null;

          if (!isTrue) {
            const proj = projectPilotToCompressedScene(
              track,
              posMap,
              compressedLayout
            );
            px = proj.posVis.x;
            py = proj.posVis.y;
            pz = proj.posVis.z;
            fx = proj.forwardVis.x;
            fy = proj.forwardVis.y;
            fz = proj.forwardVis.z;
            cStart = proj.corridorStartVis;
            cEnd = proj.corridorEndVis;
          } else if (trueAnchorM) {
            const f32 = floatingOriginFloat32(
              track.worldPosM,
              trueAnchorM,
              TRUE_SCALE_METERS_PER_UNIT
            );
            px = f32[0];
            py = f32[1];
            pz = f32[2];
            if (track.corridorOriginM && track.corridorDestM) {
              const s32 = floatingOriginFloat32(
                track.corridorOriginM,
                trueAnchorM,
                TRUE_SCALE_METERS_PER_UNIT
              );
              const e32 = floatingOriginFloat32(
                track.corridorDestM,
                trueAnchorM,
                TRUE_SCALE_METERS_PER_UNIT
              );
              cStart = { x: s32[0], y: s32[1], z: s32[2] };
              cEnd = { x: e32[0], y: e32[1], z: e32[2] };
            }
          }

          // Sleek view-mode-aware ship chevron scaling (stays compact when zoomed in so halo never clips neighboring bodies)
          const shipScale = isTrue
            ? Math.max(0.08, camDist * 0.0075)
            : Math.min(0.32, Math.max(0.012, camDist * 0.0068));
          ph.chevron.visible = true;
          ph.chevron.position.set(px, py, pz);
          ph.chevron.scale.setScalar(shipScale);
          pilotLookTarget.set(px + fx, py + fy, pz + fz);
          ph.chevron.lookAt(pilotLookTarget);

          // Smoothly ride along with own ship when Follow mode is active (while still permitting free orbit/zoom)
          if (anchor.isSelf && rt) {
            if (state.followingOwnShip) {
              const curShipVec = new THREE.Vector3(px, py, pz);
              if (rt.lastOwnShipPos) {
                const delta = curShipVec.clone().sub(rt.lastOwnShipPos);
                perspCam.position.add(delta);
                orthoCam.position.add(delta);
                controls.target.add(delta);
              }
              rt.lastOwnShipPos = curShipVec;
            } else if (rt.lastOwnShipPos) {
              rt.lastOwnShipPos = null;
            }
          }

          ph.halo.visible = true;
          ph.halo.position.set(px, py, pz);
          const haloMult =
            anchor.confidence === "exact"
              ? 1.06
              : anchor.confidence === "estimated"
                ? 1.22 + 0.12 * pulse
                : 1.38 + 0.16 * pulse;
          ph.halo.scale.setScalar(shipScale * haloMult);
          ph.haloMat.opacity =
            anchor.confidence === "exact" ? 0.65 : 0.28 + 0.25 * pulse;

          if (cStart && cEnd) {
            ph.corridorLine.visible = true;
            ph.corridorPositions[0] = cStart.x;
            ph.corridorPositions[1] = cStart.y;
            ph.corridorPositions[2] = cStart.z;
            ph.corridorPositions[3] = cEnd.x;
            ph.corridorPositions[4] = cEnd.y;
            ph.corridorPositions[5] = cEnd.z;
            ph.corridorLine.geometry.attributes.position.needsUpdate = true;
          } else {
            ph.corridorLine.visible = false;
          }

          // Project pilot ship tag into HUD layer
          projVec.set(px, py, pz).project(activeCam);
          if (projVec.z >= -1 && projVec.z <= 1) {
            const sx = (projVec.x * 0.5 + 0.5) * viewW;
            const sy = (-projVec.y * 0.5 + 0.5) * viewH;
            if (sx >= -80 && sx <= viewW + 80 && sy >= -24 && sy <= viewH + 24) {
              const who = anchor.isSelf
                ? "▲ YOU"
                : `▲ ${anchor.handle ? `@${anchor.handle}` : anchor.cmdrName}`;
              const labelTxt = `${who} · ${track.statusLabel}`;
              if (ph.labelEl.textContent !== labelTxt) {
                ph.labelEl.textContent = labelTxt;
              }
              ph.labelEl.style.display = "block";
              ph.labelEl.style.transform = `translate3d(${Math.round(sx + 10)}px, ${Math.round(sy - 22)}px, 0)`;
              ph.labelEl.style.backgroundColor = anchor.isSelf
                ? "rgba(10, 26, 34, 0.9)"
                : "rgba(14, 20, 34, 0.88)";
              ph.labelEl.style.borderColor =
                anchor.confidence === "exact"
                  ? "#4FB39A"
                  : anchor.scoActive
                    ? "#F04E5E"
                    : "#38D9F5";
              ph.labelEl.style.color = anchor.isSelf ? "#EDF2FA" : "#6CC6FF";
              const focusBody =
                anchor.latLonAlt?.bodyId ??
                anchor.destBodyId ??
                anchor.originBodyId ??
                1;
              ph.labelEl.onclick = (ev) => {
                ev.stopPropagation();
                if (anchor.isSelf) {
                  useAppStore.getState().requestCameraFocus("my_ship");
                } else {
                  useAppStore
                    .getState()
                    .requestCameraFocus("selected_body", focusBody);
                }
              };
            } else {
              ph.labelEl.style.display = "none";
            }
          } else {
            ph.labelEl.style.display = "none";
          }
        }
      }

      for (const [uid, ph] of pilotHandles.entries()) {
        if (!seenPilotIds.has(uid)) {
          ph.chevron.visible = false;
          ph.halo.visible = false;
          ph.corridorLine.visible = false;
          ph.labelEl.style.display = "none";
        }
      }

      controls.update();
      renderer.render(scene, activeCam);

      // Project screen-space HUD labels cleanly with priority-based collision culling

      if (!state.showLabels) {
        for (const el of labelEls.values()) {
          el.style.display = "none";
        }
      } else {
        type LabelCandidate = {
          el: HTMLButtonElement;
          sx: number;
          sy: number;
          estW: number;
          priority: number;
          isSel: boolean;
          isStar: boolean;
          depotsCount: number;
          carriersCount: number;
        };

        const candidates: LabelCandidate[] = [];

        for (const [id, el] of labelEls.entries()) {
          const handle = handles.get(id);
          const pos = posMap.get(id);
          if (!handle || !pos) {
            el.style.display = "none";
            continue;
          }

          const isSel = id === state.selectedBodyId;
          const isStar = handle.body.bodyType === "Star";
          const bodySites = bodyConstructionsRef.current.get(id) ?? [];
          const activeSitesCount = bodySites.filter(
            (c) => c.state === "active"
          ).length;
          const builtSitesCount = bodySites.filter(
            (c) => c.state === "built"
          ).length;
          const bodyCarriers = hipCarriersRef.current.filter(
            (c) => c.parkedBodyId === id
          );
          const hasActivity = bodySites.length > 0 || bodyCarriers.length > 0;
          let isStarBarycentreChild = false;
          if (handle.body.bodyType === "Planet") {
            let curParent = handles.get(handle.body.parentId);
            let hops = 0;
            while (curParent && curParent.body.bodyType === "Barycentre" && hops < 6) {
              if (
                curParent.body.parentType === "Star" ||
                curParent.body.parentId === 0 ||
                !handles.has(curParent.body.parentId)
              ) {
                isStarBarycentreChild = true;
                break;
              }
              const nextP = handles.get(curParent.body.parentId);
              if (nextP?.body.bodyType === "Star") {
                isStarBarycentreChild = true;
                break;
              }
              curParent = nextP;
              hops += 1;
            }
          }
          const isMajor =
            isStar ||
            isSel ||
            hasActivity ||
            handle.body.parentType === "Star" ||
            isStarBarycentreChild ||
            (isHip88323 && (handle.body.bodyId === 46 || handle.body.bodyId === 54));

          const showThis = isMajor || camDist < (isTrue ? 200_000 : 18);
          if (!showThis) {
            el.style.display = "none";
            continue;
          }

          projVec.set(pos.x, pos.y, pos.z).project(activeCam);
          if (projVec.z > 1 || projVec.z < -1) {
            el.style.display = "none";
            continue;
          }
          const sx = (projVec.x * 0.5 + 0.5) * viewW;
          const sy = (-projVec.y * 0.5 + 0.5) * viewH;
          if (sx < -40 || sx > viewW + 40 || sy < -20 || sy > viewH + 20) {
            el.style.display = "none";
            continue;
          }

          const shortName = stripSystemPrefix(handle.body.name, activeSystemName);
          const activeSuffix =
            activeSitesCount > 0 ? ` · ⚒${activeSitesCount}` : "";
          const builtSuffix =
            builtSitesCount > 0 ? ` · ◆${builtSitesCount}` : "";
          const carrierSuffix =
            bodyCarriers.length > 0 ? ` · ⬦${bodyCarriers.length}` : "";
          const nextLabel = `${shortName}${activeSuffix}${builtSuffix}${carrierSuffix}`;
          if (el.textContent !== nextLabel) {
            el.textContent = nextLabel;
          }

          const priority = isSel
            ? 100
            : isStar
              ? 80
              : activeSitesCount > 0
                ? 70
                : builtSitesCount > 0
                  ? 65
                  : bodyCarriers.length > 0
                    ? 60
                    : isMajor
                      ? 40
                      : 10;

          candidates.push({
            el,
            sx,
            sy,
            estW: Math.max(32, nextLabel.length * 6.5 + 16),
            priority,
            isSel,
            isStar,
            depotsCount: activeSitesCount,
            carriersCount: bodyCarriers.length,
          });
        }

        candidates.sort((a, b) => b.priority - a.priority);
        const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
        const labelH = 19;
        const pad = 4;

        for (const c of candidates) {
          const x1 = c.sx + 8 - pad;
          const y1 = c.sy - 10 - pad;
          const x2 = x1 + c.estW + pad * 2;
          const y2 = y1 + labelH + pad * 2;

          let overlaps = false;
          if (!c.isSel) {
            for (const box of placed) {
              if (x1 < box.x2 && x2 > box.x1 && y1 < box.y2 && y2 > box.y1) {
                overlaps = true;
                break;
              }
            }
          }

          if (overlaps) {
            c.el.style.display = "none";
            continue;
          }

          placed.push({ x1, y1, x2, y2 });
          c.el.style.display = "block";
          c.el.style.transform = `translate3d(${Math.round(c.sx + 8)}px, ${Math.round(c.sy - 10)}px, 0)`;

          if (c.isSel) {
            c.el.style.backgroundColor =
              state.activeLayer === "global"
                ? "rgba(59, 158, 255, 0.22)"
                : "rgba(217, 56, 72, 0.22)";
            c.el.style.borderColor =
              state.activeLayer === "global" ? "#3B9EFF" : "#D93848";
            c.el.style.color = "#EDF2FA";
            c.el.style.zIndex = "20";
          } else {
            c.el.style.backgroundColor = "rgba(16, 18, 24, 0.78)";
            c.el.style.borderColor =
              c.depotsCount > 0
                ? "rgba(217, 155, 56, 0.65)"
                : c.carriersCount > 0
                  ? "rgba(59, 158, 255, 0.55)"
                  : c.isStar
                    ? "#32394B"
                    : "rgba(36, 41, 54, 0.7)";
            c.el.style.color =
              c.depotsCount > 0
                ? "#F5C97B"
                : c.isStar
                  ? "#E6E8EE"
                  : "#8B93A7";
            c.el.style.zIndex = c.isStar || c.depotsCount > 0 ? "12" : "5";
          }
        }
      }
    };

    rafId = requestAnimationFrame(animate);

    // Plan 38: once initial framing is applied and two frames have rendered,
    // the new system counts as settled and the overlay may fade out.
    const transitionAtBuild = useAppStore.getState().systemTransition;
    const builtAddress = useAppStore.getState().snapshot?.systemAddress ?? null;
    let settleRaf1 = 0;
    let settleRaf2 = 0;
    if (
      transitionAtBuild.phase !== "idle" &&
      transitionAtBuild.phase !== "error" &&
      (transitionAtBuild.toAddress == null ||
        transitionAtBuild.toAddress === builtAddress)
    ) {
      settleRaf1 = requestAnimationFrame(() => {
        settleRaf2 = requestAnimationFrame(() => {
          const t = useAppStore.getState().systemTransition;
          if (
            t.seq === transitionAtBuild.seq &&
            (t.phase === "switching" || t.phase === "building-scene")
          ) {
            useAppStore.getState().markSystemTransitionPhase(t.seq, "settling");
          }
        });
      });
    }

    // Plan 53 F3: bridge capture can request an immediate redraw.
    const onBridgeRedraw = () => renderer.render(scene, activeCam);
    window.addEventListener("ai-relic:redraw-webgl", onBridgeRedraw);

    return () => {
      window.removeEventListener("ai-relic:redraw-webgl", onBridgeRedraw);
      cancelAnimationFrame(settleRaf1);
      cancelAnimationFrame(settleRaf2);
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("click", onClick);
      renderer.domElement.removeEventListener("dblclick", onDblClick);
      renderer.domElement.removeEventListener("wheel", onWheelStepUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onWindowBlur);
      disposeObjectTree(scene);
      sphereGeo.dispose();
      spacetimeGeo.dispose();
      spacetimeFillMat.dispose();
      spacetimeWireMat.dispose();
      lagrangeGeo.dispose();
      lagrangeSaddleMat.dispose();
      lagrangeTrojanMat.dispose();
      lagrangeUnstableTrojanMat.dispose();
      baryGeo.dispose();
      pilotConeGeo.dispose();
      pilotHaloGeo.dispose();
      reticleGeo.dispose();
      controls.dispose();
      // Plan 38: keep the renderer and its canvas alive across rebuilds.
      labelsLayer.innerHTML = "";
      runtimeRef.current = null;
    };
    // Key strictly on structural body topology & projectionMode so live journal updates never reset the camera
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodiesTopologyKey, compressedLayout, projectionMode, rendererEpoch]);

  const focusPresets = useMemo<
    Array<{ key: string; preset: CameraFocusPreset; bodyId?: number; label: string }>
  >(() => {
    if (isHip88323) {
      return [
        { key: "whole", preset: "whole_system", label: "Whole System" },
        { key: "star_a", preset: "star_a", label: "Star A" },
        { key: "cluster_bc", preset: "cluster_bc", label: "Cluster BC" },
        { key: "gas_giants", preset: "gas_giants", label: "BC 1 / BC 2" },
      ];
    }
    const items: Array<{
      key: string;
      preset: CameraFocusPreset;
      bodyId?: number;
      label: string;
    }> = [{ key: "whole", preset: "whole_system", label: "Whole System" }];

    const stars = bodies
      .filter((b) => b.bodyType === "Star")
      .sort((a, b) => (a.distanceToArrivalLs ?? 0) - (b.distanceToArrivalLs ?? 0))
      .slice(0, 3);
    for (const s of stars) {
      const short = stripSystemPrefix(s.name, activeSystemName);
      items.push({
        key: `star_${s.bodyId}`,
        preset: "selected_body",
        bodyId: s.bodyId,
        label: short === s.name ? "Primary Star" : `Star ${short}`,
      });
    }

    const topBarycentres = bodies
      .filter(
        (b) =>
          b.bodyType === "Barycentre" &&
          (b.parentType === "Star" || b.parentId === 0)
      )
      .slice(0, 2);
    for (const bary of topBarycentres) {
      items.push({
        key: `bary_${bary.bodyId}`,
        preset: "selected_body",
        bodyId: bary.bodyId,
        label: `Bary #${bary.bodyId}`,
      });
    }
    return items;
  }, [isHip88323, bodies, activeSystemName]);

  const activePresetAccent =
    activeLayer === "global"
      ? "border-accent/60 text-accent-hi bg-accent/15"
      : "border-status-critical/60 text-status-warning bg-status-critical/15";

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {!embedded && <MapScaleBreadcrumb />}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* 3D WebGL2 Viewport + Overlay HUD */}
        <div className="relative flex-1 min-w-0 min-h-0 bg-surface-canvas overflow-hidden">
          <div ref={containerRef} className="w-full h-full" />
          <div
            ref={labelsLayerRef}
            className="pointer-events-none absolute inset-0 overflow-hidden"
          />

          {/* Plan 38: star-system switch transition overlay (below the z-30 HUD bars) */}
          <SystemSwitchOverlay currentSystemName={activeSystemName} />
          {emptySystemNotice && transitionPhase !== "error" && (
            <div
              role="status"
              className="pointer-events-none absolute inset-x-0 bottom-16 z-20 flex justify-center"
            >
              <div
                className="border px-3 py-1.5 text-caption font-mono-tabular uppercase tracking-wider"
                style={{
                  background: "var(--relic-panel relic-hud-frame)",
                  borderColor: "var(--relic-border)",
                  color: "var(--relic-text-dim)",
                }}
              >
                {emptySystemNotice}
              </div>
            </div>
          )}

          {/* Unified Collision-Free Top Overlay Bar */}
          <div className="pointer-events-none absolute top-3 inset-x-3 flex flex-wrap items-center justify-between gap-2 z-30">
            {/* Left: Camera Focus & Quick Body Jump */}
            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 min-w-0">
              <div className="flex items-center border border-hairline bg-surface-panel/90 backdrop-blur-xs">
                {focusPresets.map((p) => {
                  const isActive =
                    p.bodyId != null
                      ? focusRequest.preset === "selected_body" &&
                        focusRequest.bodyId === p.bodyId
                      : focusRequest.preset === p.preset;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => {
                        if (p.bodyId != null) {
                          setSelectedBodyId(p.bodyId);
                          requestCameraFocus("selected_body", p.bodyId);
                        } else {
                          requestCameraFocus(p.preset);
                        }
                      }}
                      className={`px-2 py-1.5 text-micro font-mono-tabular uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                        isActive
                          ? activePresetAccent
                          : "text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <select
                aria-label="Jump to body"
                value={selectedBodyId ?? ""}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setSelectedBodyId(id);
                  onSelectBodyRef.current?.(id);
                  requestCameraFocus("selected_body", id);
                }}
                className="max-w-[148px] truncate bg-surface-panel/90 border border-hairline text-micro font-mono-tabular text-ink px-2 py-1.5 focus:outline-none focus:border-accent"
              >
                {bodies.map((b) => (
                  <option key={b.bodyId} value={b.bodyId}>
                    {stripSystemPrefix(b.name, activeSystemName)} ({b.bodyType})
                  </option>
                ))}
              </select>
            </div>

            {/* Right: Compact Icon Toolbar (Scale, Camera Mode, & Visual Layers) */}
            <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
            {/* Scale Mode: Compressed 4D vs 1:1 Floating Origin */}
            <div className="flex items-center border border-hairline bg-surface-panel/90 backdrop-blur-xs">
              <button
                type="button"
                onClick={() => setProjectionMode("compressed")}
                title="Compressed 4D Orrery (zero-clipping hierarchical scale)"
                className={`px-2 py-1.5 text-micro font-mono-tabular uppercase cursor-pointer flex items-center gap-1 ${
                  projectionMode === "compressed"
                    ? "bg-accent/20 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>4D</span>
              </button>
              <button
                type="button"
                onClick={() => setProjectionMode("true_scale")}
                title="True 1:1 Physical Distance Scale (f64 Floating Origin)"
                className={`px-2 py-1.5 border-l border-hairline text-micro font-mono-tabular uppercase cursor-pointer flex items-center gap-1 ${
                  projectionMode === "true_scale"
                    ? "bg-status-critical/20 text-status-warning"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>1:1</span>
              </button>
            </div>

            {/* Camera Projection: Isometric (Orthographic) vs Perspective */}
            <div className="flex items-center border border-hairline bg-surface-panel/90 backdrop-blur-xs">
              <button
                type="button"
                aria-label="Isometric camera"
                onClick={() => setCameraMode("isometric")}
                title="Isometric (Orthographic) Orrery Camera — parallel grid lines"
                className={`p-1.5 cursor-pointer ${
                  cameraMode === "isometric"
                    ? "bg-accent/20 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Perspective camera"
                onClick={() => setCameraMode("perspective")}
                title="Perspective 3D Camera — depth foreshortening"
                className={`p-1.5 border-l border-hairline cursor-pointer ${
                  cameraMode === "perspective"
                    ? "bg-accent/20 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <Box className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Camera Orientation Presets: Top, Bottom, Front (+Z), Side (+X), 3/4 Angle */}
            <div className="flex items-center border border-hairline bg-surface-panel/90 backdrop-blur-xs">
              {(
                [
                  { id: "top", label: "Top-Down View (+Y above ecliptic)" },
                  { id: "bottom", label: "Bottom-Up View (-Y below ecliptic)" },
                  { id: "front", label: "Front Ecliptic Profile (+Z edge-on)" },
                  { id: "side", label: "Side Ecliptic Profile (+X edge-on)" },
                  { id: "angle", label: "Default 3/4 Angled View" },
                ] as Array<{ id: CameraAnglePreset; label: string }>
              ).map((preset, idx) => (
                <button
                  key={preset.id}
                  type="button"
                  aria-label={preset.label}
                  title={preset.label}
                  onClick={() => runtimeRef.current?.orientCamera(preset.id)}
                  className={`p-1.5 cursor-pointer text-ink-secondary hover:text-accent-hi hover:bg-accent/15 transition-colors ${
                    idx > 0 ? "border-l border-hairline" : ""
                  }`}
                >
                  <OrientationCubeIcon face={preset.id} />
                </button>
              ))}
            </div>

            {/* Visual Layer Icon Strip */}
            <div className="flex items-center border border-hairline bg-surface-panel/90 backdrop-blur-xs">
              <button
                type="button"
                aria-label="Toggle depth stems"
                onClick={() => setShowDropStems(!showDropStems)}
                title="Inclination Depth Stems"
                className={`p-1.5 cursor-pointer ${
                  showDropStems
                    ? "bg-status-critical/15 text-status-warning"
                    : "text-ink-tertiary hover:text-ink"
                }`}
              >
                <GitCommitVertical className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Toggle thermal velocity overlay"
                onClick={() => setShowThermalVelocity(!showThermalVelocity)}
                title="Orbital Velocity Thermal Spectrum"
                className={`p-1.5 border-l border-hairline cursor-pointer ${
                  showThermalVelocity
                    ? "bg-accent/15 text-accent-hi"
                    : "text-ink-tertiary hover:text-ink"
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Toggle gravitational influence and Lagrange points"
                onClick={() => setShowGravityWells((v) => !v)}
                title="Warped Spacetime Gravity Wells & f64 Lagrange Points (L1–L5)"
                className={`p-1.5 border-l border-hairline cursor-pointer ${
                  showGravityWells
                    ? "bg-accent/20 text-accent-hi"
                    : "text-ink-tertiary hover:text-ink"
                }`}
              >
                <Magnet className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Toggle body labels"
                onClick={() => setShowLabels(!showLabels)}
                title="Body HUD Labels"
                className={`p-1.5 border-l border-hairline cursor-pointer ${
                  showLabels
                    ? "bg-surface-elevated text-ink"
                    : "text-ink-tertiary hover:text-ink"
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Toggle live ships"
                onClick={() => setShowPilots(!showPilots)}
                title="Live Commander Ship Tracking"
                className={`p-1.5 border-l border-hairline cursor-pointer ${
                  showPilots
                    ? "bg-accent-hi/15 text-accent-hi"
                    : "text-ink-tertiary hover:text-ink"
                }`}
              >
                <Navigation className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Toggle coordinate grid"
                onClick={() => setShowGrid(!showGrid)}
                title="Coordinate Grid"
                className={`p-1.5 border-l border-hairline cursor-pointer ${
                  showGrid
                    ? "bg-surface-elevated text-ink"
                    : "text-ink-tertiary hover:text-ink"
                }`}
              >
                <Grid3x3 className="w-3.5 h-3.5" />
              </button>
              {showGrid && (
                <div
                  className="flex items-center gap-1 px-2 border-l border-hairline"
                  title="Grid opacity"
                >
                  <input
                    type="range"
                    aria-label="Grid opacity"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={gridOpacity}
                    onChange={(e) => setGridOpacity(Number(e.target.value))}
                    className="w-12 h-1 accent-accent cursor-pointer"
                  />
                  <span className="text-micro font-mono-tabular text-ink-secondary w-6 text-right">
                    {Math.round(gridOpacity * 100)}%
                  </span>
                </div>
              )}
            </div>
            </div>
          </div>

          {/* Bottom-Left BGS State Pill + Controls Hint (grouped so they never overlap) */}
          {!embedded && (
          <div className="absolute bottom-3 left-3 z-30 flex items-center gap-2 max-w-[calc(100%-22rem)]">
            {snapshot?.systemBgs && (
              <button
                type="button"
                onClick={() => setActiveView("factions")}
                title={`Open ${activeSystemName} Factions & Conflict Zone Coordinator`}
                className="shrink-0 flex items-center gap-2 px-2.5 py-1.5 bg-surface-panel/92 border border-hairline hover:border-accent backdrop-blur-xs text-micro font-mono-tabular cursor-pointer transition-colors"
              >
                <Flag className="w-3 h-3 text-accent-hi shrink-0" />
                <span className="text-ink-secondary uppercase">BGS:</span>
                <span
                  className={`px-1.5 py-0.25 text-micro uppercase border ${
                    bgsSummary.controllingTone === "teal"
                      ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                      : bgsSummary.controllingTone === "amber"
                        ? "border-status-active/50 bg-status-active/15 text-status-active"
                        : bgsSummary.controllingTone === "crimson"
                          ? "border-status-critical/50 bg-status-critical/15 text-status-warning"
                          : "border-accent/45 bg-accent/12 text-accent-hi"
                  }`}
                >
                  {bgsSummary.controllingState}
                </span>
                {bgsSummary.activeConflictCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.25 text-micro uppercase border border-status-critical/60 bg-status-critical/20 text-status-critical">
                    <Swords className="w-2.5 h-2.5" />
                    <span>
                      {bgsSummary.activeConflictCount} CONFLICT
                      {bgsSummary.activeConflictCount > 1 ? "S" : ""}
                    </span>
                  </span>
                )}
              </button>
            )}
            {showGravityWells && (
              <div className="shrink-0 flex items-center gap-2 px-2.5 py-1.5 bg-surface-panel/92 border border-accent-hi/45 text-micro font-mono-tabular">
                <span className="text-accent-hi uppercase">Spacetime</span>
                <span className="inline-flex items-center gap-1 text-accent-hi">
                  <span className="w-2 h-2 bg-accent" />
                  Fast
                </span>
                <span className="inline-flex items-center gap-1 text-status-active">
                  <span className="w-2 h-2 bg-status-active" />
                  Drag
                </span>
                <span className="inline-flex items-center gap-1 text-status-warning">
                  <span className="w-2 h-2 bg-status-warning" />
                  Well
                </span>
              </div>
            )}
            <div className="pointer-events-none hidden xl:block px-2.5 py-1.5 bg-surface-panel/85 border border-hairline text-micro font-mono-tabular text-ink-secondary truncate">
              {projectionMode === "compressed"
                ? `COMPRESSED 4D · ${cameraMode.toUpperCase()} · WASD / Q-E FLY · DRAG ORBIT · SCROLL ZOOM · DBL-CLICK FOCUS`
                : `1:1 FLOATING ORIGIN · ${cameraMode.toUpperCase()} · WASD / Q-E FLY · CLICK BODY TO RE-ANCHOR`}
            </div>
          </div>
          )}

          {/* Bottom-Right Live Commander Flight Telemetry Pill */}
          {!embedded &&
            liveTelemetry?.selfAnchor &&
            liveTelemetry.selfAnchor.mode !== "offline" &&
            (liveTelemetry.selfAnchor.systemAddress != null
              ? liveTelemetry.selfAnchor.systemAddress === activeSystemAddress
              : isHip88323 && liveTelemetry.selfAnchor.inHip88323) && (
            <div className="absolute bottom-3 right-3 px-2.5 py-1.5 bg-surface-panel/92 border border-accent-hi/45 text-micro font-mono-tabular flex items-center gap-2 z-20">
              <Navigation className="w-3.5 h-3.5 text-accent-hi shrink-0" />
              <span
                className={`px-1 text-micro uppercase border ${
                  liveTelemetry.selfAnchor.confidence === "exact"
                    ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                    : liveTelemetry.selfAnchor.confidence === "estimated"
                      ? "border-accent-hi/50 bg-accent-hi/15 text-accent-hi"
                      : "border-ink-secondary/40 text-ink-secondary"
                }`}
              >
                {liveTelemetry.selfAnchor.confidence === "exact"
                  ? "EXACT"
                  : liveTelemetry.selfAnchor.confidence === "estimated"
                    ? "EST"
                    : "SECTOR"}
              </span>
              {liveTelemetry.selfAnchor.scoActive && (
                <span className="px-1 text-micro uppercase border border-status-warning/60 bg-status-critical/20 text-status-critical">
                  SCO
                </span>
              )}
              <span className="text-ink max-w-[220px] truncate">
                {liveTelemetry.selfAnchor.mode === "supercruise_transit" &&
                liveTelemetry.selfAnchor.destName
                  ? `SC → ${stripSystemPrefix(liveTelemetry.selfAnchor.destName, activeSystemName)}`
                  : liveTelemetry.selfAnchor.latLonAlt
                    ? `${liveTelemetry.selfAnchor.mode === "glide" ? "GLIDE" : "ORBITAL"} · ${stripSystemPrefix(liveTelemetry.selfAnchor.latLonAlt.bodyName, activeSystemName)}`
                    : liveTelemetry.selfAnchor.mode === "docked"
                      ? `DOCKED · ${liveTelemetry.selfAnchor.originStationName ?? "Station"}`
                      : liveTelemetry.selfAnchor.mode.toUpperCase()}
              </span>
              {liveTelemetry.remoteAnchors.length > 0 && (
                <span className="text-accent-hi">
                  +{liveTelemetry.remoteAnchors.length} YTEC
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  if (followingOwnShip) {
                    setFollowingOwnShip(false);
                  } else {
                    requestCameraFocus("my_ship");
                  }
                }}
                title={
                  followingOwnShip
                    ? "Camera locked to your ship (click to unlock, or fly away with WASD)"
                    : "Focus and smoothly follow your ship as it moves"
                }
                className={`px-1.5 py-0.5 border text-micro uppercase cursor-pointer transition-colors ${
                  followingOwnShip
                    ? "border-status-complete bg-status-complete/20 text-status-complete"
                    : "border-accent-hi/50 bg-accent-hi/10 text-accent-hi hover:bg-accent-hi/20"
                }`}
              >
                {followingOwnShip ? "Following" : "Follow"}
              </button>
            </div>
          )}
        </div>

        {!embedded && <BodyInspector />}
      </div>

      {/* 4D Time Scrubber */}
      {!embedded && <TimeController />}
    </div>
  );
}
