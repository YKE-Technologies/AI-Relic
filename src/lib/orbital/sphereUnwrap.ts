/**
 * Pure f64 orthographic-disc-to-equirectangular sphere unwrapper & multi-shot stitcher.
 *
 * Takes 1..N screenshots of a planet disc (e.g. from Elite Dangerous's in-game
 * Planetary Map or high orbital cruise), inverse-projects each pixel's (lon, lat)
 * onto the visible hemisphere of each shot, and blends overlapping shots with
 * cosine-cubed limb feathering so seams disappear.
 */

import { latLonToUnitVec, solarElevationDeg } from "./planetary";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export interface PlanetSurveyGuidance {
  radiusKm: number;
  wideOcMinKm: number;
  wideOcMaxKm: number;
  wideMidKm: number;
  wideSwathLatDeg: number;
  wideSwathLonDeg: number;
  wideStepDeg: number;
  reconMinKm: number;
  reconMaxKm: number;
  reconSwathKm: number;
}

/**
 * Computes dynamic Orbital Cruise & Site Recon capture guidance for any HIP 88323
 * landable body from its radius and the player's vertical FOV.
 */
export function computePlanetSurveyGuidance(
  radiusM: number,
  verticalFovDeg = 56.25,
  aspectRatio = 16 / 9
): PlanetSurveyGuidance {
  const radiusKm = Math.max(100, radiusM / 1000);
  const wideOcMinKm = Math.round(radiusKm * 0.2);
  const wideOcMaxKm = Math.round(radiusKm * 0.35);
  const wideMidKm = Math.round(radiusKm * 0.27);

  const halfFovV = (verticalFovDeg * DEG2RAD) / 2;
  const tanV = Math.tan(halfFovV);
  const tanH = tanV * aspectRatio;

  // Approximate angular ground swath at mid-OC altitude (capped by true horizon)
  const horizonCapDeg =
    Math.acos(radiusKm / (radiusKm + wideMidKm)) * RAD2DEG;
  const rawLatDeg = Math.min(
    horizonCapDeg * 1.75,
    ((2 * wideMidKm * tanV) / radiusKm) * RAD2DEG
  );
  const rawLonDeg = Math.min(
    horizonCapDeg * 1.75,
    ((2 * wideMidKm * tanH) / radiusKm) * RAD2DEG
  );

  // Recommend ~25% overlap between adjacent survey shots
  const wideStepDeg = Math.max(5, Math.round(rawLatDeg * 0.75));
  const reconMidKm = 45;
  const reconSwathKm = Math.round(2 * reconMidKm * tanH);

  return {
    radiusKm: Math.round(radiusKm),
    wideOcMinKm,
    wideOcMaxKm,
    wideMidKm,
    wideSwathLatDeg: Math.round(rawLatDeg),
    wideSwathLonDeg: Math.round(rawLonDeg),
    wideStepDeg,
    reconMinKm: 10,
    reconMaxKm: 80,
    reconSwathKm,
  };
}

export interface PerspectiveNadirParams {
  latDeg: number;
  lonDeg: number;
  altitudeM: number;
  planetRadiusM: number;
  headingDeg: number;
  verticalFovDeg: number;
  imageWidth: number;
  imageHeight: number;
  /** Optional normalized margin [0..0.35] trimmed from each image edge (e.g. cockpit canopy). */
  cropMarginFrac?: number;
}

export interface PerspectiveSampleResult {
  sx: number;
  sy: number;
  /** Cosine of angle between surface normal and view ray to camera (1 at nadir, 0 at horizon). */
  cosView: number;
}

/**
 * Exact f64 pinhole ray-sphere projection for a nadir (straight-down) live-space screenshot.
 * Returns source image pixel coordinates `(sx, sy)` if `(targetLatDeg, targetLonDeg)` is
 * visible within the horizon and camera frustum, or `null` otherwise.
 */
