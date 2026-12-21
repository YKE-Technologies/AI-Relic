import { useCallback, useEffect, useMemo, useState } from "react";
import { Newspaper, RefreshCw, Search } from "lucide-react";
import {
  listGalnetArticles,
  syncLiveGalnet,
  type GalnetArticle,
} from "../../lib/ipc";
import { useAppStore } from "../../store/appStore";

export function GalnetPage() {
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const [articles, setArticles] = useState<GalnetArticle[]>([]);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const loadCached = useCallback(async () => {
    const rows = await listGalnetArticles(1500);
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
      // Auto-fetch on first open if cache is empty and not in Hard Local-Only Mode
      void listGalnetArticles(5).then((r) => {
        if (r.length === 0 && !localOnlyMode) {
          void handleSync();
        }
      });
    });
  }, [loadCached, localOnlyMode]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return articles;
    return articles.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q) ||
        a.galnetDate.toLowerCase().includes(q)
    );
  }, [articles, query]);

  const active =
    filtered.find((a) => a.uid === selectedUid) ?? filtered[0] ?? null;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#07080B]">
      {/* Page Header */}
      <header className="border-b border-[#262D3D] bg-[#11141C]/95 px-5 lg:px-7 py-3.5 shrink-0">
        <div className="max-w-[1680px] mx-auto w-full flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5">
              <Newspaper className="w-4 h-4 text-[#6CC6FF] shrink-0" />
              <span>GalNet News Feed</span>
              <span className="text-[10px] font-mono-tabular uppercase tracking-[0.14em] text-[#656E85]">
                · {articles.length} cached
              </span>
            </h1>
            <p className="text-xs text-[#9AA3B8] mt-0.5">
              Read-only Frontier GalNet dispatches synced automatically on startup and cached in local SQLite.
            </p>
          </div>

          <div className="flex items-center gap-2 font-mono-tabular text-[10px]">
            {statusNote && (
              <span className="text-[#8B93A7] hidden md:inline">
                {statusNote}
              </span>
            )}
            <button
              type="button"
              disabled={syncing || localOnlyMode}
              onClick={() => void handleSync()}
              className="px-3 py-1.5 border border-[#3B9EFF]/50 bg-[#3B9EFF]/12 text-[#6CC6FF] hover:bg-[#3B9EFF]/20 inline-flex items-center gap-1.5 uppercase cursor-pointer disabled:opacity-40"
            >
              <RefreshCw
                className={`w-3 h-3 ${syncing ? "animate-spin" : ""}`}
              />
              <span>{syncing ? "Syncing..." : "Check Live GalNet"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Two-Pane Reader */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="max-w-[1680px] mx-auto w-full flex-1 min-h-0 flex overflow-hidden">
          {/* Left Dispatch List */}
          <aside className="w-80 lg:w-96 border-r border-[#242936] bg-[#0E1016] flex flex-col shrink-0">
            <div className="p-2.5 border-b border-[#242936]">
              <div className="relative font-mono-tabular text-[11px]">
                <Search className="w-3.5 h-3.5 text-[#5A6275] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search GalNet headlines or text..."
                  className="w-full pl-8 pr-3 py-1.5 bg-[#090A0D] border border-[#242936] text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#242936]/60">
              {filtered.length === 0 ? (
                <div className="p-4 text-xs text-[#8B93A7]">
                  {articles.length === 0
                    ? "No GalNet dispatches cached yet. Click Check Live GalNet above."
                    : "No dispatches match your search."}
                </div>
              ) : (
                filtered.map((a) => {
                  const isSel = active?.uid === a.uid;
                  return (
                    <button
                      key={a.uid}
                      type="button"
                      onClick={() => setSelectedUid(a.uid)}
                      className={`w-full px-3.5 py-2.5 text-left transition-colors cursor-pointer border-l-2 ${
                        isSel
                          ? "bg-[#161922] border-l-[#3B9EFF]"
                          : "border-l-transparent hover:bg-[#161922]/60"
                      }`}
                    >
                      <div className="text-[10px] font-mono-tabular text-[#6CC6FF]">
                        {a.galnetDate || "GALACTIC ARCHIVE"}
                      </div>
                      <div className="text-xs font-display font-medium text-[#EDF2FA] mt-0.5 line-clamp-2">
                        {a.title}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Article Body — lets subtle HUD grid breathe behind a framed sci-fi dispatch card */}
          <main className="flex-1 min-w-0 overflow-y-auto p-6 lg:p-8 hud-grid-bg">
            {!active ? (
              <div className="max-w-3xl mx-auto relic-panel p-6 text-xs font-mono-tabular text-[#5A6275]">
                Select a GalNet dispatch on the left to decode transmission.
              </div>
            ) : (
              <article className="max-w-3xl mx-auto relic-panel border-t-2 border-t-[#3B9EFF] overflow-hidden">
                {/* Diegetic Relay Strip */}
                <div className="px-6 py-2.5 bg-[#0E1016] border-b border-[#242936] flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px]">
                  <span className="uppercase tracking-[0.16em] text-[#6CC6FF]">
                    GALNET INTERSTELLAR RELAY // DISPATCH {active.uid.slice(0, 8).toUpperCase()}
                  </span>
                  <div className="flex items-center gap-2.5 text-[#8B93A7]">
                    <span>
                      ~{Math.max(1, Math.round(active.body.split(/\s+/).length / 200))} min read
                    </span>
                    <span className="px-2 py-0.5 border border-[#3B9EFF]/40 bg-[#3B9EFF]/10 text-[#6CC6FF]">
                      {active.galnetDate || "ARCHIVE"}
                    </span>
                  </div>
                </div>

                {/* Headline + Formatted Paragraphs */}
                <div className="p-6 lg:p-7 space-y-5">
                  <h2 className="text-xl lg:text-2xl font-display font-semibold text-[#EDF2FA] leading-snug tracking-tight border-b border-[#242936]/80 pb-4">
                    {active.title}
                  </h2>

                  <div className="space-y-4 text-[14.5px] text-[#D4DAE6] leading-[1.75] font-sans">
                    {active.body
                      .split(/\n{2,}/)
                      .map((p) => p.trim())
                      .filter(Boolean)
                      .map((para, idx) => (
                        <p key={idx}>{para}</p>
                      ))}
                  </div>
                </div>

                {/* Transmission Footer */}
                <div className="px-6 py-2 bg-[#090A0D] border-t border-[#242936] flex items-center justify-between text-[9.5px] font-mono-tabular uppercase tracking-[0.14em] text-[#5A6275]">
                  <span>End of Transmission · GalNet Public Feed</span>
                  <span>Cached Locally</span>
                </div>
              </article>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
