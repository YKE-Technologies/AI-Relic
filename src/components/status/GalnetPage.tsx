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
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#07080B]">
      {/* Page Header + Year Filter Strip */}
      <header className="border-b border-[#262D3D] bg-[#11141C]/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5">
              <Newspaper className="w-4 h-4 text-[#6CC6FF] shrink-0" />
              <span>GalNet News Feed</span>
              <span className="text-[10px] font-mono-tabular uppercase tracking-[0.14em] text-[#656E85]">
                · {filtered.length} / {articles.length} dispatches
              </span>
            </h1>
            <p className="text-xs text-[#9AA3B5] mt-0.5">
              Chronological galactic news archive (3301–3312) synced locally from Frontier GalNet.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#656E85] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title, date, or dispatch..."
                className="w-56 sm:w-72 pl-8 pr-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-xs text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
              />
            </div>

            <button
              type="button"
              onClick={pickRandom}
              disabled={filtered.length === 0}
              title="Jump to a random dispatch in the current filter"
              className="px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[10px] uppercase text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Shuffle className="w-3 h-3" />
              <span>Random</span>
            </button>

            <button
              type="button"
              disabled={syncing || localOnlyMode}
              onClick={() => void handleSync()}
              className="px-3 py-1.5 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`} />
              <span>{syncing ? "Syncing..." : "Sync Live"}</span>
            </button>
          </div>
        </div>

        {/* One-Click Year Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-[10px] uppercase">
          {yearOptions.map(([yr, count]) => {
            const isActive = activeYear === yr;
            return (
              <button
                key={yr}
                type="button"
                onClick={() => setActiveYear(yr)}
                className={`px-2 py-0.5 border transition-colors cursor-pointer ${
                  isActive
                    ? "border-[#3B9EFF] bg-[#3B9EFF]/18 text-[#EDF2FA]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#32394B]"
                }`}
              >
                <span>{yr}</span>
                <span className="ml-1.5 text-[#5A6275]">{count}</span>
              </button>
            );
          })}
          {statusNote && (
            <span className="ml-auto text-[10px] text-[#4FB39A] normal-case">
              {statusNote}
            </span>
          )}
        </div>
      </header>

      {/* Full-Width 3-Column Master / Reader / Telemetry Rail */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Dispatch List */}
        <aside className="w-72 sm:w-80 xl:w-96 border-r border-[#242936] bg-[#0B0D12]/90 overflow-y-auto shrink-0 divide-y divide-[#1A202D]">
          {filtered.length === 0 ? (
            <div className="p-5 text-xs font-mono-tabular text-[#5A6275]">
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
                      ? "bg-[#3B9EFF]/14 border-l-2 border-[#3B9EFF]"
                      : "hover:bg-[#131722]/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="text-[10px] font-mono-tabular uppercase text-[#6CC6FF]">
                    {a.galnetDate}
                  </div>
                  <div className="text-xs font-medium text-[#EDF2FA] mt-0.5 line-clamp-2">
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
              <article className="flex flex-col bg-[#101218]/92 border border-[#2B3345] shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                <div className="px-5 py-3 border-b border-[#242936] bg-[#141822]/90 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px] uppercase tracking-[0.16em]">
                  <span className="text-[#6CC6FF] inline-flex items-center gap-1.5">
                    <Newspaper className="w-3.5 h-3.5" />
                    <span>GALNET TRANSMISSION // {active.galnetDate}</span>
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepDispatch(-1)}
                      title="Newer dispatch"
                      className="p-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#3B9EFF] cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10px] text-[#5A6275] px-1">
                      {activeIdx + 1}/{filtered.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepDispatch(1)}
                      title="Older dispatch"
                      className="p-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#3B9EFF] cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="px-6 py-5 border-b border-[#242936]/80">
                  <h2 className="text-xl font-display font-semibold text-[#EDF2FA] tracking-wide leading-snug">
                    {active.title}
                  </h2>
                </div>

                <div className="p-6 text-[13.5px] leading-7 text-[#D4DAE6] whitespace-pre-wrap">
                  {active.body}
                </div>
              </article>
            ) : (
              <div className="p-6 border border-[#242936] bg-[#101218]/90 text-xs font-mono-tabular text-[#8B93A7]">
                Select a GalNet dispatch from the list to read its transmission.
              </div>
            )}
          </section>

          {/* Right Context & Adjacent Dispatches Rail */}
          <aside className="xl:w-80 2xl:w-96 border-t xl:border-t-0 xl:border-l border-[#242936] bg-[#0B0D12]/90 p-4 space-y-4 shrink-0 xl:overflow-y-auto font-mono-tabular">
            {active && (
              <>
                <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2 text-[11px]">
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#EDF2FA]">
                    Dispatch Telemetry
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Galactic Date</span>
                    <span className="text-[#6CC6FF]">{active.galnetDate}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Year Bucket</span>
                    <span className="text-[#E6E8EE]">
                      {extractYear(active.galnetDate)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Length</span>
                    <span className="text-[#E6E8EE]">
                      {active.body.trim().split(/\s+/).length} words
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Archive Position</span>
                    <span className="text-[#E6E8EE]">
                      #{activeIdx + 1} of {filtered.length}
                    </span>
                  </div>
                </div>

                {adjacentDispatches.length > 0 && (
                  <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2">
                    <div className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
                      Adjacent Dispatches
                    </div>
                    <div className="space-y-1.5">
                      {adjacentDispatches.map((a) => (
                        <button
                          key={a.uid}
                          type="button"
                          onClick={() => setSelectedUid(a.uid)}
                          className="w-full text-left p-2 border border-[#242936] bg-[#090A0D] hover:border-[#3B9EFF] cursor-pointer"
                        >
                          <div className="text-[10px] text-[#6CC6FF]">
                            {a.galnetDate}
                          </div>
                          <div className="text-[11px] text-[#E6E8EE] line-clamp-2 mt-0.5">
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
