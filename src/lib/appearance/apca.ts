/**
 * Plan 91 M91.1 — Pure TypeScript APCA-W3 (0.0.98G-4g) Perceptual Contrast Calculator.
 *
 * Polarity-aware contrast in Lc units:
 *   - Negative Lc = light text on dark background (e.g. -84.4 for #DCDFE6 on #1E2128)
 *   - Positive Lc = dark text on light background
 *
 * Reference constants from SAPC / APCA-W3 0.0.98G-4g (Myndex / W3C Silver).
 */

const MAIN_TRC = 2.4;
const S_RCO = 0.2126729;
const S_GCO = 0.7151522;
const S_BCO = 0.0721750;

const NORM_BG = 0.56;
const NORM_TXT = 0.57;
const REV_TXT = 0.62;
const REV_BG = 0.65;

const BLK_THRS = 0.022;
const BLK_CLMP = 1.414;
const SCALE_BOW = 1.14;
const SCALE_WOB = 1.14;
const LO_BOW_OFFSET = 0.027;
const LO_WOB_OFFSET = 0.027;
const LO_CLIP = 0.1;
const DELTA_Y_MIN = 0.0005;

export function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0] + clean[0], 16);
    const g = Number.parseInt(clean[1] + clean[1], 16);
    const b = Number.parseInt(clean[2] + clean[2], 16);
    return [r, g, b];
  }
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0,
  ];
}

export function srgbToY(r255: number, g255: number, b255: number): number {
  const r = Math.pow(Math.max(0, Math.min(255, r255)) / 255, MAIN_TRC);
  const g = Math.pow(Math.max(0, Math.min(255, g255)) / 255, MAIN_TRC);
  const b = Math.pow(Math.max(0, Math.min(255, b255)) / 255, MAIN_TRC);
  return S_RCO * r + S_GCO * g + S_BCO * b;
}

function softClampY(y: number): number {
  if (y <= 0) return 0;
  return y > BLK_THRS ? y : y + Math.pow(BLK_THRS - y, BLK_CLMP);
}

/**
 * Computes signed APCA-W3 Lc contrast of `textHex` over `bgHex`.
 * Use `Math.abs(calcAPCA(fg, bg))` for polarity-independent magnitude.
 */
export function calcAPCA(textHex: string, bgHex: string): number {
  const [tr, tg, tb] = parseHexRgb(textHex);
  const [br, bg, bb] = parseHexRgb(bgHex);
  const txtY = softClampY(srgbToY(tr, tg, tb));
  const bgY = softClampY(srgbToY(br, bg, bb));

  if (Math.abs(bgY - txtY) < DELTA_Y_MIN) return 0;

  let sapc = 0;
  if (bgY > txtY) {
    // Dark text on light background (positive Lc)
    sapc = (Math.pow(bgY, NORM_BG) - Math.pow(txtY, NORM_TXT)) * SCALE_BOW;
    if (sapc < LO_CLIP) return 0;
    return Number(((sapc - LO_BOW_OFFSET) * 100).toFixed(2));
  } else {
    // Light text on dark background (negative Lc)
    sapc = (Math.pow(bgY, REV_BG) - Math.pow(txtY, REV_TXT)) * SCALE_WOB;
    if (sapc > -LO_CLIP) return 0;
    return Number(((sapc + LO_WOB_OFFSET) * 100).toFixed(2));
  }
}

/** Composites an RGBA foreground (with alpha in 0..1) over an opaque hex background. */
export function compositeOverHex(fgHex: string, alpha: number, bgHex: string): string {
  const a = Math.max(0, Math.min(1, alpha));
  const [fr, fg, fb] = parseHexRgb(fgHex);
  const [br, bg, bb] = parseHexRgb(bgHex);
  const r = Math.round(fr * a + br * (1 - a));
  const g = Math.round(fg * a + bg * (1 - a));
  const b = Math.round(fb * a + bb * (1 - a));
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}
