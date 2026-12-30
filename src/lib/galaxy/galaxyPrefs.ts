/**
 * Plan 79: Persisted Galactic Map user preferences (device-local).
 */

export const GALAXY_CENTER_ON_CLICK_KEY = "airelic.galaxy.centerOnClick.v1";

export function loadGalaxyCenterOnClickPref(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(GALAXY_CENTER_ON_CLICK_KEY);
    if (raw == null) return true; // Default ON: clicking a star smoothly centers on it
    return raw === "1" || raw === "true";
  } catch {
    return true;
  }
}

export function saveGalaxyCenterOnClickPref(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GALAXY_CENTER_ON_CLICK_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage quota errors
  }
}
