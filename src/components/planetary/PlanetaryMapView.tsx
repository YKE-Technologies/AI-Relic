import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  Camera,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  Eclipse,
  Globe2,
  Image as ImageIcon,
  Map as MapIcon,
  MapPin,
  Navigation,
  Plus,
  Sun,
  Trash2,
} from "lucide-react";
import {
  getEdGraphicsFov,
  listPlanetCaptures,
  subscribeScreenshotCaptured,
  type PlanetCaptureRecord,
} from "../../lib/ipc";
import {
  computeSubSolarPoint,
  greatCircleDistanceKm,
  initialBearingDeg,
  latLonToUnitVec,
  sampleTerminatorCurve,
  solarElevationDeg,
  unitVecToLatLon,
  type SubSolarSolution,
} from "../../lib/orbital/planetary";
import {
  deletePlanetTexture,
  loadPlanetTexture,
  savePlanetTexture,
  type StoredPlanetTexture,
} from "../../lib/orbital/planetTextureStore";
import { computePlanetSurveyGuidance } from "../../lib/orbital/sphereUnwrap";
import { resolveSlotSurvey } from "../../lib/trailblazers/buildingSlots";
import type { LatLonAlt, StationInfo, SurfacePoi, SystemBody } from "../../lib/types";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import { disposeObjectTree, getPlanetColorHex } from "../map3d/sceneHelpers";
import { TerrainUnwrapModal } from "./TerrainUnwrapModal";

type PlanetaryProjection = "globe3d" | "equirect2d";

export interface PlannedSurfacePin {
  id: string;
  bodyId: number;
  label: string;
  latDeg: number;
  lonDeg: number;
  note: string;
  createdAt: string;
}

const PINS_STORAGE_KEY = "airelic.planetary.pins.v1";

function loadPins(): PlannedSurfacePin[] {
  try {
    const raw = window.localStorage.getItem(PINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PlannedSurfacePin[]) : [];
  } catch {
    return [];
  }
}

function formatCoord(val: number, posChar: string, negChar: string): string {
  const dir = val >= 0 ? posChar : negChar;
  return `${Math.abs(val).toFixed(2)}° ${dir}`;
}

function formatAltitude(altM: number): string {
  if (Math.abs(altM) >= 1000) {
    return `${(altM / 1000).toFixed(2)} km`;
  }
  return `${Math.round(altM).toLocaleString()} m`;
}

function sunLightingBadge(elevDeg: number): {
  label: string;
  cls: string;
} {
  if (elevDeg > 6) {
    return {
      label: `DAY +${Math.round(elevDeg)}°`,
      cls: "border-[#D99B38]/45 bg-[#D99B38]/12 text-[#F5C97B]",
    };
  }
  if (elevDeg >= -6) {
    return {
      label: `TWILIGHT ${elevDeg >= 0 ? "+" : ""}${Math.round(elevDeg)}°`,
      cls: "border-[#3B9EFF]/45 bg-[#3B9EFF]/12 text-[#6CC6FF]",
    };
  }
  return {
    label: `NIGHT ${Math.round(elevDeg)}°`,
    cls: "border-[#32394B] bg-[#090A0D] text-[#8B93A7]",
  };
}

interface GlobeCanvasProps {
  body: SystemBody;
  subSolar: SubSolarSolution;
  showTerminator: boolean;
  terrainTexture: StoredPlanetTexture | null;
  stations: readonly StationInfo[];
  pois: readonly SurfacePoi[];
  pins: readonly PlannedSurfacePin[];
  shipPos: LatLonAlt | null;
  draftCoord: { latDeg: number; lonDeg: number } | null;
  onPickCoord: (latDeg: number, lonDeg: number) => void;
}

function createGlobeLabelSprite(
  text: string,
  colorHex: string,
  scale = 0.24
): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "bold 28px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(9, 10, 13, 0.72)";
  ctx.fillRect(10, 12, 140, 40);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 12, 140, 40);
  ctx.fillStyle = colorHex;
  ctx.fillText(text, 80, 33);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scale, scale * 0.4, 1);
  return sprite;
}

