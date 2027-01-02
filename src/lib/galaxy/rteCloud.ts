import * as THREE from "three";

export const STAR_CLOUD_MAGIC = "YKEC";
export const JUMP_TRACK_MAGIC = "YKEJ";
export const STAR_CLOUD_STRIDE = 48;
export const JUMP_TRACK_STRIDE = 20;

export const STAR_FLAG_LOCAL_JOURNAL = 0x0001;
export const STAR_FLAG_ARCHIVED_JOURNAL = 0x0002;
export const STAR_FLAG_EDSM = 0x0004;
export const STAR_FLAG_INARA = 0x0008;
export const STAR_FLAG_VISITED_CACHE = 0x0010;
export const STAR_FLAG_ANCHOR = 0x0020;
export const STAR_FLAG_MANAGED_SQUADRON = 0x0040;
export const STAR_FLAG_HAS_NOTE = 0x0080;
export const STAR_FLAG_HAS_SCREENSHOT = 0x0100;

export const JUMP_FLAG_CARRIER = 0x0001;
export const JUMP_FLAG_NEUTRON = 0x0002;

export type GalaxyChartScope = "territory" | "my_chart" | "ytec_atlas";
export type GalaxyRteLens =
  | "tactical"
  | "survey_depth"
  | "thermal"
  | "chronology";

export interface UnpackedStarCloud {
  count: number;
  /** Elite Dangerous f64 positions [x0, y0, z0, x1, y1, z1, ...]. */
  positionsF64: Float64Array;
  /** Three.js right-handed Double-Single RTE attributes (x, y, -z). */
  posHi: Float32Array;
  posLo: Float32Array;
  systemAddresses: Float64Array;
  firstEpochs: Uint32Array;
  lastEpochs: Uint32Array;
  visitCounts: Uint16Array;
  flags: Uint16Array;
  regionIds: Uint8Array;
  starClasses: Uint8Array;
  surveyDepths: Uint8Array;
  minEpoch: number;
  maxEpoch: number;
}

export interface UnpackedJumpTrack {
  count: number;
  fromIdx: Uint32Array;
  toIdx: Uint32Array;
  epochs: Uint32Array;
  jumpDistLy: Float32Array;
  flags: Uint16Array;
}

export function splitDoubleSingle(v: number): [number, number] {
  const hi = Math.fround(v);
  const lo = Math.fround(v - hi);
  return [hi, lo];
}

export function unpackStarCloudBinary(buf: ArrayBuffer): UnpackedStarCloud {
  if (buf.byteLength < 16) {
    return emptyStarCloud();
  }
  const view = new DataView(buf);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  if (magic !== STAR_CLOUD_MAGIC) {
    return emptyStarCloud();
  }
  const count = view.getUint32(8, true);
  const stride = view.getUint32(12, true) || STAR_CLOUD_STRIDE;
  if (count === 0 || buf.byteLength < 16 + count * stride) {
    return emptyStarCloud();
  }

  const positionsF64 = new Float64Array(count * 3);
  const posHi = new Float32Array(count * 3);
  const posLo = new Float32Array(count * 3);
  const systemAddresses = new Float64Array(count);
  const firstEpochs = new Uint32Array(count);
  const lastEpochs = new Uint32Array(count);
  const visitCounts = new Uint16Array(count);
  const flags = new Uint16Array(count);
  const regionIds = new Uint8Array(count);
  const starClasses = new Uint8Array(count);
  const surveyDepths = new Uint8Array(count);

  let minEpoch = 0xffffffff;
  let maxEpoch = 0;

  for (let i = 0; i < count; i++) {
    const off = 16 + i * stride;
    const xHi = view.getFloat32(off, true);
    const xLo = view.getFloat32(off + 4, true);
    const yHi = view.getFloat32(off + 8, true);
    const yLo = view.getFloat32(off + 12, true);
    const zHi = view.getFloat32(off + 16, true);
    const zLo = view.getFloat32(off + 20, true);

    const x = xHi + xLo;
    const y = yHi + yLo;
    const z = zHi + zLo;

    const i3 = i * 3;
    positionsF64[i3] = x;
    positionsF64[i3 + 1] = y;
    positionsF64[i3 + 2] = z;

    // Convert Elite left-handed +Z to Three.js right-handed -Z in RTE hi/lo
    posHi[i3] = xHi;
    posLo[i3] = xLo;
    posHi[i3 + 1] = yHi;
    posLo[i3 + 1] = yLo;
    posHi[i3 + 2] = -zHi;
    posLo[i3 + 2] = -zLo;

    const addrBig = view.getBigInt64(off + 24, true);
    systemAddresses[i] = Number(addrBig);

    const fe = view.getUint32(off + 32, true);
    const le = view.getUint32(off + 36, true);
    firstEpochs[i] = fe;
    lastEpochs[i] = le;
    if (fe > 0 && fe < minEpoch) minEpoch = fe;
    if (le > maxEpoch) maxEpoch = le;

    visitCounts[i] = view.getUint16(off + 40, true);
    flags[i] = view.getUint16(off + 42, true);
    regionIds[i] = view.getUint8(off + 44);
    starClasses[i] = view.getUint8(off + 45);
    surveyDepths[i] = view.getUint8(off + 46);
  }

  return {
    count,
    positionsF64,
    posHi,
    posLo,
    systemAddresses,
    firstEpochs,
    lastEpochs,
    visitCounts,
    flags,
    regionIds,
    starClasses,
    surveyDepths,
    minEpoch: minEpoch === 0xffffffff ? 0 : minEpoch,
    maxEpoch,
  };
}

