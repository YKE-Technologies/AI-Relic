/**
 * Plan 91 M91.1 — Pure TypeScript sRGB <-> OKLab <-> OKLCH color math.
 * Enables perceptually uniform luminance-locked surface tinting and binary-search
 * APCA lightness solving with zero external runtime dependencies.
 */

import { parseHexRgb } from "./apca";

export interface OklchColor {
  /** Perceptual lightness in [0, 1] */
  l: number;
  /** Chroma >= 0 (typical sRGB max ~0.32) */
  c: number;
  /** Hue angle in degrees [0, 360) */
  h: number;
}

function srgbChannelToLinear(v255: number): number {
  const c = Math.max(0, Math.min(255, v255)) / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgbChannel(lin: number): number {
  const clamped = Math.max(0, Math.min(1, lin));
  const s =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(1, s)) * 255);
}

export function hexToOklch(hex: string): OklchColor {
  const [r8, g8, b8] = parseHexRgb(hex);
  const r = srgbChannelToLinear(r8);
  const g = srgbChannelToLinear(g8);
  const b = srgbChannelToLinear(b8);

  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bv = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;

  const C = Math.sqrt(a * a + bv * bv);
  let H = (Math.atan2(bv, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: C < 1e-6 ? 0 : H };
}

function oklchToLinearRgb(l: number, c: number, hDeg: number): [number, number, number] {
  const hRad = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(hRad);
  const b = c * Math.sin(hRad);

  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;

  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;

  const r = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const bv = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;
  return [r, g, bv];
}

function inSrgbGamut(r: number, g: number, b: number): boolean {
  const eps = 1e-4;
  return r >= -eps && r <= 1 + eps && g >= -eps && g <= 1 + eps && b >= -eps && b <= 1 + eps;
}

/**
 * Converts OKLCH to sRGB `#RRGGBB` using chroma-preserving gamut clamping
 * (reduces chroma via binary search while keeping L and H invariant).
 */
export function oklchToHex(color: OklchColor): string {
  const L = Math.max(0, Math.min(1, color.l));
  const H = ((color.h % 360) + 360) % 360;
  let C = Math.max(0, color.c);

  let [r, g, b] = oklchToLinearRgb(L, C, H);
  if (!inSrgbGamut(r, g, b) && C > 0) {
    let lo = 0;
    let hi = C;
    for (let iter = 0; iter < 18; iter++) {
      const mid = (lo + hi) * 0.5;
      const [mr, mg, mb] = oklchToLinearRgb(L, mid, H);
      if (inSrgbGamut(mr, mg, mb)) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    C = lo;
    [r, g, b] = oklchToLinearRgb(L, C, H);
  }

  const toHex = (n: number) => linearToSrgbChannel(n).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToRgbTriplet(hex: string): string {
  const [r, g, b] = parseHexRgb(hex);
  return `${r} ${g} ${b}`;
}