function PlanetaryGlobe3D({
  body,
  subSolar,
  showTerminator,
  terrainTexture,
  stations,
  pois,
  pins,
  shipPos,
  draftCoord,
  onPickCoord,
}: GlobeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onPickRef = useRef(onPickCoord);
  onPickRef.current = onPickCoord;

  const sceneRef = useRef<{
    ambientLight: THREE.AmbientLight;
    sunLight: THREE.DirectionalLight;
    sunMarker: THREE.Mesh;
    markersGroup: THREE.Group;
    shipGroup: THREE.Group;
    planetMat: THREE.MeshStandardMaterial;
    loadedTextureUrl: string | null;
  } | null>(null);

  // Mount Three.js globe scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090a0d);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 100);
    camera.position.set(2.45, 1.35, 2.55);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 1.32;
    controls.maxDistance = 6.5;

    // Ambient light is dimmed when terminator is on, raised for full-planet inspection when off
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.14);
    scene.add(ambientLight);
    const sunLight = new THREE.DirectionalLight(0xffffff, 2.3);
    sunLight.position.set(6, 2, 4);
    scene.add(sunLight);

    // Planet sphere
    const planetGeo = new THREE.SphereGeometry(1, 72, 48);
    const planetMat = new THREE.MeshStandardMaterial({
      color: getPlanetColorHex(body),
      roughness: 0.88,
      metalness: 0.06,
    });
    const planetMesh = new THREE.Mesh(planetGeo, planetMat);
    scene.add(planetMesh);

    // Lat/Lon graticule lines every 30°
    const graticuleGroup = new THREE.Group();
    const gridMat = new THREE.LineBasicMaterial({
      color: 0x3b9eff,
      transparent: true,
      opacity: 0.22,
    });
    const majorGridMat = new THREE.LineBasicMaterial({
      color: 0x6cc6ff,
      transparent: true,
      opacity: 0.45,
    });

    // Latitude parallels (-60, -30, 0, +30, +60)
    for (let lat = -60; lat <= 60; lat += 30) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 96; i++) {
        const lon = -180 + (360 * i) / 96;
        const v = latLonToUnitVec(lat, lon);
        pts.push(new THREE.Vector3(v.x * 1.003, v.y * 1.003, v.z * 1.003));
      }
      graticuleGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          lat === 0 ? majorGridMat : gridMat
        )
      );
    }

    // Longitude meridians every 30°
    for (let lon = -180; lon < 180; lon += 30) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 64; i++) {
        const lat = -90 + (180 * i) / 64;
        const v = latLonToUnitVec(lat, lon);
        pts.push(new THREE.Vector3(v.x * 1.003, v.y * 1.003, v.z * 1.003));
      }
      graticuleGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          lon === 0 ? majorGridMat : gridMat
        )
      );
    }
    scene.add(graticuleGroup);

    // Polar axis & N / S / Equator orientation markers so North is always unmistakable
    const axisGroup = new THREE.Group();
    const axisPts = [
      new THREE.Vector3(0, -1.24, 0),
      new THREE.Vector3(0, 1.28, 0),
    ];
    axisGroup.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(axisPts),
        new THREE.LineBasicMaterial({
          color: 0x6cc6ff,
          transparent: true,
          opacity: 0.55,
        })
      )
    );
    const northTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.028, 0.085, 8),
      new THREE.MeshBasicMaterial({ color: 0x38d9f5 })
    );
    northTip.position.set(0, 1.31, 0);
    axisGroup.add(northTip);

    const northLbl = createGlobeLabelSprite("N +90°", "#38D9F5", 0.26);
    northLbl.position.set(0, 1.42, 0);
    axisGroup.add(northLbl);

    const southLbl = createGlobeLabelSprite("S -90°", "#8B93A7", 0.20);
    southLbl.position.set(0, -1.34, 0);
    axisGroup.add(southLbl);

    const cardinalLons: Array<{ lon: number; label: string; color: string }> = [
      { lon: 0, label: "0°", color: "#6CC6FF" },
      { lon: 90, label: "90°E", color: "#8B93A7" },
      { lon: 180, label: "180°", color: "#8B93A7" },
      { lon: -90, label: "90°W", color: "#8B93A7" },
    ];
    for (const c of cardinalLons) {
      const v = latLonToUnitVec(0, c.lon);
      const sp = createGlobeLabelSprite(c.label, c.color, 0.17);
      sp.position.set(v.x * 1.12, v.y * 1.12, v.z * 1.12);
      axisGroup.add(sp);
    }
    scene.add(axisGroup);

    // Sub-solar marker on surface
    const sunMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.032, 0.048, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf5c97b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      })
    );
    scene.add(sunMarker);

    const markersGroup = new THREE.Group();
    scene.add(markersGroup);

    const shipGroup = new THREE.Group();
    scene.add(shipGroup);

    sceneRef.current = {
      ambientLight,
      sunLight,
      sunMarker,
      markersGroup,
      shipGroup,
      planetMat,
      loadedTextureUrl: null,
    };

    // Click-to-pin raycasting (ignores drag rotations)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };
    const onPointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(planetMesh, false);
      if (hits.length > 0) {
        const p = hits[0].point;
        const { latDeg, lonDeg } = unitVecToLatLon({ x: p.x, y: p.y, z: p.z });
        onPickRef.current(latDeg, lonDeg);
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const ro = new ResizeObserver(() => {
      const nw = Math.max(1, container.clientWidth);
      const nh = Math.max(1, container.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      disposeObjectTree(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update planet color/texture, live sunlight direction, surface stations, pins, POIs, and ship marker
  useEffect(() => {
    const rt = sceneRef.current;
    if (!rt) return;

    if (terrainTexture) {
      if (rt.loadedTextureUrl !== terrainTexture.dataUrl) {
        const prevMap = rt.planetMat.map;
        const loader = new THREE.TextureLoader();
        const tex = loader.load(terrainTexture.dataUrl, () => {
          rt.planetMat.needsUpdate = true;
        });
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        // Three.js SphereGeometry places u=0.5 at +X (lon 0°); offset shifts longitude alignment
        tex.offset.x = (terrainTexture.lonOffsetDeg / 360) % 1;
        rt.planetMat.map = tex;
        rt.planetMat.color.setHex(0xffffff);
        rt.planetMat.needsUpdate = true;
        rt.loadedTextureUrl = terrainTexture.dataUrl;
        prevMap?.dispose();
      } else if (rt.planetMat.map) {
        rt.planetMat.map.offset.x = (terrainTexture.lonOffsetDeg / 360) % 1;
      }
    } else {
      if (rt.planetMat.map) {
        rt.planetMat.map.dispose();
        rt.planetMat.map = null;
        rt.loadedTextureUrl = null;
        rt.planetMat.needsUpdate = true;
      }
      rt.planetMat.color.setHex(getPlanetColorHex(body));
    }

    if (showTerminator) {
      rt.ambientLight.color.setHex(0x88a2c8);
      rt.ambientLight.intensity = 0.14;
      rt.sunLight.intensity = 2.3;
      rt.sunLight.color.set(subSolar.starColorHex);
      rt.sunLight.position
        .set(
          subSolar.sunDirBodyFixed.x,
          subSolar.sunDirBodyFixed.y,
          subSolar.sunDirBodyFixed.z
        )
        .multiplyScalar(8);
      rt.sunMarker.visible = true;
    } else {
      rt.ambientLight.color.setHex(0xffffff);
      rt.ambientLight.intensity = 2.35;
      rt.sunLight.intensity = 0;
      rt.sunMarker.visible = false;
    }

    const sunVec = new THREE.Vector3(
      subSolar.sunDirBodyFixed.x,
      subSolar.sunDirBodyFixed.y,
      subSolar.sunDirBodyFixed.z
    ).normalize();
    rt.sunMarker.position.copy(sunVec).multiplyScalar(1.012);
    rt.sunMarker.lookAt(sunVec.clone().multiplyScalar(2));

    // Rebuild surface markers
    disposeObjectTree(rt.markersGroup);
    rt.markersGroup.clear();
    const up = new THREE.Vector3(0, 1, 0);

    // Surface Stations / Planetary Ports (bright emerald hexagonal towers)
    for (const st of stations) {
      if (st.latitudeDeg == null || st.longitudeDeg == null) continue;
      const v = latLonToUnitVec(st.latitudeDeg, st.longitudeDeg);
      const dir = new THREE.Vector3(v.x, v.y, v.z).normalize();
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.024, 0.056, 6),
        new THREE.MeshBasicMaterial({ color: 0x5fd4b2 })
      );
      mesh.position.copy(dir).multiplyScalar(1.028);
      mesh.quaternion.setFromUnitVectors(up, dir);
      rt.markersGroup.add(mesh);
    }

    // Observed Surface POIs (emerald cylinders)
    for (const poi of pois) {
      if (poi.latitudeDeg == null || poi.longitudeDeg == null) continue;
      const v = latLonToUnitVec(poi.latitudeDeg, poi.longitudeDeg);
      const dir = new THREE.Vector3(v.x, v.y, v.z).normalize();
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.018, 0.042, 8),
        new THREE.MeshBasicMaterial({ color: 0x4fb39a })
      );
      mesh.position.copy(dir).multiplyScalar(1.022);
      mesh.quaternion.setFromUnitVectors(up, dir);
      rt.markersGroup.add(mesh);
    }

    // Planned Construction Pins (fusion blue spires)
    for (const pin of pins) {
      const v = latLonToUnitVec(pin.latDeg, pin.lonDeg);
      const dir = new THREE.Vector3(v.x, v.y, v.z).normalize();
      const mesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.018, 0.055, 6),
        new THREE.MeshBasicMaterial({ color: 0x3b9eff })
      );
      mesh.position.copy(dir).multiplyScalar(1.028);
      mesh.quaternion.setFromUnitVectors(up, dir);
      rt.markersGroup.add(mesh);
    }

    // Draft picked coordinate reticle (amber)
    if (draftCoord) {
      const v = latLonToUnitVec(draftCoord.latDeg, draftCoord.lonDeg);
      const dir = new THREE.Vector3(v.x, v.y, v.z).normalize();
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.022, 0.034, 32),
        new THREE.MeshBasicMaterial({
          color: 0xf5b841,
          side: THREE.DoubleSide,
        })
      );
      ring.position.copy(dir).multiplyScalar(1.015);
      ring.lookAt(dir.clone().multiplyScalar(2));
      rt.markersGroup.add(ring);
    }

    // Live ship marker + tangent directional heading chevron
    disposeObjectTree(rt.shipGroup);
    rt.shipGroup.clear();
    if (shipPos) {
      const v = latLonToUnitVec(shipPos.latitudeDeg, shipPos.longitudeDeg);
      const dir = new THREE.Vector3(v.x, v.y, v.z).normalize();
      const altScale =
        body.radiusM && body.radiusM > 0
          ? Math.min(0.18, Math.max(0.028, shipPos.altitudeM / body.radiusM))
          : 0.038;
      const shipCenter = dir.clone().multiplyScalar(1 + altScale);

      const shipRing = new THREE.Mesh(
        new THREE.RingGeometry(0.032, 0.044, 64),
        new THREE.MeshBasicMaterial({
          color: 0x38d9f5,
          side: THREE.DoubleSide,
        })
      );
      shipRing.position.copy(shipCenter);
      shipRing.lookAt(dir.clone().multiplyScalar(2));
      rt.shipGroup.add(shipRing);

      // Build local tangent North & East basis vectors at (lat, lon) to orient nose along headingDeg
      const worldNorth = new THREE.Vector3(0, 1, 0);
      let eastVec = new THREE.Vector3().crossVectors(worldNorth, dir);
      if (eastVec.lengthSq() < 1e-6) {
        eastVec = new THREE.Vector3(1, 0, 0);
      } else {
        eastVec.normalize();
      }
      const northVec = new THREE.Vector3().crossVectors(dir, eastVec).normalize();
      const hdgRad = ((shipPos.headingDeg ?? 0) * Math.PI) / 180;
      const forwardDir = northVec
        .clone()
        .multiplyScalar(Math.cos(hdgRad))
        .addScaledVector(eastVec, Math.sin(hdgRad))
        .normalize();

      const shipChevronGeo = new THREE.ConeGeometry(0.022, 0.072, 4);
      // Cone points along +Y by default; rotate +Y -> forwardDir
      const shipChevron = new THREE.Mesh(
        shipChevronGeo,
        new THREE.MeshBasicMaterial({ color: 0x38d9f5 })
      );
      shipChevron.position.copy(shipCenter);
      shipChevron.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        forwardDir
      );
      rt.shipGroup.add(shipChevron);
    }
  }, [body, subSolar, showTerminator, terrainTexture, stations, pois, pins, shipPos, draftCoord]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full cursor-crosshair relative"
      title="Drag to rotate globe · Scroll to zoom · Click surface to pick construction coordinates"
    />
  );
}

