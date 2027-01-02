import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Link2,
  Scale,
  Search,
  Tag,
  Users,
} from "lucide-react";
import { getWikiArticle, listWikiArticles } from "../../lib/ipc";
import {
  extractWikiHeadings,
  parseWikiInline,
  parseWikiMarkdown,
  type WikiBlock,
} from "../../lib/archive/wikiMarkdown";
import { HighlightableDocument, HighlightsToolbarStrip } from "../ui";
import type { WikiArticleDetail, WikiIndexBundle } from "../../lib/types";

type WikiTierFilter = "" | "lore" | "reference";

function InlineWikiText({ text }: { text: string }) {
  return (
    <>
      {parseWikiInline(text).map((seg, i) => {
        if (seg.kind === "bold") {
          return (
            <strong key={i} className="font-semibold text-ink">
              {seg.text}
            </strong>
          );
        }
        if (seg.kind === "italic") {
          return (
            <em key={i} className="italic text-ink-secondary">
              {seg.text}
            </em>
          );
        }
        return <span key={i}>{seg.text}</span>;
      })}
    </>
  );
}

function headingClass(level: number): string {
  switch (level) {
    case 1:
      return "text-lg font-display font-semibold text-ink border-b border-line-strong pb-1.5 pt-3";
    case 2:
      return "text-base font-display font-semibold text-ink border-b border-hairline/70 pb-1 pt-2.5";
    case 3:
      return "text-sm font-display font-semibold text-accent-hi pt-2";
    default:
      return "text-xs font-mono-tabular uppercase tracking-[0.12em] text-ink-secondary pt-1.5";
  }
}

