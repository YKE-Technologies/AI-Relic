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
} from "lucide-react";
import { searchLoreCrossRef } from "../../lib/ipc";
import { shareOpsCardToComms } from "../../lib/comms/shareCard";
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

type ArchiveSubTab =
  | "timeline"
  | "crossref"
  | "field_logs"
  | "galnet"
  | "beacons"
  | "codex";
type SourceFilter =
  | "all"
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
        color: "text-[#6CC6FF]",
        border: "border-[#3B9EFF]/50 bg-[#3B9EFF]/12",
      };
    case "galnet":
      return {
        label: "GALNET",
        color: "text-[#F0B44C]",
        border: "border-[#D99B38]/50 bg-[#D99B38]/12",
      };
    case "beacon":
      return {
        label: "BEACON",
        color: "text-[#4FB39A]",
        border: "border-[#4FB39A]/50 bg-[#4FB39A]/12",
      };
    case "field_log":
      return {
        label: "FIELD LOG",
        color: "text-[#38D9F5]",
        border: "border-[#38D9F5]/50 bg-[#38D9F5]/12",
      };
    case "cg":
      return {
        label: "COMM GOAL",
        color: "text-[#F04E5E]",
        border: "border-[#D93848]/50 bg-[#D93848]/12",
      };
    case "registry":
      return {
        label: "REGISTRY",
        color: "text-[#C084FC]",
        border: "border-[#C084FC]/50 bg-[#C084FC]/12",
      };
  }
}

