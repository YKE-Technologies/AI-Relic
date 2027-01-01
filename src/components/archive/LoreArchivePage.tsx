import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  Clock,
  Copy,
  Database,
  FileText,
  Layers,
  Newspaper,
  Radio,
  Search,
  Send,
  Trophy,
  Radar,
} from "lucide-react";
import { searchLoreCrossRef } from "../../lib/ipc";
import { shareOpsCardToComms } from "../../lib/comms/shareCard";
import { useBridgeSubTab } from "../../lib/bridge/useBridgeSubTab";
import { usePersistedSubTab } from "../../lib/shell/subTabMemory";
import { evaluateConstructionPlan } from "../../lib/trailblazers/planner";
import { useAppStore } from "../../store/appStore";
import type { CrossRefHit, CrossRefSearchResult } from "../../lib/types";

const TimelineView = lazy(() =>
  import("./TimelineView").then((m) => ({ default: m.TimelineView }))
);
const FieldLogsView = lazy(() =>
  import("./FieldLogsView").then((m) => ({ default: m.FieldLogsView }))
);
const GalnetPage = lazy(() =>
  import("./GalnetPage").then((m) => ({ default: m.GalnetPage }))
);
const TouristBeaconsPage = lazy(() =>
  import("./TouristBeaconsPage").then((m) => ({ default: m.TouristBeaconsPage }))
);
const CodexPage = lazy(() =>
  import("./CodexPage").then((m) => ({ default: m.CodexPage }))
);
const NpcEncountersTab = lazy(() =>
  import("./NpcEncountersTab").then((m) => ({ default: m.NpcEncountersTab }))
);
const FieldManualTab = lazy(() =>
  import("../construction/FieldManualTab").then((m) => ({
    default: m.FieldManualTab,
  }))
);

type ArchiveSubTab =
  | "timeline"
  | "crossref"
  | "field_logs"
  | "galnet"
  | "beacons"
  | "codex"
  | "npc_encounters"
  | "field_manual";
const ARCHIVE_TABS: readonly ArchiveSubTab[] = [
  "timeline",
  "crossref",
  "field_logs",
  "galnet",
  "beacons",
  "codex",
  "npc_encounters",
  "field_manual",
];
type SourceFilter =
  | "all"
  | "wiki"
  | "codex"
  | "galnet"
  | "beacon"
  | "field_log"
  | "cg"
  | "registry";

const QUICK_TOPICS = [
  "Thargoid",
  "Guardian",
  "Aegis",
  "Azimuth",
  "Colonia",
  "Raxxla",
  "Dark Wheel",
  "Jameson",
  "Brewer",
  "Achenar",
  "HIP 88323",
];

function sourceBadge(src: CrossRefHit["source"]): {
  label: string;
  color: string;
  border: string;
} {
  switch (src) {
    case "codex":
      return {
        label: "CODEX",
        color: "text-accent-hi",
        border: "border-accent/50 bg-accent/12",
      };
    case "galnet":
      return {
        label: "GALNET",
        color: "text-status-active",
        border: "border-status-active/50 bg-status-active/12",
      };
    case "beacon":
      return {
        label: "BEACON",
        color: "text-status-complete",
        border: "border-status-complete/50 bg-status-complete/12",
      };
    case "field_log":
      return {
        label: "FIELD LOG",
        color: "text-accent-hi",
        border: "border-accent-hi/50 bg-accent-hi/12",
      };
    case "cg":
      return {
        label: "COMM GOAL",
        color: "text-status-warning",
        border: "border-status-critical/50 bg-status-critical/12",
      };
    case "registry":
      return {
        label: "REGISTRY",
        color: "text-accent-hi",
        border: "border-accent-hi/50 bg-accent-hi/12",
      };
    case "wiki":
      return {
        label: "WIKI",
        color: "text-status-complete",
        border: "border-status-complete/50 bg-status-complete/12",
      };
  }
}

