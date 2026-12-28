import { ArrowRight, Search, SlidersHorizontal } from "lucide-react";
import {
  SCOPE_LABELS,
  filterConfigRegistry,
  groupConfigByTab,
  type SettingsTabId,
} from "../../lib/config/registry";

interface SettingsOverviewPanelProps {
  query: string;
  onQueryChange: (next: string) => void;
  includeAiTab: boolean;
  aiEnabled: boolean;
  onJumpToTab: (tab: SettingsTabId) => void;
}

export function SettingsOverviewPanel({
  query,
  onQueryChange,
  includeAiTab,
  aiEnabled,
  onJumpToTab,
}: SettingsOverviewPanelProps) {
  const matches = filterConfigRegistry(query, { includeAiTab, aiEnabled });
  const groups = groupConfigByTab(matches);

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-4 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <SlidersHorizontal className="w-4 h-4 text-accent" />
          <span>Settings Overview</span>
          <span className="text-caption text-ink-muted normal-case">
            ({matches.length} preference{matches.length === 1 ? "" : "s"})
          </span>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Filter settings..."
            aria-label="Filter settings"
            className="w-full pl-8 pr-2.5 py-1 bg-surface-canvas border border-hairline text-caption text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
          />
        </div>
      </div>

      <p className="text-caption font-sans text-ink-secondary leading-snug">
        Registered user preferences grouped by Settings tab. Select any entry to jump directly to its control.
      </p>

      {groups.length === 0 ? (
        <div className="px-3 py-6 border border-hairline bg-surface-canvas text-center text-caption text-ink-secondary">
          No registered settings match "{query.trim()}".
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <div key={group.tab} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 border-b border-hairline/70 pb-1">
                <span className="text-caption uppercase tracking-[0.14em] text-accent-hi">
                  {group.label}
                </span>
                <button
                  type="button"
                  onClick={() => onJumpToTab(group.tab)}
                  className="text-micro uppercase text-ink-secondary hover:text-accent-hi inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Open Tab</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <div className="space-y-1">
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onJumpToTab(item.settingsTab)}
                    className="w-full px-3 py-2 border border-hairline bg-surface-canvas hover:border-accent/60 hover:bg-surface-elevated text-left transition-colors flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-caption font-semibold text-ink">
                          {item.label}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-micro uppercase border ${
                            item.scope === "account"
                              ? "border-accent/40 bg-accent/10 text-accent-hi"
                              : "border-hairline bg-surface-inset text-ink-muted"
                          }`}
                        >
                          {SCOPE_LABELS[item.scope]}
                        </span>
                      </div>
                      <div className="text-caption font-sans text-ink-secondary leading-snug">
                        {item.description}
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-ink-muted shrink-0 mt-0.5" />
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
