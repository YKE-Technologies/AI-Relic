import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  BookOpen,
  Camera,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Layers,
  List,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
} from "lucide-react";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import {
  deleteLoreMedia,
  isTauriRuntime,
  listCodexEntries,
  listLoreMedia,
  syncLoreMedia,
  uploadLoreMedia,
  type LoreMediaItem,
} from "../../lib/ipc";
import { parseLoreBlocks } from "../../lib/archive/formatLoreText";
import { encodeSquarePortrait } from "../../lib/archive/portraitEncoder";
import type { CodexEntry } from "../../lib/types";
import { RoleGate } from "../auth/RoleGate";
import { HighlightableDocument, HighlightsToolbarStrip } from "../ui";
import { LinkedLoreText } from "./LinkedLoreText";
import { PILOTS_HANDBOOK_ENTRIES } from "../../lib/archive/pilotsHandbook";
import { LorePortraitSlot } from "./LorePortraitSlot";

type CodexSortMode = "canonical" | "alpha" | "year_desc";
type CodexLayoutMode = "gallery" | "index" | "handbook";

const PORTRAIT_CATEGORIES = new Set(["Individuals", "Corporations", "YTEC Dossiers"]);

function codexMediaKey(entry: CodexEntry): string {
  return `codex:${entry.entryId}`;
}

function firstExcerpt(body: string): string {
  const clean = body.replace(/\s+/g, " ").trim();
  if (clean.length <= 120) return clean;
  return `${clean.slice(0, 117).trimEnd()}...`;
}

