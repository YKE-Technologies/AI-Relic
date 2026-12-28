import { useCallback, useState } from "react";

const persistedSubTabs = new Map<string, string>();

export function getPersistedSubTab<T extends string>(
  key: string,
  defaultTab: T,
  validTabs?: readonly T[]
): T {
  const saved = persistedSubTabs.get(key);
  if (saved && (!validTabs || (validTabs as readonly string[]).includes(saved))) {
    return saved as T;
  }
  return defaultTab;
}

export function setPersistedSubTab(key: string, tab: string): void {
  persistedSubTabs.set(key, tab);
}

export function resetPersistedSubTabs(): void {
  persistedSubTabs.clear();
}

/**
 * Plan 55 M55.2 (D4): Persists a page's active sub-tab in memory across view switches
 * while keeping Plan 53's useBridgeSubTab setter wiring unchanged.
 */
export function usePersistedSubTab<T extends string>(
  key: string,
  defaultTab: T,
  validTabs?: readonly T[]
): [T, (next: T) => void] {
  const [tab, setTabState] = useState<T>(() =>
    getPersistedSubTab(key, defaultTab, validTabs)
  );
  const setTab = useCallback(
    (next: T) => {
      if (validTabs && !(validTabs as readonly string[]).includes(next)) {
        return;
      }
      persistedSubTabs.set(key, next);
      setTabState(next);
    },
    [key, validTabs]
  );
  return [tab, setTab];
}
