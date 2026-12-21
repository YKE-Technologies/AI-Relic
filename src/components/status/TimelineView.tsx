import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  BookOpen,
  Box,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  FileText,
  Search,
  User,
  X,
} from "lucide-react";
import { getLoreSourceRecord, listTimelineEvents } from "../../lib/ipc";
import type { CrossRefHit, TimelineEvent } from "../../lib/types";

type SigFilter = "all" | "major_era" | "arc_milestone";

function sigBadge(sig: string): { label: string; dot: string; pill: string } {
  if (sig === "major_era") {
    return {
      label: "MAJOR ERA",
      dot: "bg-[#F04E5E] shadow-[0_0_8px_rgba(240,78,94,0.7)]",
      pill: "border-[#D93848]/60 bg-[#D93848]/15 text-[#F04E5E]",
    };
  }
  if (sig === "arc_milestone") {
    return {
      label: "ARC MILESTONE",
      dot: "bg-[#3B9EFF]",
      pill: "border-[#3B9EFF]/50 bg-[#3B9EFF]/15 text-[#6CC6FF]",
    };
  }
  return {
    label: "NOTABLE",
    dot: "bg-[#4FB39A]",
    pill: "border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[#4FB39A]",
  };
}

export function TimelineView() {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeEra, setActiveEra] = useState<string>("ALL");
  const [sigFilter, setSigFilter] = useState<SigFilter>("all");
  const [entityFilter, setEntityFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [newestFirst, setNewestFirst] = useState(false);

  // Loaded primary source records for the active event
  const [loadedSources, setLoadedSources] = useState<CrossRefHit[]>([]);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);

  useEffect(() => {
    void listTimelineEvents()
      .then((rows) => {
        setEvents(rows);
        if (rows.length > 0) setSelectedId(rows[0].eventId);
      })
      .catch(() => {});
  }, []);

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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const ef = entityFilter?.toLowerCase() ?? null;
    const list = events.filter((ev) => {
      if (activeEra !== "ALL" && ev.era !== activeEra) return false;
      if (sigFilter === "major_era" && ev.significance !== "major_era") return false;
      if (
        sigFilter === "arc_milestone" &&
        ev.significance !== "major_era" &&
        ev.significance !== "arc_milestone"
      ) {
        return false;
      }
      if (ef) {
        const allEnts = [
          ...ev.entities.persons,
          ...ev.entities.orgs,
          ...ev.entities.systems,
          ...ev.entities.artifacts,
        ].map((x) => x.toLowerCase());
        if (!allEnts.includes(ef)) return false;
      }
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        ev.summary.toLowerCase().includes(q) ||
        ev.dateLabel.toLowerCase().includes(q) ||
        String(ev.yearStart).includes(q)
      );
    });
    return newestFirst ? [...list].reverse() : list;
  }, [events, activeEra, sigFilter, entityFilter, query, newestFirst]);

  const activeIdx = useMemo(() => {
    if (filtered.length === 0) return -1;
    const idx = filtered.findIndex((e) => e.eventId === selectedId);
    return idx >= 0 ? idx : 0;
  }, [filtered, selectedId]);

  const active = activeIdx >= 0 ? filtered[activeIdx] : null;

  useEffect(() => {
    let cancelled = false;
    setLoadedSources([]);
    setExpandedSourceId(null);
    if (!active || active.sources.length === 0) return;
    void Promise.all(active.sources.map((ref) => getLoreSourceRecord(ref))).then(
      (res) => {
        if (cancelled) return;
        const valid = res.filter((r): r is CrossRefHit => r !== null);
        setLoadedSources(valid);
        if (valid.length > 0) setExpandedSourceId(valid[0].id);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [active]);

  // Related timeline events sharing at least one entity with the active event
  const relatedEvents = useMemo(() => {
    if (!active) return [];
    const activeSet = new Set(
      [
        ...active.entities.persons,
        ...active.entities.orgs,
        ...active.entities.systems,
        ...active.entities.artifacts,
      ].map((x) => x.toLowerCase())
    );
    if (activeSet.size === 0) return [];
    return events
      .filter((ev) => {
        if (ev.eventId === active.eventId) return false;
        const ents = [
          ...ev.entities.persons,
          ...ev.entities.orgs,
          ...ev.entities.systems,
          ...ev.entities.artifacts,
        ];
        return ents.some((x) => activeSet.has(x.toLowerCase()));
      })
      .slice(0, 7);
  }, [events, active]);

  const stepEvent = (delta: number) => {
    if (filtered.length === 0) return;
    const next = (activeIdx + delta + filtered.length) % filtered.length;
    setSelectedId(filtered[next].eventId);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#07080B]">
      {/* Timeline Header + Era Pills + Significance & Entity Filters */}
      <header className="border-b border-[#262D3D] bg-[#11141C]/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-[#6CC6FF] shrink-0" />
              <span>Galactic History Timeline (2026–3312)</span>
              <span className="text-[10px] font-mono-tabular uppercase tracking-[0.14em] text-[#656E85]">
                · {filtered.length} / {events.length} events
              </span>
            </h1>
            <p className="text-xs text-[#9AA3B5] mt-0.5">
              Chronological spine from World War III to HIP 88323 Trailblazers, linked to primary Codex, Beacon, and GalNet records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#656E85] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter year, event, or summary..."
                className="w-52 sm:w-64 pl-8 pr-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-xs text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
              />
            </div>

            <select
              value={sigFilter}
              onChange={(e) => setSigFilter(e.target.value as SigFilter)}
              className="px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-[11px] text-[#E6E8EE] focus:outline-none focus:border-[#3B9EFF]"
            >
              <option value="all">Depth: All Events</option>
              <option value="arc_milestone">Depth: Major + Arc Milestones</option>
              <option value="major_era">Depth: Major Era Turning Points</option>
            </select>

            <button
              type="button"
              onClick={() => setNewestFirst((v) => !v)}
              className="px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[10px] uppercase text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowUpDown className="w-3 h-3" />
              <span>{newestFirst ? "3312 → 2026" : "2026 → 3312"}</span>
            </button>
          </div>
        </div>

        {/* Era Jump Pills + Active Entity Filter */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-[10px] uppercase">
          {eraOptions.map(([era, count]) => {
            const isActive = activeEra === era;
            return (
              <button
                key={era}
                type="button"
                onClick={() => setActiveEra(era)}
                className={`px-2.5 py-1 border transition-colors cursor-pointer ${
                  isActive
                    ? "border-[#3B9EFF] bg-[#3B9EFF]/18 text-[#EDF2FA]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#32394B]"
                }`}
              >
                <span>{era}</span>
                <span className="ml-1.5 text-[#5A6275]">{count}</span>
              </button>
            );
          })}

          {entityFilter && (
            <button
              type="button"
              onClick={() => setEntityFilter(null)}
              className="ml-auto px-2.5 py-1 border border-[#4FB39A] bg-[#4FB39A]/15 text-[#4FB39A] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>ENTITY: {entityFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </header>

      {/* 3-Column Chronological Spine / Story Card / Related Rail */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Vertical Timeline Spine */}
        <aside className="w-72 sm:w-80 xl:w-96 border-r border-[#242936] bg-[#0B0D12]/90 overflow-y-auto shrink-0 divide-y divide-[#1A202D]">
          {filtered.length === 0 ? (
            <div className="p-5 text-xs font-mono-tabular text-[#5A6275]">
              No timeline events match your current filters.
            </div>
          ) : (
            filtered.map((ev) => {
              const isSelected = active?.eventId === ev.eventId;
              const sb = sigBadge(ev.significance);
              return (
                <button
                  key={ev.eventId}
                  type="button"
                  onClick={() => setSelectedId(ev.eventId)}
                  className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer flex items-start gap-3 ${
                    isSelected
                      ? "bg-[#3B9EFF]/14 border-l-2 border-[#3B9EFF]"
                      : "hover:bg-[#131722]/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="pt-1.5 shrink-0">
                    <span className={`block w-2 h-2 rounded-full ${sb.dot}`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular uppercase">
                      <span className="text-[#6CC6FF] font-semibold">
                        {ev.dateLabel}
                      </span>
                      <span className="text-[#5A6275] text-[9px] truncate">
                        {sb.label}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-[#EDF2FA] mt-0.5 line-clamp-2">
                      {ev.title}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Center + Right Full-Bleed Event Stage */}
        <div className="flex-1 min-w-0 flex flex-col xl:flex-row overflow-y-auto xl:overflow-hidden hud-grid-bg">
          {/* Center Story Card + Expandable Primary Sources */}
          <section className="flex-1 min-w-0 xl:overflow-y-auto p-5 lg:p-6 space-y-4">
            {active ? (
              <>
                <article className="flex flex-col bg-[#101218]/92 border border-[#2B3345] shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                  <div className="px-5 py-3 border-b border-[#242936] bg-[#141822]/90 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px] uppercase tracking-[0.16em]">
                    <span className="text-[#6CC6FF]">{active.era}</span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 border ${sigBadge(active.significance).pill}`}
                      >
                        {sigBadge(active.significance).label}
                      </span>
                      <button
                        type="button"
                        onClick={() => stepEvent(-1)}
                        title="Previous event"
                        className="p-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#3B9EFF] cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[10px] text-[#5A6275] px-1">
                        {activeIdx + 1}/{filtered.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => stepEvent(1)}
                        title="Next event"
                        className="p-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#3B9EFF] cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="px-6 py-5 border-b border-[#242936]/80 space-y-1">
                    <div className="text-xs font-mono-tabular text-[#4FB39A] uppercase tracking-[0.16em]">
                      {active.dateLabel}
                    </div>
                    <h2 className="text-xl font-display font-semibold text-[#EDF2FA] tracking-wide">
                      {active.title}
                    </h2>
                  </div>

                  <div className="p-6 text-[13.5px] leading-7 text-[#D4DAE6]">
                    {active.summary}
                  </div>

                  {/* 4-Bucket Clickable Entity Pills (Filter Timeline On Click) */}
                  {(active.entities.persons.length > 0 ||
                    active.entities.orgs.length > 0 ||
                    active.entities.systems.length > 0 ||
                    active.entities.artifacts.length > 0) && (
                    <div className="px-6 pb-5 pt-3 border-t border-[#242936]/70 flex flex-wrap gap-2 font-mono-tabular text-[10px]">
                      {active.entities.persons.map((p) => (
                        <button
                          key={`p-${p}`}
                          type="button"
                          onClick={() => setEntityFilter(p)}
                          className="px-2 py-0.5 border border-[#6CC6FF]/40 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:border-[#6CC6FF] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <User className="w-3 h-3" />
                          <span>{p}</span>
                        </button>
                      ))}
                      {active.entities.orgs.map((o) => (
                        <button
                          key={`o-${o}`}
                          type="button"
                          onClick={() => setEntityFilter(o)}
                          className="px-2 py-0.5 border border-[#D99B38]/40 bg-[#D99B38]/10 text-[#F0B44C] hover:border-[#F0B44C] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Building2 className="w-3 h-3" />
                          <span>{o}</span>
                        </button>
                      ))}
                      {active.entities.systems.map((s) => (
                        <button
                          key={`s-${s}`}
                          type="button"
                          onClick={() => setEntityFilter(s)}
                          className="px-2 py-0.5 border border-[#4FB39A]/40 bg-[#4FB39A]/10 text-[#4FB39A] hover:border-[#4FB39A] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Compass className="w-3 h-3" />
                          <span>{s}</span>
                        </button>
                      ))}
                      {active.entities.artifacts.map((a) => (
                        <button
                          key={`a-${a}`}
                          type="button"
                          onClick={() => setEntityFilter(a)}
                          className="px-2 py-0.5 border border-[#C084FC]/40 bg-[#C084FC]/10 text-[#C084FC] hover:border-[#C084FC] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Box className="w-3 h-3" />
                          <span>{a}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </article>

                {/* Primary Source Proof Records (Expandable Verbatim Text) */}
                {loadedSources.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="text-[10px] font-mono-tabular uppercase tracking-[0.16em] text-[#8B93A7] flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-[#6CC6FF]" />
                      <span>Primary Archive Sources ({loadedSources.length})</span>
                    </div>
                    {loadedSources.map((src) => {
                      const open = expandedSourceId === src.id;
                      return (
                        <div
                          key={src.id}
                          className="border border-[#242936] bg-[#101218]/92"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSourceId(open ? null : src.id)
                            }
                            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#161922] cursor-pointer font-mono-tabular text-[11px]"
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <FileText className="w-3.5 h-3.5 text-[#6CC6FF] shrink-0" />
                              <span className="text-[#EDF2FA] truncate">
                                {src.title}
                              </span>
                            </span>
                            <span className="text-[10px] text-[#5A6275] uppercase shrink-0">
                              {src.source} · {open ? "HIDE" : "READ"}
                            </span>
                          </button>
                          {open && (
                            <div className="px-5 py-4 border-t border-[#242936] text-[12.5px] leading-6 text-[#C5CCD9] whitespace-pre-wrap">
                              {src.source === "beacon"
                                ? src.body.replace(/\s*\/\s*/g, "\n\n")
                                : src.body}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <div className="p-6 border border-[#242936] bg-[#101218]/90 text-xs font-mono-tabular text-[#8B93A7]">
                Select an event on the timeline spine to inspect its details and primary sources.
              </div>
            )}
          </section>

          {/* Right Related Events Rail */}
          <aside className="xl:w-80 2xl:w-96 border-t xl:border-t-0 xl:border-l border-[#242936] bg-[#0B0D12]/90 p-4 space-y-4 shrink-0 xl:overflow-y-auto font-mono-tabular">
            {active && (
              <>
                <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2 text-[11px]">
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#EDF2FA]">
                    Event Dossier
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Year</span>
                    <span className="text-[#6CC6FF]">{active.yearStart}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Significance</span>
                    <span className="text-[#E6E8EE] uppercase">
                      {active.significance.replace("_", " ")}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Linked Sources</span>
                    <span className="text-[#4FB39A]">{loadedSources.length}</span>
                  </div>
                  <div className="text-[10px] text-[#5A6275] pt-1 border-t border-[#242936]/70">
                    Click any Person, Org, System, or Artifact pill on the card to isolate its full timeline.
                  </div>
                </div>

                {relatedEvents.length > 0 && (
                  <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2">
                    <div className="text-[10px] uppercase tracking-[0.14em] text-[#4FB39A]">
                      Connected Across Time ({relatedEvents.length})
                    </div>
                    <div className="space-y-1.5">
                      {relatedEvents.map((ev) => (
                        <button
                          key={ev.eventId}
                          type="button"
                          onClick={() => {
                            setActiveEra("ALL");
                            setSelectedId(ev.eventId);
                          }}
                          className="w-full text-left p-2 border border-[#242936] bg-[#090A0D] hover:border-[#3B9EFF] cursor-pointer"
                        >
                          <div className="text-[10px] text-[#6CC6FF]">
                            {ev.dateLabel}
                          </div>
                          <div className="text-[11px] text-[#EDF2FA] line-clamp-2 mt-0.5">
                            {ev.title}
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