function WikiMarkdownBody({ blocks }: { blocks: readonly WikiBlock[] }) {
  return (
    <div className="space-y-3.5 text-body leading-7 text-ink relic-prose">
      {blocks.map((block, idx) => {
        if (block.kind === "heading") {
          return (
            <h3
              id={block.id}
              key={block.id}
              className={`${headingClass(block.level)} scroll-mt-4`}
            >
              {block.text}
            </h3>
          );
        }

        if (block.kind === "table") {
          return (
            <div key={idx} className="overflow-x-auto border border-hairline">
              <table className="w-full text-left text-xs font-mono-tabular border-collapse">
                <thead>
                  <tr className="bg-surface-elevated border-b border-hairline text-ink-secondary uppercase text-micro">
                    {block.headers.map((h, i) => (
                      <th key={i} className="px-3 py-2 font-semibold">
                        <InlineWikiText text={h} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline/60">
                  {block.rows.map((r, rIdx) => (
                    <tr key={rIdx} className="hover:bg-surface-hover/50">
                      {block.headers.map((_, cIdx) => (
                        <td key={cIdx} className="px-3 py-1.5 text-ink">
                          <InlineWikiText text={r[cIdx] ?? ""} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.kind === "list") {
          return (
            <ul key={idx} className="space-y-1 text-ink">
              {block.items.map((item, li) => (
                <li
                  key={li}
                  className="flex items-start gap-2"
                  style={{ paddingLeft: `${item.depth * 1.15}rem` }}
                >
                  <span
                    className={`mt-2.5 w-1.5 h-1.5 shrink-0 ${
                      item.depth === 0
                        ? "bg-accent/75 rounded-full"
                        : "border border-ink-tertiary rounded-full"
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <InlineWikiText text={item.text} />
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={idx}>
            <InlineWikiText text={block.text} />
          </p>
        );
      })}
    </div>
  );
}

export function WikiEncyclopediaPage() {
  const [bundle, setBundle] = useState<WikiIndexBundle | null>(null);
  const [query, setQuery] = useState("");
  const [tier, setTier] = useState<WikiTierFilter>("");
  const [category, setCategory] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [article, setArticle] = useState<WikiArticleDetail | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingArticle, setLoadingArticle] = useState(false);
  const [showAllContributors, setShowAllContributors] = useState(false);

  const loadIndex = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await listWikiArticles({
        query: query.trim() || null,
        category: category || null,
        tier: tier || null,
        limit: 180,
      });
      setBundle(res);
      setSelectedSlug((prev) => {
        if (prev && res.articles.some((a) => a.slug === prev)) return prev;
        return res.articles[0]?.slug ?? prev;
      });
    } finally {
      setLoadingList(false);
    }
  }, [query, category, tier]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadIndex();
    }, 140);
    return () => window.clearTimeout(id);
  }, [loadIndex]);

  useEffect(() => {
    if (!selectedSlug) {
      setArticle(null);
      return;
    }
    let cancelled = false;
    setLoadingArticle(true);
    setShowAllContributors(false);
    void getWikiArticle(selectedSlug)
      .then((detail) => {
        if (!cancelled) setArticle(detail);
      })
      .finally(() => {
        if (!cancelled) setLoadingArticle(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSlug]);

  const jumpToArticle = (slug: string) => {
    setSelectedSlug(slug);
  };

  const parsedBlocks = useMemo(
    () => (article ? parseWikiMarkdown(article.body) : []),
    [article]
  );

  const sectionHeadings = useMemo(
    () => extractWikiHeadings(parsedBlocks),
    [parsedBlocks]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Compact Workbench Header */}
      <header className="border-b border-hairline bg-surface-panel px-5 py-3 shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-accent-hi shrink-0" />
            <span>Galactic Wiki</span>
            {bundle && (
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {bundle.totalArticles.toLocaleString()} articles ({bundle.loreCount.toLocaleString()} lore · {bundle.referenceCount.toLocaleString()} reference)
              </span>
            )}
          </h1>
          <p className="text-xs text-ink-secondary mt-0.5">
            Offline Elite Dangerous Wiki archive with wikilink graph navigation, extracted sources, and CC BY-SA 3.0 contributor attribution.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
          <div className="flex items-center border border-hairline bg-surface-canvas">
            {(
              [
                ["", "All"],
                ["lore", "Lore"],
                ["reference", "Reference"],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={lbl}
                type="button"
                onClick={() => setTier(val)}
                className={`px-2.5 py-1 text-micro uppercase cursor-pointer transition-colors ${
                  tier === val
                    ? "bg-accent/18 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter encyclopedia category"
            className="px-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink focus:outline-none focus:border-accent"
          >
            <option value="">All Categories</option>
            {(bundle?.categories ?? []).map((c) => (
              <option key={c.category} value={c.category}>
                {c.category} ({c.count})
              </option>
            ))}
          </select>

          <HighlightsToolbarStrip docKey={article ? `wiki:${article.slug}` : undefined} />

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search encyclopedia..."
              className="w-56 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
          </div>
        </div>
      </header>

      {/* De-Carded 3-Zone Split Workbench */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Article Index */}
        <aside className="w-72 xl:w-80 border-r border-hairline bg-surface-inset overflow-y-auto shrink-0 divide-y divide-hairline/70">
          {loadingList && !bundle ? (
            <div className="p-4 text-xs font-mono-tabular text-ink-tertiary">
              Loading encyclopedia index...
            </div>
          ) : (bundle?.articles.length ?? 0) === 0 ? (
            <div className="p-4 text-xs font-mono-tabular text-ink-tertiary space-y-1.5">
              <div>No encyclopedia articles match this filter.</div>
              {bundle?.totalArticles === 0 && (
                <div className="text-micro text-ink-secondary">
                  Restart the app once to hydrate the bundled offline wiki seed into SQLite.
                </div>
              )}
            </div>
          ) : (
            (bundle?.articles ?? []).map((item) => {
              const active = selectedSlug === item.slug;
              return (
                <button
                  key={item.slug}
                  type="button"
                  onClick={() => jumpToArticle(item.slug)}
                  className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer border-l-2 ${
                    active
                      ? "bg-accent/14 border-accent text-ink"
                      : "border-transparent hover:bg-surface-hover text-ink-secondary hover:text-ink"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular uppercase">
                    <span className="text-accent-hi truncate">{item.category}</span>
                    <span className="text-ink-tertiary shrink-0">{item.wordCount}w</span>
                  </div>
                  <div className="text-xs font-medium text-ink mt-0.5 truncate">
                    {item.title}
                  </div>
                  {item.summary && (
                    <div className="text-micro text-ink-tertiary line-clamp-2 mt-0.5 font-sans">
                      {item.summary}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </aside>

        {/* Center Article Reader */}
        <section className="flex-1 min-w-0 overflow-y-auto px-6 lg:px-10 py-6">
          {loadingArticle ? (
            <div className="text-xs font-mono-tabular text-ink-tertiary">
              Loading article...
            </div>
          ) : !article ? (
            <div className="text-xs font-mono-tabular text-ink-secondary">
              Select an article from the index to read it.
            </div>
          ) : (
            <article className="max-w-3xl space-y-6">
              <div className="border-b border-hairline pb-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-micro font-mono-tabular uppercase tracking-[0.12em] text-ink-tertiary">
                  <span className="text-accent-hi">{article.category}</span>
                  <span>·</span>
                  <span>{article.tier}</span>
                  <span>·</span>
                  <span>{article.wordCount.toLocaleString()} words</span>
                  <span>·</span>
                  <span className="text-status-complete">{article.license}</span>
                </div>
                <h2 className="text-2xl font-display font-semibold text-ink tracking-tight">
                  {article.title}
                </h2>
                {article.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <Tag className="w-3 h-3 text-ink-tertiary shrink-0" />
                    {article.tags.slice(0, 10).map((t) => (
                      <span
                        key={t}
                        className="px-1.5 py-0.5 border border-hairline bg-surface-inset text-micro font-mono-tabular text-ink-secondary"
                      >
                        {t.replace(/_/g, " ")}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <HighlightableDocument
                docKey={`wiki:${article.slug}`}
                docTitle={article.title}
                category="lore"
                navView="wiki"
              >
                <WikiMarkdownBody blocks={parsedBlocks} />
              </HighlightableDocument>

              {/* Extracted Primary & External References */}
              {article.references.length > 0 && (
                <div className="border-t border-hairline pt-4 space-y-2">
                  <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary">
                    Extracted Sources &amp; References ({article.references.length})
                  </div>
                  <ol className="space-y-1 text-xs font-mono-tabular text-ink-secondary list-decimal pl-5">
                    {article.references.slice(0, 25).map((r, i) => (
                      <li key={`${r.url}-${i}`} className="break-all">
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-accent-hi hover:underline inline-flex items-center gap-1"
                        >
                          <span>{r.label || r.url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Mandatory CC BY-SA 3.0 Attribution & Contributors Block */}
              <footer className="border-t border-hairline pt-4 space-y-2 text-xs font-mono-tabular text-ink-secondary">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-ink">
                    <Scale className="w-3.5 h-3.5 text-accent-hi" />
                    <span>
                      Adapted from the Elite Dangerous Wiki under{" "}
                      <strong>{article.license}</strong>
                    </span>
                  </span>
                  <a
                    href={article.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent-hi hover:underline inline-flex items-center gap-1"
                  >
                    <span>Original Wiki Page</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                {article.contributors.length > 0 && (
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setShowAllContributors((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-micro uppercase text-ink-tertiary hover:text-ink cursor-pointer"
                    >
                      <Users className="w-3 h-3" />
                      <span>
                        Wiki Contributors ({article.contributors.length})
                      </span>
                      {showAllContributors ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                    <div className="text-micro text-ink-tertiary leading-relaxed">
                      {(showAllContributors
                        ? article.contributors
                        : article.contributors.slice(0, 12)
                      ).join(", ")}
                      {!showAllContributors && article.contributors.length > 12
                        ? ` + ${article.contributors.length - 12} more`
                        : ""}
                    </div>
                  </div>
                )}
              </footer>
            </article>
          )}
        </section>

        {/* Right Connected Wikilinks & Section TOC Rail */}
        {article && (
          <aside className="hidden xl:flex w-72 border-l border-hairline bg-surface-inset flex-col overflow-y-auto shrink-0 p-4 space-y-5 font-mono-tabular">
            {sectionHeadings.length > 0 && (
              <div className="space-y-1.5 border-b border-hairline pb-4">
                <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                  Contents ({sectionHeadings.length})
                </div>
                <nav className="space-y-0.5">
                  {sectionHeadings.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        document
                          .getElementById(h.id)
                          ?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className={`w-full text-left py-1 text-caption text-ink-secondary hover:text-accent-hi truncate cursor-pointer ${
                        h.level >= 3 ? "pl-3 text-micro" : ""
                      }`}
                    >
                      {h.text}
                    </button>
                  ))}
                </nav>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-accent-hi" />
                <span>Linked Topics ({article.outboundLinks.length})</span>
              </div>
              {article.outboundLinks.length === 0 ? (
                <div className="text-micro text-ink-tertiary">No linked articles.</div>
              ) : (
                <div className="space-y-1">
                  {article.outboundLinks.slice(0, 24).map((lnk) => (
                    <button
                      key={lnk.slug}
                      type="button"
                      onClick={() => jumpToArticle(lnk.slug)}
                      className="w-full text-left px-2 py-1 text-caption text-ink-secondary hover:text-accent-hi hover:bg-surface-hover flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="truncate">{lnk.title}</span>
                      <span className="text-micro text-ink-tertiary shrink-0 truncate max-w-[90px]">
                        {lnk.category}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-hairline pt-4 space-y-2">
              <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                Referenced By ({article.inboundLinks.length})
              </div>
              {article.inboundLinks.length === 0 ? (
                <div className="text-micro text-ink-tertiary">No backlinks indexed.</div>
              ) : (
                <div className="space-y-1">
                  {article.inboundLinks.slice(0, 20).map((lnk) => (
                    <button
                      key={lnk.slug}
                      type="button"
                      onClick={() => jumpToArticle(lnk.slug)}
                      className="w-full text-left px-2 py-1 text-caption text-ink-secondary hover:text-accent-hi hover:bg-surface-hover truncate cursor-pointer"
                    >
                      {lnk.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
