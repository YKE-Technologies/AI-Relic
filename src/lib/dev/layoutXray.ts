export interface LayoutBoxMetric {
  id: string;
  label: string;
  tag: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fillWPct: number;
  fillHPct: number;
  deadRightPx: number;
  deadBottomPx: number;
  oversized: boolean;
}

let xrayEnabled = false;
const listeners = new Set<() => void>();

export function isLayoutXrayEnabled(): boolean {
  return xrayEnabled;
}

export function setLayoutXrayEnabled(enabled: boolean): void {
  if (xrayEnabled === enabled) return;
  xrayEnabled = enabled;
  for (const fn of listeners) fn();
}

export function toggleLayoutXray(): boolean {
  setLayoutXrayEnabled(!xrayEnabled);
  return xrayEnabled;
}

export function subscribeLayoutXray(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function extractElementLabel(el: HTMLElement): string {
  const explicit = el.getAttribute("data-dev-box") || el.getAttribute("aria-label");
  if (explicit && explicit.trim()) return explicit.trim().slice(0, 32);
  const heading = el.querySelector("h1, h2, h3, [class*='uppercase']");
  const txt = heading?.textContent?.trim().replace(/\s+/g, " ");
  if (txt && txt.length >= 2) return txt.slice(0, 32);
  return el.tagName.toLowerCase();
}

function isVisibleElement(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1;
}

/**
 * Measures visible major layout containers on screen and computes how much of
 * each container's inner width/height is actually occupied by its children.
 */
export function measureVisibleLayoutBoxes(): LayoutBoxMetric[] {
  if (typeof document === "undefined") return [];
  const root = document.getElementById("root");
  if (!root) return [];

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(
      "section, aside, .relic-panel, .relic-kpi, [data-dev-box]"
    )
  );

  const raw: Array<Omit<LayoutBoxMetric, "id">> = [];
  const seenRects = new Set<string>();

  for (const el of candidates) {
    if (el.closest("[data-dev-xray-ignore='true']")) continue;
    if (!isVisibleElement(el)) continue;

    const r = el.getBoundingClientRect();
    // Skip tiny micro-cards or off-screen scrolled elements
    if (r.width < 120 || r.height < 48) continue;
    if (r.bottom < 44 || r.top > vh - 20 || r.right < 0 || r.left > vw) continue;

    // Deduplicate identical stacked rects (e.g. a section that also has .relic-panel)
    const rectKey = `${Math.round(r.left / 4)}:${Math.round(r.top / 4)}:${Math.round(r.width / 4)}:${Math.round(r.height / 4)}`;
    if (seenRects.has(rectKey)) continue;
    seenRects.add(rectKey);

    const style = window.getComputedStyle(el);
    const padL = parseFloat(style.paddingLeft) || 0;
    const padR = parseFloat(style.paddingRight) || 0;
    const padT = parseFloat(style.paddingTop) || 0;
    const padB = parseFloat(style.paddingBottom) || 0;

    const innerLeft = r.left + padL;
    const innerTop = r.top + padT;
    const innerW = Math.max(1, r.width - padL - padR);
    const innerH = Math.max(1, r.height - padT - padB);

    // Measure tight union bounding box of visible child elements (descend one level if single wrapper)
    let kids = Array.from(el.children).filter(isVisibleElement);
    if (kids.length === 1 && kids[0].children.length > 1) {
      const grand = Array.from(kids[0].children).filter(isVisibleElement);
      if (grand.length > 0) kids = grand;
    }

    let maxRight = innerLeft;
    let maxBottom = innerTop;
    for (const k of kids) {
      const kr = k.getBoundingClientRect();
      // Ignore full-width sticky header bars when measuring horizontal dead space
      const isHeaderLike =
        k.tagName === "HEADER" ||
        (kr.height < 44 && kr.width > innerW * 0.92 && kids.length > 1);
      if (!isHeaderLike) {
        if (kr.right > maxRight) maxRight = Math.min(r.right - padR, kr.right);
      }
      if (kr.bottom > maxBottom) maxBottom = Math.min(r.bottom - padB, kr.bottom);
    }

    // Fallback when all children were header-like
    if (maxRight <= innerLeft && kids.length > 0) {
      for (const k of kids) {
        const kr = k.getBoundingClientRect();
        if (kr.right > maxRight) maxRight = Math.min(r.right - padR, kr.right);
      }
    }

    const usedW = Math.max(0, maxRight - innerLeft);
    const usedH = Math.max(0, maxBottom - innerTop);
    const fillWPct = Math.min(100, Math.round((usedW / innerW) * 100));
    const fillHPct = Math.min(100, Math.round((usedH / innerH) * 100));
    const deadRightPx = Math.max(0, Math.round(innerW - usedW));
    const deadBottomPx = Math.max(0, Math.round(innerH - usedH));
    const oversized =
      (fillWPct < 70 && deadRightPx > 140) ||
      (fillHPct < 65 && deadBottomPx > 100);

    raw.push({
      label: extractElementLabel(el),
      tag: el.tagName.toLowerCase(),
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
      fillWPct,
      fillHPct,
      deadRightPx,
      deadBottomPx,
      oversized,
    });
  }

  // Sort top-to-bottom, left-to-right for deterministic #01, #02, #03 numbering
  raw.sort((a, b) => (Math.abs(a.y - b.y) > 24 ? a.y - b.y : a.x - b.x));

  return raw.map((item, idx) => ({
    id: `#${String(idx + 1).padStart(2, "0")}`,
    ...item,
  }));
}
