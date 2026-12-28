import * as THREE from "three";
import type { SystemBody } from "../../lib/types";

export type CameraAnglePreset = "top" | "bottom" | "front" | "side" | "angle";

export function createStarGlowTexture(
  r: number,
  g: number,
  b: number
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  );
  const R = Math.round(r * 255);
  const G = Math.round(g * 255);
  const B = Math.round(b * 255);
  grad.addColorStop(0, "rgba(255, 255, 255, 1)");
  grad.addColorStop(0.22, `rgba(${R}, ${G}, ${B}, 0.85)`);
  grad.addColorStop(0.55, `rgba(${R}, ${G}, ${B}, 0.22)`);
  grad.addColorStop(1, `rgba(${R}, ${G}, ${B}, 0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createAdaptiveGridMesh(): {
  mesh: THREE.Mesh;
  uniforms: {
    uMinorStep: { value: number };
    uMajorStep: { value: number };
    uBlend: { value: number };
    uFadeRadius: { value: number };
    uOpacity: { value: number };
    uPhaseXZ: { value: THREE.Vector2 };
    uOriginOffsetXZ: { value: THREE.Vector2 };
  };
} {
  const uniforms = {
    uMinorStep: { value: 1.0 },
    uMajorStep: { value: 10.0 },
    uBlend: { value: 0.0 },
    uFadeRadius: { value: 60.0 },
    uOpacity: { value: 0.55 },
    uPhaseXZ: { value: new THREE.Vector2(0, 0) },
    uOriginOffsetXZ: { value: new THREE.Vector2(0, 0) },
  };

  const vertexShader = /* glsl */ `
    #include <common>
    #include <logdepthbuf_pars_vertex>
    uniform float uFadeRadius;
    varying vec2 vLocalXZ;
    void main() {
      // PlaneGeometry(2, 2) rotated to XZ spans [-1, 1]; scale to local target-relative coordinates
      // so fragment math stays bounded around 0 even when controls.target is 10^7 units away in 1:1 mode.
      vLocalXZ = position.xz * uFadeRadius;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      #include <logdepthbuf_vertex>
    }
  `;

  const fragmentShader = /* glsl */ `
    #include <common>
    #include <logdepthbuf_pars_fragment>
    uniform float uMinorStep;
    uniform float uMajorStep;
    uniform float uBlend;
    uniform float uFadeRadius;
    uniform float uOpacity;
    uniform vec2 uPhaseXZ;
    uniform vec2 uOriginOffsetXZ;
    varying vec2 vLocalXZ;

    float gridLine(vec2 coord, float stepSize) {
      vec2 scaled = coord / max(stepSize, 1e-6);
      vec2 fw = max(fwidth(scaled), vec2(1e-5));
      vec2 grid = abs(fract(scaled - 0.5) - 0.5) / fw;
      float d = min(grid.x, grid.y);
      return 1.0 - smoothstep(0.0, 1.35, d);
    }

    void main() {
      #include <logdepthbuf_fragment>
      float viewDist = length(vLocalXZ);
      float t = clamp(viewDist / max(uFadeRadius, 1e-4), 0.0, 1.0);
      float fade = (1.0 - smoothstep(0.18, 1.0, t));
      fade = fade * fade;
      if (fade <= 0.002) discard;

      // Phase-wrapped in f64 on CPU so coordinates stay O(uFadeRadius) with full float32 precision
      vec2 relWrapped = vLocalXZ + uPhaseXZ;
      float minorG = gridLine(relWrapped, uMinorStep) * (1.0 - uBlend) * 0.22;
      float majorG = gridLine(relWrapped, uMajorStep) * (0.34 + 0.14 * uBlend);

      // Whisper-soft origin hairlines when anchor origin is within grid radius
      vec2 relOrigin = vLocalXZ - uOriginOffsetXZ;
      float xAxis = 0.0;
      float zAxis = 0.0;
      if (abs(uOriginOffsetXZ.y) < uFadeRadius) {
        float fwY = max(fwidth(vLocalXZ.y), 1e-5);
        xAxis = (1.0 - smoothstep(0.0, 1.5, abs(relOrigin.y) / fwY)) * 0.22;
      }
      if (abs(uOriginOffsetXZ.x) < uFadeRadius) {
        float fwX = max(fwidth(vLocalXZ.x), 1e-5);
        zAxis = (1.0 - smoothstep(0.0, 1.5, abs(relOrigin.x) / fwX)) * 0.22;
      }

      vec3 minorColor = vec3(0.16, 0.28, 0.30);
      vec3 majorColor = vec3(0.24, 0.38, 0.44);
      vec3 axisColor = vec3(0.28, 0.52, 0.64);

      float alpha = max(max(minorG, majorG), max(xAxis, zAxis)) * fade;
      vec3 color = mix(minorColor, majorColor, clamp(majorG / max(alpha / max(fade, 1e-4), 1e-4), 0.0, 1.0));
      if (max(xAxis, zAxis) > max(minorG, majorG)) {
        color = axisColor;
      }

      gl_FragColor = vec4(color, alpha * uOpacity);
    }
  `;

  const geo = new THREE.PlaneGeometry(2, 2, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return { mesh, uniforms };
}

export function getPlanetColorHex(body: SystemBody): number {
  const sub = (body.subType ?? "").toLowerCase();
  if (sub.includes("water")) return 0x2e86de;
  if (sub.includes("earth")) return 0x3fa97e;
  if (sub.includes("ammonia")) return 0xc49a45;
  if (sub.includes("gas giant")) return 0x5d76b8;
  if (sub.includes("metal-rich")) return 0xc97d56;
  if (sub.includes("high metal")) return 0xb8936a;
  if (sub.includes("rocky ice")) return 0x7fa9b8;
  if (sub.includes("icy")) return 0x9ed8f5;
  if (sub.includes("rocky")) return 0x9c8168;
  return 0x7b8494;
}

const MATERIAL_TEXTURE_KEYS = [
  "map",
  "alphaMap",
  "aoMap",
  "bumpMap",
  "displacementMap",
  "emissiveMap",
  "envMap",
  "lightMap",
  "metalnessMap",
  "normalMap",
  "roughnessMap",
  "specularMap",
] as const;

export function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if ("geometry" in obj && obj.geometry instanceof THREE.BufferGeometry) {
      obj.geometry.dispose();
    }
    if ("material" in obj && obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        const rec = m as unknown as Record<string, unknown>;
        for (const key of MATERIAL_TEXTURE_KEYS) {
          const tex = rec[key];
          if (tex instanceof THREE.Texture) {
            tex.dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

export function OrientationCubeIcon({ face }: { face: CameraAnglePreset }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className="w-3.5 h-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinejoin="round"
    >
      <polygon
        points="8,1.6 13.8,4.8 8,8 2.2,4.8"
        fill={face === "top" ? "currentColor" : "none"}
        fillOpacity={face === "top" ? 0.85 : 0}
      />
      {face === "bottom" && (
        <polygon
          points="8,8.4 13.8,11.2 8,14.4 2.2,11.2"
          fill="currentColor"
          fillOpacity={0.85}
          stroke="currentColor"
        />
      )}
      <polygon
        points="2.2,4.8 8,8 8,14.4 2.2,11.2"
        fill={face === "front" ? "currentColor" : "none"}
        fillOpacity={face === "front" ? 0.8 : 0}
      />
      <polygon
        points="13.8,4.8 8,8 8,14.4 13.8,11.2"
        fill={face === "side" ? "currentColor" : "none"}
        fillOpacity={face === "side" ? 0.8 : 0}
      />
      {face === "angle" && <circle cx="8" cy="8" r="1.4" fill="currentColor" />}
    </svg>
  );
}
