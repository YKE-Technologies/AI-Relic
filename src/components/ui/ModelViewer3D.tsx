import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

export type FallbackSilhouette = "ship" | "station" | "artifact";

export interface ModelViewer3DProps {
  /** Optional `.glb` or `.gltf` asset URL. Renders a crisp holographic fallback silhouette when omitted or unavailable. */
  modelUrl?: string | null;
  /** Procedural fallback silhouette when no `.glb` is supplied. */
  fallback?: FallbackSilhouette;
  /** Accessible label for the 3D viewport. */
  label?: string;
  /** Height class or inline pixel height (default 220). */
  heightPx?: number;
  /** Enable gentle idle auto-rotation (automatically disabled under prefers-reduced-motion). */
  autoRotate?: boolean;
  className?: string;
}

function readThemeAccentColor(): THREE.Color {
  if (typeof window === "undefined") return new THREE.Color(0x3b9eff);
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--relic-accent-rgb")
    .trim();
  const parts = raw.split(/\s+/).map(Number);
  if (parts.length >= 3 && parts.every((n) => Number.isFinite(n))) {
    return new THREE.Color(parts[0] / 255, parts[1] / 255, parts[2] / 255);
  }
  return new THREE.Color(0x3b9eff);
}

function buildFallbackGroup(
  kind: FallbackSilhouette,
  accent: THREE.Color
): THREE.Group {
  const group = new THREE.Group();
  let geo: THREE.BufferGeometry;

  if (kind === "station") {
    // Classic Coriolis cuboctahedron-like faceted hull
    geo = new THREE.OctahedronGeometry(1.15, 1);
  } else if (kind === "artifact") {
    // Salvaged AI Relic icosahedral core
    geo = new THREE.IcosahedronGeometry(1.05, 0);
  } else {
    // Faceted wedge starship silhouette
    const cone = new THREE.ConeGeometry(0.95, 2.2, 4);
    cone.rotateX(Math.PI / 2);
    cone.scale(1.35, 0.36, 1.0);
    geo = cone;
  }

  const solidMat = new THREE.MeshStandardMaterial({
    color: 0x1b2029,
    metalness: 0.55,
    roughness: 0.38,
    transparent: true,
    opacity: 0.82,
    flatShading: true,
  });
  const mesh = new THREE.Mesh(geo, solidMat);
  group.add(mesh);

  const wireGeo = new THREE.EdgesGeometry(geo);
  const wireMat = new THREE.LineBasicMaterial({
    color: accent,
    transparent: true,
    opacity: 0.72,
  });
  const edges = new THREE.LineSegments(wireGeo, wireMat);
  group.add(edges);

  return group;
}

function disposeObject3D(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}

/**
 * Plan 106 M106.2 — Windowless, transparent Three.js 3D Model Viewer.
 * Renders directly over monochrome + additive cockpit surfaces (`alpha: true`, zero opaque box),
 * supports lazy `.glb`/`.gltf` loading with procedural wireframe fallback, pointer orbit,
 * WebGL context-loss handling, and deterministic GPU disposal on unmount.
 */
export function ModelViewer3D({
  modelUrl = null,
  fallback = "ship",
  label = "3D Model Preview",
  heightPx = 220,
  autoRotate = true,
  className = "",
}: ModelViewer3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth || 320, 120);
    const height = Math.max(container.clientHeight || heightPx, 120);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch {
      setContextLost(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(0, 0.65, 3.6);
    camera.lookAt(0, 0, 0);

    const accent = readThemeAccentColor();
    const ambient = new THREE.AmbientLight(0xffffff, 0.65);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(3, 4, 3);
    const rimLight = new THREE.DirectionalLight(accent, 1.35);
    rimLight.position.set(-3, 1.5, -2.5);
    scene.add(ambient, keyLight, rimLight);

    const root = new THREE.Group();
    scene.add(root);

    let activeModel: THREE.Object3D = buildFallbackGroup(fallback, accent);
    root.add(activeModel);

    let cancelled = false;
    if (modelUrl) {
      void import("three/examples/jsm/loaders/GLTFLoader.js")
        .then(({ GLTFLoader }) => {
          if (cancelled) return;
          const loader = new GLTFLoader();
          loader.load(
            modelUrl,
            (gltf) => {
              if (cancelled) {
                disposeObject3D(gltf.scene);
                return;
              }
              const box = new THREE.Box3().setFromObject(gltf.scene);
              const size = box.getSize(new THREE.Vector3());
              const center = box.getCenter(new THREE.Vector3());
              const maxDim = Math.max(size.x, size.y, size.z, 0.001);
              const scale = 2.0 / maxDim;
              gltf.scene.scale.setScalar(scale);
              gltf.scene.position.sub(center.multiplyScalar(scale));

              root.remove(activeModel);
              disposeObject3D(activeModel);
              activeModel = gltf.scene;
              root.add(activeModel);
            },
            undefined,
            () => {
              // Keep procedural fallback on load error
            }
          );
        })
        .catch(() => {
          // Keep procedural fallback
        });
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      root.rotation.y += dx * 0.01;
      root.rotation.x = Math.max(
        -Math.PI / 3,
        Math.min(Math.PI / 3, root.rotation.x + dy * 0.01)
      );
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.position.z = Math.max(
        2.0,
        Math.min(7.0, camera.position.z + e.deltaY * 0.0025)
      );
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const w = Math.max(container.clientWidth, 120);
            const h = Math.max(container.clientHeight, 120);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
          })
        : null;
    resizeObserver?.observe(container);

    let rafId = 0;
    const renderLoop = () => {
      rafId = window.requestAnimationFrame(renderLoop);
      if (autoRotate && !reducedMotion && !dragging) {
        root.rotation.y += 0.0055;
      }
      renderer.render(scene, camera);
    };
    renderLoop();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      disposeObject3D(root);
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [modelUrl, fallback, heightPx, autoRotate]);

  return (
    <div
      ref={hostRef}
      role="img"
      aria-label={label}
      style={{ height: `${heightPx}px` }}
      className={`relative w-full select-none cursor-grab active:cursor-grabbing ${className}`}
    >
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center text-micro font-mono-tabular text-ink-tertiary">
          3D viewport paused (WebGL context unavailable)
        </div>
      )}
    </div>
  );
}
