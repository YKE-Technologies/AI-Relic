import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Radio,
  Search,
  Shuffle,
} from "lucide-react";
import { logSilentError } from "../../lib/diagnostics/errorReporter";
import { listTouristBeacons } from "../../lib/ipc";
import type { TouristBeacon } from "../../lib/types";

type BeaconSortMode = "id" | "system" | "distance";

function parseDistanceLs(raw: string): number {
  const cleaned = raw.replace(/,/g, "").replace(/[^\d.]/g, "");
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

/**
 * Plan 102 M102.5 — Astrometric Waypoint Atlas Layout.
 * Table-first waypoint ledger with inline 1-click Copy System and a calm slide-over
 * Nav Beacon Plaque inspector instead of repeating a 3-column master/reader clone.
 */
export function TouristBeaconsPage() {
  const [beacons, setBeacons] = useState<TouristBeacon[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeSet, setActiveSet] = useState<string>("ALL");
  const [sortMode, setSortMode] = useState<BeaconSortMode>("id");
  const [onlyWithText, setOnlyWithText] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    void listTouristBeacons(2000)
      .then((rows) => {
        setBeacons(rows);
        setLoadErr(null);
        if (rows.length > 0) setSelectedId(rows[0].beaconId);
      })
      .catch((err) => {
        logSilentError("beacons:listTouristBeacons", err);
        setLoadErr("Couldn't load Tourist Beacons.");
      });
  }, []);

  const setOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of beacons) {
      const label = b.beaconSet.trim() || "Unclassified";
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [
      ["ALL", beacons.length] as const,
      ...Array.from(counts.entries()).sort((a, b) => b[1] - a[1]),
    ];
  }, [beacons]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = beacons.filter((b) => {
      if (activeSet !== "ALL") {
        const label = b.beaconSet.trim() || "Unclassified";
        if (label !== activeSet) return false;
      }
      if (onlyWithText && !b.body.trim()) return false;
      if (!q) return true;
      return (
        b.beaconId.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        b.systemName.toLowerCase().includes(q) ||
        b.beaconSet.toLowerCase().includes(q) ||
        b.body.toLowerCase().includes(q)
      );
    });

    if (sortMode === "system") {
      return [...list].sort(
        (a, b) =>
          a.systemName.localeCompare(b.systemName) ||
          a.beaconId.localeCompare(b.beaconId)
      );
    }
    if (sortMode === "distance") {
      return [...list].sort(
        (a, b) =>
          parseDistanceLs(a.distanceLs) - parseDistanceLs(b.distanceLs) ||
          a.beaconId.localeCompare(b.beaconId)
      );
    }
    return list;
  }, [beacons, query, activeSet, sortMode, onlyWithText]);

  const activeIdx = useMemo(() => {
    if (filtered.length === 0) return -1;
    const idx = filtered.findIndex((b) => b.beaconId === selectedId);
    return idx >= 0 ? idx : 0;
  }, [filtered, selectedId]);

  const active = activeIdx >= 0 ? filtered[activeIdx] : null;

  const sameSystemBeacons = useMemo(() => {
    if (!active || !active.systemName.trim()) return [];
    const targetSys = active.systemName.trim().toLowerCase();
    return beacons.filter(
      (b) =>
        b.beaconId !== active.beaconId &&
        b.systemName.trim().toLowerCase() === targetSys
    );
  }, [beacons, active]);

  const stepBeacon = (delta: number) => {
    if (filtered.length === 0) return;
    const next = (activeIdx + delta + filtered.length) % filtered.length;
    setSelectedId(filtered[next].beaconId);
  };

  const pickRandom = () => {
    if (filtered.length === 0) return;
    const rand = Math.floor(Math.random() * filtered.length);
    setSelectedId(filtered[rand].beaconId);
  };

  const copySystem = (beaconId: string, systemName: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!systemName.trim()) return;
    void navigator.clipboard.writeText(systemName);
    setCopiedId(beaconId);
    window.setTimeout(() => setCopiedId((prev) => (prev === beaconId ? null : prev)), 1500);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Compact Atlas Header */}
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Radio className="w-4 h-4 text-accent-hi shrink-0" />
              <span>Astrometric Waypoint Atlas · Tourist Beacons</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {filtered.length} / {beacons.length} waypoints
              </span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ID, system, site, or lore..."
                className="w-56 sm:w-72 pl-8 pr-2.5 py-1.5 bg-surface-canvas border border-hairline text-xs text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
              />
            </div>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as BeaconSortMode)}
              className="px-2.5 py-1.5 bg-surface-canvas border border-hairline text-caption text-ink focus:outline-none focus:border-accent"
            >
              <option value="id">Sort: Beacon ID</option>
              <option value="system">Sort: System A-Z</option>
              <option value="distance">Sort: Closest Entry</option>
            </select>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={onlyWithText}
                onChange={(e) => setOnlyWithText(e.target.checked)}
                className="accent-accent"
              />
              <span>Lore Plaques Only</span>
            </label>

            <button
              type="button"
              onClick={pickRandom}
              disabled={filtered.length === 0}
              className="px-2.5 py-1.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-accent-hi hover:border-accent inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Shuffle className="w-3 h-3" />
              <span>Random</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro uppercase">
          {setOptions.map(([label, count]) => {
            const isActive = activeSet === label;
            return (
              <button
                key={label}
                type="button"
                onClick={() => setActiveSet(label)}
                className={`px-2.5 py-1 border transition-colors cursor-pointer ${
                  isActive
                    ? "border-accent bg-accent/18 text-ink"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong"
                }`}
              >
                <span>{label}</span>
                <span className="ml-1.5 text-ink-tertiary">{count}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Atlas Stage: Dense Waypoint Table + Slide-Over Plaque Drawer */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <section className="flex-1 min-w-0 overflow-auto">
          {filtered.length === 0 ? (
            <div
              className={`p-6 text-xs font-mono-tabular ${loadErr && beacons.length === 0 ? "text-status-warning" : "text-ink-tertiary"}`}
            >
              {loadErr && beacons.length === 0
                ? loadErr
                : "No waypoints match your current filter."}
            </div>
          ) : (
            <table className="w-full text-left border-collapse font-mono-tabular text-xs">
              <thead className="sticky top-0 z-10 bg-surface-panel border-b border-hairline text-micro uppercase tracking-[0.12em] text-ink-secondary">
                <tr>
                  <th className="py-2.5 px-3 w-20">ID</th>
                  <th className="py-2.5 px-3">Landmark</th>
                  <th className="py-2.5 px-3">Star System</th>
                  <th className="py-2.5 px-3 w-28 text-right">Entry Dist</th>
                  <th className="py-2.5 px-3 w-32 hidden md:table-cell">Category</th>
                  <th className="py-2.5 px-3 w-24 text-center">Plaque</th>
                  <th className="py-2.5 px-3 w-20 text-right">Nav</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline/65">
                {filtered.map((b) => {
                  const isSelected = active?.beaconId === b.beaconId;
                  const hasPlaque = Boolean(b.body.trim());
                  return (
                    <tr
                      key={b.beaconId}
                      onClick={() => setSelectedId(b.beaconId)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? "bg-accent/14 text-ink"
                          : "hover:bg-surface-panel/70 text-ink-secondary"
                      }`}
                    >
                      <td className="py-2 px-3 text-accent-hi font-semibold whitespace-nowrap">
                        #{b.beaconId}
                      </td>
                      <td className="py-2 px-3 font-sans text-xs font-medium text-ink max-w-[260px] truncate">
                        {b.name}
                      </td>
                      <td className="py-2 px-3 text-status-complete whitespace-nowrap">
                        {b.systemName || "--"}
                      </td>
                      <td className="py-2 px-3 text-right text-ink-tertiary whitespace-nowrap">
                        {b.distanceLs || "--"}
                      </td>
                      <td className="py-2 px-3 text-ink-tertiary truncate max-w-[140px] hidden md:table-cell">
                        {b.beaconSet || "Visitor"}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span
                          className={`px-1.5 py-0.2 text-micro border uppercase ${
                            hasPlaque
                              ? "border-accent/45 bg-accent/10 text-accent-hi"
                              : "border-hairline text-ink-tertiary"
                          }`}
                        >
                          {hasPlaque ? "LORE" : "SCENIC"}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right">
                        {b.systemName && (
                          <button
                            type="button"
                            onClick={(e) => copySystem(b.beaconId, b.systemName, e)}
                            title={`Copy ${b.systemName}`}
                            className="px-2 py-0.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-status-complete hover:border-status-complete inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedId === b.beaconId ? (
                              <>
                                <Check className="w-2.5 h-2.5 text-status-complete" />
                                <span className="text-status-complete">OK</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-2.5 h-2.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        {/* Right Slide-Over Plaque Inspector */}
        <aside className="lg:w-[420px] xl:w-[460px] border-t lg:border-t-0 lg:border-l border-hairline bg-surface-inset/90 overflow-y-auto p-6 shrink-0 space-y-5">
          {active ? (
            <>
              <header className="border-b border-hairline pb-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 font-mono-tabular text-micro uppercase text-ink-tertiary">
                  <span className="text-accent-hi">
                    BEACON #{active.beaconId} · {active.beaconSet || "VISITOR"}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => stepBeacon(-1)}
                      className="p-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1">
                      {activeIdx + 1}/{filtered.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepBeacon(1)}
                      className="p-1 border border-hairline bg-surface-panel text-ink-secondary hover:text-ink cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <h2 className="text-xl font-display font-semibold text-ink">
                  {active.name}
                </h2>

                <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-xs">
                  <div className="flex items-center gap-2 text-status-complete">
                    <Compass className="w-3.5 h-3.5" />
                    <span>{active.systemName || "System Unrecorded"}</span>
                    {active.distanceLs && (
                      <span className="text-ink-tertiary">({active.distanceLs})</span>
                    )}
                  </div>
                  {active.systemName && (
                    <button
                      type="button"
                      onClick={() => copySystem(`drawer:${active.beaconId}`, active.systemName)}
                      className="px-2.5 py-1 border border-line-strong bg-surface-panel text-micro uppercase text-ink hover:border-status-complete inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedId === `drawer:${active.beaconId}` ? (
                        <>
                          <Check className="w-3 h-3 text-status-complete" />
                          <span className="text-status-complete">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-accent-hi" />
                          <span>Copy System</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </header>

              <div className="text-body leading-7 text-ink whitespace-pre-wrap relic-prose">
                {active.body.trim() ? (
                  active.body.replace(/\s*\/\s*/g, "\n\n")
                ) : (
                  <div className="text-xs font-mono-tabular text-ink-secondary border-l-2 border-accent/50 pl-3 py-1 space-y-1">
                    <div className="uppercase text-accent-hi">
                      Scenic Astrometric Landmark (No Lore Plaque)
                    </div>
                    <p className="font-sans text-ink-secondary">
                      This beacon marks a visual or astronomical destination in{" "}
                      <strong className="text-ink">{active.systemName || "this system"}</strong>{" "}
                      and carries no written lore transmission in-game. Toggle{" "}
                      <strong className="text-ink">Lore Plaques Only</strong> above to hide scenic markers.
                    </p>
                  </div>
                )}
              </div>

              {sameSystemBeacons.length > 0 && (
                <div className="pt-4 border-t border-hairline space-y-2 font-mono-tabular">
                  <div className="text-micro uppercase tracking-[0.14em] text-status-complete">
                    Also In {active.systemName} ({sameSystemBeacons.length})
                  </div>
                  <div className="space-y-1.5">
                    {sameSystemBeacons.map((b) => (
                      <button
                        key={b.beaconId}
                        type="button"
                        onClick={() => setSelectedId(b.beaconId)}
                        className="w-full text-left px-3 py-2 border border-hairline bg-surface-panel/80 hover:border-accent cursor-pointer"
                      >
                        <div className="text-micro text-accent-hi">
                          #{b.beaconId} · {b.distanceLs || "--"}
                        </div>
                        <div className="text-caption text-ink truncate">{b.name}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="text-xs font-mono-tabular text-ink-secondary">
              Select a waypoint row to read its Nav Beacon plaque.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
