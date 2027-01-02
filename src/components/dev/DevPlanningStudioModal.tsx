import { useEffect, useMemo, useState } from "react";
import { ClipboardList, Search, X } from "lucide-react";

interface BacklogPlanSummary {
  id: string;
  planNum: number;
  title: string;
  priority: string;
  status: string;
  targetVersion: string;
  fileName: string;
}

export interface DevPlanningStudioModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Plan 108 M108.4 — Dev-Only Planning Studio inside DevFloatingWidget.
 * Reads `plans/backlog/*.md` and `plans/_scratch/scratch.md` via Vite dev middleware
 * (`/__dev_planning/index.json`). Strictly excluded from production Zero-AI bundles.
 */
export function DevPlanningStudioModal({ open, onClose }: DevPlanningStudioModalProps) {
  const [plans, setPlans] = useState<BacklogPlanSummary[]>([]);
  const [scratchPreview, setScratchPreview] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<"ALL" | "P0" | "P1" | "P2">("ALL");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    fetch("/__dev_planning/index.json", { cache: "no-store" })
      .then((res) => res.json() as Promise<{ plans: BacklogPlanSummary[]; scratch: string }>)
      .then((data) => {
        if (cancelled) return;
        setPlans(Array.isArray(data.plans) ? data.plans : []);
        setScratchPreview(typeof data.scratch === "string" ? data.scratch : "");
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return plans.filter((p) => {
      if (priorityFilter !== "ALL" && p.priority.toUpperCase() !== priorityFilter) {
        return false;
      }
      if (q) {
        return `${p.id} ${p.title} ${p.status}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [plans, priorityFilter, query]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[83] bg-surface-void/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[84vh] flex flex-col bg-surface-panel border border-line-strong shadow-2xl overflow-hidden font-mono-tabular">
        <div className="px-4 py-3 border-b border-hairline bg-surface-card flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-accent-hi" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Dev Planning Studio ({plans.length} Backlog Plans)
              </h2>
              <p className="text-micro text-ink-tertiary">
                Live read of plans/backlog/ and plans/_scratch/scratch.md (dev-only)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 border border-hairline bg-surface-inset text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2 border-b border-hairline bg-surface-base flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search backlog plans..."
              className="w-full pl-8 pr-2.5 py-1 text-xs bg-surface-inset border border-hairline text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
          </div>
          <div className="inline-flex border border-hairline bg-surface-canvas text-micro">
            {(["ALL", "P0", "P1", "P2"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPriorityFilter(p)}
                className={`px-2.5 py-1 cursor-pointer ${
                  priorityFilter === p
                    ? "bg-accent/20 text-accent-hi font-semibold"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          <div className="lg:col-span-8 overflow-y-auto divide-y divide-hairline border-r border-hairline">
            {loading && <div className="p-4 text-xs text-ink-secondary">Loading backlog...</div>}
            {!loading &&
              filtered.map((p) => (
                <div key={p.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="px-1.5 py-0.5 border border-accent/45 bg-accent/10 text-accent-hi text-micro">
                        #{p.id}
                      </span>
                      <span className="text-ink font-medium truncate">{p.title}</span>
                    </div>
                    <div className="text-micro text-ink-tertiary mt-0.5">
                      {p.fileName} · {p.status} · {p.targetVersion}
                    </div>
                  </div>
                  <span className="px-1.5 py-0.5 border border-hairline text-micro text-ink-secondary shrink-0">
                    {p.priority}
                  </span>
                </div>
              ))}
          </div>
          <div className="lg:col-span-4 overflow-y-auto p-3.5 bg-surface-canvas space-y-2">
            <div className="text-micro uppercase tracking-wider text-ink-tertiary">
              plans/_scratch/scratch.md
            </div>
            <pre className="text-micro font-sans text-ink-secondary whitespace-pre-wrap leading-relaxed">
              {scratchPreview || "Scratchpad is empty."}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