export function LoreArchivePage() {
  const catalog = useAppStore((s) => s.catalog);
  const snapshot = useAppStore((s) => s.snapshot);
  const ledger = useMemo(() => {
    if (!catalog) return null;
    return evaluateConstructionPlan(
      snapshot?.plans ?? [],
      catalog,
      snapshot?.bodies ?? []
    );
  }, [snapshot?.plans, snapshot?.bodies, catalog]);

  const [subTab, setSubTab] = usePersistedSubTab<ArchiveSubTab>(
    "archive",
    "crossref",
    ARCHIVE_TABS
  );
  useBridgeSubTab("archive", ARCHIVE_TABS, subTab, setSubTab);
  const [query, setQuery] = useState("Colonia");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [result, setResult] = useState<CrossRefSearchResult | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedCite, setCopiedCite] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void searchLoreCrossRef(query, 80)
        .then((res) => {
          if (cancelled) return;
          setResult(res);
          setSelectedId((prev) =>
            prev && res.hits.some((h) => h.id === prev)
              ? prev
              : res.hits[0]?.id ?? null
          );
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const visibleHits = useMemo(() => {
    const hits = result?.hits ?? [];
    if (sourceFilter === "all") return hits;
    return hits.filter((h) => h.source === sourceFilter);
  }, [result, sourceFilter]);

  const active =
    visibleHits.find((h) => h.id === selectedId) ?? visibleHits[0] ?? null;

  // Cross-modal peers: hits from the OTHER three sources for the same query
  const crossModalPeers = useMemo(() => {
    if (!active || !result) return [];
    const bySource: Record<string, CrossRefHit[]> = {
      wiki: [],
      codex: [],
      galnet: [],
      beacon: [],
      field_log: [],
      cg: [],
      registry: [],
    };
    for (const h of result.hits) {
      if (h.id !== active.id && h.source !== active.source && bySource[h.source]) {
        if (bySource[h.source].length < 3) {
          bySource[h.source].push(h);
        }
      }
    }
    return [
      ...bySource.wiki,
      ...bySource.codex,
      ...bySource.field_log,
      ...bySource.beacon,
      ...bySource.cg,
      ...bySource.galnet,
      ...bySource.registry,
    ];
  }, [active, result]);

  const totalMatches =
    (result?.wikiCount ?? 0) +
    (result?.codexCount ?? 0) +
    (result?.galnetCount ?? 0) +
    (result?.beaconCount ?? 0) +
    (result?.fieldLogCount ?? 0) +
    (result?.cgCount ?? 0) +
    (result?.registryCount ?? 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Unified Lore Archive Sub-Tab Strip (keeps NavRail clean) */}
      <div className="px-5 py-2 border-b border-hairline bg-surface-inset flex flex-wrap items-center justify-between gap-2 shrink-0 font-mono-tabular text-caption">
        <div className="inline-flex border border-hairline">
          {(
            [
              ["timeline", "Timeline (2026–3312)", Clock],
              ["crossref", "Cross-Reference", Layers],
              ["field_logs", "Field Logs", FileText],
              ["galnet", "GalNet", Newspaper],
              ["beacons", "Tourist Beacons", Radio],
              ["codex", "Codex", BookOpen],
              ["npc_encounters", "NPC Encounters", Radar],
              ["field_manual", "Field Manual", FileText],
            ] as const
          ).map(([id, label, Icon], idx) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer ${
                idx > 0 ? "border-l border-hairline" : ""
              } ${
                subTab === id
                  ? "bg-accent/20 text-ink"
                  : "bg-surface-canvas text-ink-secondary hover:text-ink"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <span className="text-micro uppercase tracking-[0.14em] text-ink-tertiary">
          Galactic Archive Hub · Codex · GalNet · Beacons · Registry
        </span>
      </div>

      {subTab !== "crossref" ? (
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center text-xs font-mono-tabular text-ink-secondary">
              LOADING ARCHIVE MODULE...
            </div>
          }
        >
          {subTab === "timeline" && <TimelineView />}
          {subTab === "field_logs" && <FieldLogsView />}
          {subTab === "galnet" && <GalnetPage />}
          {subTab === "beacons" && <TouristBeaconsPage />}
          {subTab === "codex" && <CodexPage />}
          {subTab === "npc_encounters" && <NpcEncountersTab />}
          {subTab === "field_manual" && (
            <div className="flex-1 min-h-0 overflow-y-auto relic-page-pad">
              <div className="max-w-[1680px] mx-auto w-full">
                <FieldManualTab catalog={catalog} ledger={ledger} />
              </div>
            </div>
          )}
        </Suspense>
      ) : (
      <>
      {/* Header + Cross-Modal Search + Source Toggles */}
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-accent-hi shrink-0" />
              <span>Combined Lore Archive</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {loading ? "Searching..." : `${totalMatches} cross-modal matches`}
              </span>
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Cross-reference Codex Knowledge Base, GalNet (3301–3312), Tourist Beacons, and Galactic Registry simultaneously.
            </p>
          </div>

          <div className="relative font-mono-tabular">
            <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cross-reference any person, system, faction, or event..."
              className="w-72 sm:w-96 pl-8 pr-3 py-1.5 bg-surface-canvas border border-accent/60 text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent-hi"
            />
          </div>
        </div>

        {/* Source Filter Pills + Quick Lore Probes */}
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro">
          <div className="flex flex-wrap items-center gap-1.5 uppercase">
            {(
              [
                ["all", "All", totalMatches, Layers],
                ["wiki", "Encyclopedia", result?.wikiCount ?? 0, BookOpen],
                ["codex", "Codex", result?.codexCount ?? 0, BookOpen],
                ["field_log", "Field Logs", result?.fieldLogCount ?? 0, FileText],
                ["beacon", "Beacons", result?.beaconCount ?? 0, Radio],
                ["cg", "CGs", result?.cgCount ?? 0, Trophy],
                ["galnet", "GalNet", result?.galnetCount ?? 0, Newspaper],
                ["registry", "Registry", result?.registryCount ?? 0, Database],
              ] as const
            ).map(([key, label, cnt, Icon]) => {
              const isActive = sourceFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSourceFilter(key)}
                  className={`px-2.5 py-1 border inline-flex items-center gap-1.5 cursor-pointer ${
                    isActive
                      ? "border-accent bg-accent/18 text-ink"
                      : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                  <span className="text-ink-tertiary">{cnt}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <span className="text-ink-tertiary uppercase mr-1">Probes:</span>
            {QUICK_TOPICS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setQuery(t)}
                className={`px-2 py-0.5 border cursor-pointer ${
                  query.toLowerCase() === t.toLowerCase()
                    ? "border-status-complete bg-status-complete/15 text-status-complete"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* 3-Column Cross-Modal Explorer */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Unified Results */}
        <aside className="w-72 sm:w-80 xl:w-96 border-r border-hairline bg-surface-inset/90 overflow-y-auto shrink-0 divide-y divide-hairline">
          {visibleHits.length === 0 ? (
            <div className="p-5 text-xs font-mono-tabular text-ink-tertiary">
              No cross-modal records matched "{query}".
            </div>
          ) : (
            visibleHits.map((h) => {
              const badge = sourceBadge(h.source);
              const isSelected = active?.id === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setSelectedId(h.id)}
                  className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-accent/14 border-l-2 border-accent"
                      : "hover:bg-surface-panel/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular uppercase">
                    <span className={`px-1.5 py-0.2 border ${badge.border} ${badge.color}`}>
                      {badge.label}
                    </span>
                    <span className="text-ink-tertiary truncate">{h.dateOrMeta}</span>
                  </div>
                  <div className="text-xs font-medium text-ink mt-1 line-clamp-2">
                    {h.title}
                  </div>
                  <div className="text-micro font-mono-tabular text-ink-secondary truncate mt-0.5">
                    {h.subtitle}
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Center + Right Cross-Modal Stage */}
        <div className="flex-1 min-w-0 flex flex-col xl:flex-row overflow-y-auto xl:overflow-hidden hud-grid-bg">
          {/* Primary Record Card (Dynamic Height) */}
          <section className="flex-1 min-w-0 xl:overflow-y-auto p-5 lg:p-6">
            {active ? (
              (() => {
                const badge = sourceBadge(active.source);
                return (
                  <article className="flex flex-col bg-surface-panel/92 border border-line-strong shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                    <div className="px-5 py-3 border-b border-hairline bg-surface-elevated/90 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro uppercase tracking-[0.14em]">
                      <span className={`${badge.color} truncate`}>{active.subtitle}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          title="Copy formatted citation"
                          onClick={() => {
                            const cite = `[${badge.label}] ${active.title} (${active.subtitle})\n${active.body.slice(0, 280)}${active.body.length > 280 ? "..." : ""}`;
                            void navigator.clipboard.writeText(cite);
                            setCopiedCite(true);
                            window.setTimeout(() => setCopiedCite(false), 1600);
                          }}
                          className="px-2 py-0.5 border border-line-strong bg-surface-canvas text-ink-secondary hover:text-ink hover:border-status-complete inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          {copiedCite ? (
                            <>
                              <Check className="w-3 h-3 text-status-complete shrink-0" />
                              <span className="text-status-complete">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 shrink-0" />
                              <span>Cite</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          title="Share dossier card to #colony-ops"
                          onClick={() =>
                            void shareOpsCardToComms({
                              roomId: "channel:colony-ops",
                              tag: badge.label,
                              title: active.title,
                              summary: `${active.subtitle} — ${active.body.slice(0, 180)}${active.body.length > 180 ? "..." : ""}`,
                              jumpView: "archive",
                            })
                          }
                          className="px-2 py-0.5 border border-accent/50 bg-accent/12 text-accent-hi hover:bg-accent/25 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Send className="w-3 h-3 shrink-0" />
                          <span>Share</span>
                        </button>
                        <span className={`px-2 py-0.5 border whitespace-nowrap ${badge.border} ${badge.color}`}>
                          {badge.label}
                        </span>
                      </div>
                    </div>
                    <div className="px-6 py-5 border-b border-hairline/80">
                      <h2 className="text-xl font-display font-semibold text-ink tracking-wide">
                        {active.title}
                      </h2>
                    </div>
                    <div className="p-6 text-body leading-7 text-ink whitespace-pre-wrap relic-prose">
                      {active.source === "beacon"
                        ? active.body.replace(/\s*\/\s*/g, "\n\n")
                        : active.body}
                    </div>
                  </article>
                );
              })()
            ) : (
              <div className="p-6 border border-hairline bg-surface-panel/90 text-xs font-mono-tabular text-ink-secondary">
                Enter a topic above to cross-reference across Codex, GalNet, Tourist Beacons, and Registry.
              </div>
            )}
          </section>

          {/* Right Cross-Modal Associations Rail */}
          <aside className="xl:w-80 2xl:w-96 border-t xl:border-t-0 xl:border-l border-hairline bg-surface-inset/90 p-4 space-y-4 shrink-0 xl:overflow-y-auto font-mono-tabular">
            <div className="border border-hairline bg-surface-panel p-3.5 space-y-2 text-caption">
              <div className="text-micro uppercase tracking-[0.14em] text-ink">
                Cross-Modal Footprint: "{query.trim() || "ALL"}"
              </div>
              <div className="flex justify-between text-ink-secondary">
                <span>Codex Knowledge Base</span>
                <span className="text-accent-hi">{result?.codexCount ?? 0}</span>
              </div>
              <div className="flex justify-between text-ink-secondary">
                <span>GalNet Dispatches</span>
                <span className="text-status-active">{result?.galnetCount ?? 0}</span>
              </div>
              <div className="flex justify-between text-ink-secondary">
                <span>Tourist Beacons</span>
                <span className="text-status-complete">{result?.beaconCount ?? 0}</span>
              </div>
              <div className="flex justify-between text-ink-secondary">
                <span>Galactic Registry</span>
                <span className="text-accent-hi">{result?.registryCount ?? 0}</span>
              </div>
            </div>

            {crossModalPeers.length > 0 && (
              <div className="border border-hairline bg-surface-panel p-3.5 space-y-2">
                <div className="text-micro uppercase tracking-[0.14em] text-status-complete">
                  Linked Across Other Archives
                </div>
                <div className="space-y-1.5">
                  {crossModalPeers.map((h) => {
                    const badge = sourceBadge(h.source);
                    return (
                      <button
                        key={h.id}
                        type="button"
                        onClick={() => {
                          setSourceFilter("all");
                          setSelectedId(h.id);
                        }}
                        className="w-full text-left p-2 border border-hairline bg-surface-canvas hover:border-accent cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-micro uppercase">
                          <span className={badge.color}>{badge.label}</span>
                          <span className="text-ink-tertiary truncate">
                            {h.dateOrMeta}
                          </span>
                        </div>
                        <div className="text-caption text-ink line-clamp-2 mt-0.5">
                          {h.title}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
