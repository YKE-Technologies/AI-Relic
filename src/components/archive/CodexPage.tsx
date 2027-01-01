import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Layers,
  Search,
  Shuffle,
} from "lucide-react";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import { listCodexEntries } from "../../lib/ipc";
import { parseLoreBlocks } from "../../lib/archive/formatLoreText";
import type { CodexEntry } from "../../lib/types";

type CodexSortMode = "canonical" | "alpha" | "year_desc";

export function CodexPage() {
  const [entries, setEntries] = useState<CodexEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("ALL");
  const [activeSubcategory, setActiveSubcategory] = useState<string>("ALL");
  const [sortMode, setSortMode] = useState<CodexSortMode>("canonical");
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    void listCodexEntries(2000)
      .then((rows) => {
        setEntries(rows);
        setLoadErr(null);
        if (rows.length > 0) setSelectedId(rows[0].entryId);
      })
      .catch((err) => {
        logSilentError("codex:listCodexEntries", err);
        setLoadErr("Couldn't load Codex records.");
      });
  }, []);

  // Preserve canonical SQL sort_order for categories
  const categoryOptions = useMemo(() => {
    const order: string[] = [];
    const counts = new Map<string, number>();
    for (const e of entries) {
      if (!counts.has(e.category)) order.push(e.category);
      counts.set(e.category, (counts.get(e.category) ?? 0) + 1);
    }
    return [
      ["ALL", entries.length] as const,
      ...order.map((c) => [c, counts.get(c) ?? 0] as const),
    ];
  }, [entries]);

  // Sub-category options when viewing a specific category that groups multiple subcategories
  const subcategoryOptions = useMemo(() => {
    if (activeCategory === "ALL") return [];
    const inCat = entries.filter((e) => e.category === activeCategory);
    const order: string[] = [];
    const counts = new Map<string, number>();
    for (const e of inCat) {
      const sub = e.subcategory.trim() || "General";
      if (!counts.has(sub)) order.push(sub);
      counts.set(sub, (counts.get(sub) ?? 0) + 1);
    }
    // Only show sub-category filter pills if there are 2+ distinct subcategories with >1 item on average,
    // or <= 12 clean sub-sections (like The Empire's 6 sections or Galactic Registry's Codex/Dossier)
    if (order.length <= 1 || order.length > 12) return [];
    return [
      ["ALL", inCat.length] as const,
      ...order.map((s) => [s, counts.get(s) ?? 0] as const),
    ];
  }, [entries, activeCategory]);

  useEffect(() => {
    setActiveSubcategory("ALL");
  }, [activeCategory]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = entries.filter((e) => {
      if (activeCategory !== "ALL" && e.category !== activeCategory) {
        return false;
      }
      if (
        activeSubcategory !== "ALL" &&
        (e.subcategory.trim() || "General") !== activeSubcategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.subcategory.toLowerCase().includes(q) ||
        e.body.toLowerCase().includes(q) ||
        e.canonicalRef.toLowerCase().includes(q) ||
        String(e.yearGalactic ?? "").includes(q)
      );
    });

    if (sortMode === "alpha") {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortMode === "year_desc") {
      return [...list].sort(
        (a, b) =>
          (b.yearGalactic ?? -1) - (a.yearGalactic ?? -1) ||
          a.title.localeCompare(b.title)
      );
    }
    return list;
  }, [entries, query, activeCategory, activeSubcategory, sortMode]);

  const activeIdx = useMemo(() => {
    if (filtered.length === 0) return -1;
    const idx = filtered.findIndex((e) => e.entryId === selectedId);
    return idx >= 0 ? idx : 0;
  }, [filtered, selectedId]);

  const active = activeIdx >= 0 ? filtered[activeIdx] : null;

  const sameCategoryPeers = useMemo(() => {
    if (!active) return [];
    return entries
      .filter(
        (e) => e.category === active.category && e.entryId !== active.entryId
      )
      .slice(0, 8);
  }, [entries, active]);

  const stepEntry = (delta: number) => {
    if (filtered.length === 0) return;
    const next = (activeIdx + delta + filtered.length) % filtered.length;
    setSelectedId(filtered[next].entryId);
  };

  const pickRandom = () => {
    if (filtered.length === 0) return;
    const rand = Math.floor(Math.random() * filtered.length);
    setSelectedId(filtered[rand].entryId);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Page Header + Hierarchical Category / Sub-Category Filter Strip */}
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 text-accent-hi shrink-0" />
              <span>Codex · Knowledge Base</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {filtered.length} / {entries.length} records
              </span>
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Structured Knowledge Base (Superpowers, Thargoids, Guardians, Individuals, Corporations) &amp; Galactic Registry.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search category, individual, corp, lore..."
                className="w-56 sm:w-72 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
            </div>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as CodexSortMode)}
              className="px-2.5 py-1.5 bg-surface-canvas border border-hairline text-caption text-ink focus:outline-none focus:border-accent"
            >
              <option value="canonical">Sort: Codex Order</option>
              <option value="alpha">Sort: Title A–Z</option>
              <option value="year_desc">Sort: Newest Year</option>
            </select>

            <button
              type="button"
              onClick={pickRandom}
              disabled={filtered.length === 0}
              title="Jump to a random Codex record"
              className="px-2.5 py-1.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-accent-hi hover:border-accent inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Shuffle className="w-3 h-3" />
              <span>Random</span>
            </button>
          </div>
        </div>

        {/* Level 1: Primary Codex Categories */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro uppercase">
          {categoryOptions.map(([cat, count]) => {
            const isActive = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-2.5 py-1 border transition-colors cursor-pointer ${
                  isActive
                    ? "border-accent bg-accent/18 text-ink"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong"
                }`}
              >
                <span>{cat}</span>
                <span className="ml-1.5 text-ink-tertiary">{count}</span>
              </button>
            );
          })}
        </div>

        {/* Level 2: Sub-Categories (when applicable for selected category) */}
        {subcategoryOptions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-hairline/60 font-mono-tabular text-micro">
            <span className="inline-flex items-center gap-1 text-ink-tertiary uppercase mr-1">
              <Layers className="w-3 h-3" />
              <span>Sub-Category:</span>
            </span>
            {subcategoryOptions.map(([sub, count]) => {
              const isActive = activeSubcategory === sub;
              return (
                <button
                  key={sub}
                  type="button"
                  onClick={() => setActiveSubcategory(sub)}
                  className={`px-2 py-0.5 border transition-colors cursor-pointer ${
                    isActive
                      ? "border-status-complete bg-status-complete/15 text-status-complete"
                      : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                  }`}
                >
                  <span>{sub}</span>
                  <span className="ml-1 text-ink-tertiary">{count}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Full-Width 3-Column Master / Reader / Telemetry Rail */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Entry List */}
        <aside className="w-72 sm:w-80 xl:w-96 border-r border-hairline bg-surface-inset/90 overflow-y-auto shrink-0 divide-y divide-hairline">
          {filtered.length === 0 ? (
            <div
              className={`p-5 text-xs font-mono-tabular ${loadErr && entries.length === 0 ? "text-status-warning" : "text-ink-tertiary"}`}
            >
              {loadErr && entries.length === 0
                ? loadErr
                : entries.length === 0
                  ? "No Codex records cached locally."
                  : "No records match your current filter."}
            </div>
          ) : (
            filtered.map((e) => {
              const isSelected = active?.entryId === e.entryId;
              return (
                <button
                  key={e.entryId}
                  type="button"
                  onClick={() => setSelectedId(e.entryId)}
                  className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-accent/14 border-l-2 border-accent"
                      : "hover:bg-surface-panel/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular uppercase">
                    <span className="text-accent-hi truncate">{e.category}</span>
                    <span className="text-ink-tertiary shrink-0 truncate max-w-[130px]">
                      {e.subcategory || (e.yearGalactic != null ? String(e.yearGalactic) : "")}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-ink mt-0.5 truncate">
                    {e.title}
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Center + Right Full-Bleed Dossier Stage */}
        <div className="flex-1 min-w-0 flex flex-col xl:flex-row overflow-y-auto xl:overflow-hidden hud-grid-bg">
          {/* Primary Dossier Card (Dynamic Height) */}
          <section className="flex-1 min-w-0 xl:overflow-y-auto p-5 lg:p-6">
            {active ? (
              <article className="flex flex-col bg-surface-panel/92 border border-line-strong shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                <div className="px-5 py-3 border-b border-hairline bg-surface-elevated/90 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro uppercase tracking-[0.16em]">
                  <span className="text-accent-hi inline-flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>
                      {active.category}
                      {active.subcategory ? ` // ${active.subcategory}` : ""}
                    </span>
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepEntry(-1)}
                      title="Previous entry"
                      className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-micro text-ink-tertiary px-1">
                      {activeIdx + 1}/{filtered.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepEntry(1)}
                      title="Next entry"
                      className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="px-6 py-5 border-b border-hairline/80 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-xl font-display font-semibold text-ink tracking-wide">
                    {active.title}
                  </h2>
                  {active.yearGalactic != null && (
                    <span className="text-xs font-mono-tabular text-status-complete">
                      GALACTIC ERA: {active.yearGalactic}
                    </span>
                  )}
                </div>

                <div className="p-6 text-body leading-7 text-ink space-y-3.5 relic-prose">
                  {parseLoreBlocks(active.body, "codex").map((blk, bi) =>
                    blk.kind === "quote" ? (
                      <blockquote
                        key={bi}
                        className="border-l-2 border-accent/55 bg-surface-canvas/70 px-4 py-3 space-y-1 text-ink-secondary italic"
                      >
                        {blk.lines.map((line, li) => (
                          <p key={li} className="leading-relaxed">
                            {line}
                          </p>
                        ))}
                        {blk.attribution && (
                          <footer className="pt-1 text-micro font-mono-tabular not-italic text-ink-tertiary">
                            - {blk.attribution}
                          </footer>
                        )}
                      </blockquote>
                    ) : (
                      <p key={bi} className="leading-relaxed">
                        {blk.lines.join(" ")}
                      </p>
                    )
                  )}
                </div>
              </article>
            ) : (
              <div className="p-6 border border-hairline bg-surface-panel/90 text-xs font-mono-tabular text-ink-secondary">
                Select a Codex entry from the list to read its Knowledge Base article.
              </div>
            )}
          </section>

          {/* Right Context Rail */}
          <aside className="xl:w-80 2xl:w-96 border-t xl:border-t-0 xl:border-l border-hairline bg-surface-inset/90 p-4 space-y-4 shrink-0 xl:overflow-y-auto font-mono-tabular">
            {active && (
              <>
                <div className="border border-hairline bg-surface-panel p-3.5 space-y-2 text-caption">
                  <div className="text-micro uppercase tracking-[0.14em] text-ink">
                    Knowledge Base Telemetry
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Category</span>
                    <span className="text-accent-hi text-right">{active.category}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Sub-Category</span>
                    <span className="text-status-complete text-right">
                      {active.subcategory || "General"}
                    </span>
                  </div>
                  {active.yearGalactic != null && (
                    <div className="flex justify-between gap-2 text-ink-secondary">
                      <span>Galactic Year</span>
                      <span className="text-ink">{active.yearGalactic}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Length</span>
                    <span className="text-ink">
                      {active.body.trim().split(/\s+/).length} words
                    </span>
                  </div>
                </div>

                {sameCategoryPeers.length > 0 && (
                  <div className="border border-hairline bg-surface-panel p-3.5 space-y-2">
                    <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                      More In {active.category}
                    </div>
                    <div className="space-y-1.5">
                      {sameCategoryPeers.map((e) => (
                        <button
                          key={e.entryId}
                          type="button"
                          onClick={() => {
                            setActiveCategory(e.category);
                            setSelectedId(e.entryId);
                          }}
                          className="w-full text-left p-2 border border-hairline bg-surface-canvas hover:border-accent cursor-pointer"
                        >
                          <div className="text-micro text-accent-hi truncate">
                            {e.subcategory || e.category}
                          </div>
                          <div className="text-caption text-ink truncate mt-0.5">
                            {e.title}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