export function emptyStarCloud(): UnpackedStarCloud {
  return {
    count: 0,
    positionsF64: new Float64Array(0),
    posHi: new Float32Array(0),
    posLo: new Float32Array(0),
    systemAddresses: new Float64Array(0),
    firstEpochs: new Uint32Array(0),
    lastEpochs: new Uint32Array(0),
    visitCounts: new Uint16Array(0),
    flags: new Uint16Array(0),
    regionIds: new Uint8Array(0),
    starClasses: new Uint8Array(0),
    surveyDepths: new Uint8Array(0),
    minEpoch: 0,
    maxEpoch: 0,
  };
}

export function unpackJumpTrackBinary(buf: ArrayBuffer): UnpackedJumpTrack {
  if (buf.byteLength < 16) {
    return emptyJumpTrack();
  }
  const view = new DataView(buf);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  if (magic !== JUMP_TRACK_MAGIC) {
    return emptyJumpTrack();
  }
  const count = view.getUint32(8, true);
  const stride = view.getUint32(12, true) || JUMP_TRACK_STRIDE;
  if (count === 0 || buf.byteLength < 16 + count * stride) {
    return emptyJumpTrack();
  }

  const fromIdx = new Uint32Array(count);
  const toIdx = new Uint32Array(count);
  const epochs = new Uint32Array(count);
  const jumpDistLy = new Float32Array(count);
  const flags = new Uint16Array(count);

  for (let i = 0; i < count; i++) {
    const off = 16 + i * stride;
    fromIdx[i] = view.getUint32(off, true);
    toIdx[i] = view.getUint32(off + 4, true);
    epochs[i] = view.getUint32(off + 8, true);
    jumpDistLy[i] = view.getFloat32(off + 12, true);
    flags[i] = view.getUint16(off + 16, true);
  }

  return { count, fromIdx, toIdx, epochs, jumpDistLy, flags };
}

export function emptyJumpTrack(): UnpackedJumpTrack {
  return {
    count: 0,
    fromIdx: new Uint32Array(0),
    toIdx: new Uint32Array(0),
    epochs: new Uint32Array(0),
    jumpDistLy: new Float32Array(0),
    flags: new Uint16Array(0),
  };
}

/**
 * Flat typed-array 3D KD-Tree over `Float64Array` positions (in Three.js scene axes x, y, -z)
 * providing sub-millisecond ray-to-point picking and radius queries across 20,000+ stars.
 */
export class GalaxyKdTree {
  private readonly count: number;
  private readonly coords: Float64Array; // [x, y, -z, ...]
  private readonly order: Int32Array;
  private readonly left: Int32Array;
  private readonly right: Int32Array;
  private readonly axis: Uint8Array;
  private readonly root: number;

  constructor(positionsEliteF64: Float64Array) {
    this.count = Math.floor(positionsEliteF64.length / 3);
    this.coords = new Float64Array(this.count * 3);
    this.order = new Int32Array(this.count);
    this.left = new Int32Array(this.count).fill(-1);
    this.right = new Int32Array(this.count).fill(-1);
    this.axis = new Uint8Array(this.count);

    for (let i = 0; i < this.count; i++) {
      const i3 = i * 3;
      this.coords[i3] = positionsEliteF64[i3];
      this.coords[i3 + 1] = positionsEliteF64[i3 + 1];
      this.coords[i3 + 2] = -positionsEliteF64[i3 + 2];
      this.order[i] = i;
    }

    this.root = this.count > 0 ? this.build(0, this.count - 1, 0) : -1;
  }

