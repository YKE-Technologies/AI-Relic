import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, FileCheck2, Search, X } from "lucide-react";
import type { NavSection } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

interface DevChangelogJumpTarget {
  label: string;
  view?: NavSection;
  settingsTab?: "general" | "cloud" | "appearance" | "audio" | "keybinds" | "ai" | "baseline" | "diagnostics";
}

interface DevReviewEntry {
  planId: string;
  planNum: number;
  title: string;
  reviewed: string;
  status: string;
  highlights: string[];
  jumps: DevChangelogJumpTarget[];
}

export interface DevChangelogModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Plan 92 (Dev-Only Companion) — Itemized Review Changelog inside the DEV widget.
 * Reads `plans/review/*-review.md` via Vite dev middleware (`/__dev_changelog/index.json`)
 * and provides 1-click jump links directly into each changed workspace for fast verification.
 * Strictly dev-only: never bundled into production Zero-AI builds.
 */
export function DevChangelogModal({ open, onClose }: DevChangelogModalProps) {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const openSettingsTab = useAppStore((s) => s.openSettingsTab);

  const [entries, setEntries] = useState<DevReviewEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch("/__dev_changelog/index.json", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ entries: DevReviewEntry[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        setEntries(Array.isArray(data.entries) ? data.entries : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(`Could not load /__dev_changelog/index.json (${String(err)}).`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => {
      const hay = `${e.planId} ${e.title} ${e.highlights.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [entries, query]);

  const handleJump = (target: DevChangelogJumpTarget) => {
    if (target.settingsTab) {
      openSettingsTab(target.settingsTab);
    } else if (target.view) {
      setActiveView(target.view);
    }
    onClose();
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[82] bg-surface-void/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[82vh] flex flex-col bg-surface-panel border border-line-strong shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-hairline bg-surface-card flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-status-complete" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Dev Review Changelog (Itemized by Plan)
              </h2>
              <p className="text-micro text-ink-tertiary">
                Click any workspace chip to jump straight to the changed view for live inspection
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 border border-hairline bg-surface-inset text-ink-secondary hover:text-ink cursor-pointer"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2 border-b border-hairline bg-surface-base">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by plan number, feature, or workspace..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-surface-inset border border-hairline text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-hairline">
          {loading && (
            <div className="p-4 text-xs text-ink-secondary">Reading plans/review/...</div>
          )}
          {error && (
            <div className="p-4 text-xs text-status-critical">{error}</div>
          )}
          {!loading && !error && filtered.length === 0 && (
            <div className="p-4 text-xs text-ink-tertiary">No matching plan reviews.</div>
          )}
          {filtered.map((entry) => (
            <div key={entry.planId} className="p-4 space-y-2 hover:bg-surface-hover/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 border border-accent/50 bg-accent/15 text-accent-hi font-mono-tabular text-micro font-semibold">
                    PLAN {entry.planId}
                  </span>
                  <h3 className="text-xs font-semibold text-ink">{entry.title}</h3>
                </div>
                <span className="text-micro font-mono-tabular text-ink-tertiary">
                  {entry.reviewed}
                </span>
              </div>

              {entry.highlights.length > 0 && (
                <ul className="space-y-1 text-caption font-sans text-ink-secondary pl-3 list-disc">
                  {entry.highlights.slice(0, 4).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}

              {entry.jumps.length > 0 && (
                <div className="pt-1 flex flex-wrap items-center gap-1.5">
                  {entry.jumps.map((jump, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => handleJump(jump)}
                      className="px-2 py-0.5 text-micro font-mono-tabular border border-hairline bg-surface-canvas hover:border-accent hover:text-accent-hi text-ink inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{jump.label}</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
