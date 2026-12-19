export interface RgbColor {
  r: number; // 0..1
  g: number; // 0..1
  b: number; // 0..1
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Converts a blackbody temperature in Kelvin (1,000 K .. 40,000 K) to normalized sRGB [0..1].
 * Matches Rust `math::kepler::kelvin_to_rgb` identically.
 */
export function kelvinToRgb(kelvin: number): RgbColor {
  const temp = clamp(kelvin, 1000, 40000) / 100;

  const r =
    temp <= 66
      ? 255
      : 329.698727446 * Math.pow(temp - 60, -0.1332047592);

  const g =
    temp <= 66
      ? 99.4708025861 * Math.log(temp) - 161.1195681661
      : 288.1221695283 * Math.pow(temp - 60, -0.0755148492);

  const b =
    temp >= 66
      ? 255
      : temp <= 19
        ? 0
        : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;

  return {
    r: clamp(r, 0, 255) / 255,
    g: clamp(g, 0, 255) / 255,
    b: clamp(b, 0, 255) / 255,
  };
}

export function rgbToHex(c: RgbColor): string {
  const toByte = (v: number) =>
    Math.round(clamp(v, 0, 1) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toByte(c.r)}${toByte(c.g)}${toByte(c.b)}`;
}

export function kelvinToHex(kelvin: number): string {
  return rgbToHex(kelvinToRgb(kelvin));
}

/**
 * Maps a normalized thermal/energy value t in [0..1] along the YTEC Containment
 * Blackbody Spectrum:
 *   0.00 -> California Nebula Crimson (#D93848)
 *   0.42 -> Tungsten Amber (#D99B38)
 *   0.70 -> Stellar White (#EDF2FA)
 *   1.00 -> High-Energy Fusion Blue (#3B9EFF)
 */
const RAMP_STOPS: Array<{ t: number; rgb: RgbColor }> = [
  { t: 0.0, rgb: { r: 0xd9 / 255, g: 0x38 / 255, b: 0x48 / 255 } },
  { t: 0.42, rgb: { r: 0xd9 / 255, g: 0x9b / 255, b: 0x38 / 255 } },
  { t: 0.7, rgb: { r: 0xed / 255, g: 0xf2 / 255, b: 0xfa / 255 } },
  { t: 1.0, rgb: { r: 0x3b / 255, g: 0x9e / 255, b: 0xff / 255 } },
];

export function thermalRampRgb(tInput: number): RgbColor {
  const t = clamp(tInput, 0, 1);
  for (let i = 0; i < RAMP_STOPS.length - 1; i++) {
    const a = RAMP_STOPS[i];
    const b = RAMP_STOPS[i + 1];
    if (t >= a.t && t <= b.t) {
      const f = (t - a.t) / (b.t - a.t);
      return {
        r: a.rgb.r + (b.rgb.r - a.rgb.r) * f,
        g: a.rgb.g + (b.rgb.g - a.rgb.g) * f,
        b: a.rgb.b + (b.rgb.b - a.rgb.b) * f,
      };
    }
  }
  return RAMP_STOPS[RAMP_STOPS.length - 1].rgb;
}

export function thermalRampHex(tInput: number): string {
  return rgbToHex(thermalRampRgb(tInput));
}
