import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Network,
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
import { CORPORATIONS_CATALOG } from "../../lib/archive/corporationsCatalog";
import {
  buildGalnetEntityGraph,
  parseGalnetAlert,
  type GalnetEntityKind,
} from "../../lib/archive/galnetIntelligence";
import { useAppStore } from "../../store/appStore";

type GalnetTab = "feed" | "pf_alerts" | "entity_graph";

function extractYear(galnetDate: string): string {
  const parts = galnetDate.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? "";
  return /^\d{4}$/.test(last) ? last : "Other";
}

function kindColorClass(kind: GalnetEntityKind): string {
  switch (kind) {
    case "superpower":
      return "text-accent-hi border-accent/50 bg-accent/15";
    case "corporation":
      return "text-status-active border-status-active/50 bg-status-active/15";
    case "person":
      return "text-status-complete border-status-complete/50 bg-status-complete/15";
    case "system":
      return "text-ink border-line-strong bg-surface-elevated";
  }
}

export function GalnetPage() {
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const [articles, setArticles] = useState<GalnetArticle[]>([]);
  const [tab, setTab] = useState<GalnetTab>("feed");
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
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

  const enrichedArticles = useMemo(
    () =>
      articles.map((a) => ({
        ...a,
        ...parseGalnetAlert(a.title, a.body),
      })),
    [articles]
  );

  const pfAlertCount = useMemo(
    () => enrichedArticles.filter((a) => a.isPfAlert).length,
    [enrichedArticles]
  );

  const yearOptions = useMemo(() => {
    const counts = new Map<string, number>();
    const sourcePool =
      tab === "pf_alerts"
        ? enrichedArticles.filter((a) => a.isPfAlert)
        : enrichedArticles;
    for (const a of sourcePool) {
      const yr = extractYear(a.galnetDate);
      counts.set(yr, (counts.get(yr) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) =>
      b[0].localeCompare(a[0])
    );
    return [["ALL", sourcePool.length] as const, ...sorted];
  }, [enrichedArticles, tab]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enrichedArticles.filter((a) => {
      if (tab === "pf_alerts" && !a.isPfAlert) return false;
      if (activeYear !== "ALL" && extractYear(a.galnetDate) !== activeYear) {
        return false;
      }
      if (!q) return true;
      return (
        a.cleanTitle.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q) ||
        a.body.toLowerCase().includes(q) ||
        a.galnetDate.toLowerCase().includes(q)
      );
    });
  }, [enrichedArticles, tab, query, activeYear]);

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

  const entityGraph = useMemo(
    () =>
      tab === "entity_graph"
        ? buildGalnetEntityGraph(articles, CORPORATIONS_CATALOG)
        : { nodes: [], edges: [] },
    [tab, articles]
  );

  const activeNode = useMemo(
    () =>
      entityGraph.nodes.find((n) => n.id === selectedNodeId) ??
      entityGraph.nodes[0] ??
      null,
    [entityGraph.nodes, selectedNodeId]
  );

  const activeNodeNeighbors = useMemo(() => {
    if (!activeNode) return new Set<string>();
    const set = new Set<string>([activeNode.id]);
    for (const e of entityGraph.edges) {
      if (e.source === activeNode.id) set.add(e.target);
      if (e.target === activeNode.id) set.add(e.source);
    }
    return set;
  }, [activeNode, entityGraph.edges]);

  const activeNodeArticles = useMemo(() => {
    if (!activeNode) return [];
    const uidSet = new Set(activeNode.articleUids);
    return enrichedArticles.filter((a) => uidSet.has(a.uid)).slice(0, 25);
  }, [activeNode, enrichedArticles]);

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
      {/* Page Header + Sub-Tab & Year Filter Strip */}
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Newspaper className="w-4 h-4 text-accent-hi shrink-0" />
              <span>GalNet Intelligence</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {filtered.length} / {articles.length} dispatches
              </span>
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Chronological GalNet archive (3301 to 3312) with Pilot&apos;s Federation Alert priority classification and entity association graph.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="flex items-center border border-hairline bg-surface-canvas">
              <button
                type="button"
                onClick={() => setTab("feed")}
                className={`px-2.5 py-1.5 text-micro uppercase inline-flex items-center gap-1.5 cursor-pointer ${
                  tab === "feed"
                    ? "bg-accent/18 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <Newspaper className="w-3 h-3" />
                <span>Feed</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("pf_alerts")}
                className={`px-2.5 py-1.5 text-micro uppercase inline-flex items-center gap-1.5 cursor-pointer ${
                  tab === "pf_alerts"
                    ? "bg-status-critical/18 text-status-critical"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <AlertTriangle className="w-3 h-3" />
                <span>PF Alerts ({pfAlertCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("entity_graph")}
                className={`px-2.5 py-1.5 text-micro uppercase inline-flex items-center gap-1.5 cursor-pointer ${
                  tab === "entity_graph"
                    ? "bg-accent/18 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <Network className="w-3 h-3" />
                <span>Entity Graph</span>
              </button>
            </div>

            {tab !== "entity_graph" && (
              <>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search title, date, or dispatch..."
                    className="w-52 sm:w-64 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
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
              </>
            )}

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
        {tab !== "entity_graph" && (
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
        )}
      </header>

      {/* Entity Relationship Graph Tab (Plan 93 M93.3) */}
      {tab === "entity_graph" ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="flex-1 min-w-0 p-5 overflow-auto flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-micro font-mono-tabular uppercase text-ink-secondary">
              <span>
                {entityGraph.nodes.length} entities · {entityGraph.edges.length} co-occurrence &amp; corporate links
              </span>
              <div className="flex items-center gap-2">
                <span className="px-1.5 py-0.5 border border-accent/50 text-accent-hi">Superpower</span>
                <span className="px-1.5 py-0.5 border border-status-active/50 text-status-active">Corporation</span>
                <span className="px-1.5 py-0.5 border border-status-complete/50 text-status-complete">Figure</span>
                <span className="px-1.5 py-0.5 border border-line-strong text-ink">System</span>
              </div>
            </div>

            {entityGraph.nodes.length === 0 ? (
              <div className="text-xs font-mono-tabular text-ink-tertiary">
                Sync GalNet dispatches to populate the entity association network.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {entityGraph.nodes.map((node) => {
                  const selected = activeNode?.id === node.id;
                  const connected = activeNodeNeighbors.has(node.id);
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setSelectedNodeId(node.id)}
                      className={`px-2.5 py-1.5 border text-xs font-mono-tabular cursor-pointer transition-all inline-flex items-center gap-2 ${kindColorClass(
                        node.kind
                      )} ${
                        selected
                          ? "ring-1 ring-accent"
                          : connected
                            ? "opacity-100"
                            : "opacity-45 hover:opacity-90"
                      }`}
                    >
                      <span>{node.label}</span>
                      <span className="text-micro opacity-75 tabular-nums">
                        {node.articleCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="w-80 xl:w-96 border-l border-hairline bg-surface-inset overflow-y-auto p-4 space-y-4 shrink-0 font-mono-tabular">
            {activeNode && (
              <>
                <div className="border-b border-hairline pb-3 space-y-1">
                  <div className="text-micro uppercase text-accent-hi">
                    {activeNode.kind}
                  </div>
                  <div className="text-sm font-display font-semibold text-ink">
                    {activeNode.label}
                  </div>
                  <div className="text-micro text-ink-tertiary">
                    {activeNode.articleCount} linked GalNet dispatches
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-micro uppercase text-ink-secondary">
                    Linked Dispatches
                  </div>
                  {activeNodeArticles.length === 0 ? (
                    <div className="text-micro text-ink-tertiary">
                      Structural entity link (no cached dispatches yet).
                    </div>
                  ) : (
                    <div className="divide-y divide-hairline/60">
                      {activeNodeArticles.map((a) => (
                        <button
                          key={a.uid}
                          type="button"
                          onClick={() => {
                            setSelectedUid(a.uid);
                            setTab("feed");
                          }}
                          className="w-full text-left py-2 hover:text-accent-hi cursor-pointer"
                        >
                          <div className="text-micro text-ink-tertiary">
                            {a.galnetDate}
                            {a.isPfAlert ? " · PF ALERT" : ""}
                          </div>
                          <div className="text-caption text-ink line-clamp-2 mt-0.5">
                            {a.cleanTitle}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </aside>
        </div>
      ) : (
        /* Broadsheet / Newsroom Wire (Pinned PF Alert Banner + 2-Column Wire & Broadsheet) */
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Pinned Latest Pilots' Federation Alert Ticker */}
          {tab === "feed" && (() => {
            const latestPf = enrichedArticles.find((a) => a.isPfAlert);
            if (!latestPf) return null;
            return (
              <div className="border-b border-status-critical/40 bg-status-critical/10 px-5 py-2 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveYear("ALL");
                    setQuery("");
                    setSelectedUid(latestPf.uid);
                  }}
                  className="inline-flex items-center gap-2 text-left text-ink hover:text-accent-hi cursor-pointer min-w-0"
                >
                  <span className="px-1.5 py-0.5 border border-status-critical/65 bg-status-critical/18 text-status-critical uppercase shrink-0 inline-flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    <span>Latest PF Alert</span>
                  </span>
                  <span className="text-ink-tertiary shrink-0">{latestPf.galnetDate}</span>
                  <span className="font-sans text-xs font-medium truncate">{latestPf.cleanTitle}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab("pf_alerts")}
                  className="text-status-critical hover:underline uppercase shrink-0 cursor-pointer"
                >
                  All {pfAlertCount} Alerts -&gt;
                </button>
              </div>
            );
          })()}

          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* Compact Chronological Wire */}
            <aside className="w-80 xl:w-[390px] border-r border-hairline bg-surface-inset/90 overflow-y-auto shrink-0 divide-y divide-hairline/75">
              {filtered.length === 0 ? (
                <div className="p-5 text-xs font-mono-tabular text-ink-tertiary">
                  {articles.length === 0
                    ? "No GalNet dispatches cached yet. Click Sync Live."
                    : "No dispatches match your current filter."}
                </div>
              ) : (
                filtered.map((a) => {
                  const isSelected = active?.uid === a.uid;
                  const snippet = a.cleanBody.replace(/\s+/g, " ").trim().slice(0, 88);
                  return (
                    <button
                      key={a.uid}
                      type="button"
                      onClick={() => setSelectedUid(a.uid)}
                      className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-accent/14 border-l-2 border-accent"
                          : "hover:bg-surface-panel/70 border-l-2 border-transparent"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular uppercase">
                        <span className="text-accent-hi font-semibold">{a.galnetDate}</span>
                        {a.isPfAlert && (
                          <span className="px-1 border border-status-critical/55 bg-status-critical/12 text-status-critical">
                            PF ALERT
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold text-ink mt-0.5 line-clamp-2 leading-snug">
                        {a.cleanTitle}
                      </div>
                      {snippet && (
                        <div className="text-micro text-ink-tertiary mt-1 line-clamp-1 font-sans">
                          {snippet}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </aside>

            {/* Editorial Broadsheet Article Reader */}
            <section className="flex-1 min-w-0 overflow-y-auto px-6 lg:px-12 py-7">
              {active ? (
                <article className="max-w-[68ch] mx-auto space-y-6">
                  <header className="pb-4 border-b-2 border-line-strong/80 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro uppercase tracking-[0.14em]">
                      <span className="inline-flex items-center gap-2 text-accent-hi">
                        {active.isPfAlert ? (
                          <span className="px-2 py-0.5 border border-status-critical/60 bg-status-critical/15 text-status-critical inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Pilots&apos; Federation Alert</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                            <Newspaper className="w-3.5 h-3.5 text-accent-hi" />
                            <span>GalNet Broadsheet Dispatch</span>
                          </span>
                        )}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => stepDispatch(-1)}
                          title="Newer dispatch"
                          className="p-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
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
                          className="p-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <h2 className="text-2xl font-display font-semibold text-ink tracking-tight leading-snug">
                      {active.cleanTitle}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-micro font-mono-tabular uppercase text-ink-tertiary">
                      <span className="text-accent-hi">{active.galnetDate}</span>
                      <span>·</span>
                      <span>{active.body.trim().split(/\s+/).length} words</span>
                      <span>·</span>
                      <span>{active.isPfAlert ? "Priority Broadcast" : "General Wire"}</span>
                    </div>
                  </header>

                  <div className="text-body leading-7 text-ink whitespace-pre-wrap relic-prose">
                    {active.cleanBody}
                  </div>

                  {adjacentDispatches.length > 0 && (
                    <footer className="pt-6 border-t border-hairline space-y-2.5">
                      <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary">
                        Nearby Wire Dispatches
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {adjacentDispatches.map((a) => (
                          <button
                            key={a.uid}
                            type="button"
                            onClick={() => setSelectedUid(a.uid)}
                            className="p-2.5 border border-hairline bg-surface-panel/75 hover:border-accent text-left cursor-pointer"
                          >
                            <div className="text-micro font-mono-tabular uppercase text-accent-hi">
                              {a.galnetDate}
                              {a.isPfAlert ? " · PF ALERT" : ""}
                            </div>
                            <div className="text-caption text-ink line-clamp-2 mt-0.5">
                              {a.cleanTitle}
                            </div>
                          </button>
                        ))}
                      </div>
                    </footer>
                  )}
                </article>
              ) : (
                <div className="text-xs font-mono-tabular text-ink-secondary">
                  Select a GalNet dispatch from the wire to read its transmission.
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
