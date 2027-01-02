/**
 * Plan 92 Pillar 5 — Unified Topmost-First `Escape` Dismissal Stack.
 * Higher priority handlers dismiss first so `Esc` closes exactly one transient layer.
 */

export interface EscapeEntry {
  id: string;
  priority: number;
  handler: () => boolean | void;
}

const entries = new Map<string, EscapeEntry>();

export function registerEscapeHandler(
  id: string,
  priority: number,
  handler: () => boolean | void
): () => void {
  entries.set(id, { id, priority, handler });
  return () => {
    const cur = entries.get(id);
    if (cur && cur.handler === handler) {
      entries.delete(id);
    }
  };
}

/**
 * Invokes the highest-priority registered Escape handler.
 * Returns true if a handler handled the dismissal.
 */
export function dispatchTopEscape(): boolean {
  const ordered = Array.from(entries.values()).sort(
    (a, b) => b.priority - a.priority
  );
  for (const entry of ordered) {
    const handled = entry.handler();
    if (handled !== false) {
      return true;
    }
  }
  return false;
}

export function clearEscapeHandlers(): void {
  entries.clear();
}