export function CodexPage() {
  const [entries, setEntries] = useState<CodexEntry[]>([]);
  const [mediaMap, setMediaMap] = useState<Record<string, LoreMediaItem>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("Individuals");
  const [activeSubcategory, setActiveSubcategory] = useState<string>("ALL");
  const [sortMode, setSortMode] = useState<CodexSortMode>("canonical");
  const [layoutMode, setLayoutMode] = useState<CodexLayoutMode>("gallery");
  const [selectedHandbookId, setSelectedHandbookId] = useState<string>(
    PILOTS_HANDBOOK_ENTRIES[0]?.id ?? ""
  );
  const [syncingMedia, setSyncingMedia] = useState(false);
  const [uploadingActive, setUploadingActive] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const dossierFileRef = useRef<HTMLInputElement | null>(null);

  const applyMediaList = useCallback((items: LoreMediaItem[]) => {
    const next: Record<string, LoreMediaItem> = {};
    for (const item of items) {
      next[item.targetKey] = item;
    }
    setMediaMap(next);
  }, []);

  const refreshMedia = useCallback(
    async (remoteSync: boolean) => {
      if (remoteSync) setSyncingMedia(true);
      try {
        const items = remoteSync ? await syncLoreMedia() : await listLoreMedia();
        applyMediaList(items);
      } catch (err) {
        logSilentError("codex:syncLoreMedia", err);
      } finally {
        if (remoteSync) setSyncingMedia(false);
      }
    },
    [applyMediaList]
  );

  useEffect(() => {
    void listCodexEntries(2000)
      .then((rows) => {
        setEntries(rows);
        setLoadErr(null);
        const firstInd = rows.find((r) => r.category === "Individuals") ?? rows[0];
        if (firstInd) {
          setSelectedId(firstInd.entryId);
          setActiveCategory(firstInd.category);
          setLayoutMode(PORTRAIT_CATEGORIES.has(firstInd.category) ? "gallery" : "index");
        }
      })
      .catch((err) => {
        logSilentError("codex:listCodexEntries", err);
        setLoadErr("Couldn't load Codex records.");
      });

    void refreshMedia(false).then(() => void refreshMedia(true));

    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    void listen("lore-media://updated", () => {
      void refreshMedia(false);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [refreshMedia]);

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
    if (order.length <= 1 || order.length > 12) return [];
    return [
      ["ALL", inCat.length] as const,
      ...order.map((s) => [s, counts.get(s) ?? 0] as const),
    ];
  }, [entries, activeCategory]);

  const selectCategory = (cat: string) => {
    setActiveCategory(cat);
    setActiveSubcategory("ALL");
    if (cat === "ALL") return;
    setLayoutMode(PORTRAIT_CATEGORIES.has(cat) ? "gallery" : "index");
  };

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
  const activeMedia = active ? mediaMap[codexMediaKey(active)] ?? null : null;

  const sameCategoryPeers = useMemo(() => {
    if (!active) return [];
    return entries
      .filter((e) => e.category === active.category && e.entryId !== active.entryId)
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

  const handleMediaUpdated = (targetKey: string, item: LoreMediaItem | null) => {
    setMediaNotice(null);
    setMediaMap((prev) => {
      const next = { ...prev };
      if (item) {
        next[targetKey] = item;
      } else {
        delete next[targetKey];
      }
      return next;
    });
  };

  const handleDossierPortraitUpload = async (file: File | null | undefined) => {
    if (!file || !active) return;
    setUploadingActive(true);
    setMediaNotice(null);
    try {
      const encoded = await encodeSquarePortrait(file, 256);
      const saved = await uploadLoreMedia({
        targetKey: codexMediaKey(active),
        dataBase64: encoded.base64,
        mimeType: encoded.mimeType,
        caption: active.title,
        credit: active.category,
      });
      handleMediaUpdated(saved.targetKey, saved);
      setMediaNotice(`Uploaded global portrait for ${active.title} (${Math.round(encoded.byteLength / 1024)} KB).`);
    } catch (err) {
      setMediaNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingActive(false);
      if (dossierFileRef.current) dossierFileRef.current.value = "";
    }
  };

  const handleDossierPortraitDelete = async () => {
    if (!active) return;
    setUploadingActive(true);
    setMediaNotice(null);
    try {
      const key = codexMediaKey(active);
      await deleteLoreMedia(key);
      handleMediaUpdated(key, null);
      setMediaNotice(`Removed global portrait for ${active.title}.`);
    } catch (err) {
      setMediaNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingActive(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Header + Category Strip */}
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 text-accent-hi shrink-0" />
              <span>Codex · Portrait &amp; Knowledge Base</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {filtered.length} / {entries.length} records
              </span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="flex items-center border border-hairline bg-surface-canvas">
              <button
                type="button"
                onClick={() => setLayoutMode("gallery")}
                className={`px-2 py-1.5 text-micro uppercase inline-flex items-center gap-1 cursor-pointer ${
                  layoutMode === "gallery"
                    ? "bg-accent/18 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <LayoutGrid className="w-3 h-3" />
                <span>Gallery</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode("index")}
                className={`px-2 py-1.5 text-micro uppercase inline-flex items-center gap-1 cursor-pointer ${
                  layoutMode === "index"
                    ? "bg-accent/18 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <List className="w-3 h-3" />
                <span>Index</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode("handbook")}
                className={`px-2 py-1.5 text-micro uppercase inline-flex items-center gap-1 cursor-pointer ${
                  layoutMode === "handbook"
                    ? "bg-accent/18 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <BookOpen className="w-3 h-3" />
                <span>Handbook</span>
              </button>
            </div>

            <HighlightsToolbarStrip docKey={active ? `codex:${active.entryId}` : undefined} />

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search individuals, powers, lore..."
                className="w-52 sm:w-64 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
            </div>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as CodexSortMode)}
              className="px-2 py-1.5 bg-surface-canvas border border-hairline text-caption text-ink focus:outline-none focus:border-accent"
            >
              <option value="canonical">Codex Order</option>
              <option value="alpha">Title A-Z</option>
              <option value="year_desc">Newest Era</option>
            </select>

            <button
              type="button"
              onClick={pickRandom}
              disabled={filtered.length === 0}
              title="Jump to a random Codex record"
              className="px-2 py-1.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-accent-hi hover:border-accent inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <Shuffle className="w-3 h-3" />
              <span>Random</span>
            </button>

            <button
              type="button"
              onClick={() => void refreshMedia(true)}
              disabled={syncingMedia}
              title="Sync global Codex portraits from YTEC Cloud"
              className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingMedia ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro uppercase">
          {categoryOptions.map(([cat, count]) => {
            const isActive = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => selectCategory(cat)}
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

        {subcategoryOptions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-hairline/60 font-mono-tabular text-micro">
            <span className="inline-flex items-center gap-1 text-ink-tertiary uppercase mr-1">
              <Layers className="w-3 h-3" />
              <span>Section:</span>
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

      {/* Main 2-Zone Stage: Pilot's Handbook OR Portrait Gallery / Compact Index + Editorial Dossier Sheet */}
      {layoutMode === "handbook" ? (() => {
        const q = query.trim().toLowerCase();
        const visibleHandbook = PILOTS_HANDBOOK_ENTRIES.filter((h) => {
          if (!q) return true;
          return (
            h.title.toLowerCase().includes(q) ||
            h.domain.toLowerCase().includes(q) ||
            h.summary.toLowerCase().includes(q) ||
            h.sections.some(
              (sec) =>
                sec.heading.toLowerCase().includes(q) ||
                sec.body.toLowerCase().includes(q)
            )
          );
        });
        const activeHandbook =
          visibleHandbook.find((h) => h.id === selectedHandbookId) ??
          visibleHandbook[0] ??
          null;
        return (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            <aside className="lg:w-80 xl:w-96 border-b lg:border-b-0 lg:border-r border-hairline bg-surface-inset/90 overflow-y-auto shrink-0 divide-y divide-hairline">
              {visibleHandbook.length === 0 ? (
                <div className="p-5 text-xs font-mono-tabular text-ink-tertiary">
                  No Pilot's Handbook chapters match your filter.
                </div>
              ) : (
                visibleHandbook.map((h) => {
                  const isSel = activeHandbook?.id === h.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setSelectedHandbookId(h.id)}
                      className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                        isSel
                          ? "bg-accent/14 border-l-2 border-accent"
                          : "hover:bg-surface-panel/70 border-l-2 border-transparent"
                      }`}
                    >
                      <div className="text-micro font-mono-tabular uppercase tracking-wider text-accent-hi">
                        {h.domain}
                      </div>
                      <div className="text-sm font-display font-semibold text-ink mt-0.5">
                        {h.title}
                      </div>
                      <p className="text-caption text-ink-secondary line-clamp-2 mt-1">
                        {h.summary}
                      </p>
                    </button>
                  );
                })
              )}
            </aside>

            <main className="flex-1 min-w-0 overflow-y-auto p-6 lg:p-8 bg-surface-canvas">
              {activeHandbook ? (
                <article className="max-w-3xl mx-auto space-y-5">
                  <div className="border-b border-hairline pb-4 space-y-1.5">
                    <div className="text-micro font-mono-tabular uppercase tracking-[0.16em] text-accent-hi">
                      Pilot's Federation Handbook · {activeHandbook.domain}
                    </div>
                    <h2 className="text-xl font-display font-semibold text-ink">
                      {activeHandbook.title}
                    </h2>
                    <p className="text-sm text-ink-secondary leading-relaxed">
                      {activeHandbook.summary}
                    </p>
                  </div>

                  <HighlightableDocument
                    docKey={`handbook:${activeHandbook.id}`}
                    docTitle={activeHandbook.title}
                    navView="codex"
                    className="space-y-5"
                  >
                    {activeHandbook.sections.map((sec) => (
                      <section key={sec.heading} className="space-y-2">
                        <h3 className="text-sm font-display font-semibold text-ink uppercase tracking-wider">
                          {sec.heading}
                        </h3>
                        <p className="text-sm text-ink-secondary leading-relaxed">
                          <LinkedLoreText text={sec.body} />
                        </p>
                      </section>
                    ))}
                  </HighlightableDocument>
                </article>
              ) : (
                <div className="p-6 text-xs font-mono-tabular text-ink-tertiary">
                  Select a Pilot's Handbook chapter to read.
                </div>
              )}
            </main>
          </div>
        );
      })() : (
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Zone: Portrait Gallery Grid or Compact Index */}
        <section
          className={
            layoutMode === "gallery"
              ? "lg:w-[46%] xl:w-[48%] border-b lg:border-b-0 lg:border-r border-hairline bg-surface-inset/70 overflow-y-auto p-4 shrink-0"
              : "lg:w-80 xl:w-96 border-b lg:border-b-0 lg:border-r border-hairline bg-surface-inset/90 overflow-y-auto shrink-0 divide-y divide-hairline"
          }
        >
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
          ) : layoutMode === "gallery" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filtered.map((e) => {
                const isSelected = active?.entryId === e.entryId;
                const key = codexMediaKey(e);
                return (
                  <div
                    key={e.entryId}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(e.entryId)}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter" || ev.key === " ") {
                        ev.preventDefault();
                        setSelectedId(e.entryId);
                      }
                    }}
                    className={`p-3 border transition-colors cursor-pointer flex items-start gap-3 text-left ${
                      isSelected
                        ? "border-accent bg-accent/12"
                        : "border-hairline bg-surface-panel/85 hover:border-line-strong hover:bg-surface-panel"
                    }`}
                  >
                    <LorePortraitSlot
                      targetKey={key}
                      title={e.title}
                      subtitle={e.category}
                      media={mediaMap[key] ?? null}
                      size="md"
                      onUpdated={(item) => handleMediaUpdated(key, item)}
                      onError={(err) => setMediaNotice(err)}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1.5 text-micro font-mono-tabular uppercase">
                        <span className="text-accent-hi truncate">{e.category}</span>
                        {e.yearGalactic != null && (
                          <span className="text-ink-tertiary shrink-0">{e.yearGalactic}</span>
                        )}
                      </div>
                      <div className="text-sm font-display font-semibold text-ink truncate">
                        {e.title}
                      </div>
                      <p className="text-caption text-ink-secondary line-clamp-2 leading-snug">
                        {firstExcerpt(e.body)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            filtered.map((e) => {
              const isSelected = active?.entryId === e.entryId;
              const key = codexMediaKey(e);
              const hasPortrait = Boolean(mediaMap[key]?.mediaUrl);
              return (
                <button
                  key={e.entryId}
                  type="button"
                  onClick={() => setSelectedId(e.entryId)}
                  className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer flex items-center gap-3 ${
                    isSelected
                      ? "bg-accent/14 border-l-2 border-accent"
                      : "hover:bg-surface-panel/70 border-l-2 border-transparent"
                  }`}
                >
                  {(hasPortrait || PORTRAIT_CATEGORIES.has(e.category)) && (
                    <LorePortraitSlot
                      targetKey={key}
                      title={e.title}
                      media={mediaMap[key] ?? null}
                      size="sm"
                      allowUpload={false}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular uppercase">
                      <span className="text-accent-hi truncate">{e.category}</span>
                      <span className="text-ink-tertiary shrink-0 truncate max-w-[120px]">
                        {e.subcategory || (e.yearGalactic != null ? String(e.yearGalactic) : "")}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-ink mt-0.5 truncate">
                      {e.title}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </section>

        {/* Right Zone: Calm 68ch Editorial Dossier Sheet (no redundant 3rd column) */}
        <article className="flex-1 min-w-0 overflow-y-auto px-6 lg:px-10 py-6">
          {active ? (
            <div className="max-w-[70ch] mx-auto space-y-6">
              {mediaNotice && (
                <div className="px-3 py-2 border border-accent/45 bg-accent/10 text-caption font-mono-tabular text-ink">
                  {mediaNotice}
                </div>
              )}

              {/* Dossier Masthead */}
              <header className="border-b border-hairline pb-5 space-y-4">
                <div className="flex items-center justify-between gap-2 font-mono-tabular text-micro uppercase tracking-[0.14em] text-ink-tertiary">
                  <span className="text-accent-hi">
                    {active.category}
                    {active.subcategory && active.subcategory !== active.title
                      ? ` // ${active.subcategory}`
                      : ""}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepEntry(-1)}
                      title="Previous entry"
                      className="p-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1">
                      {activeIdx + 1}/{filtered.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepEntry(1)}
                      title="Next entry"
                      className="p-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-start gap-5">
                  <LorePortraitSlot
                    targetKey={codexMediaKey(active)}
                    title={active.title}
                    subtitle={active.category}
                    media={activeMedia}
                    size="lg"
                    onUpdated={(item) => handleMediaUpdated(codexMediaKey(active), item)}
                    onError={(err) => setMediaNotice(err)}
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <h2 className="text-2xl font-display font-semibold text-ink tracking-wide">
                      {active.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption font-mono-tabular text-ink-secondary">
                      {active.yearGalactic != null && (
                        <span>
                          Era: <strong className="text-status-complete">{active.yearGalactic}</strong>
                        </span>
                      )}
                      <span>
                        Words:{" "}
                        <strong className="text-ink">
                          {active.body.trim().split(/\s+/).length}
                        </strong>
                      </span>
                      <span className="text-ink-tertiary">{active.canonicalRef}</span>
                    </div>

                    {/* Role-Gated Global Portrait Controls (Admins & Moderators only) */}
                    <RoleGate capability="upload_global_media">
                      <div className="pt-1 flex flex-wrap items-center gap-2 font-mono-tabular text-micro uppercase">
                        <input
                          ref={dossierFileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) =>
                            void handleDossierPortraitUpload(e.target.files?.[0])
                          }
                        />
                        <button
                          type="button"
                          disabled={uploadingActive}
                          onClick={() => dossierFileRef.current?.click()}
                          className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                        >
                          <Camera className="w-3 h-3" />
                          <span>
                            {uploadingActive
                              ? "Uploading..."
                              : activeMedia
                                ? "Replace Global Portrait"
                                : "Upload Global Portrait"}
                          </span>
                        </button>
                        {activeMedia && (
                          <button
                            type="button"
                            disabled={uploadingActive}
                            onClick={() => void handleDossierPortraitDelete()}
                            className="px-2 py-1 border border-status-critical/55 bg-status-critical/10 text-status-warning hover:bg-status-critical/20 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </RoleGate>
                  </div>
                </div>
              </header>

              {/* Editorial Body */}
              <div className="text-body leading-7 text-ink space-y-4 relic-prose">
              <HighlightableDocument
                docKey={`codex:${active.entryId}`}
                docTitle={active.title}
                category="lore"
                navView="codex"
              >
                {parseLoreBlocks(active.body, "codex").map((blk, bi) =>
                  blk.kind === "quote" ? (
                    <blockquote
                      key={bi}
                      className="border-l-2 border-accent/55 bg-surface-panel/60 px-4 py-3 space-y-1 text-ink-secondary italic"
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
                      <LinkedLoreText text={blk.lines.join(" ")} />
                    </p>
                  )
                )}
              </HighlightableDocument>
              </div>

              {/* Related Peers Strip */}
              {sameCategoryPeers.length > 0 && (
                <footer className="pt-5 border-t border-hairline space-y-2.5">
                  <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary">
                    More In {active.category}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sameCategoryPeers.map((peer) => (
                      <button
                        key={peer.entryId}
                        type="button"
                        onClick={() => {
                          setActiveCategory(peer.category);
                          setSelectedId(peer.entryId);
                        }}
                        className="px-2.5 py-1 border border-hairline bg-surface-panel text-caption text-ink hover:border-accent hover:text-accent-hi cursor-pointer"
                      >
                        {peer.title}
                      </button>
                    ))}
                  </div>
                </footer>
              )}
            </div>
          ) : (
            <div className="p-6 text-xs font-mono-tabular text-ink-secondary">
              Select a Codex entry to open its dossier.
            </div>
          )}
        </article>
      </div>
      )}
    </div>
  );
}
