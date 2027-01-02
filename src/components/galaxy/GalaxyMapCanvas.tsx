import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import {
  createGalaxyScene,
  type GalaxyRteUniformState,
  type GalaxySceneController,
  type GalaxySceneVisualState,
} from "../../lib/galaxy/galaxyScene";
import type {
  UnpackedJumpTrack,
  UnpackedStarCloud,
} from "../../lib/galaxy/rteCloud";
import { computeGalacticBounds } from "../../lib/galaxy/model";
import type { FormalRouteModel } from "../../lib/galaxy/routeSystem";
import type {
  GalacticLink,
  GalacticNode,
  GalaxyCameraPreset,
  GalaxyCameraState,
} from "../../lib/galaxy/types";

export interface GalaxyMapCanvasProps {
  nodes: readonly GalacticNode[];
  visualState: GalaxySceneVisualState;
  routeModel?: FormalRouteModel | null;
  showRoute?: boolean;
  showCarrierArcs?: boolean;
  bridgeLinks?: readonly GalacticLink[];
  showBridges?: boolean;
  jumpTrailSegments?: readonly [[number, number, number], [number, number, number]][];
  showJumpTrail?: boolean;
  rteCloud?: UnpackedStarCloud | null;
  rteJumps?: UnpackedJumpTrack | null;
  rteUniforms?: GalaxyRteUniformState;
  onPickCloudStar?: (systemAddress: number, posLy: [number, number, number]) => void;
  initialCamera?: GalaxyCameraState | null;
  initialTopDown?: boolean;
  topDownLocked?: boolean;
  lockTopDown?: boolean;
  cameraPreset?: GalaxyCameraPreset;
  liveShipPosLy?: [number, number, number] | null;
  maxLabels?: number;
  interactive?: "full" | "pan_zoom" | "click_only";
  controllerRef?: MutableRefObject<GalaxySceneController | null>;
  onSelectNode?: (nodeId: string) => void;
  onHoverNode?: (nodeId: string | null) => void;
  onRulerPick?: (nodeId: string) => void;
  onEnterSystem?: (node: GalacticNode) => void;
  onCameraChangeEnd?: (cam: GalaxyCameraState) => void;
  className?: string;
}

/**
 * Plan 79: Single shared WebGL Galactic Map canvas used by both the full-page
 * `GalacticMapView` and the embeddable `<GalaxyMapCard />`.
 * Zero duplicated projection math, render-on-demand (0% idle CPU), InstancedMesh
 * batching, and full Plan 73 WebGL context-loss recovery.
 */