export function projectPointToPerspectiveNadir(
  targetLatDeg: number,
  targetLonDeg: number,
  p: PerspectiveNadirParams
): PerspectiveSampleResult | null {
  const R = p.planetRadiusM;
  const h = p.altitudeM;
  if (R <= 0 || h <= 0) return null;

  const uCam = latLonToUnitVec(p.latDeg, p.lonDeg);
  const uTgt = latLonToUnitVec(targetLatDeg, targetLonDeg);

  // Camera position C = (R + h) * uCam, surface point P = R * uTgt
  const D = R + h;
  const cx = D * uCam.x;
  const cy = D * uCam.y;
  const cz = D * uCam.z;

  const px = R * uTgt.x;
  const py = R * uTgt.y;
  const pz = R * uTgt.z;

  // Vector from camera to target V = P - C
  const vx = px - cx;
  const vy = py - cy;
  const vz = pz - cz;
  const vLen = Math.hypot(vx, vy, vz);
  if (vLen <= 1e-6) return null;

  // Horizon & grazing-angle test: dot(n_P, (C - P)/|C-P|) > sin(10°)
  const cosView = -(uTgt.x * vx + uTgt.y * vy + uTgt.z * vz) / vLen;
  if (cosView <= 0.1736) return null; // sin(10°) ≈ 0.1736

  // Local tangent East & North basis at camera sub-point (uCam = zenith)
  // World North = (0, 1, 0); East = normalize(North x uCam) = (uCam.z, 0, -uCam.x) / hypot
  let ex = uCam.z;
  let ey = 0;
  let ez = -uCam.x;
  const eLen = Math.hypot(ex, ez);
  if (eLen < 1e-8) {
    ex = 1;
    ey = 0;
    ez = 0;
  } else {
    ex /= eLen;
    ez /= eLen;
  }
  // Local North = uCam x East
  const nx = uCam.y * ez - uCam.z * ey;
  const ny = uCam.z * ex - uCam.x * ez;
  const nz = uCam.x * ey - uCam.y * ex;

  // Rotate tangent (North, East) by headingDeg so camera +Up points along ship heading
  const hdg = p.headingDeg * DEG2RAD;
  const cosH = Math.cos(hdg);
  const sinH = Math.sin(hdg);

  // Camera Up = cos(hdg)*North + sin(hdg)*East
  const upX = cosH * nx + sinH * ex;
  const upY = cosH * ny + sinH * ey;
  const upZ = cosH * nz + sinH * ez;

  // Camera Right = -sin(hdg)*North + cos(hdg)*East
  const rtX = -sinH * nx + cosH * ex;
  const rtY = -sinH * ny + cosH * ey;
  const rtZ = -sinH * nz + cosH * ez;

  // Camera Forward = -uCam (straight nadir)
  const camZ = -(vx * uCam.x + vy * uCam.y + vz * uCam.z);
  if (camZ <= 0) return null;

  const camX = vx * rtX + vy * rtY + vz * rtZ;
  const camY = vx * upX + vy * upY + vz * upZ;

  const focalPx = p.imageHeight / (2 * Math.tan((p.verticalFovDeg * DEG2RAD) / 2));
  const sx = p.imageWidth * 0.5 + focalPx * (camX / camZ);
  const sy = p.imageHeight * 0.5 - focalPx * (camY / camZ);

  const margin = Math.max(0, Math.min(0.35, p.cropMarginFrac ?? 0));
  const minX = p.imageWidth * margin;
  const maxX = p.imageWidth * (1 - margin) - 1;
  const minY = p.imageHeight * margin;
  const maxY = p.imageHeight * (1 - margin) - 1;

  if (sx < minX || sx >= maxX || sy < minY || sy >= maxY) return null;
  return { sx, sy, cosView };
}

export interface PerspectiveShotInput {
  id: string;
  name: string;
  image: HTMLImageElement;
  latDeg: number;
  lonDeg: number;
  altitudeM: number;
  planetRadiusM: number;
  headingDeg: number;
  verticalFovDeg: number;
  cropMarginFrac?: number;
}

export interface PerspectiveStitchOptions {
  outWidth?: number;
  outHeight?: number;
  /** Optional existing equirectangular data URL to merge new shots onto incrementally. */
  existingBaseImage?: HTMLImageElement | null;
  /** Optional solar mask to prevent nightside pixels from overwriting sunlit terrain. */
  nightsideMask?: {
    subSolarLatDeg: number;
    subSolarLonDeg: number;
    minSunElevDeg: number;
  } | null;
}

export interface PerspectiveStitchResult {
  dataUrl: string;
  pixelsWritten: number;
  totalPixels: number;
}

/**
 * Projects 1..N live-space nadir F10 screenshots onto an equirectangular canvas
 * using exact f64 perspective ray-sphere geometry, optional nightside masking,
 * resolution-aware weighting (low-altitude recon beats wide OC), and optional
 * incremental merge onto an existing planet map.
 */
