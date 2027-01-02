/**
 * Plan 92 Pillar 7 — Proportional UI Element Scale (`--relic-elem-scale`).
 * Scales shell chrome (Header, Footer, NavRail, controls, row padding) harmoniously
 * without blurring WebGL 3D canvases or breaking Plan 91's readable text floors.
 */

export const ELEMENT_SCALE_STORAGE_KEY = "airelic.display.elementScale.v1";

export const ELEMENT_SCALE_OPTIONS = [0.85, 0.92, 1, 1.1, 1.2] as const;
export type ElementScaleValue = (typeof ELEMENT_SCALE_OPTIONS)[number];

export function normalizeElementScale(raw: unknown): ElementScaleValue {
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num)) return 1;
  let best: ElementScaleValue = 1;
  let bestDiff = Infinity;
  for (const opt of ELEMENT_SCALE_OPTIONS) {
    const diff = Math.abs(opt - num);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = opt;
    }
  }
  return best;
}

export function loadElementScale(): ElementScaleValue {
  try {
    const raw = localStorage.getItem(ELEMENT_SCALE_STORAGE_KEY);
    if (!raw) return 1;
    return normalizeElementScale(Number(raw));
  } catch {
    return 1;
  }
}

export function applyElementScale(scale: ElementScaleValue): void {
  const normalized = normalizeElementScale(scale);
  if (typeof document !== "undefined") {
    document.documentElement.style.setProperty(
      "--relic-elem-scale",
      String(normalized)
    );
  }
  try {
    localStorage.setItem(ELEMENT_SCALE_STORAGE_KEY, String(normalized));
  } catch {
    // ignore storage errors
  }
}