function PlanetaryEquirect2D({
  body,
  subSolar,
  showTerminator,
  terrainTexture,
  stations,
  pois,
  pins,
  shipPos,
  draftCoord,
  onPickCoord,
}: GlobeCanvasProps) {
  const W = 720;
  const H = 360;
  const lonToX = (lon: number) => ((lon + 180) / 360) * W;
  const latToY = (lat: number) => ((90 - lat) / 180) * H;

  const terminatorPts = useMemo(
    () => sampleTerminatorCurve(subSolar.subSolarLatDeg, subSolar.subSolarLonDeg, 144),
    [subSolar.subSolarLatDeg, subSolar.subSolarLonDeg]
  );

  // Build nightside shadow polygon
  const nightPolygonPoints = useMemo(() => {
    const curveCoords = terminatorPts
      .map((p) => `${lonToX(p.lonDeg).toFixed(1)},${latToY(p.latDeg).toFixed(1)}`)
      .join(" ");
    // If subSolarLat >= 0, South Pole (y = H) is in night; otherwise North Pole (y = 0) is in night
    const darkPoleY = subSolar.subSolarLatDeg >= 0 ? H : 0;
    return `${curveCoords} ${W},${darkPoleY} 0,${darkPoleY}`;
  }, [terminatorPts, subSolar.subSolarLatDeg]);

  const terminatorLinePoints = useMemo(
    () =>
      terminatorPts
        .map((p) => `${lonToX(p.lonDeg).toFixed(1)},${latToY(p.latDeg).toFixed(1)}`)
        .join(" "),
    [terminatorPts]
  );

  const planetHex = `#${getPlanetColorHex(body).toString(16).padStart(6, "0")}`;

  const handleSvgClick = (ev: React.MouseEvent<SVGSVGElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const fx = (ev.clientX - rect.left) / rect.width;
    const fy = (ev.clientY - rect.top) / rect.height;
    const lonDeg = fx * 360 - 180;
    const latDeg = 90 - fy * 180;
    onPickCoord(
      Math.max(-90, Math.min(90, latDeg)),
      Math.max(-180, Math.min(180, lonDeg))
    );
  };

  return (
    <div className="w-full h-full flex items-center justify-center p-4 bg-[#090A0D] overflow-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        onClick={handleSvgClick}
        className="w-full max-w-[960px] h-auto border border-[#242936] cursor-crosshair select-none"
      >
        {/* Base planet surface tint or custom equirectangular terrain texture */}
        <defs>
          <clipPath id="planetary-chart-clip">
            <rect x={0} y={0} width={W} height={H} />
          </clipPath>
        </defs>
        <rect x={0} y={0} width={W} height={H} fill={planetHex} fillOpacity={0.22} />
        {terrainTexture && (() => {
          const shiftPx = (((terrainTexture.lonOffsetDeg % 360) + 360) % 360) / 360 * W;
          return (
            <g clipPath="url(#planetary-chart-clip)">
              <image
                href={terrainTexture.dataUrl}
                x={shiftPx - W}
                y={0}
                width={W}
                height={H}
                preserveAspectRatio="none"
              />
              <image
                href={terrainTexture.dataUrl}
                x={shiftPx}
                y={0}
                width={W}
                height={H}
                preserveAspectRatio="none"
              />
            </g>
          );
        })()}

        {/* Live Nightside shadow from host star */}
        {showTerminator && (
          <polygon points={nightPolygonPoints} fill="#050608" fillOpacity={0.68} />
        )}

        {/* Graticule grid */}
        {[-60, -30, 0, 30, 60].map((lat) => (
          <g key={`lat-${lat}`}>
            <line
              x1={0}
              y1={latToY(lat)}
              x2={W}
              y2={latToY(lat)}
              stroke={lat === 0 ? "#6CC6FF" : "#242936"}
              strokeOpacity={lat === 0 ? 0.45 : 0.7}
              strokeWidth={lat === 0 ? 1 : 0.75}
            />
            <text
              x={6}
              y={latToY(lat) - 3}
              fill="#8B93A7"
              fontSize="9"
              fontFamily="monospace"
            >
              {lat > 0 ? `+${lat}°` : `${lat}°`}
            </text>
          </g>
        ))}

        {[-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150].map((lon) => (
          <g key={`lon-${lon}`}>
            <line
              x1={lonToX(lon)}
              y1={0}
              x2={lonToX(lon)}
              y2={H}
              stroke={lon === 0 ? "#6CC6FF" : "#242936"}
              strokeOpacity={lon === 0 ? 0.45 : 0.7}
              strokeWidth={lon === 0 ? 1 : 0.75}
            />
            <text
              x={lonToX(lon) + 3}
              y={H - 5}
              fill="#8B93A7"
              fontSize="8.5"
              fontFamily="monospace"
            >
              {lon}°
            </text>
          </g>
        ))}

        {/* Live Solar Terminator Line & Sub-Solar Point */}
        {showTerminator && (
          <>
            <polyline
              points={terminatorLinePoints}
              fill="none"
              stroke={subSolar.starColorHex}
              strokeWidth={1.6}
              strokeDasharray="4 3"
              opacity={0.85}
            />
            <g
              transform={`translate(${lonToX(subSolar.subSolarLonDeg)}, ${latToY(
                subSolar.subSolarLatDeg
              )})`}
            >
              <circle
                r={7}
                fill={subSolar.starColorHex}
                fillOpacity={0.22}
                stroke={subSolar.starColorHex}
                strokeWidth={1.2}
              />
              <circle r={2.2} fill={subSolar.starColorHex} />
            </g>
          </>
        )}

        {/* Surface Stations / Planetary Ports */}
        {stations.map((st) => {
          if (st.latitudeDeg == null || st.longitudeDeg == null) return null;
          const x = lonToX(st.longitudeDeg);
          const y = latToY(st.latitudeDeg);
          return (
            <g key={`st-${st.marketId}`} transform={`translate(${x}, ${y})`}>
              <polygon
                points="0,-5 5,0 0,5 -5,0"
                fill="#5FD4B2"
                stroke="#090A0D"
                strokeWidth={1}
              />
              <text
                x={7}
                y={3}
                fill="#5FD4B2"
                fontSize="8.5"
                fontFamily="monospace"
              >
                {st.name.slice(0, 20)}
              </text>
            </g>
          );
        })}

        {/* Observed Surface POIs */}
        {pois.map((poi) => {
          if (poi.latitudeDeg == null || poi.longitudeDeg == null) return null;
          const x = lonToX(poi.longitudeDeg);
          const y = latToY(poi.latitudeDeg);
          return (
            <g key={poi.poiKey} transform={`translate(${x}, ${y})`}>
              <rect
                x={-3.5}
                y={-3.5}
                width={7}
                height={7}
                fill="#4FB39A"
                stroke="#090A0D"
                strokeWidth={1}
              />
              <text
                x={6}
                y={3}
                fill="#4FB39A"
                fontSize="8.5"
                fontFamily="monospace"
              >
                {poi.poiName.slice(0, 18)}
              </text>
            </g>
          );
        })}

        {/* Planned Construction Pins */}
        {pins.map((pin) => {
          const x = lonToX(pin.lonDeg);
          const y = latToY(pin.latDeg);
          return (
            <g key={pin.id} transform={`translate(${x}, ${y})`}>
              <polygon
                points="0,-6 4.5,3 -4.5,3"
                fill="#3B9EFF"
                stroke="#EDF2FA"
                strokeWidth={0.8}
              />
              <text
                x={7}
                y={3}
                fill="#6CC6FF"
                fontSize="9"
                fontFamily="monospace"
              >
                {pin.label}
              </text>
            </g>
          );
        })}

        {/* Draft clicked coordinate crosshair */}
        {draftCoord && (
          <g
            transform={`translate(${lonToX(draftCoord.lonDeg)}, ${latToY(
              draftCoord.latDeg
            )})`}
          >
            <circle
              r={6}
              fill="none"
              stroke="#F5B841"
              strokeWidth={1.3}
            />
            <line x1={-9} y1={0} x2={9} y2={0} stroke="#F5B841" strokeWidth={0.9} />
            <line x1={0} y1={-9} x2={0} y2={9} stroke="#F5B841" strokeWidth={0.9} />
          </g>
        )}

        {/* Live Ship Marker + Heading Arrow */}
        {shipPos && (
          <g
            transform={`translate(${lonToX(shipPos.longitudeDeg)}, ${latToY(
              shipPos.latitudeDeg
            )})`}
          >
            <circle
              r={8}
              fill="#38D9F5"
              fillOpacity={0.18}
              stroke="#38D9F5"
              strokeWidth={1.2}
            />
            <polygon
              points="0,-7 4.5,5 0,2.5 -4.5,5"
              fill="#38D9F5"
              transform={`rotate(${shipPos.headingDeg ?? 0})`}
            />
          </g>
        )}
      </svg>
    </div>
  );
}