  private build(lo: number, hi: number, depth: number): number {
    if (lo > hi) return -1;
    const ax = depth % 3;
    const mid = (lo + hi) >> 1;
    this.nthElement(lo, hi, mid, ax);
    const idx = this.order[mid];
    this.axis[idx] = ax;
    if (lo < mid) this.left[idx] = this.build(lo, mid - 1, depth + 1);
    if (mid < hi) this.right[idx] = this.build(mid + 1, hi, depth + 1);
    return idx;
  }

  private nthElement(lo: number, hi: number, k: number, ax: number): void {
    let l = lo;
    let r = hi;
    while (l < r) {
      const pivotIdx = this.order[(l + r) >> 1];
      const pivotVal = this.coords[pivotIdx * 3 + ax];
      let i = l;
      let j = r;
      while (i <= j) {
        while (this.coords[this.order[i] * 3 + ax] < pivotVal) i++;
        while (this.coords[this.order[j] * 3 + ax] > pivotVal) j--;
        if (i <= j) {
          const tmp = this.order[i];
          this.order[i] = this.order[j];
          this.order[j] = tmp;
          i++;
          j--;
        }
      }
      if (k <= j) r = j;
      else if (k >= i) l = i;
      else break;
    }
  }

  /**
   * Picks the closest star to a 3D ray in world (Three.js scene) coordinates using angular
   * cone threshold (`tanHalfAngle`), returning the star index or `-1`.
   */
  pickRay(
    originX: number,
    originY: number,
    originZ: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    tanHalfAngle = 0.018
  ): number {
    if (this.root < 0) return -1;
    let bestIdx = -1;
    let bestMetric = Infinity;

    // Fast linear scan for <= 1024 stars; KD-tree branch-and-bound for large clouds
    if (this.count <= 1024) {
      for (let i = 0; i < this.count; i++) {
        const i3 = i * 3;
        const vx = this.coords[i3] - originX;
        const vy = this.coords[i3 + 1] - originY;
        const vz = this.coords[i3 + 2] - originZ;
        const t = vx * dirX + vy * dirY + vz * dirZ;
        if (t <= 0.1) continue;
        const cx = vx - t * dirX;
        const cy = vy - t * dirY;
        const cz = vz - t * dirZ;
        const perp = Math.hypot(cx, cy, cz);
        const maxPerp = Math.max(0.8, t * tanHalfAngle);
        if (perp <= maxPerp) {
          const metric = perp / maxPerp + t * 1e-6;
          if (metric < bestMetric) {
            bestMetric = metric;
            bestIdx = i;
          }
        }
      }
      return bestIdx;
    }

    const origin = [originX, originY, originZ];
    const dir = [dirX, dirY, dirZ];
    const stack: number[] = [this.root];
    while (stack.length > 0) {
      const idx = stack.pop()!;
      const i3 = idx * 3;
      const vx = this.coords[i3] - originX;
      const vy = this.coords[i3 + 1] - originY;
      const vz = this.coords[i3 + 2] - originZ;
      const t = vx * dirX + vy * dirY + vz * dirZ;
      if (t > 0.1) {
        const cx = vx - t * dirX;
        const cy = vy - t * dirY;
        const cz = vz - t * dirZ;
        const perp = Math.hypot(cx, cy, cz);
        const maxPerp = Math.max(0.8, t * tanHalfAngle);
        if (perp <= maxPerp) {
          const metric = perp / maxPerp + t * 1e-6;
          if (metric < bestMetric) {
            bestMetric = metric;
            bestIdx = idx;
          }
        }
      }

      const ax = this.axis[idx];
      const splitVal = this.coords[i3 + ax];
      const oA = origin[ax];
      const dA = dir[ax];
      const leftChild = this.left[idx];
      const rightChild = this.right[idx];

      if (leftChild >= 0 && rightChild >= 0) {
        const rayTowardRight = dA > 0;
        if (oA <= splitVal) {
          if (rayTowardRight || Math.abs(splitVal - oA) < 500) stack.push(rightChild);
          stack.push(leftChild);
        } else {
          if (!rayTowardRight || Math.abs(splitVal - oA) < 500) stack.push(leftChild);
          stack.push(rightChild);
        }
      } else if (leftChild >= 0) {
        stack.push(leftChild);
      } else if (rightChild >= 0) {
        stack.push(rightChild);
      }
    }
    return bestIdx;
  }