export function LoreArchivePage() {
  const [subTab, setSubTab] = useState<ArchiveSubTab>("crossref");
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
      ...bySource.codex,
      ...bySource.field_log,
      ...bySource.beacon,
      ...bySource.cg,
      ...bySource.galnet,
      ...bySource.registry,
    ];
  }, [active, result]);

  const totalMatches =
    (result?.codexCount ?? 0) +
    (result?.galnetCount ?? 0) +
    (result?.beaconCount ?? 0) +
    (result?.fieldLogCount ?? 0) +
    (result?.cgCount ?? 0) +
    (result?.registryCount ?? 0);

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#07080B]">
      {/* Unified Lore Archive Sub-Tab Strip (keeps NavRail clean) */}
      <div className="px-5 py-2 border-b border-[#242936] bg-[#0D1017] flex flex-wrap items-center justify-between gap-2 shrink-0 font-mono-tabular text-[11px]">
        <div className="inline-flex border border-[#242936]">
          {(
            [
              ["timeline", "Timeline (2026–3312)", Clock],
              ["crossref", "Cross-Reference", Layers],
              ["field_logs", "Field Logs", FileText],
              ["galnet", "GalNet", Newspaper],
              ["beacons", "Tourist Beacons", Radio],
              ["codex", "Codex", BookOpen],
            ] as const
          ).map(([id, label, Icon], idx) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 inline-flex items-center gap-1.5 cursor-pointer ${
                idx > 0 ? "border-l border-[#242936]" : ""
              } ${
                subTab === id
                  ? "bg-[#3B9EFF]/20 text-[#EDF2FA]"
                  : "bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <span className="text-[10px] uppercase tracking-[0.14em] text-[#5A6275]">
          Galactic Archive Hub · Codex · GalNet · Beacons · Registry
        </span>
      </div>

      {subTab !== "crossref" ? (
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center text-xs font-mono-tabular text-[#8B93A7]">
              LOADING ARCHIVE MODULE...
            </div>
          }
        >
          {subTab === "timeline" && <TimelineView />}
          {subTab === "field_logs" && <FieldLogsView />}
          {subTab === "galnet" && <GalnetPage />}
          {subTab === "beacons" && <TouristBeaconsPage />}
          {subTab === "codex" && <CodexPage />}
        </Suspense>
      ) : (
      <>
      {/* Header + Cross-Modal Search + Source Toggles */}
      <header className="border-b border-[#262D3D] bg-[#11141C]/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-[#6CC6FF] shrink-0" />
              <span>Combined Lore Archive</span>
              <span className="text-[10px] font-mono-tabular uppercase tracking-[0.14em] text-[#656E85]">
                · {loading ? "Searching..." : `${totalMatches} cross-modal matches`}
              </span>
            </h1>
            <p className="text-xs text-[#9AA3B5] mt-0.5">
              Cross-reference Codex Knowledge Base, GalNet (3301–3312), Tourist Beacons, and Galactic Registry simultaneously.
            </p>
          </div>

          <div className="relative font-mono-tabular">
            <Search className="w-3.5 h-3.5 text-[#656E85] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cross-reference any person, system, faction, or event..."
              className="w-72 sm:w-96 pl-8 pr-3 py-1.5 bg-[#090A0D] border border-[#3B9EFF]/60 text-xs text-[#EEF1F7] placeholder:text-[#5A6275] focus:outline-none focus:border-[#6CC6FF]"
            />
          </div>
        </div>

        {/* Source Filter Pills + Quick Lore Probes */}
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px]">
          <div className="flex flex-wrap items-center gap-1.5 uppercase">
            {(
              [
                ["all", "All", totalMatches, Layers],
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
                      ? "border-[#3B9EFF] bg-[#3B9EFF]/18 text-[#EDF2FA]"
                      : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA]"
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                  <span className="text-[#5A6275]">{cnt}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[#5A6275] uppercase mr-1">Probes:</span>
            {QUICK_TOPICS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setQuery(t)}
                className={`px-2 py-0.5 border cursor-pointer ${
                  query.toLowerCase() === t.toLowerCase()
                    ? "border-[#4FB39A] bg-[#4FB39A]/15 text-[#4FB39A]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA]"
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
        <aside className="w-72 sm:w-80 xl:w-96 border-r border-[#242936] bg-[#0B0D12]/90 overflow-y-auto shrink-0 divide-y divide-[#1A202D]">
          {visibleHits.length === 0 ? (
            <div className="p-5 text-xs font-mono-tabular text-[#5A6275]">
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
                      ? "bg-[#3B9EFF]/14 border-l-2 border-[#3B9EFF]"
                      : "hover:bg-[#131722]/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[9px] font-mono-tabular uppercase">
                    <span className={`px-1.5 py-0.2 border ${badge.border} ${badge.color}`}>
                      {badge.label}
                    </span>
                    <span className="text-[#5A6275] truncate">{h.dateOrMeta}</span>
                  </div>
                  <div className="text-xs font-medium text-[#EDF2FA] mt-1 line-clamp-2">
                    {h.title}
                  </div>
                  <div className="text-[10px] font-mono-tabular text-[#8B93A7] truncate mt-0.5">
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
                  <article className="flex flex-col bg-[#101218]/92 border border-[#2B3345] shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                    <div className="px-5 py-3 border-b border-[#242936] bg-[#141822]/90 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px] uppercase tracking-[0.16em]">
                      <span className={badge.color}>{active.subtitle}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const cite = `[${badge.label}] ${active.title} (${active.subtitle})\n${active.body.slice(0, 280)}${active.body.length > 280 ? "..." : ""}`;
                            void navigator.clipboard.writeText(cite);
                            setCopiedCite(true);
                            window.setTimeout(() => setCopiedCite(false), 1600);
                          }}
                          className="px-2 py-0.5 border border-[#32394B] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#4FB39A] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedCite ? (
                            <>
                              <Check className="w-3 h-3 text-[#4FB39A]" />
                              <span className="text-[#4FB39A]">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy Citation</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void shareOpsCardToComms({
                              roomId: "general",
                              tag: badge.label,
                              title: active.title,
                              summary: `${active.subtitle} — ${active.body.slice(0, 180)}${active.body.length > 180 ? "..." : ""}`,
                              jumpView: "archive",
                            })
                          }
                          className="px-2 py-0.5 border border-[#3B9EFF]/50 bg-[#3B9EFF]/12 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          <span>Share to Comms</span>
                        </button>
                        <span className={`px-2 py-0.5 border ${badge.border} ${badge.color}`}>
                          {badge.label}
                        </span>
                      </div>
                    </div>
                    <div className="px-6 py-5 border-b border-[#242936]/80">
                      <h2 className="text-xl font-display font-semibold text-[#EDF2FA] tracking-wide">
                        {active.title}
                      </h2>
                    </div>
                    <div className="p-6 text-[13.5px] leading-7 text-[#D4DAE6] whitespace-pre-wrap">
                      {active.source === "beacon"
                        ? active.body.replace(/\s*\/\s*/g, "\n\n")
                        : active.body}
                    </div>
                  </article>
                );
              })()
            ) : (
              <div className="p-6 border border-[#242936] bg-[#101218]/90 text-xs font-mono-tabular text-[#8B93A7]">
                Enter a topic above to cross-reference across Codex, GalNet, Tourist Beacons, and Registry.
              </div>
            )}
          </section>

          {/* Right Cross-Modal Associations Rail */}
          <aside className="xl:w-80 2xl:w-96 border-t xl:border-t-0 xl:border-l border-[#242936] bg-[#0B0D12]/90 p-4 space-y-4 shrink-0 xl:overflow-y-auto font-mono-tabular">
            <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2 text-[11px]">
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#EDF2FA]">
                Cross-Modal Footprint: "{query.trim() || "ALL"}"
              </div>
              <div className="flex justify-between text-[#8B93A7]">
                <span>Codex Knowledge Base</span>
                <span className="text-[#6CC6FF]">{result?.codexCount ?? 0}</span>
              </div>
              <div className="flex justify-between text-[#8B93A7]">
                <span>GalNet Dispatches</span>
                <span className="text-[#F0B44C]">{result?.galnetCount ?? 0}</span>
              </div>
              <div className="flex justify-between text-[#8B93A7]">
                <span>Tourist Beacons</span>
                <span className="text-[#4FB39A]">{result?.beaconCount ?? 0}</span>
              </div>
              <div className="flex justify-between text-[#8B93A7]">
                <span>Galactic Registry</span>
                <span className="text-[#C084FC]">{result?.registryCount ?? 0}</span>
              </div>
            </div>

            {crossModalPeers.length > 0 && (
              <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2">
                <div className="text-[10px] uppercase tracking-[0.14em] text-[#4FB39A]">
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
                        className="w-full text-left p-2 border border-[#242936] bg-[#090A0D] hover:border-[#3B9EFF] cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-[9px] uppercase">
                          <span className={badge.color}>{badge.label}</span>
                          <span className="text-[#5A6275] truncate">
                            {h.dateOrMeta}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#EDF2FA] line-clamp-2 mt-0.5">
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