export function stitchPerspectiveShotsToEquirectangular(
  shots: readonly PerspectiveShotInput[],
  options: PerspectiveStitchOptions = {}
): PerspectiveStitchResult {
  const outWidth = options.outWidth ?? 2048;
  const outHeight = options.outHeight ?? 1024;

  const prepared = shots.map((shot) => {
    const sw = shot.image.naturalWidth || shot.image.width;
    const sh = shot.image.naturalHeight || shot.image.height;
    const c = document.createElement("canvas");
    c.width = sw;
    c.height = sh;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(shot.image, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;
    return {
      sw,
      sh,
      data,
      params: {
        latDeg: shot.latDeg,
        lonDeg: shot.lonDeg,
        altitudeM: shot.altitudeM,
        planetRadiusM: shot.planetRadiusM,
        headingDeg: shot.headingDeg,
        verticalFovDeg: shot.verticalFovDeg,
        imageWidth: sw,
        imageHeight: sh,
        cropMarginFrac: shot.cropMarginFrac ?? 0,
      },
      // Higher resolution (lower altitude / radius) gets stronger blending priority
      resPriority: 1 / Math.max(0.01, shot.altitudeM / Math.max(1, shot.planetRadiusM)),
    };
  });

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outWidth;
  outCanvas.height = outHeight;
  const outCtx = outCanvas.getContext("2d")!;

  if (options.existingBaseImage) {
    outCtx.drawImage(options.existingBaseImage, 0, 0, outWidth, outHeight);
  } else {
    outCtx.fillStyle = "rgb(24, 28, 36)";
    outCtx.fillRect(0, 0, outWidth, outHeight);
  }

  const outImg = outCtx.getImageData(0, 0, outWidth, outHeight);
  const outData = outImg.data;
  const mask = options.nightsideMask ?? null;
  let pixelsWritten = 0;

  for (let py = 0; py < outHeight; py++) {
    const latDeg = 90 - ((py + 0.5) / outHeight) * 180;
    for (let px = 0; px < outWidth; px++) {
      const lonDeg = ((px + 0.5) / outWidth) * 360 - 180;

      if (mask) {
        const sunElev = solarElevationDeg(
          latDeg,
          lonDeg,
          mask.subSolarLatDeg,
          mask.subSolarLonDeg
        );
        if (sunElev < mask.minSunElevDeg) continue;
      }

      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accW = 0;

      for (let s = 0; s < prepared.length; s++) {
        const sh = prepared[s];
        const hit = projectPointToPerspectiveNadir(latDeg, lonDeg, sh.params);
        if (!hit) continue;

        const ix = Math.floor(hit.sx);
        const iy = Math.floor(hit.sy);
        if (ix < 0 || iy < 0 || ix >= sh.sw - 1 || iy >= sh.sh - 1) continue;

        const fx = hit.sx - ix;
        const fy = hit.sy - iy;
        const i00 = (iy * sh.sw + ix) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + sh.sw * 4;
        const i11 = i01 + 4;

        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const r =
          sh.data[i00] * w00 +
          sh.data[i10] * w10 +
          sh.data[i01] * w01 +
          sh.data[i11] * w11;
        const g =
          sh.data[i00 + 1] * w00 +
          sh.data[i10 + 1] * w10 +
          sh.data[i01 + 1] * w01 +
          sh.data[i11 + 1] * w11;
        const b =
          sh.data[i00 + 2] * w00 +
          sh.data[i10 + 2] * w10 +
          sh.data[i01 + 2] * w01 +
          sh.data[i11 + 2] * w11;

        const normCos = (hit.cosView - 0.1736) / (1 - 0.1736);
        const weight = (normCos * normCos * normCos + 1e-4) * sh.resPriority;
        accR += r * weight;
        accG += g * weight;
        accB += b * weight;
        accW += weight;
      }

      if (accW > 0) {
        const oIdx = (py * outWidth + px) * 4;
        outData[oIdx] = Math.round(accR / accW);
        outData[oIdx + 1] = Math.round(accG / accW);
        outData[oIdx + 2] = Math.round(accB / accW);
        outData[oIdx + 3] = 255;
        pixelsWritten += 1;
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  const webp = outCanvas.toDataURL("image/webp", 0.9);
  const dataUrl = webp.startsWith("data:image/webp")
    ? webp
    : outCanvas.toDataURL("image/png");
  return {
    dataUrl,
    pixelsWritten,
    totalPixels: outWidth * outHeight,
  };
}

export interface SphereShotInput {
  id: string;
  name: string;
  image: HTMLImageElement;
  /** Normalized disc center X in [0..1] of image width. */
  centerX: number;
  /** Normalized disc center Y in [0..1] of image height. */
  centerY: number;
  /** Normalized disc radius as a fraction of min(width, height). */
  radiusFrac: number;
  /** Sub-camera longitude in degrees (-180..+180) at the center of the disc. */
  centerLonDeg: number;
  /** Sub-camera latitude in degrees (-90..+90) at the center of the disc. */
  centerLatDeg: number;
}

/**
 * Projects a spherical (latDeg, lonDeg) point into a shot's orthographic disc
 * coordinates `(u, v)` in `[-1, 1]` and returns the front-facing cosine `cosC`.
 * `cosC > 0` means the point is on the hemisphere facing the camera.
 */
export function projectToOrthographicDisc(
  latDeg: number,
  lonDeg: number,
  centerLatDeg: number,
  centerLonDeg: number
): { u: number; v: number; cosC: number } {
  const phi = latDeg * DEG2RAD;
  const phi0 = centerLatDeg * DEG2RAD;
  const dLam = (lonDeg - centerLonDeg) * DEG2RAD;

  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const sinPhi0 = Math.sin(phi0);
  const cosPhi0 = Math.cos(phi0);
  const cosDLam = Math.cos(dLam);

  const cosC = sinPhi0 * sinPhi + cosPhi0 * cosPhi * cosDLam;
  const u = cosPhi * Math.sin(dLam); // +Right (East)
  const v = cosPhi0 * sinPhi - sinPhi0 * cosPhi * cosDLam; // +Up (North)
  return { u, v, cosC };
}

/**
 * Unwraps and stitches 1..N planet disc screenshots into a single equirectangular
 * WebP/PNG data URL (default 2048x1024). Uncovered regions stay dark transparent
 * slate so partial 1-shot or 2-shot captures still look clean on the globe & 2D chart.
 */
export function stitchShotsToEquirectangular(
  shots: readonly SphereShotInput[],
  outWidth = 2048,
  outHeight = 1024
): string {
  const prepared = shots.map((shot) => {
    const sw = shot.image.naturalWidth || shot.image.width;
    const sh = shot.image.naturalHeight || shot.image.height;
    const c = document.createElement("canvas");
    c.width = sw;
    c.height = sh;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(shot.image, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;
    const minDim = Math.min(sw, sh);
    return {
      sw,
      sh,
      data,
      cxPx: shot.centerX * sw,
      cyPx: shot.centerY * sh,
      rPx: Math.max(4, shot.radiusFrac * minDim),
      centerLatDeg: shot.centerLatDeg,
      centerLonDeg: shot.centerLonDeg,
    };
  });

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outWidth;
  outCanvas.height = outHeight;
  const outCtx = outCanvas.getContext("2d")!;
  const outImg = outCtx.createImageData(outWidth, outHeight);
  const outData = outImg.data;

  // Minimum cosine from disc center (~10° inside the limb to avoid foreshortened edge artifacts)
  const MIN_COS = 0.16;

  for (let py = 0; py < outHeight; py++) {
    const latDeg = 90 - ((py + 0.5) / outHeight) * 180;
    for (let px = 0; px < outWidth; px++) {
      const lonDeg = ((px + 0.5) / outWidth) * 360 - 180;

      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accW = 0;

      for (let s = 0; s < prepared.length; s++) {
        const sh = prepared[s];
        const { u, v, cosC } = projectToOrthographicDisc(
          latDeg,
          lonDeg,
          sh.centerLatDeg,
          sh.centerLonDeg
        );
        if (cosC <= MIN_COS) continue;

        const sx = sh.cxPx + u * sh.rPx;
        const sy = sh.cyPx - v * sh.rPx;
        const ix = Math.floor(sx);
        const iy = Math.floor(sy);
        if (ix < 0 || iy < 0 || ix >= sh.sw - 1 || iy >= sh.sh - 1) continue;

        // Bilinear sample from source screenshot
        const fx = sx - ix;
        const fy = sy - iy;
        const i00 = (iy * sh.sw + ix) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + sh.sw * 4;
        const i11 = i01 + 4;

        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const r =
          sh.data[i00] * w00 +
          sh.data[i10] * w10 +
          sh.data[i01] * w01 +
          sh.data[i11] * w11;
        const g =
          sh.data[i00 + 1] * w00 +
          sh.data[i10 + 1] * w10 +
          sh.data[i01 + 1] * w01 +
          sh.data[i11 + 1] * w11;
        const b =
          sh.data[i00 + 2] * w00 +
          sh.data[i10 + 2] * w10 +
          sh.data[i01 + 2] * w01 +
          sh.data[i11 + 2] * w11;

        // Cosine-cubed weight favors pixels near each shot's disc center and feathers seams smoothly
        const normCos = (cosC - MIN_COS) / (1 - MIN_COS);
        const weight = normCos * normCos * normCos + 1e-4;
        accR += r * weight;
        accG += g * weight;
        accB += b * weight;
        accW += weight;
      }

      const oIdx = (py * outWidth + px) * 4;
      if (accW > 0) {
        outData[oIdx] = Math.round(accR / accW);
        outData[oIdx + 1] = Math.round(accG / accW);
        outData[oIdx + 2] = Math.round(accB / accW);
        outData[oIdx + 3] = 255;
      } else {
        // Subtle dark slate fill for unmapped longitudes/poles
        outData[oIdx] = 24;
        outData[oIdx + 1] = 28;
        outData[oIdx + 2] = 36;
        outData[oIdx + 3] = 255;
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  // WebP keeps 2048x1024 crisp & compact (~150-350 KB); falls back to PNG if unsupported
  const webp = outCanvas.toDataURL("image/webp", 0.9);
  return webp.startsWith("data:image/webp")
    ? webp
    : outCanvas.toDataURL("image/png");
}
