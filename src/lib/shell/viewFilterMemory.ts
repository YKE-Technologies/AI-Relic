/**
 * Plan 92 Pillar 5 — Session Filter & Sort Memory across tab switches.
 * Pure in-memory Map keyed by view/sub-tab so filters survive navigation without polluting localStorage.
 */

const filterStore = new Map<string, Record<string, unknown>>();

export function getViewFilterState<T extends Record<string, unknown>>(
  key: string,
  fallback: T
): T {
  const saved = filterStore.get(key);
  if (!saved) return fallback;
  return { ...fallback, ...(saved as Partial<T>) };
}

export function setViewFilterState<T extends Record<string, unknown>>(
  key: string,
  patch: Partial<T>
): void {
  const prev = filterStore.get(key) ?? {};
  filterStore.set(key, { ...prev, ...patch });
}

export function resetViewFilterState(key: string): void {
  filterStore.delete(key);
}

export function clearAllViewFilters(): void {
  filterStore.clear();
}