  /** Returns indices of all stars within `radiusLy` of `(x, y, z)` in Three.js scene axes. */
  queryRadius(cx: number, cy: number, cz: number, radiusLy: number): number[] {
    if (this.root < 0) return [];
    const r2 = radiusLy * radiusLy;
    const out: number[] = [];
    const target = [cx, cy, cz];
    const stack: number[] = [this.root];
    while (stack.length > 0) {
      const idx = stack.pop()!;
      const i3 = idx * 3;
      const dx = this.coords[i3] - cx;
      const dy = this.coords[i3 + 1] - cy;
      const dz = this.coords[i3 + 2] - cz;
      if (dx * dx + dy * dy + dz * dz <= r2) {
        out.push(idx);
      }
      const ax = this.axis[idx];
      const diff = target[ax] - this.coords[i3 + ax];
      if (diff <= radiusLy && this.left[idx] >= 0) stack.push(this.left[idx]);
      if (diff >= -radiusLy && this.right[idx] >= 0) stack.push(this.right[idx]);
    }
    return out;
  }
}

export interface RteStarCloudHandle {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  dispose: () => void;
}

export interface RteJumpTrackHandle {
  lines: THREE.LineSegments;
  material: THREE.ShaderMaterial;
  dispose: () => void;
}

const STAR_VERT_GLSL = /* glsl */ `
precision highp float;

attribute vec3 aPosHi;
attribute vec3 aPosLo;
attribute vec2 aEpochs;
attribute vec4 aMeta; // x=visits, y=flags, z=regionId, w=surveyDepth

uniform vec3 uCameraHi;
uniform vec3 uCameraLo;
uniform float uMinEpoch;
uniform float uMaxEpoch;
uniform float uEpochSpanMin;
uniform float uEpochSpanMax;
uniform float uLensMode;   // 0=tactical, 1=survey_depth, 2=thermal, 3=chronology
uniform float uScopeMode;  // 0=territory, 1=my_chart, 2=ytec_atlas
uniform float uPixelRatio;

varying vec3 vColor;
varying float vAlpha;

void main() {
  // Double-Single Relative-to-Eye (RTE) subtraction — zero f32 jitter across 100,000 LY
  vec3 difHi = aPosHi - uCameraHi;
  vec3 difLo = aPosLo - uCameraLo;
  vec3 relPos = difHi + difLo;

  float visits = aMeta.x;
  float flags = aMeta.y;
  float surveyDepth = aMeta.w;
  float isAnchor = mod(floor(flags / 32.0), 2.0);
  float isManaged = mod(floor(flags / 64.0), 2.0);

  // Scope filter: territory hides non-managed non-anchor stars
  float scopeVisible = 1.0;
  if (uScopeMode < 0.5 && isManaged < 0.5 && isAnchor < 0.5) {
    scopeVisible = 0.0;
  }

  // Epoch filter: anchors always visible; visited stars filtered by [uMinEpoch, uMaxEpoch]
  float epochVisible = 1.0;
  if (uMaxEpoch > 0.5 && aEpochs.y > 0.5 && isAnchor < 0.5) {
    if (aEpochs.y < uMinEpoch || aEpochs.x > uMaxEpoch) {
      epochVisible = 0.0;
    }
  }

  vec4 mvPos = vec4(mat3(viewMatrix) * relPos, 1.0);
  gl_Position = projectionMatrix * mvPos;

  float dist = max(1.0, -mvPos.z);
  float baseSize = 3.2 + min(4.5, log2(1.0 + visits) * 1.15);
  if (isAnchor > 0.5) baseSize = 6.2;
  if (isManaged > 0.5) baseSize = 5.4;

  gl_PointSize = clamp((baseSize * 120.0 / dist) * uPixelRatio, 2.2 * uPixelRatio, 11.0 * uPixelRatio) * scopeVisible * epochVisible;

  // Semantic Lens coloring
  if (uLensMode < 0.5) {
    // Tactical
    if (isManaged > 0.5) vColor = vec3(0.24, 0.62, 1.0);
    else if (isAnchor > 0.5) vColor = vec3(0.95, 0.78, 0.42);
    else vColor = vec3(0.68, 0.76, 0.88);
  } else if (uLensMode < 1.5) {
    // Survey Depth: 0=anchor, 1=transit, 2=FSS, 3=DSS/Footfall, 4=Sovereign
    if (surveyDepth >= 3.5) vColor = vec3(0.24, 0.68, 1.0);
    else if (surveyDepth >= 2.5) vColor = vec3(0.25, 0.90, 0.65);
    else if (surveyDepth >= 1.5) vColor = vec3(0.95, 0.72, 0.25);
    else if (surveyDepth >= 0.5) vColor = vec3(0.55, 0.60, 0.70);
    else vColor = vec3(0.88, 0.78, 0.52);
  } else if (uLensMode < 2.5) {
    // Thermal Density (Crimson -> Amber -> Fusion Blue blackbody ramp)
    float heat = clamp(log2(1.0 + visits) / 5.5, 0.0, 1.0);
    vec3 cold = vec3(0.76, 0.22, 0.26);
    vec3 mid = vec3(0.96, 0.62, 0.18);
    vec3 hot = vec3(0.32, 0.72, 1.0);
    vColor = heat < 0.5 ? mix(cold, mid, heat * 2.0) : mix(mid, hot, (heat - 0.5) * 2.0);
  } else {
    // Chronology (oldest amber -> newest fusion blue)
    float span = max(1.0, uEpochSpanMax - uEpochSpanMin);
    float t = clamp((aEpochs.y - uEpochSpanMin) / span, 0.0, 1.0);
    vColor = mix(vec3(0.85, 0.42, 0.22), vec3(0.30, 0.75, 1.0), t);
  }

  vAlpha = scopeVisible * epochVisible * (isAnchor > 0.5 || isManaged > 0.5 ? 0.96 : 0.78);
}
`;

