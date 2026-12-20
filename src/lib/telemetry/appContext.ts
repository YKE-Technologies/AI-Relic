import { formatGalacticUtc } from "../orbital/galacticTime";
import type { DataLayer, NavSection } from "../types";
import {
  useAppStore,
  type MapCameraMode,
  type MapProjectionMode,
} from "../../store/appStore";

export interface AppContextSnapshot {
  capturedAtUtc: string;
  galacticUtc: string;
  buildMode: "dev" | "release";
  viewport: {
    innerWidth: number;
    innerHeight: number;
    outerWidth: number;
    outerHeight: number;
    devicePixelRatio: number;
    uiScale: number;
    maximized: boolean;
    navCollapsed: boolean;
    inspectorOpen: boolean;
    horizontalOverflowPx: number;
  };
  navigation: {
    activeView: NavSection;
    activeSubTab: string | null;
    activeLayer: DataLayer;
    selectedBodyId: number | null;
    selectedBodyName: string | null;
    projectionMode: MapProjectionMode;
    cameraMode: MapCameraMode;
    followingOwnShip: boolean;
  };
  runtime: {
    fps: number | null;
    journalStatus: string;
    activeDepotCount: number;
    carrierCount: number;
    plannedBuildCount: number;
    aiCoreStatus: string;
    aiComputeMode: string | null;
    lastError: string | null;
  };
}

// Lightweight non-reactive telemetry registers so views can report sub-tabs / FPS
// without triggering Zustand re-renders.
const subTabByView = new Map<string, string>();
let lastReportedFps: { value: number; atMs: number } | null = null;
let lastWindowMaximized = false;

export function reportActiveSubTab(view: NavSection, subTab: string): void {
  subTabByView.set(view, subTab);
}

export function reportRenderFps(fps: number): void {
  if (!Number.isFinite(fps) || fps < 0) return;
  lastReportedFps = { value: Math.round(fps), atMs: Date.now() };
}

export function reportWindowMaximized(maximized: boolean): void {
  lastWindowMaximized = maximized;
}

function measureHorizontalOverflowPx(): number {
  if (typeof document === "undefined") return 0;
  const root = document.documentElement;
  let maxOverflow = Math.max(0, Math.round(root.scrollWidth - root.clientWidth));
  const main = document.querySelector("main");
  if (main) {
    maxOverflow = Math.max(
      maxOverflow,
      Math.round(main.scrollWidth - main.clientWidth)
    );
  }
  return maxOverflow;
}

export function getAppContextSnapshot(): AppContextSnapshot {
  const s = useAppStore.getState();
  const snap = s.snapshot;
  const selectedBody =
    s.selectedBodyId != null && snap
      ? snap.bodies.find((b) => b.bodyId === s.selectedBodyId) ?? null
      : null;

  const activeDepotCount = snap
    ? snap.depots.filter((d) => !d.complete && !d.failed).length
    : 0;
  const carrierCount = snap ? snap.carriers.length : 0;
  const plannedBuildCount = snap
    ? snap.plans.filter((p) => p.status !== "built").length
    : 0;

  const fpsFresh =
    lastReportedFps && Date.now() - lastReportedFps.atMs < 4000
      ? lastReportedFps.value
      : null;

  const now = new Date();
  return {
    capturedAtUtc: now.toISOString(),
    galacticUtc: formatGalacticUtc(now),
    buildMode: import.meta.env.DEV ? "dev" : "release",
    viewport: {
      innerWidth: typeof window !== "undefined" ? window.innerWidth : 0,
      innerHeight: typeof window !== "undefined" ? window.innerHeight : 0,
      outerWidth: typeof window !== "undefined" ? window.outerWidth : 0,
      outerHeight: typeof window !== "undefined" ? window.outerHeight : 0,
      devicePixelRatio:
        typeof window !== "undefined"
          ? Math.round(window.devicePixelRatio * 100) / 100
          : 1,
      uiScale: s.uiScale,
      maximized: lastWindowMaximized,
      navCollapsed: s.navCollapsed,
      inspectorOpen: s.inspectorOpen,
      horizontalOverflowPx: measureHorizontalOverflowPx(),
    },
    navigation: {
      activeView: s.activeView,
      activeSubTab: subTabByView.get(s.activeView) ?? null,
      activeLayer: s.activeLayer,
      selectedBodyId: s.selectedBodyId,
      selectedBodyName: selectedBody?.name ?? null,
      projectionMode: s.projectionMode,
      cameraMode: s.cameraMode,
      followingOwnShip: s.followingOwnShip,
    },
    runtime: {
      fps: fpsFresh,
      journalStatus: s.journalStatus?.watching ? "watching" : "idle",
      activeDepotCount,
      carrierCount,
      plannedBuildCount,
      aiCoreStatus: s.aiCoreStatus?.running
        ? "running"
        : s.aiCoreStatus?.starting
          ? "starting"
          : s.aiCoreStatus?.enabled
            ? "enabled"
            : "stopped",
      aiComputeMode: s.aiCoreStatus?.computeMode ?? null,
      lastError: s.error,
    },
  };
}

/**
 * Compact, human-readable situational block for Nadir's system prompt.
 */
export function formatAppContextForNadir(
  ctx: AppContextSnapshot = getAppContextSnapshot()
): string {
  const nav = ctx.navigation;
  const parts = [
    `View=${nav.activeView}${nav.activeSubTab ? `/${nav.activeSubTab}` : ""}`,
    `Layer=${nav.activeLayer}`,
    nav.selectedBodyName
      ? `SelectedBody=${nav.selectedBodyName} (#${nav.selectedBodyId})`
      : "SelectedBody=none",
    `DepotsActive=${ctx.runtime.activeDepotCount}`,
    `Carriers=${ctx.runtime.carrierCount}`,
    `PlannedBuilds=${ctx.runtime.plannedBuildCount}`,
    `GalacticUTC=${ctx.galacticUtc}`,
  ];
  return `[UI CONTEXT] ${parts.join(" | ")}`;
}
