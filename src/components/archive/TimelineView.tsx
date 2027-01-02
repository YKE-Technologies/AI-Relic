import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  BookOpen,
  Box,
  Building2,
  Check,
  Clock,
  Compass,
  Copy,
  FileText,
  Layers,
  Search,
  Send,
  User,
  X,
} from "lucide-react";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import {
  getLoreSourceRecord,
  listTimelineEvents,
  searchLoreCrossRef,
} from "../../lib/ipc";
import { parseLoreBlocks } from "../../lib/archive/formatLoreText";
import { sliceFocusedWindow } from "../../lib/archive/timelineTrack";
import { HorizontalTimelineTrack } from "./HorizontalTimelineTrack";
import { shareOpsCardToComms } from "../../lib/comms/shareCard";
import type {
  CrossRefHit,
  CrossRefSearchResult,
  TimelineEvent,
} from "../../lib/types";

type SigFilter = "all" | "major_era" | "arc_milestone";
type LaneKey =
  | "milestone"
  | "galnet"
  | "cg"
  | "field_log"
  | "beacon"
  | "registry"
  | "codex"
  | "wiki";

const QUICK_TOPICS = [
  "Thargoid",
  "Guardian",
  "Aegis",
  "Azimuth",
  "Colonia",
  "Raxxla",
  "Jameson",
  "Brewer",
  "HIP 88323",
];

const LANE_META: Record<LaneKey, { label: string; badgeClass: string; dotClass: string }> = {
  milestone: {
    label: "Milestones",
    badgeClass: "border-accent/55 bg-accent/15 text-accent-hi",
    dotClass: "bg-accent",
  },
  galnet: {
    label: "GalNet",
    badgeClass: "border-status-active/55 bg-status-active/12 text-status-active",
    dotClass: "bg-status-active",
  },
  cg: {
    label: "Comm Goals",
    badgeClass: "border-status-critical/55 bg-status-critical/12 text-status-warning",
    dotClass: "bg-status-warning",
  },
  field_log: {
    label: "Field Logs",
    badgeClass: "border-accent-hi/55 bg-accent-hi/12 text-accent-hi",
    dotClass: "bg-accent-hi",
  },
  beacon: {
    label: "Beacons",
    badgeClass: "border-status-complete/55 bg-status-complete/12 text-status-complete",
    dotClass: "bg-status-complete",
  },
  registry: {
    label: "Registry",
    badgeClass: "border-line-strong bg-surface-elevated text-ink",
    dotClass: "bg-ink-secondary",
  },
  codex: {
    label: "Codex",
    badgeClass: "border-accent/45 bg-accent/10 text-accent-hi",
    dotClass: "bg-accent-hi",
  },
  wiki: {
    label: "Encyclopedia",
    badgeClass: "border-status-complete/45 bg-status-complete/10 text-status-complete",
    dotClass: "bg-status-complete",
  },
};

export interface UnifiedSpineEntry {
  key: string;
  lane: LaneKey;
  year: number;
  dateLabel: string;
  title: string;
  summary: string;
  era?: string;
  milestone?: TimelineEvent;
  crossRef?: CrossRefHit;
}

export function extractGalacticYearFromMeta(text: string | null | undefined): number | null {
  if (!text) return null;
  const matches = text.match(/\b(20\d{2}|21\d{2}|22\d{2}|2[3-9]\d{2}|3[0-3]\d{2})\b/g);
  if (!matches || matches.length === 0) return null;
  const yr = Number.parseInt(matches[matches.length - 1], 10);
  return Number.isFinite(yr) && yr >= 2020 && yr <= 3325 ? yr : null;
}

function sigBadge(sig: string): { label: string; dot: string; pill: string } {
  if (sig === "major_era") {
    return {
      label: "MAJOR ERA",
      dot: "bg-status-warning",
      pill: "border-status-critical/60 bg-status-critical/15 text-status-warning",
    };
  }
  if (sig === "arc_milestone") {
    return {
      label: "ARC MILESTONE",
      dot: "bg-accent",
      pill: "border-accent/50 bg-accent/15 text-accent-hi",
    };
  }
  return {
    label: "NOTABLE",
    dot: "bg-status-complete",
    pill: "border-status-complete/40 bg-status-complete/10 text-status-complete",
  };
}