const STAR_FRAG_GLSL = /* glsl */ `
precision highp float;

varying vec3 vColor;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.01) discard;
  vec2 uv = gl_PointCoord - vec2(0.5);
  float r = length(uv);
  if (r > 0.5) discard;
  // Crisp analytic blackbody disk with soft outer halo
  float core = smoothstep(0.34, 0.12, r);
  float halo = smoothstep(0.50, 0.16, r) * 0.48;
  vec3 col = mix(vColor, vec3(1.0), core * 0.45);
  gl_FragColor = vec4(col, (core + halo) * vAlpha);
}
`;

export function createRteStarCloudObject(
  cloud: UnpackedStarCloud,
  pixelRatio = 1
): RteStarCloudHandle {
  const geo = new THREE.BufferGeometry();
  // Provide dummy `position` attribute so Three.js satisfies vertex count without re-uploading
  geo.setAttribute("position", new THREE.BufferAttribute(cloud.posHi, 3));
  geo.setAttribute("aPosHi", new THREE.BufferAttribute(cloud.posHi, 3));
  geo.setAttribute("aPosLo", new THREE.BufferAttribute(cloud.posLo, 3));

  const epochs = new Float32Array(cloud.count * 2);
  const meta = new Float32Array(cloud.count * 4);
  for (let i = 0; i < cloud.count; i++) {
    epochs[i * 2] = cloud.firstEpochs[i];
    epochs[i * 2 + 1] = cloud.lastEpochs[i];
    meta[i * 4] = cloud.visitCounts[i];
    meta[i * 4 + 1] = cloud.flags[i];
    meta[i * 4 + 2] = cloud.regionIds[i];
    meta[i * 4 + 3] = cloud.surveyDepths[i];
  }
  geo.setAttribute("aEpochs", new THREE.BufferAttribute(epochs, 2));
  geo.setAttribute("aMeta", new THREE.BufferAttribute(meta, 4));

  const material = new THREE.ShaderMaterial({
    vertexShader: STAR_VERT_GLSL,
    fragmentShader: STAR_FRAG_GLSL,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCameraHi: { value: new THREE.Vector3() },
      uCameraLo: { value: new THREE.Vector3() },
      uMinEpoch: { value: 0 },
      uMaxEpoch: { value: 0 },
      uEpochSpanMin: { value: cloud.minEpoch },
      uEpochSpanMax: { value: Math.max(cloud.maxEpoch, cloud.minEpoch + 1) },
      uLensMode: { value: 0 },
      uScopeMode: { value: 1 },
      uPixelRatio: { value: pixelRatio },
    },
  });

  const points = new THREE.Points(geo, material);
  points.name = "rte-star-cloud";
  points.frustumCulled = false;

  return {
    points,
    material,
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

const JUMP_VERT_GLSL = /* glsl */ `
precision highp float;

attribute vec3 aPosHi;
attribute vec3 aPosLo;
attribute float aEpoch;
attribute float aFlags;

uniform vec3 uCameraHi;
uniform vec3 uCameraLo;
uniform float uMinEpoch;
uniform float uMaxEpoch;
uniform float uCursorEpoch;

varying vec3 vColor;
varying float vAlpha;

void main() {
  vec3 difHi = aPosHi - uCameraHi;
  vec3 difLo = aPosLo - uCameraLo;
  vec3 relPos = difHi + difLo;

  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * relPos, 1.0);

  float visible = 1.0;
  if (uMaxEpoch > 0.5 && aEpoch > 0.5) {
    if (aEpoch < uMinEpoch || aEpoch > uMaxEpoch) {
      visible = 0.0;
    }
  }

  float isCarrier = mod(floor(aFlags), 2.0);
  float isNeutron = mod(floor(aFlags / 2.0), 2.0);
  if (isCarrier > 0.5) {
    vColor = vec3(0.96, 0.65, 0.18);
  } else if (isNeutron > 0.5) {
    vColor = vec3(0.45, 0.85, 1.0);
  } else {
    vColor = vec3(0.32, 0.60, 0.92);
  }

  // Highlight recent pulse near playback cursor
  float pulse = 0.0;
  if (uCursorEpoch > 0.5 && aEpoch <= uCursorEpoch && (uCursorEpoch - aEpoch) < 259200.0) {
    pulse = 1.0 - (uCursorEpoch - aEpoch) / 259200.0;
    vColor = mix(vColor, vec3(1.0, 0.92, 0.72), pulse * 0.7);
  }

  vAlpha = visible * (0.36 + pulse * 0.55);
}
`;

const JUMP_FRAG_GLSL = /* glsl */ `
precision highp float;

varying vec3 vColor;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.01) discard;
  gl_FragColor = vec4(vColor, vAlpha);
}
`;

export function createRteJumpTrackObject(
  cloud: UnpackedStarCloud,
  jumps: UnpackedJumpTrack
): RteJumpTrackHandle {
  const segCount = jumps.count;
  const vertCount = segCount * 2;
  const posHi = new Float32Array(vertCount * 3);
  const posLo = new Float32Array(vertCount * 3);
  const epochs = new Float32Array(vertCount);
  const flags = new Float32Array(vertCount);

  for (let i = 0; i < segCount; i++) {
    const fi = jumps.fromIdx[i];
    const ti = jumps.toIdx[i];
    if (fi >= cloud.count || ti >= cloud.count) continue;
    const v0 = i * 6;
    const v1 = v0 + 3;
    const f3 = fi * 3;
    const t3 = ti * 3;

    posHi[v0] = cloud.posHi[f3];
    posHi[v0 + 1] = cloud.posHi[f3 + 1];
    posHi[v0 + 2] = cloud.posHi[f3 + 2];
    posLo[v0] = cloud.posLo[f3];
    posLo[v0 + 1] = cloud.posLo[f3 + 1];
    posLo[v0 + 2] = cloud.posLo[f3 + 2];

    posHi[v1] = cloud.posHi[t3];
    posHi[v1 + 1] = cloud.posHi[t3 + 1];
    posHi[v1 + 2] = cloud.posHi[t3 + 2];
    posLo[v1] = cloud.posLo[t3];
    posLo[v1 + 1] = cloud.posLo[t3 + 1];
    posLo[v1 + 2] = cloud.posLo[t3 + 2];

    epochs[i * 2] = jumps.epochs[i];
    epochs[i * 2 + 1] = jumps.epochs[i];
    flags[i * 2] = jumps.flags[i];
    flags[i * 2 + 1] = jumps.flags[i];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(posHi, 3));
  geo.setAttribute("aPosHi", new THREE.BufferAttribute(posHi, 3));
  geo.setAttribute("aPosLo", new THREE.BufferAttribute(posLo, 3));
  geo.setAttribute("aEpoch", new THREE.BufferAttribute(epochs, 1));
  geo.setAttribute("aFlags", new THREE.BufferAttribute(flags, 1));

  const material = new THREE.ShaderMaterial({
    vertexShader: JUMP_VERT_GLSL,
    fragmentShader: JUMP_FRAG_GLSL,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCameraHi: { value: new THREE.Vector3() },
      uCameraLo: { value: new THREE.Vector3() },
      uMinEpoch: { value: 0 },
      uMaxEpoch: { value: 0 },
      uCursorEpoch: { value: 0 },
    },
  });

  const lines = new THREE.LineSegments(geo, material);
  lines.name = "rte-jump-track";
  lines.frustumCulled = false;

  return {
    lines,
    material,
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}