export function PlanetaryMapView() {
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const selectedBodyId = useAppStore((s) => s.selectedBodyId);
  const setSelectedBodyId = useAppStore((s) => s.setSelectedBodyId);
  const epochUtcS = useAppStore((s) => s.epochUtcS);

  const bodies = snapshot?.bodies ?? [];
  const landableBodies = useMemo(
    () => bodies.filter((b) => b.bodyType === "Planet" && b.landable),
    [bodies]
  );

  const liveShipLatLon = liveTelemetry?.selfAnchor?.latLonAlt ?? null;

  const activeBody = useMemo(() => {
    const bySel = landableBodies.find((b) => b.bodyId === selectedBodyId);
    if (bySel) return bySel;
    if (liveShipLatLon?.bodyId != null) {
      const byShip = landableBodies.find(
        (b) => b.bodyId === liveShipLatLon.bodyId
      );
      if (byShip) return byShip;
    }
    return (
      landableBodies.find((b) => b.bodyId === 23) ?? landableBodies[0] ?? null
    );
  }, [landableBodies, selectedBodyId, liveShipLatLon?.bodyId]);

  const [projection, setProjection] = useState<PlanetaryProjection>("globe3d");
  const [showTerminator, setShowTerminator] = useState<boolean>(true);
  const [pins, setPins] = useState<PlannedSurfacePin[]>(loadPins);
  const [terrainTexture, setTerrainTexture] =
    useState<StoredPlanetTexture | null>(null);
  const [showTerrainModal, setShowTerrainModal] = useState(false);
  const [edFovDeg, setEdFovDeg] = useState<number>(56.25);
  const [bodyCaptures, setBodyCaptures] = useState<PlanetCaptureRecord[]>([]);
  const sideCollapse = useCollapsibleSet("planetary.sidebar");
  const [draftCoord, setDraftCoord] = useState<{
    latDeg: number;
    lonDeg: number;
  } | null>(null);
  const [pinLabel, setPinLabel] = useState("");
  const [pinNote, setPinNote] = useState("");

  useEffect(() => {
    let cancelled = false;
    void getEdGraphicsFov().then((fov) => {
      if (!cancelled && fov != null) setEdFovDeg(fov);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!activeBody) {
      setTerrainTexture(null);
      setBodyCaptures([]);
      return;
    }
    let cancelled = false;
    void loadPlanetTexture(activeBody.bodyId).then((tex) => {
      if (!cancelled) setTerrainTexture(tex);
    });
    void listPlanetCaptures(activeBody.bodyId, 32).then((caps) => {
      if (!cancelled) setBodyCaptures(caps);
    });
    let unsub = () => {};
    void subscribeScreenshotCaptured((rec) => {
      if (cancelled) return;
      if (rec.bodyId === activeBody.bodyId) {
        setBodyCaptures((prev) => [
          rec,
          ...prev.filter((p) => p.filePath !== rec.filePath),
        ]);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unsub = fn;
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [activeBody?.bodyId]);

  const handleApplyTexture = async (entry: StoredPlanetTexture) => {
    await savePlanetTexture(entry);
    setTerrainTexture(entry);
  };

  const handleClearTexture = async () => {
    if (!activeBody) return;
    await deletePlanetTexture(activeBody.bodyId);
    setTerrainTexture(null);
  };

  const handleLonOffsetChange = async (lonOffsetDeg: number) => {
    if (!terrainTexture) return;
    const next = { ...terrainTexture, lonOffsetDeg };
    setTerrainTexture(next);
    await savePlanetTexture(next);
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(PINS_STORAGE_KEY, JSON.stringify(pins));
    } catch {
      // ignore storage restrictions
    }
  }, [pins]);

  const shipOnThisBody = useMemo(() => {
    if (!activeBody || !liveShipLatLon) return null;
    if (liveShipLatLon.bodyId === activeBody.bodyId) return liveShipLatLon;
    if (
      liveShipLatLon.bodyName.toLowerCase() === activeBody.name.toLowerCase()
    ) {
      return liveShipLatLon;
    }
    return null;
  }, [activeBody, liveShipLatLon]);

  const quantizedEpoch = Math.floor(epochUtcS);
  const subSolar = useMemo(() => {
    if (!activeBody) return null;
    return computeSubSolarPoint(activeBody, bodies, quantizedEpoch);
  }, [activeBody, bodies, quantizedEpoch]);

  const bodyStations = useMemo(() => {
    if (!activeBody) return [];
    return (snapshot?.stations ?? []).filter(
      (st) =>
        st.bodyId === activeBody.bodyId &&
        st.latitudeDeg != null &&
        st.longitudeDeg != null
    );
  }, [snapshot?.stations, activeBody]);

  const bodyPois = useMemo(() => {
    if (!activeBody) return [];
    return (snapshot?.surfacePois ?? []).filter(
      (p) => p.bodyId === activeBody.bodyId
    );
  }, [snapshot?.surfacePois, activeBody]);

  const slotInfo = useMemo(() => {
    if (!activeBody) return null;
    const resolved = resolveSlotSurvey(bodies).find(
      (e) => e.bodyId === activeBody.bodyId
    );
    const usedSurface = (snapshot?.plans ?? []).filter(
      (p) => p.bodyId === activeBody.bodyId && p.slotKind === "surface"
    ).length;
    return {
      surfaceCap: activeBody.surfaceSlots ?? resolved?.planetary ?? null,
      usedSurface,
    };
  }, [activeBody, bodies, snapshot?.plans]);

  const bodyPins = useMemo(() => {
    if (!activeBody) return [];
    return pins.filter((p) => p.bodyId === activeBody.bodyId);
  }, [pins, activeBody]);

  const handleAddPin = () => {
    if (!activeBody || !draftCoord) return;
    const label = pinLabel.trim() || `Site ${bodyPins.length + 1}`;
    const next: PlannedSurfacePin = {
      id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      bodyId: activeBody.bodyId,
      label,
      latDeg: Number(draftCoord.latDeg.toFixed(4)),
      lonDeg: Number(draftCoord.lonDeg.toFixed(4)),
      note: pinNote.trim(),
      createdAt: new Date().toISOString(),
    };
    setPins((prev) => [next, ...prev]);
    setPinLabel("");
    setPinNote("");
    setDraftCoord(null);
  };

  const handleDeletePin = (id: string) => {
    setPins((prev) => prev.filter((p) => p.id !== id));
  };

  if (!activeBody || !subSolar) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs font-mono-tabular text-[#8B93A7]">
        No landable HIP 88323 bodies loaded.
      </div>
    );
  }

  const radiusM = activeBody.radiusM ?? shipOnThisBody?.planetRadiusM ?? 1_500_000;
  const surveyGuide = useMemo(
    () => computePlanetSurveyGuidance(radiusM, edFovDeg, 16 / 9),
    [radiusM, edFovDeg]
  );
  const shipSunElev = shipOnThisBody
    ? solarElevationDeg(
        shipOnThisBody.latitudeDeg,
        shipOnThisBody.longitudeDeg,
        subSolar.subSolarLatDeg,
        subSolar.subSolarLonDeg
      )
    : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#090A0D]">
      {/* Main Viewport (3D Globe or 2D Equirectangular) */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {/* Top Toolbar */}
        <div className="px-4 py-2 border-b border-[#242936] bg-[#101218] flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select landable HIP 88323 body"
              title="Scroll mouse wheel over this selector to cycle planets"
              value={activeBody.bodyId}
              onChange={(e) => {
                setSelectedBodyId(Number(e.target.value));
                setDraftCoord(null);
              }}
              onWheel={(e) => {
                if (landableBodies.length <= 1) return;
                e.preventDefault();
                const idx = landableBodies.findIndex(
                  (b) => b.bodyId === activeBody.bodyId
                );
                if (idx < 0) return;
                const dir = e.deltaY > 0 ? 1 : -1;
                const nextIdx =
                  (idx + dir + landableBodies.length) % landableBodies.length;
                setSelectedBodyId(landableBodies[nextIdx].bodyId);
                setDraftCoord(null);
              }}
              className="bg-[#090A0D] border border-[#242936] px-2.5 py-1 text-[#EDF2FA] text-xs cursor-pointer"
            >
              {landableBodies.map((b) => (
                <option key={b.bodyId} value={b.bodyId}>
                  {b.name} ({b.subType ?? "Planet"} ·{" "}
                  {b.gravityG != null ? `${b.gravityG.toFixed(2)}G` : "--"})
                </option>
              ))}
            </select>

            <div className="inline-flex border border-[#242936] bg-[#090A0D]">
              <button
                type="button"
                onClick={() => setProjection("globe3d")}
                className={`px-2.5 py-1 inline-flex items-center gap-1.5 text-[10px] uppercase cursor-pointer ${
                  projection === "globe3d"
                    ? "bg-[#3B9EFF]/20 text-[#EDF2FA]"
                    : "text-[#8B93A7] hover:text-[#E6E8EE]"
                }`}
              >
                <Globe2 className="w-3 h-3" />
                <span>3D Globe</span>
              </button>
              <button
                type="button"
                onClick={() => setProjection("equirect2d")}
                className={`px-2.5 py-1 inline-flex items-center gap-1.5 text-[10px] uppercase border-l border-[#242936] cursor-pointer ${
                  projection === "equirect2d"
                    ? "bg-[#3B9EFF]/20 text-[#EDF2FA]"
                    : "text-[#8B93A7] hover:text-[#E6E8EE]"
                }`}
              >
                <MapIcon className="w-3 h-3" />
                <span>2D Chart</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowTerminator((v) => !v)}
              title={
                showTerminator
                  ? "Day/Night Terminator: ON (click for full-planet even lighting)"
                  : "Day/Night Terminator: OFF (click to show live solar shadow)"
              }
              aria-label="Toggle day/night terminator"
              className={`p-1.5 border cursor-pointer transition-colors ${
                showTerminator
                  ? "border-[#D99B38]/60 bg-[#D99B38]/15 text-[#F5C97B]"
                  : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA]"
              }`}
            >
              <Eclipse className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Live Host Star & Terminator Summary */}
          <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#8B93A7]">
            <span className="inline-flex items-center gap-1.5">
              <Sun
                className="w-3.5 h-3.5"
                style={{ color: subSolar.starColorHex }}
              />
              <span className="text-[#EDF2FA]">{subSolar.starName}</span>
              <span>
                ({Math.round(subSolar.starDistanceLs).toLocaleString()} LS)
              </span>
            </span>
            <span>
              SUB-SOLAR:{" "}
              <span className="text-[#F5C97B]">
                {formatCoord(subSolar.subSolarLatDeg, "N", "S")},{" "}
                {formatCoord(subSolar.subSolarLonDeg, "E", "W")}
              </span>
            </span>
            <span>
              R: {Math.round(radiusM / 1000).toLocaleString()} km
            </span>
          </div>
        </div>

        {/* Planetary Physical & Colony Context Strip */}
        <div className="px-4 py-1.5 border-b border-[#242936] bg-[#0D0F14] flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-tabular text-[10px] text-[#8B93A7] shrink-0">
          {activeBody.gravityG != null && (
            <span>
              GRAV <strong className="text-[#EDF2FA]">{activeBody.gravityG.toFixed(2)}G</strong>
            </span>
          )}
          {activeBody.surfaceTempK != null && (
            <span>
              TEMP <strong className="text-[#EDF2FA]">{Math.round(activeBody.surfaceTempK)} K</strong>
            </span>
          )}
          {activeBody.rotationPeriodS != null && (() => {
            const absHrs = Math.abs(activeBody.rotationPeriodS) / 3600;
            const dayStr =
              absHrs >= 48
                ? `${(absHrs / 24).toFixed(1)} d`
                : `${absHrs.toFixed(1)} hr`;
            const tidallyLocked =
              activeBody.orbitalPeriodS != null &&
              Math.abs(activeBody.orbitalPeriodS) > 1 &&
              Math.abs(
                Math.abs(activeBody.rotationPeriodS) -
                  Math.abs(activeBody.orbitalPeriodS)
              ) /
                Math.abs(activeBody.orbitalPeriodS) <
                0.02;
            return (
              <span className="inline-flex items-center gap-1.5">
                <span>
                  DAY{" "}
                  <strong className="text-[#EDF2FA]">
                    {dayStr}
                    {activeBody.rotationPeriodS < 0 ? " (RETRO)" : ""}
                  </strong>
                </span>
                {tidallyLocked && (
                  <span className="px-1 text-[8.5px] border border-[#3B9EFF]/45 bg-[#3B9EFF]/10 text-[#6CC6FF]">
                    TIDALLY LOCKED
                  </span>
                )}
              </span>
            );
          })()}
          {activeBody.axialTiltRad != null && (
            <span>
              TILT{" "}
              <strong className="text-[#EDF2FA]">
                {((activeBody.axialTiltRad * 180) / Math.PI).toFixed(1)}°
              </strong>
            </span>
          )}
          {activeBody.atmosphereType && (
            <span>
              ATMO <strong className="text-[#EDF2FA]">{activeBody.atmosphereType}</strong>
            </span>
          )}
          {activeBody.volcanismType &&
            !activeBody.volcanismType.toLowerCase().includes("no volcanism") && (
              <span className="text-[#F04E5E]">
                VOLC: {activeBody.volcanismType}
              </span>
            )}
          {slotInfo && (
            <span>
              SURF SLOTS{" "}
              <strong className="text-[#4FB39A]">
                {slotInfo.usedSurface}/{slotInfo.surfaceCap ?? "?"}
              </strong>
            </span>
          )}
        </div>

        {/* Live Ship Telemetry Strip (when near/on this body) */}
        {shipOnThisBody && (
          <div className="px-4 py-1.5 border-b border-[#38D9F5]/35 bg-[#38D9F5]/10 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px] shrink-0">
            <div className="flex flex-wrap items-center gap-3 text-[#EDF2FA]">
              <span className="inline-flex items-center gap-1.5 text-[#38D9F5] font-semibold">
                <Navigation className="w-3 h-3" />
                <span>LIVE SHIP ON {activeBody.name.replace("HIP 88323 ", "")}</span>
              </span>
              <span>
                LAT{" "}
                <strong>
                  {formatCoord(shipOnThisBody.latitudeDeg, "N", "S")}
                </strong>
              </span>
              <span>
                LON{" "}
                <strong>
                  {formatCoord(shipOnThisBody.longitudeDeg, "E", "W")}
                </strong>
              </span>
              <span>
                ALT <strong>{formatAltitude(shipOnThisBody.altitudeM)}</strong>
              </span>
              {shipOnThisBody.headingDeg != null && (
                <span>
                  HDG{" "}
                  <strong>
                    {Math.round(shipOnThisBody.headingDeg)
                      .toString()
                      .padStart(3, "0")}
                    °
                  </strong>
                </span>
              )}
              {shipSunElev != null && (
                <span
                  className={`px-1.5 py-0.5 text-[9px] border ${
                    sunLightingBadge(shipSunElev).cls
                  }`}
                >
                  {sunLightingBadge(shipSunElev).label}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                setDraftCoord({
                  latDeg: shipOnThisBody.latitudeDeg,
                  lonDeg: shipOnThisBody.longitudeDeg,
                })
              }
              className="px-2 py-0.5 border border-[#38D9F5]/60 bg-[#090A0D]/70 text-[#38D9F5] hover:bg-[#38D9F5]/20 cursor-pointer"
            >
              Pin Ship Position
            </button>
          </div>
        )}

        {/* Map Surface */}
        <div className="flex-1 min-h-0 relative">
          {projection === "globe3d" ? (
            <PlanetaryGlobe3D
              body={activeBody}
              subSolar={subSolar}
              showTerminator={showTerminator}
              terrainTexture={terrainTexture}
              stations={bodyStations}
              pois={bodyPois}
              pins={bodyPins}
              shipPos={shipOnThisBody}
              draftCoord={draftCoord}
              onPickCoord={(latDeg, lonDeg) => setDraftCoord({ latDeg, lonDeg })}
            />
          ) : (
            <PlanetaryEquirect2D
              body={activeBody}
              subSolar={subSolar}
              showTerminator={showTerminator}
              terrainTexture={terrainTexture}
              stations={bodyStations}
              pois={bodyPois}
              pins={bodyPins}
              shipPos={shipOnThisBody}
              draftCoord={draftCoord}
              onPickCoord={(latDeg, lonDeg) => setDraftCoord({ latDeg, lonDeg })}
            />
          )}

          {/* Bottom-left legend overlay */}
          <div className="absolute bottom-3 left-3 px-2.5 py-1.5 bg-[#101218]/90 border border-[#242936] text-[9px] font-mono-tabular text-[#8B93A7] flex flex-wrap items-center gap-3 pointer-events-none">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#38D9F5]" />
              <span>SHIP</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 bg-[#4FB39A]" />
              <span>OBSERVED POI</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 bg-[#3B9EFF]" />
              <span>PLANNED PIN</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: subSolar.starColorHex }}
              />
              <span>SUB-SOLAR</span>
            </span>
            <span>CLICK SURFACE TO PICK COORDS</span>
          </div>
        </div>
      </div>

      {/* Right Sidebar: Survey Guide (Dev/Architect), Coordinate Pinning, Sites & Navigation */}
      <aside className="w-full lg:w-80 border-t lg:border-t-0 lg:border-l border-[#242936] bg-[#101218] flex flex-col min-h-0 max-h-[42vh] lg:max-h-none overflow-y-auto p-3.5 space-y-3 font-mono-tabular">
        {/* Dynamic Per-Planet Survey Capture Guide & Terrain Authoring (Dev / Architect only) */}
        {(import.meta.env.DEV ||
          snapshot?.activeProfile?.role === "architect") && (
        <section className="bg-[#090A0D] border border-[#242936] p-3 space-y-2">
          <button
            type="button"
            onClick={() => sideCollapse.toggle("survey_guide")}
            className="w-full flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#EDF2FA] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {sideCollapse.isCollapsed("survey_guide") ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
              )}
              <Camera className="w-3.5 h-3.5 text-[#38D9F5]" />
              <span>Survey Capture Guide</span>
            </span>
            <span className="text-[9px] text-[#8B93A7]">
              FOV {edFovDeg.toFixed(1)}°
            </span>
          </button>

          {!sideCollapse.isCollapsed("survey_guide") && (
            <div className="space-y-2 pt-1 border-t border-[#242936]/80 text-[10px]">
              <div className="grid grid-cols-2 gap-1.5">
                <div className="bg-[#101218] border border-[#242936] p-2 space-y-0.5">
                  <div className="text-[8.5px] uppercase text-[#6CC6FF]">
                    Wide OC Survey
                  </div>
                  <div className="text-xs font-semibold text-[#EDF2FA]">
                    {surveyGuide.wideOcMinKm.toLocaleString()}–
                    {surveyGuide.wideOcMaxKm.toLocaleString()} km
                  </div>
                  <div className="text-[9px] text-[#8B93A7]">
                    ~{surveyGuide.wideSwathLonDeg}°×{surveyGuide.wideSwathLatDeg}° · step{" "}
                    {surveyGuide.wideStepDeg}°
                  </div>
                </div>
                <div className="bg-[#101218] border border-[#242936] p-2 space-y-0.5">
                  <div className="text-[8.5px] uppercase text-[#4FB39A]">
                    Site Recon Patch
                  </div>
                  <div className="text-xs font-semibold text-[#EDF2FA]">
                    {surveyGuide.reconMinKm}–{surveyGuide.reconMaxKm} km
                  </div>
                  <div className="text-[9px] text-[#8B93A7]">
                    ~{surveyGuide.reconSwathKm} km swath
                  </div>
                </div>
              </div>

              {shipOnThisBody ? (
                (() => {
                  const altKm = shipOnThisBody.altitudeM / 1000;
                  const inWide =
                    altKm >= surveyGuide.wideOcMinKm &&
                    altKm <= surveyGuide.wideOcMaxKm;
                  const inRecon =
                    altKm >= surveyGuide.reconMinKm &&
                    altKm <= surveyGuide.reconMaxKm;
                  const goodSun = (shipSunElev ?? -90) >= 8;
                  return (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[9px]">
                      <span className="px-1.5 py-0.5 border border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]">
                        OC LIVE
                      </span>
                      <span
                        className={`px-1.5 py-0.5 border ${
                          inWide || inRecon
                            ? "border-[#38D9F5]/50 bg-[#38D9F5]/15 text-[#38D9F5]"
                            : "border-[#D99B38]/45 bg-[#D99B38]/12 text-[#F5C97B]"
                        }`}
                      >
                        {inWide
                          ? "WIDE BAND"
                          : inRecon
                            ? "RECON BAND"
                            : `ALT ${altKm.toFixed(0)} km`}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 border ${
                          goodSun
                            ? "border-[#4FB39A]/45 bg-[#4FB39A]/10 text-[#4FB39A]"
                            : "border-[#D93848]/45 bg-[#D93848]/12 text-[#F04E5E]"
                        }`}
                      >
                        {goodSun ? "SUNLIT OK" : "LOW SUN / NIGHT"}
                      </span>
                    </div>
                  );
                })()
              ) : (
                <div className="text-[9.5px] text-[#8B93A7]">
                  Enter Orbital Cruise, drop to 0% throttle, aim nadir (HUD off{" "}
                  <span className="text-[#E6E8EE]">Ctrl+Alt+G</span>), and press{" "}
                  <span className="text-[#38D9F5]">F10</span>. Coordinates auto-tag.
                </div>
              )}

              {/* Terrain Capture & Alignment Controls (housed cleanly in sidebar) */}
              <div className="pt-2 border-t border-[#242936]/70 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowTerrainModal(true)}
                  className={`w-full px-2.5 py-1.5 inline-flex items-center justify-center gap-1.5 text-[10px] uppercase border cursor-pointer ${
                    terrainTexture
                      ? "border-[#4FB39A]/55 bg-[#4FB39A]/15 text-[#4FB39A]"
                      : "border-[#242936] bg-[#101218] text-[#6CC6FF] hover:border-[#3B9EFF]"
                  }`}
                >
                  <ImageIcon className="w-3 h-3" />
                  <span>{terrainTexture ? "Manage Terrain Map" : "Terrain Capture / Import"}</span>
                  {bodyCaptures.length > 0 && (
                    <span className="px-1 text-[9px] bg-[#38D9F5]/20 border border-[#38D9F5]/50 text-[#38D9F5]">
                      {bodyCaptures.length} F10
                    </span>
                  )}
                </button>

                {terrainTexture && (
                  <label className="flex items-center justify-between gap-2 text-[10px] text-[#8B93A7]">
                    <span>Lon Offset</span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={terrainTexture.lonOffsetDeg}
                      onChange={(e) =>
                        void handleLonOffsetChange(Number(e.target.value))
                      }
                      className="flex-1"
                    />
                    <span className="text-[#EDF2FA] w-9 text-right">
                      {terrainTexture.lonOffsetDeg > 0 ? "+" : ""}
                      {terrainTexture.lonOffsetDeg}°
                    </span>
                  </label>
                )}
              </div>
            </div>
          )}
        </section>
        )}

        {/* Pin Creator */}
        <section className="bg-[#090A0D] border border-[#242936] p-3 space-y-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#EDF2FA]">
            <span className="inline-flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5 text-[#F5B841]" />
              <span>Pin Construction Site</span>
            </span>
            {draftCoord && (
              <span className="text-[#F5C97B]">
                {draftCoord.latDeg.toFixed(2)}°, {draftCoord.lonDeg.toFixed(2)}°
              </span>
            )}
          </div>

          {!draftCoord ? (
            <div className="text-[10px] text-[#8B93A7]">
              Click anywhere on the {projection === "globe3d" ? "globe" : "chart"}{" "}
              (or use Pin Ship Position while orbiting) to stage coordinates.
            </div>
          ) : (
            <div className="space-y-2 text-[11px]">
              {(() => {
                const elev = solarElevationDeg(
                  draftCoord.latDeg,
                  draftCoord.lonDeg,
                  subSolar.subSolarLatDeg,
                  subSolar.subSolarLonDeg
                );
                const badge = sunLightingBadge(elev);
                return (
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-[#8B93A7]">
                      {formatCoord(draftCoord.latDeg, "N", "S")} ·{" "}
                      {formatCoord(draftCoord.lonDeg, "E", "W")}
                    </span>
                    <span className={`px-1.5 py-0.5 text-[9px] border ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                );
              })()}
              <input
                type="text"
                value={pinLabel}
                onChange={(e) => setPinLabel(e.target.value)}
                placeholder="Site label (e.g. Refinery Hub #1)"
                className="w-full bg-[#101218] border border-[#242936] px-2 py-1.5 text-[#EDF2FA] placeholder:text-[#5A6275]"
              />
              <input
                type="text"
                value={pinNote}
                onChange={(e) => setPinNote(e.target.value)}
                placeholder="Terrain / crater note (optional)"
                className="w-full bg-[#101218] border border-[#242936] px-2 py-1.5 text-[#EDF2FA] placeholder:text-[#5A6275]"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddPin}
                  className="flex-1 px-2.5 py-1.5 bg-[#3B9EFF]/20 border border-[#3B9EFF]/60 text-[#EDF2FA] hover:bg-[#3B9EFF]/30 inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Save Pin</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDraftCoord(null)}
                  className="px-2.5 py-1.5 border border-[#242936] text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Planned Construction Pins List */}
        <section className="space-y-1.5">
          <div className="text-[10px] uppercase tracking-[0.14em] text-[#6CC6FF] flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-3 h-3" />
              <span>Planned Pins ({bodyPins.length})</span>
            </span>
          </div>
          {bodyPins.length === 0 ? (
            <div className="text-[10px] text-[#5A6275] border border-[#242936]/70 bg-[#090A0D] p-2.5">
              No planned surface pins on {activeBody.name.replace("HIP 88323 ", "")} yet.
            </div>
          ) : (
            <div className="space-y-1.5">
              {bodyPins.map((pin) => {
                const elev = solarElevationDeg(
                  pin.latDeg,
                  pin.lonDeg,
                  subSolar.subSolarLatDeg,
                  subSolar.subSolarLonDeg
                );
                const badge = sunLightingBadge(elev);
                const distKm = shipOnThisBody
                  ? greatCircleDistanceKm(
                      shipOnThisBody.latitudeDeg,
                      shipOnThisBody.longitudeDeg,
                      pin.latDeg,
                      pin.lonDeg,
                      radiusM
                    )
                  : null;
                const bearing = shipOnThisBody
                  ? initialBearingDeg(
                      shipOnThisBody.latitudeDeg,
                      shipOnThisBody.longitudeDeg,
                      pin.latDeg,
                      pin.lonDeg
                    )
                  : null;
                return (
                  <div
                    key={pin.id}
                    className="bg-[#090A0D] border border-[#242936] border-l-2 border-l-[#3B9EFF] p-2.5 space-y-1 text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#EDF2FA] font-semibold truncate">
                        {pin.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeletePin(pin.id)}
                        title="Remove pin"
                        className="text-[#5A6275] hover:text-[#F04E5E] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[#8B93A7]">
                      <span>
                        {formatCoord(pin.latDeg, "N", "S")} ·{" "}
                        {formatCoord(pin.lonDeg, "E", "W")}
                      </span>
                      <span className={`px-1 py-0.25 text-[8.5px] border ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    {pin.note && (
                      <div className="text-[#8B93A7] italic">{pin.note}</div>
                    )}
                    {distKm != null && bearing != null && (
                      <div className="pt-1 border-t border-[#242936]/70 flex items-center justify-between text-[#38D9F5]">
                        <span className="inline-flex items-center gap-1">
                          <Compass className="w-3 h-3" />
                          <span>
                            HDG {Math.round(bearing).toString().padStart(3, "0")}°
                          </span>
                        </span>
                        <span>{distKm.toFixed(1)} km</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Surface Stations with Coordinates */}
        {bodyStations.length > 0 && (
          <section className="space-y-1.5">
            <div className="text-[10px] uppercase tracking-[0.14em] text-[#5FD4B2]">
              Surface Stations ({bodyStations.length})
            </div>
            <div className="space-y-1.5">
              {bodyStations.map((st) => {
                const elev = solarElevationDeg(
                  st.latitudeDeg!,
                  st.longitudeDeg!,
                  subSolar.subSolarLatDeg,
                  subSolar.subSolarLonDeg
                );
                const distKm = shipOnThisBody
                  ? greatCircleDistanceKm(
                      shipOnThisBody.latitudeDeg,
                      shipOnThisBody.longitudeDeg,
                      st.latitudeDeg!,
                      st.longitudeDeg!,
                      radiusM
                    )
                  : null;
                const bearing = shipOnThisBody
                  ? initialBearingDeg(
                      shipOnThisBody.latitudeDeg,
                      shipOnThisBody.longitudeDeg,
                      st.latitudeDeg!,
                      st.longitudeDeg!
                    )
                  : null;
                return (
                  <div
                    key={st.marketId}
                    className="bg-[#090A0D] border border-[#242936] border-l-2 border-l-[#5FD4B2] p-2.5 space-y-1 text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#EDF2FA] font-semibold truncate">
                        {st.name}
                      </span>
                      <span className="text-[9px] text-[#8B93A7] shrink-0">
                        {st.stationType}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#8B93A7]">
                      <span>
                        {formatCoord(st.latitudeDeg!, "N", "S")} ·{" "}
                        {formatCoord(st.longitudeDeg!, "E", "W")}
                      </span>
                      <span
                        className={`px-1 py-0.25 text-[8.5px] border ${
                          sunLightingBadge(elev).cls
                        }`}
                      >
                        {sunLightingBadge(elev).label}
                      </span>
                    </div>
                    {distKm != null && bearing != null && (
                      <div className="pt-1 border-t border-[#242936]/70 flex items-center justify-between text-[#38D9F5]">
                        <span className="inline-flex items-center gap-1">
                          <Compass className="w-3 h-3" />
                          <span>
                            HDG {Math.round(bearing).toString().padStart(3, "0")}°
                          </span>
                        </span>
                        <span>{distKm.toFixed(1)} km</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Observed Surface POIs / Settlements */}
        <section className="space-y-1.5">
          <div className="text-[10px] uppercase tracking-[0.14em] text-[#4FB39A]">
            Observed Surface POIs ({bodyPois.length})
          </div>
          {bodyPois.length === 0 ? (
            <div className="text-[10px] text-[#5A6275] border border-[#242936]/70 bg-[#090A0D] p-2.5">
              Approach settlements or touch down on this body in-game to record
              surface POI coordinates automatically.
            </div>
          ) : (
            <div className="space-y-1.5">
              {bodyPois.map((poi) => {
                const hasCoords =
                  poi.latitudeDeg != null && poi.longitudeDeg != null;
                const elev = hasCoords
                  ? solarElevationDeg(
                      poi.latitudeDeg!,
                      poi.longitudeDeg!,
                      subSolar.subSolarLatDeg,
                      subSolar.subSolarLonDeg
                    )
                  : null;
                const distKm =
                  hasCoords && shipOnThisBody
                    ? greatCircleDistanceKm(
                        shipOnThisBody.latitudeDeg,
                        shipOnThisBody.longitudeDeg,
                        poi.latitudeDeg!,
                        poi.longitudeDeg!,
                        radiusM
                      )
                    : null;
                const bearing =
                  hasCoords && shipOnThisBody
                    ? initialBearingDeg(
                        shipOnThisBody.latitudeDeg,
                        shipOnThisBody.longitudeDeg,
                        poi.latitudeDeg!,
                        poi.longitudeDeg!
                      )
                    : null;
                return (
                  <div
                    key={poi.poiKey}
                    className="bg-[#090A0D] border border-[#242936] border-l-2 border-l-[#4FB39A] p-2.5 space-y-1 text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#EDF2FA] font-medium truncate">
                        {poi.poiName}
                      </span>
                      <span className="text-[9px] text-[#8B93A7] uppercase shrink-0">
                        {poi.category}
                      </span>
                    </div>
                    {hasCoords && elev != null ? (
                      <div className="flex items-center justify-between text-[#8B93A7]">
                        <span>
                          {formatCoord(poi.latitudeDeg!, "N", "S")} ·{" "}
                          {formatCoord(poi.longitudeDeg!, "E", "W")}
                        </span>
                        <span
                          className={`px-1 py-0.25 text-[8.5px] border ${
                            sunLightingBadge(elev).cls
                          }`}
                        >
                          {sunLightingBadge(elev).label}
                        </span>
                      </div>
                    ) : (
                      <div className="text-[#5A6275]">Coordinates not logged</div>
                    )}
                    {distKm != null && bearing != null && (
                      <div className="pt-1 border-t border-[#242936]/70 flex items-center justify-between text-[#38D9F5]">
                        <span className="inline-flex items-center gap-1">
                          <Compass className="w-3 h-3" />
                          <span>
                            HDG {Math.round(bearing).toString().padStart(3, "0")}°
                          </span>
                        </span>
                        <span>{distKm.toFixed(1)} km</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </aside>

      {showTerrainModal && (
        <TerrainUnwrapModal
          bodyId={activeBody.bodyId}
          bodyName={activeBody.name}
          planetRadiusM={radiusM}
          subSolar={subSolar}
          defaultFovDeg={edFovDeg}
          shipPos={shipOnThisBody}
          autoCaptures={bodyCaptures}
          currentTexture={terrainTexture}
          onApplyTexture={handleApplyTexture}
          onClearTexture={handleClearTexture}
          onRefreshCaptures={async () => {
            const caps = await listPlanetCaptures(activeBody.bodyId, 32);
            setBodyCaptures(caps);
          }}
          onClose={() => setShowTerrainModal(false)}
        />
      )}
    </div>
  );
}
