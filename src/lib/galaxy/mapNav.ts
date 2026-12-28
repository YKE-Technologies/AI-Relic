import type { NavSection } from "../types";
import type { GalaxyCameraState } from "./types";

export type PreferredSystemMap = "map3d" | "orrery2d";
export type MapScale = "galaxy" | "system" | "body" | "none";

export interface MapNavState {
  preferredSystemMap: PreferredSystemMap;
  enteredFromGalaxy: boolean;
  lastGalaxyCamera: GalaxyCameraState | null;
  drillBodyId: number | null;
  zoomOutStepUpEnabled: boolean;
}

export const PREFERRED_SYSTEM_MAP_KEY = "relic.maps.preferredSystemMap";
export const ZOOM_OUT_STEP_UP_KEY = "relic.maps.zoomOutStepUp";

export function mapScaleForView(view: NavSection): MapScale {
  if (view === "galaxy") return "galaxy";
  if (view === "map3d" || view === "orrery2d") return "system";
  if (view === "planetary") return "body";
  return "none";
}

export function isMapView(view: NavSection): boolean {
  return mapScaleForView(view) !== "none";
}

export function loadPreferredSystemMap(): PreferredSystemMap {
  try {
    const raw =
      typeof window !== "undefined"
        ? window.localStorage.getItem(PREFERRED_SYSTEM_MAP_KEY)
        : null;
    if (raw === "orrery2d") return "orrery2d";
  } catch {
    // ignore storage errors
  }
  return "map3d";
}

export function savePreferredSystemMap(view: PreferredSystemMap): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(PREFERRED_SYSTEM_MAP_KEY, view);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadZoomOutStepUpPref(): boolean {
  try {
    const raw =
      typeof window !== "undefined"
        ? window.localStorage.getItem(ZOOM_OUT_STEP_UP_KEY)
        : null;
    return raw === "true";
  } catch {
    return false;
  }
}

export function saveZoomOutStepUpPref(enabled: boolean): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ZOOM_OUT_STEP_UP_KEY, enabled ? "true" : "false");
    }
  } catch {
    // ignore storage errors
  }
}

export function createInitialMapNavState(): MapNavState {
  return {
    preferredSystemMap: loadPreferredSystemMap(),
    enteredFromGalaxy: false,
    lastGalaxyCamera: null,
    drillBodyId: null,
    zoomOutStepUpEnabled: loadZoomOutStepUpPref(),
  };
}

export function computeEnterBody(
  bodyId: number,
  activeView: NavSection,
  mapNav: MapNavState
): { nextView: "planetary"; nextMapNav: MapNavState } {
  const nextPreferred: PreferredSystemMap =
    activeView === "map3d" || activeView === "orrery2d"
      ? activeView
      : mapNav.preferredSystemMap;
  return {
    nextView: "planetary",
    nextMapNav: {
      ...mapNav,
      preferredSystemMap: nextPreferred,
      drillBodyId: bodyId,
    },
  };
}

export function computeStepUpTarget(
  activeView: NavSection,
  mapNav: MapNavState
): { nextView: NavSection; nextMapNav: MapNavState } | null {
  const scale = mapScaleForView(activeView);
  if (scale === "body") {
    return {
      nextView: mapNav.preferredSystemMap,
      nextMapNav: {
        ...mapNav,
        drillBodyId: null,
      },
    };
  }
  if (scale === "system") {
    return {
      nextView: "galaxy",
      nextMapNav: {
        ...mapNav,
        enteredFromGalaxy: false,
        drillBodyId: null,
      },
    };
  }
  return null;
}