export function GalaxyMapCanvas({
  nodes,
  visualState,
  routeModel = null,
  showRoute = true,
  showCarrierArcs = true,
  bridgeLinks = [],
  showBridges = false,
  jumpTrailSegments = [],
  showJumpTrail = false,
  rteCloud = null,
  rteJumps = null,
  rteUniforms,
  onPickCloudStar,
  initialCamera = null,
  initialTopDown = false,
  topDownLocked = false,
  lockTopDown = false,
  cameraPreset,
  liveShipPosLy = null,
  maxLabels,
  interactive = "full",
  controllerRef,
  onSelectNode,
  onHoverNode,
  onRulerPick,
  onEnterSystem,
  onCameraChangeEnd,
  className = "w-full h-full",
}: GalaxyMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);
  const localCtrlRef = useRef<GalaxySceneController | null>(null);
  const [rendererEpoch, setRendererEpoch] = useState(0);

  const bounds = useMemo(() => computeGalacticBounds(nodes), [nodes]);

  const sceneSignature = useMemo(
    () =>
      JSON.stringify([
        lockTopDown,
        interactive,
        maxLabels ?? 32,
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
          Boolean(n.hasLiveShip),
          n.missionCount ?? 0,
          n.squadronPilotNames?.length ?? 0,
        ]),
      ]),
    [nodes, lockTopDown, interactive, maxLabels]
  );

  const visualStateRef = useRef(visualState);
  visualStateRef.current = visualState;
  const callbacksRef = useRef({
    onSelectNode,
    onHoverNode,
    onRulerPick,
    onEnterSystem,
    onPickCloudStar,
    onCameraChangeEnd,
  });
  callbacksRef.current = {
    onSelectNode,
    onHoverNode,
    onRulerPick,
    onEnterSystem,
    onPickCloudStar,
    onCameraChangeEnd,
  };

  useEffect(() => {
    const container = containerRef.current;
    const labelsLayer = labelsLayerRef.current;
    if (!container || !labelsLayer) return;

    const controller = createGalaxyScene({
      container,
      labelsLayer,
      nodes,
      bounds,
      initialCamera,
      initialTopDown: lockTopDown || initialTopDown || topDownLocked,
      lockTopDown,
      maxLabels,
      interactive,
      initialVisualState: visualStateRef.current,
      callbacks: {
        onSelectNode: (id) => callbacksRef.current.onSelectNode?.(id),
        onHoverNode: (id) => callbacksRef.current.onHoverNode?.(id),
        onRulerPick: (id) => callbacksRef.current.onRulerPick?.(id),
        onEnterSystem: (node) => callbacksRef.current.onEnterSystem?.(node),
        onPickCloudStar: (addr, pos) => callbacksRef.current.onPickCloudStar?.(addr, pos),
        onCameraChangeEnd: (cam) => callbacksRef.current.onCameraChangeEnd?.(cam),
        onContextRestored: () => setRendererEpoch((n) => n + 1),
      },
    });

    localCtrlRef.current = controller;
    if (controllerRef) controllerRef.current = controller;

    // Apply requested declarative camera preset on mount when no saved camera overrides it
    if (cameraPreset && (!initialCamera || lockTopDown)) {
      if (cameraPreset === "colony") {
        controller.fitColony(true);
      } else if (cameraPreset === "all") {
        controller.fitAll(true);
      } else if (cameraPreset === "route") {
        if (routeModel?.active && routeModel.hops.length > 0) {
          controller.fitRoute(
            routeModel.hops.map((h) => h.posLy),
            true
          );
        } else if (liveShipPosLy) {
          controller.focusCoords(liveShipPosLy, 52, true);
        } else {
          controller.fitColony(true);
        }
      } else if (cameraPreset === "ship") {
        if (liveShipPosLy) {
          controller.focusCoords(liveShipPosLy, 48, true);
        } else {
          controller.fitColony(true);
        }
      } else if (typeof cameraPreset === "object") {
        const target = nodes.find(
          (n) => n.systemAddress === cameraPreset.focusSystemAddress
        );
        if (target) controller.focusNode(target.id, true);
        else controller.fitColony(true);
      }
    }

    return () => {
      localCtrlRef.current = null;
      if (controllerRef) controllerRef.current = null;
      controller.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneSignature, rendererEpoch]);

  useEffect(() => {
    localCtrlRef.current?.setVisualState(visualState);
  }, [visualState, rendererEpoch, sceneSignature]);

  useEffect(() => {
    localCtrlRef.current?.setFormalRoute(routeModel, showRoute, showCarrierArcs);
  }, [routeModel, showRoute, showCarrierArcs, rendererEpoch, sceneSignature]);

  useEffect(() => {
    localCtrlRef.current?.setBridges(bridgeLinks, showBridges);
  }, [bridgeLinks, showBridges, rendererEpoch, sceneSignature]);

  useEffect(() => {
    localCtrlRef.current?.setJumpTrail(jumpTrailSegments, showJumpTrail);
  }, [jumpTrailSegments, showJumpTrail, rendererEpoch, sceneSignature]);

  useEffect(() => {
    localCtrlRef.current?.setRteCloud(rteCloud ?? null, rteJumps ?? null);
  }, [rteCloud, rteJumps, rendererEpoch, sceneSignature]);

  useEffect(() => {
    if (rteUniforms) {
      localCtrlRef.current?.setRteUniforms(rteUniforms);
    }
  }, [rteUniforms, rendererEpoch, sceneSignature]);

  useEffect(() => {
    if (!lockTopDown) {
      localCtrlRef.current?.setTopDown(topDownLocked);
    }
  }, [topDownLocked, lockTopDown]);

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div ref={containerRef} className="w-full h-full" />
      <div
        ref={labelsLayerRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />
    </div>
  );
}
