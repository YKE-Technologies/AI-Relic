import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Layers,
  Search,
  Shuffle,
} from "lucide-react";
import { listCodexEntries } from "../../lib/ipc";
import type { CodexEntry } from "../../lib/types";

type CodexSortMode = "canonical" | "alpha" | "year_desc";

export function CodexPage() {
  const [entries, setEntries] = useState<CodexEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("ALL");
  const [activeSubcategory, setActiveSubcategory] = useState<string>("ALL");
  const [sortMode, setSortMode] = useState<CodexSortMode>("canonical");

  useEffect(() => {
    void listCodexEntries(2000)
      .then((rows) => {
        setEntries(rows);
        if (rows.length > 0) setSelectedId(rows[0].entryId);
      })
      .catch(() => {});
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
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#07080B]">
      {/* Page Header + Hierarchical Category / Sub-Category Filter Strip */}
      <header className="border-b border-[#262D3D] bg-[#11141C]/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 text-[#6CC6FF] shrink-0" />
              <span>Codex · Knowledge Base</span>
              <span className="text-[10px] font-mono-tabular uppercase tracking-[0.14em] text-[#656E85]">
                · {filtered.length} / {entries.length} records
              </span>
            </h1>
            <p className="text-xs text-[#9AA3B5] mt-0.5">
              Structured Knowledge Base (Superpowers, Thargoids, Guardians, Individuals, Corporations) &amp; Galactic Registry.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#656E85] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search category, individual, corp, lore..."
                className="w-56 sm:w-72 pl-8 pr-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-xs text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
              />
            </div>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as CodexSortMode)}
              className="px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-[11px] text-[#E6E8EE] focus:outline-none focus:border-[#3B9EFF]"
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
              className="px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[10px] uppercase text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Shuffle className="w-3 h-3" />
              <span>Random</span>
            </button>
          </div>
        </div>

        {/* Level 1: Primary Codex Categories */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-[10px] uppercase">
          {categoryOptions.map(([cat, count]) => {
            const isActive = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-2.5 py-1 border transition-colors cursor-pointer ${
                  isActive
                    ? "border-[#3B9EFF] bg-[#3B9EFF]/18 text-[#EDF2FA]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#32394B]"
                }`}
              >
                <span>{cat}</span>
                <span className="ml-1.5 text-[#5A6275]">{count}</span>
              </button>
            );
          })}
        </div>

        {/* Level 2: Sub-Categories (when applicable for selected category) */}
        {subcategoryOptions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#242936]/60 font-mono-tabular text-[10px]">
            <span className="inline-flex items-center gap-1 text-[#5A6275] uppercase mr-1">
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
                      ? "border-[#4FB39A] bg-[#4FB39A]/15 text-[#4FB39A]"
                      : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA]"
                  }`}
                >
                  <span>{sub}</span>
                  <span className="ml-1 text-[#5A6275]">{count}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Full-Width 3-Column Master / Reader / Telemetry Rail */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Entry List */}
        <aside className="w-72 sm:w-80 xl:w-96 border-r border-[#242936] bg-[#0B0D12]/90 overflow-y-auto shrink-0 divide-y divide-[#1A202D]">
          {filtered.length === 0 ? (
            <div className="p-5 text-xs font-mono-tabular text-[#5A6275]">
              {entries.length === 0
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
                      ? "bg-[#3B9EFF]/14 border-l-2 border-[#3B9EFF]"
                      : "hover:bg-[#131722]/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular uppercase">
                    <span className="text-[#6CC6FF] truncate">{e.category}</span>
                    <span className="text-[#5A6275] shrink-0 truncate max-w-[130px]">
                      {e.subcategory || (e.yearGalactic != null ? String(e.yearGalactic) : "")}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-[#EDF2FA] mt-0.5 truncate">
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
              <article className="flex flex-col bg-[#101218]/92 border border-[#2B3345] shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                <div className="px-5 py-3 border-b border-[#242936] bg-[#141822]/90 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px] uppercase tracking-[0.16em]">
                  <span className="text-[#6CC6FF] inline-flex items-center gap-1.5">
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
                      className="p-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#3B9EFF] cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10px] text-[#5A6275] px-1">
                      {activeIdx + 1}/{filtered.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepEntry(1)}
                      title="Next entry"
                      className="p-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#3B9EFF] cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="px-6 py-5 border-b border-[#242936]/80 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-xl font-display font-semibold text-[#EDF2FA] tracking-wide">
                    {active.title}
                  </h2>
                  {active.yearGalactic != null && (
                    <span className="text-xs font-mono-tabular text-[#4FB39A]">
                      GALACTIC ERA: {active.yearGalactic}
                    </span>
                  )}
                </div>

                <div className="p-6 text-[13.5px] leading-7 text-[#D4DAE6] whitespace-pre-wrap">
                  {active.body}
                </div>
              </article>
            ) : (
              <div className="p-6 border border-[#242936] bg-[#101218]/90 text-xs font-mono-tabular text-[#8B93A7]">
                Select a Codex entry from the list to read its Knowledge Base article.
              </div>
            )}
          </section>

          {/* Right Context Rail */}
          <aside className="xl:w-80 2xl:w-96 border-t xl:border-t-0 xl:border-l border-[#242936] bg-[#0B0D12]/90 p-4 space-y-4 shrink-0 xl:overflow-y-auto font-mono-tabular">
            {active && (
              <>
                <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2 text-[11px]">
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#EDF2FA]">
                    Knowledge Base Telemetry
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Category</span>
                    <span className="text-[#6CC6FF] text-right">{active.category}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Sub-Category</span>
                    <span className="text-[#4FB39A] text-right">
                      {active.subcategory || "General"}
                    </span>
                  </div>
                  {active.yearGalactic != null && (
                    <div className="flex justify-between gap-2 text-[#8B93A7]">
                      <span>Galactic Year</span>
                      <span className="text-[#E6E8EE]">{active.yearGalactic}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Length</span>
                    <span className="text-[#E6E8EE]">
                      {active.body.trim().split(/\s+/).length} words
                    </span>
                  </div>
                </div>

                {sameCategoryPeers.length > 0 && (
                  <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2">
                    <div className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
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
                          className="w-full text-left p-2 border border-[#242936] bg-[#090A0D] hover:border-[#3B9EFF] cursor-pointer"
                        >
                          <div className="text-[10px] text-[#6CC6FF] truncate">
                            {e.subcategory || e.category}
                          </div>
                          <div className="text-[11px] text-[#E6E8EE] truncate mt-0.5">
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