export function TimelineView() {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [query, setQuery] = useState("");
  const [activeEra, setActiveEra] = useState<string>("ALL");
  const [showAllInList, setShowAllInList] = useState(false);
  const [sigFilter, setSigFilter] = useState<SigFilter>("all");
  const [entityFilter, setEntityFilter] = useState<string | null>(null);
  const [newestFirst, setNewestFirst] = useState(false);
  const [enabledLanes, setEnabledLanes] = useState<Set<LaneKey>>(
    () =>
      new Set<LaneKey>([
        "milestone",
        "galnet",
        "cg",
        "field_log",
        "beacon",
        "registry",
        "codex",
        "wiki",
      ])
  );

  // Unified cross-reference query result across all 7 archive tables
  const [crossRefResult, setCrossRefResult] = useState<CrossRefSearchResult | null>(null);
  const [searchingCrossRef, setSearchingCrossRef] = useState(false);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedEvergreen, setSelectedEvergreen] = useState<CrossRefHit | null>(null);
  const [loadedSources, setLoadedSources] = useState<CrossRefHit[]>([]);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [copiedCite, setCopiedCite] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    void listTimelineEvents()
      .then((rows) => {
        setEvents(rows);
        setLoadErr(null);
        if (rows.length > 0) setSelectedKey(`ms:${rows[0].eventId}`);
      })
      .catch((err) => {
        logSilentError("timeline:listTimelineEvents", err);
        setLoadErr("Couldn't load timeline events.");
      });
  }, []);

  // Debounced unified Cross-Ref FTS query whenever user enters a search term or entity filter
  const effectiveSearchTerm = (entityFilter ?? query).trim();
  useEffect(() => {
    if (effectiveSearchTerm.length < 2) {
      setCrossRefResult(null);
      setSearchingCrossRef(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearchingCrossRef(true);
      void searchLoreCrossRef(effectiveSearchTerm, 40)
        .then((res) => {
          if (!cancelled) setCrossRefResult(res);
        })
        .catch((err) => {
          logSilentError("timeline:searchLoreCrossRef", err);
        })
        .finally(() => {
          if (!cancelled) setSearchingCrossRef(false);
        });
    }, 170);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [effectiveSearchTerm]);

  const toggleLane = (lane: LaneKey) => {
    setEnabledLanes((prev) => {
      const next = new Set(prev);
      if (next.has(lane)) {
        if (next.size > 1) next.delete(lane);
      } else {
        next.add(lane);
      }
      return next;
    });
  };

  const eraOptions = useMemo(() => {
    const order: string[] = [];
    const counts = new Map<string, number>();
    for (const ev of events) {
      if (!counts.has(ev.era)) order.push(ev.era);
      counts.set(ev.era, (counts.get(ev.era) ?? 0) + 1);
    }
    return [
      ["ALL", events.length] as const,
      ...order.map((e) => [e, counts.get(e) ?? 0] as const),
    ];
  }, [events]);

  const maxEraCount = useMemo(
    () => Math.max(1, ...eraOptions.slice(1).map(([, c]) => c)),
    [eraOptions]
  );

  // Split cross-ref hits into DATED (plotted onto chronological spine) vs EVERGREEN (Codex/Wiki/undated reference)
  const { datedCrossRefs, evergreenHits } = useMemo(() => {
    const dated: UnifiedSpineEntry[] = [];
    const evergreen: CrossRefHit[] = [];
    if (!crossRefResult) return { datedCrossRefs: dated, evergreenHits: evergreen };
    for (const hit of crossRefResult.hits) {
      const lane = hit.source as LaneKey;
      if (!enabledLanes.has(lane)) continue;
      if (lane === "codex" || lane === "wiki") {
        evergreen.push(hit);
        continue;
      }
      const yr =
        extractGalacticYearFromMeta(hit.dateOrMeta) ??
        extractGalacticYearFromMeta(hit.subtitle) ??
        extractGalacticYearFromMeta(hit.title);
      if (yr !== null) {
        dated.push({
          key: `xr:${hit.id}`,
          lane,
          year: yr,
          dateLabel: hit.dateOrMeta || String(yr),
          title: hit.title,
          summary: hit.body.slice(0, 220),
          crossRef: hit,
        });
      } else {
        evergreen.push(hit);
      }
    }
    return { datedCrossRefs: dated, evergreenHits: evergreen };
  }, [crossRefResult, enabledLanes]);

  // Unified chronological spine: filtered milestones + dated cross-ref hits
  const spineEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const ef = entityFilter?.toLowerCase() ?? null;
    const merged: UnifiedSpineEntry[] = [];

    if (enabledLanes.has("milestone")) {
      for (const ev of events) {
        if (activeEra !== "ALL" && ev.era !== activeEra) continue;
        if (sigFilter === "major_era" && ev.significance !== "major_era") continue;
        if (
          sigFilter === "arc_milestone" &&
          ev.significance !== "major_era" &&
          ev.significance !== "arc_milestone"
        ) {
          continue;
        }
        if (ef) {
          const allEnts = [
            ...ev.entities.persons,
            ...ev.entities.orgs,
            ...ev.entities.systems,
            ...ev.entities.artifacts,
          ].map((x) => x.toLowerCase());
          if (!allEnts.includes(ef)) continue;
        }
        if (q) {
          const hay = `${ev.title} ${ev.summary} ${ev.dateLabel} ${ev.yearStart}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        merged.push({
          key: `ms:${ev.eventId}`,
          lane: "milestone",
          year: ev.yearStart,
          dateLabel: ev.dateLabel,
          title: ev.title,
          summary: ev.summary,
          era: ev.era,
          milestone: ev,
        });
      }
    }

    if (activeEra === "ALL") {
      merged.push(...datedCrossRefs);
    }

    merged.sort((a, b) =>
      newestFirst ? b.year - a.year : a.year - b.year
    );
    return merged;
  }, [events, datedCrossRefs, enabledLanes, activeEra, sigFilter, entityFilter, query, newestFirst]);

  const activeSpine = useMemo(() => {
    if (spineEntries.length === 0) return null;
    return spineEntries.find((s) => s.key === selectedKey) ?? spineEntries[0];
  }, [spineEntries, selectedKey]);

  // Load linked verbatim primary sources when a Milestone is selected
  useEffect(() => {
    let cancelled = false;
    setLoadedSources([]);
    setExpandedSourceId(null);
    const ms = activeSpine?.milestone;
    if (!ms || ms.sources.length === 0) return;
    void Promise.all(ms.sources.map((ref) => getLoreSourceRecord(ref))).then((res) => {
      if (cancelled) return;
      const valid = res.filter((r): r is CrossRefHit => r !== null);
      setLoadedSources(valid);
      if (valid.length > 0) setExpandedSourceId(valid[0].id);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSpine]);

  const handleCopyCitation = (title: string, meta: string, body: string) => {
    void navigator.clipboard.writeText(`${title} (${meta})\n\n${body}`);
    setCopiedCite(true);
    window.setTimeout(() => setCopiedCite(false), 1500);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Unified Omni-Search Header + Era Scrubber Strip */}
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-accent-hi shrink-0" />
              <span>Unified Timeline &amp; Cross-Reference</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {spineEntries.length} dated
                {evergreenHits.length > 0 ? ` · ${evergreenHits.length} evergreen` : ""}
              </span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedEvergreen(null);
                }}
                placeholder="Cross-ref all archives (2026-3312)..."
                className="w-60 sm:w-80 pl-8 pr-7 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setSelectedEvergreen(null);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-tertiary hover:text-ink cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={sigFilter}
              onChange={(e) => setSigFilter(e.target.value as SigFilter)}
              className="px-2 py-1.5 bg-surface-canvas border border-hairline text-caption text-ink focus:outline-none focus:border-accent"
            >
              <option value="all">All Milestones</option>
              <option value="arc_milestone">Major + Arc</option>
              <option value="major_era">Major Eras Only</option>
            </select>

            <button
              type="button"
              onClick={() => setNewestFirst((v) => !v)}
              className="px-2.5 py-1.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-accent-hi hover:border-accent inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowUpDown className="w-3 h-3" />
              <span>{newestFirst ? "3312 -> 2026" : "2026 -> 3312"}</span>
            </button>
          </div>
        </div>

        {/* Multi-Lane Source Toggles + Quick Topic Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro">
          <div className="flex flex-wrap items-center gap-1 uppercase">
            <span className="text-ink-tertiary mr-1 inline-flex items-center gap-1">
              <Layers className="w-3 h-3" />
              <span>Lanes:</span>
            </span>
            {(Object.keys(LANE_META) as LaneKey[]).map((lane) => {
              const active = enabledLanes.has(lane);
              const count =
                lane === "milestone"
                  ? events.length
                  : lane === "galnet"
                    ? crossRefResult?.galnetCount
                    : lane === "cg"
                      ? crossRefResult?.cgCount
                      : lane === "field_log"
                        ? crossRefResult?.fieldLogCount
                        : lane === "beacon"
                          ? crossRefResult?.beaconCount
                          : lane === "codex"
                            ? crossRefResult?.codexCount
                            : lane === "wiki"
                              ? crossRefResult?.wikiCount
                              : crossRefResult?.registryCount;
              return (
                <button
                  key={lane}
                  type="button"
                  onClick={() => toggleLane(lane)}
                  className={`px-2 py-0.5 border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? LANE_META[lane].badgeClass
                      : "border-hairline bg-surface-canvas text-ink-tertiary opacity-60 hover:opacity-100"
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${LANE_META[lane].dotClass}`} />
                  <span>{LANE_META[lane].label}</span>
                  {typeof count === "number" && count > 0 && (
                    <span className="opacity-75">{count}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {QUICK_TOPICS.map((topic) => (
              <button
                key={topic}
                type="button"
                onClick={() => {
                  setQuery(topic);
                  setActiveEra("ALL");
                  setEntityFilter(null);
                  setSelectedEvergreen(null);
                }}
                className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/50 cursor-pointer"
              >
                {topic}
              </button>
            ))}
          </div>
        </div>

        {/* Horizontal Era Scrubber Bar */}
        <div className="flex items-stretch gap-1 overflow-x-auto pb-0.5 font-mono-tabular text-micro uppercase">
          {eraOptions.map(([era, count]) => {
            const isActive = activeEra === era;
            const fillPct = era === "ALL" ? 100 : Math.max(14, Math.round((count / maxEraCount) * 100));
            return (
              <button
                key={era}
                type="button"
                onClick={() => setActiveEra(era)}
                className={`px-2.5 py-1 border shrink-0 transition-colors cursor-pointer flex flex-col gap-1 min-w-[78px] text-left ${
                  isActive
                    ? "border-accent bg-accent/15 text-ink"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong"
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="truncate">{era}</span>
                  <span className="text-ink-tertiary">{count}</span>
                </div>
                <div className="w-full h-1 bg-surface-inset overflow-hidden">
                  <div
                    className={isActive ? "h-full bg-accent" : "h-full bg-ink-tertiary/45"}
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              </button>
            );
          })}
          {entityFilter && (
            <button
              type="button"
              onClick={() => setEntityFilter(null)}
              className="ml-auto px-2.5 py-1 border border-status-complete bg-status-complete/15 text-status-complete inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <span>ENTITY: {entityFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </header>

      {/* Plan 110: Interactive Horizontal Chronology Track above Split Dossier Stage */}
      <HorizontalTimelineTrack
        entries={spineEntries}
        activeKey={activeSpine?.key ?? null}
        onSelectKey={(key) => {
          setSelectedEvergreen(null);
          setSelectedKey(key);
        }}
        dotClassForLane={(lane) =>
          LANE_META[lane as LaneKey]?.dotClass ?? "bg-accent"
        }
      />

      {/* 2-Zone Chronological Stage: Focused Window List + Preserved Editorial Dossier */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: Compact Focused-Window List (replaces 343-item vertical marathon scroll) */}
        <section className="lg:w-[34%] xl:w-[32%] border-b lg:border-b-0 lg:border-r border-hairline bg-surface-inset/75 overflow-y-auto px-3.5 py-3 shrink-0">
          {searchingCrossRef && (
            <div className="mb-3 px-3 py-1.5 border border-accent/40 bg-accent/10 text-micro font-mono-tabular text-accent-hi uppercase">
              Plotting cross-archive matches for &quot;{effectiveSearchTerm}&quot;...
            </div>
          )}

          {spineEntries.length === 0 ? (
            <div
              className={`p-5 text-xs font-mono-tabular ${loadErr && events.length === 0 ? "text-status-warning" : "text-ink-tertiary"}`}
            >
              {loadErr && events.length === 0
                ? loadErr
                : "No dated events match the active search or era filter."}
            </div>
          ) : (() => {
            const activeIdx = spineEntries.findIndex((e) => e.key === activeSpine?.key);
            const windowSlice = showAllInList
              ? { items: spineEntries, startIndex: 0, endIndex: spineEntries.length - 1, total: spineEntries.length }
              : sliceFocusedWindow(spineEntries, activeIdx, 12);
            const showLaneBadge = enabledLanes.size > 1;
            return (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-hairline/70 text-micro font-mono-tabular text-ink-tertiary">
                  <span>
                    Focus Window {windowSlice.startIndex + 1}–{windowSlice.endIndex + 1} of {windowSlice.total}
                  </span>
                  {spineEntries.length > 25 && (
                    <button
                      type="button"
                      onClick={() => setShowAllInList((v) => !v)}
                      className="text-accent-hi hover:underline cursor-pointer"
                    >
                      {showAllInList ? "Focus Window" : "Show All"}
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {windowSlice.items.map((item) => {
                    const isSelected = !selectedEvergreen && activeSpine?.key === item.key;
                    const laneMeta = LANE_META[item.lane];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setSelectedEvergreen(null);
                          setSelectedKey(item.key);
                        }}
                        className={`w-full text-left px-3 py-2 border-l-2 transition-colors cursor-pointer ${
                          isSelected
                            ? "border-l-accent bg-accent/14 text-ink"
                            : "border-l-transparent hover:bg-surface-panel/80 text-ink-secondary hover:text-ink"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular uppercase">
                          <span className="text-accent-hi font-semibold truncate">
                            {item.dateLabel}
                          </span>
                          {showLaneBadge && (
                            <span className={`px-1 border shrink-0 ${laneMeta.badgeClass}`}>
                              {laneMeta.label}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-medium text-ink mt-0.5 line-clamp-2">
                          {item.title}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </section>

        {/* Right: Calm Editorial Event Dossier + Evergreen Reference Drawer */}
        <section className="flex-1 min-w-0 overflow-y-auto px-6 lg:px-10 py-6 space-y-6">
          {selectedEvergreen ? (
            <div className="max-w-[70ch] mx-auto space-y-5">
              <div className="flex items-center justify-between gap-2 font-mono-tabular text-micro uppercase border-b border-hairline pb-3">
                <span className="text-status-complete">
                  EVERGREEN REFERENCE // {selectedEvergreen.source.toUpperCase()}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedEvergreen(null)}
                  className="px-2 py-0.5 border border-hairline bg-surface-panel text-ink-secondary hover:text-ink cursor-pointer"
                >
                  Back to Spine Event
                </button>
              </div>
              <h2 className="text-2xl font-display font-semibold text-ink">
                {selectedEvergreen.title}
              </h2>
              <div className="text-caption font-mono-tabular text-ink-secondary">
                {selectedEvergreen.subtitle}
              </div>
              <div className="text-body leading-7 text-ink space-y-3.5 relic-prose whitespace-pre-wrap">
                {selectedEvergreen.body}
              </div>
            </div>
          ) : activeSpine?.milestone ? (
            <div className="max-w-[70ch] mx-auto space-y-6">
              <header className="border-b border-hairline pb-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro uppercase tracking-[0.14em]">
                  <span className="text-accent-hi">{activeSpine.milestone.era}</span>
                  <span
                    className={`px-2 py-0.5 border ${sigBadge(activeSpine.milestone.significance).pill}`}
                  >
                    {sigBadge(activeSpine.milestone.significance).label}
                  </span>
                </div>
                <div className="text-xs font-mono-tabular text-status-complete uppercase tracking-[0.14em]">
                  {activeSpine.milestone.dateLabel}
                </div>
                <h2 className="text-2xl font-display font-semibold text-ink">
                  {activeSpine.milestone.title}
                </h2>
              </header>

              <p className="text-body leading-7 text-ink">
                {activeSpine.milestone.summary}
              </p>

              {/* Clickable Entity Pills */}
              {(activeSpine.milestone.entities.persons.length > 0 ||
                activeSpine.milestone.entities.orgs.length > 0 ||
                activeSpine.milestone.entities.systems.length > 0 ||
                activeSpine.milestone.entities.artifacts.length > 0) && (
                <div className="pt-3 border-t border-hairline/70 flex flex-wrap gap-1.5 font-mono-tabular text-micro">
                  {activeSpine.milestone.entities.persons.map((p) => (
                    <button
                      key={`p-${p}`}
                      type="button"
                      onClick={() => setEntityFilter(p)}
                      className="px-2 py-0.5 border border-accent-hi/40 bg-accent/10 text-accent-hi hover:border-accent-hi inline-flex items-center gap-1 cursor-pointer"
                    >
                      <User className="w-3 h-3" />
                      <span>{p}</span>
                    </button>
                  ))}
                  {activeSpine.milestone.entities.orgs.map((o) => (
                    <button
                      key={`o-${o}`}
                      type="button"
                      onClick={() => setEntityFilter(o)}
                      className="px-2 py-0.5 border border-status-active/40 bg-status-active/10 text-status-active hover:border-status-active inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Building2 className="w-3 h-3" />
                      <span>{o}</span>
                    </button>
                  ))}
                  {activeSpine.milestone.entities.systems.map((s) => (
                    <button
                      key={`s-${s}`}
                      type="button"
                      onClick={() => setEntityFilter(s)}
                      className="px-2 py-0.5 border border-status-complete/40 bg-status-complete/10 text-status-complete hover:border-status-complete inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Compass className="w-3 h-3" />
                      <span>{s}</span>
                    </button>
                  ))}
                  {activeSpine.milestone.entities.artifacts.map((a) => (
                    <button
                      key={`a-${a}`}
                      type="button"
                      onClick={() => setEntityFilter(a)}
                      className="px-2 py-0.5 border border-accent-hi/40 bg-accent-hi/10 text-accent-hi hover:border-accent-hi inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Box className="w-3 h-3" />
                      <span>{a}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Primary Source Proof Drawers */}
              {loadedSources.length > 0 && (
                <div className="space-y-2.5 pt-2">
                  <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-secondary flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-accent-hi" />
                    <span>Primary Archive Sources ({loadedSources.length})</span>
                  </div>
                  {loadedSources.map((src) => {
                    const open = expandedSourceId === src.id;
                    return (
                      <div key={src.id} className="border border-hairline bg-surface-panel/85">
                        <button
                          type="button"
                          onClick={() => setExpandedSourceId(open ? null : src.id)}
                          className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-surface-hover cursor-pointer font-mono-tabular text-caption"
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <FileText className="w-3.5 h-3.5 text-accent-hi shrink-0" />
                            <span className="text-ink truncate">{src.title}</span>
                          </span>
                          <span className="text-micro text-ink-tertiary uppercase shrink-0">
                            {src.source} · {open ? "HIDE" : "READ"}
                          </span>
                        </button>
                        {open && (
                          <div className="px-5 py-4 border-t border-hairline text-body-sm leading-6 text-ink space-y-3">
                            {parseLoreBlocks(src.body, src.source).map((blk, bi) =>
                              blk.kind === "quote" ? (
                                <blockquote
                                  key={bi}
                                  className="border-l-2 border-accent/55 bg-surface-canvas/70 px-4 py-2.5 space-y-1 text-ink-secondary italic"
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
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeSpine?.crossRef ? (
            <div className="max-w-[70ch] mx-auto space-y-5">
              <header className="border-b border-hairline pb-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro uppercase">
                  <span className={`px-2 py-0.5 border ${LANE_META[activeSpine.lane].badgeClass}`}>
                    {LANE_META[activeSpine.lane].label} · {activeSpine.dateLabel}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyCitation(
                          activeSpine.crossRef!.title,
                          activeSpine.crossRef!.subtitle,
                          activeSpine.crossRef!.body
                        )
                      }
                      className="px-2 py-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedCite ? (
                        <Check className="w-3 h-3 text-status-complete" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedCite ? "Copied" : "Cite"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void shareOpsCardToComms({
                          tag: activeSpine.crossRef!.source,
                          title: activeSpine.crossRef!.title,
                          summary: `${activeSpine.crossRef!.subtitle} — ${activeSpine.crossRef!.body.slice(0, 320)}`,
                          jumpView: "timeline",
                        })
                      }
                      className="px-2 py-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-accent-hi inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3 h-3" />
                      <span>Comms</span>
                    </button>
                  </div>
                </div>
                <h2 className="text-2xl font-display font-semibold text-ink">
                  {activeSpine.crossRef.title}
                </h2>
                <div className="text-caption font-mono-tabular text-ink-secondary">
                  {activeSpine.crossRef.subtitle}
                </div>
              </header>
              <div className="text-body leading-7 text-ink space-y-3.5 relic-prose whitespace-pre-wrap">
                {activeSpine.crossRef.body}
              </div>
            </div>
          ) : (
            <div className="p-6 text-xs font-mono-tabular text-ink-secondary">
              Select an entry on the chronological spine to inspect its details and primary sources.
            </div>
          )}

          {/* Evergreen Reference Drawer (Undated Codex / Encyclopedia / Beacon matches for active search) */}
          {evergreenHits.length > 0 && (
            <div className="max-w-[70ch] mx-auto pt-6 border-t border-hairline space-y-3">
              <div className="flex items-center justify-between gap-2 font-mono-tabular text-micro uppercase tracking-[0.14em] text-status-complete">
                <span>
                  Evergreen Reference Matches ({evergreenHits.length}) for &quot;{effectiveSearchTerm}&quot;
                </span>
                <span className="text-ink-tertiary">Codex · Encyclopedia · Undated</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {evergreenHits.slice(0, 14).map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={() => setSelectedEvergreen(hit)}
                    className={`p-3 border text-left transition-colors cursor-pointer ${
                      selectedEvergreen?.id === hit.id
                        ? "border-status-complete bg-status-complete/12"
                        : "border-hairline bg-surface-panel/80 hover:border-line-strong"
                    }`}
                  >
                    <div className="text-micro font-mono-tabular uppercase text-status-complete">
                      {hit.source} · {hit.subtitle}
                    </div>
                    <div className="text-xs font-semibold text-ink truncate mt-0.5">
                      {hit.title}
                    </div>
                    <div className="text-caption text-ink-secondary line-clamp-2 mt-1">
                      {hit.body.slice(0, 110)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
