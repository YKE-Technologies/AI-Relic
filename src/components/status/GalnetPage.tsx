import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Newspaper,
  RefreshCw,
  Search,
  Shuffle,
} from "lucide-react";
import {
  listGalnetArticles,
  syncLiveGalnet,
  type GalnetArticle,
} from "../../lib/ipc";
import { useAppStore } from "../../store/appStore";

function extractYear(galnetDate: string): string {
  const parts = galnetDate.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? "";
  return /^\d{4}$/.test(last) ? last : "Other";
}

export function GalnetPage() {
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const [articles, setArticles] = useState<GalnetArticle[]>([]);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeYear, setActiveYear] = useState<string>("ALL");
  const [syncing, setSyncing] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const loadCached = useCallback(async () => {
    const rows = await listGalnetArticles(5000);
    setArticles(rows);
    setSelectedUid((prev) =>
      prev && rows.some((r) => r.uid === prev) ? prev : rows[0]?.uid ?? null
    );
  }, []);

  const handleSync = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    setStatusNote(null);
    try {
      const res = await syncLiveGalnet();
      if (res.skippedLocalOnly) {
        setStatusNote("Skipped live sync (Hard Local-Only Mode enabled).");
      } else {
        setStatusNote(
          res.newlyAdded > 0
            ? `Synced ${res.newlyAdded} new GalNet dispatch${res.newlyAdded === 1 ? "" : "es"} (${res.totalCached} cached).`
            : `Up to date (${res.totalCached} dispatches cached locally).`
        );
      }
      await loadCached();
    } catch (e) {
      setStatusNote(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }, [syncing, loadCached]);

  useEffect(() => {
    void loadCached().then(() => {
      void listGalnetArticles(5).then((r) => {
        if (r.length === 0 && !localOnlyMode) {
          void handleSync();
        }
      });
    });
  }, [loadCached, localOnlyMode]);

  const yearOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of articles) {
      const yr = extractYear(a.galnetDate);
      counts.set(yr, (counts.get(yr) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) =>
      b[0].localeCompare(a[0])
    );
    return [["ALL", articles.length] as const, ...sorted];
  }, [articles]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((a) => {
      if (activeYear !== "ALL" && extractYear(a.galnetDate) !== activeYear) {
        return false;
      }
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q) ||
        a.galnetDate.toLowerCase().includes(q)
      );
    });
  }, [articles, query, activeYear]);

  const activeIdx = useMemo(() => {
    if (filtered.length === 0) return -1;
    const idx = filtered.findIndex((a) => a.uid === selectedUid);
    return idx >= 0 ? idx : 0;
  }, [filtered, selectedUid]);

  const active = activeIdx >= 0 ? filtered[activeIdx] : null;

  const adjacentDispatches = useMemo(() => {
    if (!active || activeIdx < 0) return [];
    const start = Math.max(0, activeIdx - 3);
    const end = Math.min(filtered.length, activeIdx + 5);
    return filtered
      .slice(start, end)
      .filter((a) => a.uid !== active.uid)
      .slice(0, 6);
  }, [filtered, active, activeIdx]);

  const stepDispatch = (delta: number) => {
    if (filtered.length === 0) return;
    const next = (activeIdx + delta + filtered.length) % filtered.length;
    setSelectedUid(filtered[next].uid);
  };

  const pickRandom = () => {
    if (filtered.length === 0) return;
    const rand = Math.floor(Math.random() * filtered.length);
    setSelectedUid(filtered[rand].uid);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Page Header + Year Filter Strip */}
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Newspaper className="w-4 h-4 text-accent-hi shrink-0" />
              <span>GalNet News Feed</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {filtered.length} / {articles.length} dispatches
              </span>
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Chronological galactic news archive (3301–3312) synced locally from Frontier GalNet.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title, date, or dispatch..."
                className="w-56 sm:w-72 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
            </div>

            <button
              type="button"
              onClick={pickRandom}
              disabled={filtered.length === 0}
              title="Jump to a random dispatch in the current filter"
              className="px-2.5 py-1.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-accent-hi hover:border-accent inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Shuffle className="w-3 h-3" />
              <span>Random</span>
            </button>

            <button
              type="button"
              disabled={syncing || localOnlyMode}
              onClick={() => void handleSync()}
              className="px-3 py-1.5 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Syncing..." : "Sync Live"}</span>
            </button>
          </div>
        </div>

        {/* One-Click Year Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro uppercase">
          {yearOptions.map(([yr, count]) => {
            const isActive = activeYear === yr;
            return (
              <button
                key={yr}
                type="button"
                onClick={() => setActiveYear(yr)}
                className={`px-2 py-0.5 border transition-colors cursor-pointer ${
                  isActive
                    ? "border-accent bg-accent/18 text-ink"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong"
                }`}
              >
                <span>{yr}</span>
                <span className="ml-1.5 text-ink-tertiary">{count}</span>
              </button>
            );
          })}
          {statusNote && (
            <span className="ml-auto text-micro text-status-complete normal-case">
              {statusNote}
            </span>
          )}
        </div>
      </header>

      {/* Full-Width 3-Column Master / Reader / Telemetry Rail */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Dispatch List */}
        <aside className="w-72 sm:w-80 xl:w-96 border-r border-hairline bg-surface-inset/90 overflow-y-auto shrink-0 divide-y divide-hairline">
          {filtered.length === 0 ? (
            <div className="p-5 text-xs font-mono-tabular text-ink-tertiary">
              {articles.length === 0
                ? "No GalNet dispatches cached yet. Click Sync Live."
                : "No dispatches match your current filter."}
            </div>
          ) : (
            filtered.map((a) => {
              const isSelected = active?.uid === a.uid;
              return (
                <button
                  key={a.uid}
                  type="button"
                  onClick={() => setSelectedUid(a.uid)}
                  className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-accent/14 border-l-2 border-accent"
                      : "hover:bg-surface-panel/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="text-micro font-mono-tabular uppercase text-accent-hi">
                    {a.galnetDate}
                  </div>
                  <div className="text-xs font-medium text-ink mt-0.5 line-clamp-2">
                    {a.title}
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Center + Right Full-Bleed Dossier Stage */}
        <div className="flex-1 min-w-0 flex flex-col xl:flex-row overflow-y-auto xl:overflow-hidden hud-grid-bg">
          {/* Primary Transmission Panel (Dynamic Height) */}
          <section className="flex-1 min-w-0 xl:overflow-y-auto p-5 lg:p-6">
            {active ? (
              <article className="flex flex-col bg-surface-panel/92 border border-line-strong shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                <div className="px-5 py-3 border-b border-hairline bg-surface-elevated/90 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro uppercase tracking-[0.16em]">
                  <span className="text-accent-hi inline-flex items-center gap-1.5">
                    <Newspaper className="w-3.5 h-3.5" />
                    <span>GALNET TRANSMISSION // {active.galnetDate}</span>
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepDispatch(-1)}
                      title="Newer dispatch"
                      className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-micro text-ink-tertiary px-1">
                      {activeIdx + 1}/{filtered.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepDispatch(1)}
                      title="Older dispatch"
                      className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="px-6 py-5 border-b border-hairline/80">
                  <h2 className="text-xl font-display font-semibold text-ink tracking-wide leading-snug">
                    {active.title}
                  </h2>
                </div>

                <div className="p-6 text-body leading-7 text-ink whitespace-pre-wrap relic-prose">
                  {active.body}
                </div>
              </article>
            ) : (
              <div className="p-6 border border-hairline bg-surface-panel/90 text-xs font-mono-tabular text-ink-secondary">
                Select a GalNet dispatch from the list to read its transmission.
              </div>
            )}
          </section>

          {/* Right Context & Adjacent Dispatches Rail */}
          <aside className="xl:w-80 2xl:w-96 border-t xl:border-t-0 xl:border-l border-hairline bg-surface-inset/90 p-4 space-y-4 shrink-0 xl:overflow-y-auto font-mono-tabular">
            {active && (
              <>
                <div className="border border-hairline bg-surface-panel p-3.5 space-y-2 text-caption">
                  <div className="text-micro uppercase tracking-[0.14em] text-ink">
                    Dispatch Telemetry
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Galactic Date</span>
                    <span className="text-accent-hi">{active.galnetDate}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Year Bucket</span>
                    <span className="text-ink">
                      {extractYear(active.galnetDate)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Length</span>
                    <span className="text-ink">
                      {active.body.trim().split(/\s+/).length} words
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Archive Position</span>
                    <span className="text-ink">
                      #{activeIdx + 1} of {filtered.length}
                    </span>
                  </div>
                </div>

                {adjacentDispatches.length > 0 && (
                  <div className="border border-hairline bg-surface-panel p-3.5 space-y-2">
                    <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                      Adjacent Dispatches
                    </div>
                    <div className="space-y-1.5">
                      {adjacentDispatches.map((a) => (
                        <button
                          key={a.uid}
                          type="button"
                          onClick={() => setSelectedUid(a.uid)}
                          className="w-full text-left p-2 border border-hairline bg-surface-canvas hover:border-accent cursor-pointer"
                        >
                          <div className="text-micro text-accent-hi">
                            {a.galnetDate}
                          </div>
                          <div className="text-caption text-ink line-clamp-2 mt-0.5">
                            {a.title}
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
