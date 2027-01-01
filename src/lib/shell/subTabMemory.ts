import { useCallback, useState } from "react";

const persistedSubTabs = new Map<string, string>();
const subTabListeners = new Set<(key: string, tab: string) => void>();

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

export function peekPersistedSubTab(key: string): string | null {
  return persistedSubTabs.get(key) ?? null;
}

export function setPersistedSubTab(
  key: string,
  tab: string,
  opts?: { silent?: boolean }
): void {
  const prev = persistedSubTabs.get(key);
  persistedSubTabs.set(key, tab);
  if (!opts?.silent && prev !== tab) {
    for (const fn of subTabListeners) {
      fn(key, tab);
    }
  }
}

export function subscribeSubTabChanges(
  fn: (key: string, tab: string) => void
): () => void {
  subTabListeners.add(fn);
  return () => {
    subTabListeners.delete(fn);
  };
}

export function resetPersistedSubTabs(): void {
  persistedSubTabs.clear();
}

/**
 * Plan 55 M55.2 (D4): Persists a page's active sub-tab in memory across view switches
 * while keeping Plan 53's useBridgeSubTab setter wiring unchanged.
 * Plan 92: notifies navigation history subscribers when the user switches sub-tabs.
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
      setPersistedSubTab(key, next);
      setTabState(next);
    },
    [key, validTabs]
  );
  return [tab, setTab];
}
