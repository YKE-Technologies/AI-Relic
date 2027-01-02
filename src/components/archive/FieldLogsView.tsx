import { useEffect, useMemo, useState } from "react";
import { Check, Compass, Copy, FileText, Radio, Search } from "lucide-react";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import { listFieldLogs } from "../../lib/ipc";
import type { FieldLogEntry } from "../../lib/types";

const KIND_LABELS: Record<string, string> = {
  generation_ship: "Generation Ships",
  azimuth_site: "Azimuth & Project Seraph",
  inra_settlement: "INRA & Settlements",
  formidine_rift: "Formidine Rift",
  listening_post: "Listening Posts",
  obelisk: "Guardian Obelisks",
};

interface LogSeriesGroup {
  seriesId: string;
  seriesTitle: string;
  kind: string;
  systemName: string;
  logs: FieldLogEntry[];
}

/**
 * Plan 102 M102.5 — Black-Box Tape / Site Transcript Reader.
 * Groups all recovered logs (Generation Ships, Azimuth/Project Seraph, INRA,
 * Formidine Rift, Listening Posts, Guardian Obelisks) with sequential Part 1..N
 * tape jump pills and calm 68ch terminal-framed verbatim playback.
 */
export function FieldLogsView() {
  const [logs, setLogs] = useState<FieldLogEntry[]>([]);
  const [activeKind, setActiveKind] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [selectedSeriesId, setSelectedSeriesId] = useState<string | null>(null);
  const [copiedSys, setCopiedSys] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    void listFieldLogs()
      .then((rows) => {
        setLogs(rows);
        setLoadErr(null);
      })
      .catch((err) => {
        logSilentError("fieldLogs:listFieldLogs", err);
        setLoadErr("Couldn't load field logs.");
      });
  }, []);

  const seriesGroups = useMemo(() => {
    const map = new Map<string, LogSeriesGroup>();
    for (const l of logs) {
      const existing = map.get(l.seriesId);
      if (existing) {
        existing.logs.push(l);
      } else {
        map.set(l.seriesId, {
          seriesId: l.seriesId,
          seriesTitle: l.seriesTitle,
          kind: l.kind,
          systemName: l.systemName,
          logs: [l],
        });
      }
    }
    return Array.from(map.values());
  }, [logs]);

  const kindCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of seriesGroups) {
      counts.set(g.kind, (counts.get(g.kind) ?? 0) + 1);
    }
    const keys = [
      ...Object.keys(KIND_LABELS).filter((k) => (counts.get(k) ?? 0) > 0),
      ...Array.from(counts.keys()).filter((k) => !(k in KIND_LABELS)),
    ];
    return [
      ["ALL", seriesGroups.length] as const,
      ...keys.map((k) => [k, counts.get(k) ?? 0] as const),
    ];
  }, [seriesGroups]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return seriesGroups.filter((g) => {
      if (activeKind !== "ALL" && g.kind !== activeKind) return false;
      if (!q) return true;
      return (
        g.seriesTitle.toLowerCase().includes(q) ||
        g.systemName.toLowerCase().includes(q) ||
        g.logs.some(
          (l) =>
            l.title.toLowerCase().includes(q) ||
            l.body.toLowerCase().includes(q)
        )
      );
    });
  }, [seriesGroups, activeKind, query]);

  const active =
    filtered.find((g) => g.seriesId === selectedSeriesId) ?? filtered[0] ?? null;

  const copySystem = (sys: string) => {
    if (!sys.trim()) return;
    void navigator.clipboard.writeText(sys);
    setCopiedSys(true);
    window.setTimeout(() => setCopiedSys(false), 1500);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <FileText className="w-4 h-4 text-accent-hi shrink-0" />
              <span>Black-Box Transcripts · Field Logs</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {filtered.length} sites / {logs.length} logs
              </span>
            </h1>
          </div>

          <div className="relative font-mono-tabular">
            <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search wreck, ship, system, or transcript..."
              className="w-60 sm:w-72 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro uppercase">
          {kindCounts.map(([k, cnt]) => {
            const isActive = activeKind === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setActiveKind(k)}
                className={`px-2.5 py-1 border transition-colors cursor-pointer ${
                  isActive
                    ? "border-accent bg-accent/18 text-ink"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                <span>{k === "ALL" ? "All Sites" : KIND_LABELS[k] ?? k}</span>
                <span className="ml-1.5 text-ink-tertiary">{cnt}</span>
              </button>
            );
          })}
        </div>
      </header>

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Site Archive Index */}
        <aside className="w-72 sm:w-80 border-r border-hairline bg-surface-inset/90 overflow-y-auto shrink-0 divide-y divide-hairline/75">
          {filtered.length === 0 ? (
            <div
              className={`p-5 text-xs font-mono-tabular ${loadErr && logs.length === 0 ? "text-status-warning" : "text-ink-tertiary"}`}
            >
              {loadErr && logs.length === 0
                ? loadErr
                : "No field logs match your current filter."}
            </div>
          ) : (
            filtered.map((g) => {
              const isSelected = active?.seriesId === g.seriesId;
              return (
                <button
                  key={g.seriesId}
                  type="button"
                  onClick={() => setSelectedSeriesId(g.seriesId)}
                  className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-accent/14 border-l-2 border-accent"
                      : "hover:bg-surface-panel/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular uppercase">
                    <span className="text-accent-hi truncate">
                      {KIND_LABELS[g.kind] ?? g.kind}
                    </span>
                    <span className="text-ink-tertiary shrink-0">
                      {g.logs.length} tape{g.logs.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-ink mt-0.5 truncate">
                    {g.seriesTitle}
                  </div>
                  {g.systemName && (
                    <div className="text-micro font-mono-tabular text-status-complete mt-0.5 truncate">
                      {g.systemName}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </aside>

        {/* Sequential Black-Box Tape Deck */}
        <section className="flex-1 min-w-0 overflow-y-auto px-6 lg:px-12 py-6">
          {active ? (
            <div className="max-w-[72ch] mx-auto space-y-6">
              <header className="border-b-2 border-line-strong/80 pb-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-micro font-mono-tabular uppercase tracking-[0.16em] text-accent-hi inline-flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5" />
                    <span>{KIND_LABELS[active.kind] ?? active.kind}</span>
                  </div>
                  {active.systemName && (
                    <button
                      type="button"
                      onClick={() => copySystem(active.systemName)}
                      className="px-2.5 py-1 border border-hairline bg-surface-panel text-micro font-mono-tabular text-status-complete hover:border-status-complete inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Compass className="w-3 h-3" />
                      <span>{active.systemName}</span>
                      {copiedSys ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Copy className="w-3 h-3 text-ink-tertiary" />
                      )}
                    </button>
                  )}
                </div>

                <h2 className="text-2xl font-display font-semibold text-ink">
                  {active.seriesTitle}
                </h2>

                {active.logs.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 font-mono-tabular text-micro uppercase">
                    {active.logs.map((log) => (
                      <a
                        key={log.logId}
                        href={`#tape-${log.logId}`}
                        className="px-2 py-0.5 border border-hairline bg-surface-panel text-ink-secondary hover:text-accent-hi hover:border-accent"
                      >
                        Tape {log.partNum}/{active.logs.length}
                      </a>
                    ))}
                  </div>
                )}
              </header>

              <div className="space-y-6">
                {active.logs.map((log) => (
                  <article
                    id={`tape-${log.logId}`}
                    key={log.logId}
                    className="border-l-2 border-accent/60 pl-5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro uppercase text-ink-secondary">
                      <span className="text-ink font-semibold">{log.title}</span>
                      <span className="text-ink-tertiary">
                        TAPE {log.partNum} OF {active.logs.length}
                        {log.dateLabel ? ` · ${log.dateLabel}` : ""}
                      </span>
                    </div>
                    <div className="text-body leading-7 text-ink whitespace-pre-wrap relic-prose">
                      {log.body}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-xs font-mono-tabular text-ink-secondary">
              Select a recovered site on the left to inspect its black-box transcripts.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
