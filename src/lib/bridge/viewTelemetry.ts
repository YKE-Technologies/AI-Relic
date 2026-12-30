/**
 * Plan 86 M86.2 — Bridge v2 live view telemetry & structured filter registry.
 *
 * Views with rich internal state (Galactic Map, 3D System Map, etc.) register
 * a read-only telemetry callback and optional filter-patch handler. Views
 * without a custom provider still return a useful DOM summary automatically.
 */

import type { NavSection } from "../types";

export type ViewTelemetryProvider = () => Record<string, unknown>;
export type ViewFilterHandler = (
  patch: Record<string, unknown>
) => Record<string, unknown> | Promise<Record<string, unknown>>;

export interface InteractiveTargetSummary {
  tag: string;
  text: string;
  bridgeId: string | null;
  ariaLabel: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  disabled: boolean;
}

const telemetryProviders = new Map<string, ViewTelemetryProvider>();
const filterHandlers = new Map<string, ViewFilterHandler>();

export function registerViewTelemetry(
  view: NavSection | string,
  provider: ViewTelemetryProvider
): () => void {
  telemetryProviders.set(view, provider);
  return () => {
    if (telemetryProviders.get(view) === provider) {
      telemetryProviders.delete(view);
    }
  };
}

export function registerViewFilterHandler(
  view: NavSection | string,
  handler: ViewFilterHandler
): () => void {
  filterHandlers.set(view, handler);
  return () => {
    if (filterHandlers.get(view) === handler) {
      filterHandlers.delete(view);
    }
  };
}

export function collectInteractiveTargets(maxTargets = 40): InteractiveTargetSummary[] {
  if (typeof document === "undefined") return [];
  const root = document.querySelector("main") ?? document.body;
  if (!root || typeof root.querySelectorAll !== "function") return [];

  const nodes = root.querySelectorAll<HTMLElement>(
    'button, [role="tab"], [role="button"], input, select, [data-bridge-id]'
  );
  const out: InteractiveTargetSummary[] = [];

  for (const el of nodes) {
    if (out.length >= maxTargets) break;
    const rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) continue;
    const text = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 64);
    const bridgeId = el.getAttribute("data-bridge-id");
    const ariaLabel = el.getAttribute("aria-label");
    if (!text && !bridgeId && !ariaLabel) continue;
    out.push({
      tag: el.tagName.toLowerCase(),
      text,
      bridgeId,
      ariaLabel,
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      disabled: Boolean((el as HTMLButtonElement).disabled),
    });
  }
  return out;
}

export function collectDomViewSummary(includeTargets = true): Record<string, unknown> {
  if (typeof document === "undefined") {
    return { headings: [], tableRows: 0, canvases: 0, targets: [] };
  }
  const root = document.querySelector("main") ?? document.body;
  const headings = Array.from(root.querySelectorAll("h1, h2, h3"))
    .map((h) => (h.textContent || "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 12);
  const tableRows = root.querySelectorAll("tbody tr").length;
  const canvases = root.querySelectorAll("canvas").length;

  return {
    headings,
    tableRows,
    canvases,
    targets: includeTargets ? collectInteractiveTargets(40) : [],
  };
}

export function collectViewTelemetry(
  activeView: string,
  includeTargets = true
): Record<string, unknown> {
  const provider = telemetryProviders.get(activeView);
  const custom = provider ? provider() : null;
  return {
    view: activeView,
    hasCustomProvider: Boolean(provider),
    hasFilterHandler: filterHandlers.has(activeView),
    telemetry: custom,
    dom: collectDomViewSummary(includeTargets),
  };
}

export async function applyViewFilter(
  activeView: string,
  patch: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const handler = filterHandlers.get(activeView);
  if (!handler) {
    throw new Error(
      `Active view '${activeView}' does not expose structured filters via set_view_filter.`
    );
  }
  const result = await handler(patch);
  return {
    view: activeView,
    applied: true,
    result,
  };
}
