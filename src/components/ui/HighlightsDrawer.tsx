import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Globe, Highlighter, Search, Trash2, X } from "lucide-react";
import { registerEscapeHandler } from "../../lib/shell/escapeStack";
import { useHighlightsStore } from "../../store/highlightsStore";
import { useAppStore } from "../../store/appStore";
import type { NavSection } from "../../lib/types";

/**
 * Plan 103 — Global Multi-Tab Highlights Index Drawer with 1-click jump back to source tab.
 */
export function HighlightsDrawer() {
  const open = useHighlightsStore((s) => s.drawerOpen);
  const setDrawerOpen = useHighlightsStore((s) => s.setDrawerOpen);
  const highlights = useHighlightsStore((s) => s.highlights);
  const removeHighlight = useHighlightsStore((s) => s.removeHighlight);
  const setActiveView = useAppStore((s) => s.setActiveView);

  const [scopeFilter, setScopeFilter] = useState<"all" | "local" | "global">("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    return registerEscapeHandler("highlights-drawer", 75, () => {
      setDrawerOpen(false);
      return true;
    });
  }, [open, setDrawerOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return highlights.filter((h) => {
      if (scopeFilter !== "all" && h.scope !== scopeFilter) return false;
      if (q) {
        const hay = `${h.docTitle} ${h.exactText} ${h.note} ${h.ownerCmdr} ${h.navView}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [highlights, scopeFilter, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[88] bg-surface-void/70 backdrop-blur-xs flex justify-end"
      onClick={() => setDrawerOpen(false)}
    >
      <aside
        className="w-full max-w-md h-full bg-surface-panel border-l border-line-strong shadow-2xl flex flex-col font-mono-tabular"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-hairline bg-surface-card flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Highlighter className="w-4 h-4 text-accent-hi" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
              Highlights &amp; Annotations ({filtered.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 border-b border-hairline bg-surface-base space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search excerpts, notes, or documents..."
              className="w-full pl-8 pr-2.5 py-1.5 text-caption bg-surface-inset border border-hairline text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
          </div>
          <div className="inline-flex border border-hairline bg-surface-canvas text-micro uppercase">
            {(
              [
                ["all", "All"],
                ["local", "Mine"],
                ["global", "Global YTEC"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setScopeFilter(k)}
                className={`px-2.5 py-1 cursor-pointer ${
                  scopeFilter === k
                    ? "bg-accent/20 text-accent-hi font-semibold"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-hairline">
          {filtered.length === 0 ? (
            <div className="p-6 text-xs text-ink-tertiary text-center font-sans">
              Select any passage inside a Lore Archive document to save a Personal or Global YTEC highlight.
            </div>
          ) : (
            filtered.map((hl) => (
              <div key={hl.id} className="p-3.5 space-y-1.5 hover:bg-surface-hover/40">
                <div className="flex items-center justify-between gap-2 text-micro">
                  <span className="inline-flex items-center gap-1.5 uppercase text-ink-secondary truncate">
                    {hl.scope === "global" && (
                      <Globe className="w-3 h-3 text-status-complete shrink-0" />
                    )}
                    <span className="truncate">{hl.docTitle || hl.docKey}</span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveView(hl.navView as NavSection);
                        setDrawerOpen(false);
                      }}
                      className="px-1.5 py-0.5 border border-hairline bg-surface-canvas hover:border-accent text-accent-hi inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <span>{hl.navView}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeHighlight(hl.id)}
                      className="text-ink-tertiary hover:text-status-warning cursor-pointer"
                      title="Delete highlight"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <p className="text-caption font-sans text-ink line-clamp-3 border-l-2 border-accent/50 pl-2">
                  &ldquo;{hl.exactText}&rdquo;
                </p>
                {hl.note && (
                  <p className="text-micro font-sans text-ink-secondary">{hl.note}</p>
                )}
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
