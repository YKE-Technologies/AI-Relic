import { useCallback, useEffect, useState } from "react";

const STORAGE_PREFIX = "airelic.collapsed.";

function loadCollapsedSet(key: string, fallback: readonly string[]): Set<string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return new Set(fallback);
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map(String));
    }
  } catch {
    // Ignore storage quota or malformed state errors
  }
  return new Set(fallback);
}

/**
 * Persists a set of minimized/collapsed item IDs in localStorage so minimized depots,
 * carrier manifests, body groups, and inspector cards stay collapsed across tab switches.
 */
export function useCollapsibleSet(
  storageKey: string,
  initialCollapsed: readonly string[] = []
) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    loadCollapsedSet(storageKey, initialCollapsed)
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_PREFIX + storageKey,
        JSON.stringify([...collapsed])
      );
    } catch {
      // Non-fatal in private/restricted storage contexts
    }
  }, [storageKey, collapsed]);

  const isCollapsed = useCallback(
    (id: string) => collapsed.has(id),
    [collapsed]
  );

  const toggle = useCallback((id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const collapseAll = useCallback((ids: readonly string[]) => {
    setCollapsed(new Set(ids));
  }, []);

  const expandAll = useCallback(() => {
    setCollapsed(new Set());
  }, []);

  const allCollapsed = useCallback(
    (ids: readonly string[]) => ids.length > 0 && ids.every((id) => collapsed.has(id)),
    [collapsed]
  );

  return {
    isCollapsed,
    toggle,
    collapseAll,
    expandAll,
    allCollapsed,
  };
}
