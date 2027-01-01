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

export function TouristBeaconsPage() {
  const [beacons, setBeacons] = useState<TouristBeacon[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeSet, setActiveSet] = useState<string>("ALL");
  const [sortMode, setSortMode] = useState<BeaconSortMode>("id");
  const [onlyWithText, setOnlyWithText] = useState(false);
  const [copiedSys, setCopiedSys] = useState(false);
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

  const nearbyInSet = useMemo(() => {
    if (!active || activeIdx < 0) return [];
    const start = Math.max(0, activeIdx - 3);
    const end = Math.min(filtered.length, activeIdx + 5);
    return filtered
      .slice(start, end)
      .filter((b) => b.beaconId !== active.beaconId)
      .slice(0, 6);
  }, [filtered, active, activeIdx]);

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

  const handleCopySystem = () => {
    if (!active?.systemName) return;
    void navigator.clipboard.writeText(active.systemName);
    setCopiedSys(true);
    window.setTimeout(() => setCopiedSys(false), 1600);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-canvas">
      {/* Page Header + Category Filter Bar */}
      <header className="border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-ink flex items-center gap-2.5">
              <Radio className="w-4 h-4 text-accent-hi shrink-0" />
              <span>Tourist Beacons</span>
              <span className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary">
                · {filtered.length} / {beacons.length} shown
              </span>
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Galactic visitor &amp; lore beacon transmissions cached locally for offline search.
            </p>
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
              <option value="system">Sort: System A–Z</option>
              <option value="distance">Sort: Closest Entry</option>
            </select>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={onlyWithText}
                onChange={(e) => setOnlyWithText(e.target.checked)}
                className="accent-accent"
              />
              <span>Lore Text Only</span>
            </label>

            <button
              type="button"
              onClick={pickRandom}
              disabled={filtered.length === 0}
              title="Jump to a random beacon in the current filter"
              className="px-2.5 py-1.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary hover:text-accent-hi hover:border-accent inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Shuffle className="w-3 h-3" />
              <span>Random</span>
            </button>
          </div>
        </div>

        {/* One-Click Beacon Type Filter Pills */}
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

      {/* Full-Width 3-Column Master / Reader / Telemetry Rail */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Beacon Roster */}
        <aside className="w-72 sm:w-80 xl:w-96 border-r border-hairline bg-surface-inset/90 overflow-y-auto shrink-0 divide-y divide-hairline">
          {filtered.length === 0 ? (
            <div
              className={`p-5 text-xs font-mono-tabular ${loadErr && beacons.length === 0 ? "text-status-warning" : "text-ink-tertiary"}`}
            >
              {loadErr && beacons.length === 0
                ? loadErr
                : beacons.length === 0
                  ? "No Tourist Beacons cached in local SQLite yet."
                  : "No beacons match your current filter."}
            </div>
          ) : (
            filtered.map((b) => {
              const isSelected = active?.beaconId === b.beaconId;
              return (
                <button
                  key={b.beaconId}
                  type="button"
                  onClick={() => setSelectedId(b.beaconId)}
                  className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-accent/14 border-l-2 border-accent"
                      : "hover:bg-surface-panel/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-micro font-mono-tabular uppercase">
                    <span className="text-accent-hi font-semibold inline-flex items-center gap-1.5">
                      <span>#{b.beaconId}</span>
                      {!b.body.trim() && (
                        <span className="px-1 border border-hairline text-ink-tertiary font-normal">
                          SCENIC
                        </span>
                      )}
                    </span>
                    <span className="text-ink-tertiary truncate max-w-[150px]">
                      {b.beaconSet || "Visitor"}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-ink mt-0.5 truncate">
                    {b.name}
                  </div>
                  <div className="text-micro font-mono-tabular text-ink-secondary mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate">{b.systemName || "Unknown System"}</span>
                    {b.distanceLs && (
                      <span className="shrink-0 text-ink-tertiary">{b.distanceLs}</span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Center + Right Full-Bleed Dossier Stage */}
        <div className="flex-1 min-w-0 flex flex-col xl:flex-row overflow-y-auto xl:overflow-hidden hud-grid-bg">
          {/* Primary Transmission Panel */}
          <section className="flex-1 min-w-0 xl:overflow-y-auto p-5 lg:p-6">
            {active ? (
              <article className="flex flex-col bg-surface-panel/92 border border-line-strong shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                {/* Transmission Header Strip */}
                <div className="px-5 py-3 border-b border-hairline bg-surface-elevated/90 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-micro uppercase tracking-[0.16em]">
                  <span className="text-accent-hi inline-flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5" />
                    <span>NAV BEACON TRANSMISSION // #{active.beaconId}</span>
                  </span>

                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 border border-line-strong bg-surface-canvas text-ink-secondary">
                      {active.beaconSet || "TOURIST BEACON"}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepBeacon(-1)}
                      title="Previous beacon"
                      className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-micro text-ink-tertiary px-1">
                      {activeIdx + 1}/{filtered.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepBeacon(1)}
                      title="Next beacon"
                      className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Title & System Bar */}
                <div className="px-6 py-5 border-b border-hairline/80 flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <h2 className="text-xl font-display font-semibold text-ink tracking-wide">
                      {active.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular text-ink-secondary">
                      <span className="inline-flex items-center gap-1.5 text-status-complete">
                        <Compass className="w-3.5 h-3.5" />
                        <span>{active.systemName || "System Unrecorded"}</span>
                      </span>
                      {active.distanceLs && (
                        <span className="text-ink-tertiary">
                          ENTRY DIST:{" "}
                          <strong className="text-ink">{active.distanceLs}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  {active.systemName && (
                    <button
                      type="button"
                      onClick={handleCopySystem}
                      className="px-2.5 py-1.5 border border-line-strong bg-surface-elevated text-micro font-mono-tabular uppercase text-ink hover:border-status-complete inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {copiedSys ? (
                        <>
                          <Check className="w-3 h-3 text-status-complete" />
                          <span className="text-status-complete">System Copied</span>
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

                {/* Transmission Body */}
                <div className="p-6 text-body leading-7 text-ink whitespace-pre-wrap relic-prose">
                  {active.body.trim() ? (
                    active.body.replace(/\s*\/\s*/g, "\n\n")
                  ) : (
                    <div className="text-xs font-mono-tabular text-ink-secondary border-l-2 border-accent/50 pl-3 py-1 space-y-1">
                      <div className="uppercase text-accent-hi">
                        Scenic Astrometric Landmark (No Lore Plaque)
                      </div>
                      <p className="font-sans text-ink-secondary">
                        This Tourist Beacon marks a visual/astronomical destination in{" "}
                        <strong className="text-ink">
                          {active.systemName || "this system"}
                        </strong>{" "}
                        and carries no written lore transmission in-game. Toggle{" "}
                        <strong className="text-ink">With Text</strong> above to browse lore plaques only.
                      </p>
                    </div>
                  )}
                </div>
              </article>
            ) : (
              <div className="p-6 border border-hairline bg-surface-panel/90 text-xs font-mono-tabular text-ink-secondary">
                Select a Tourist Beacon from the roster to inspect its transmission log.
              </div>
            )}
          </section>

          {/* Right Context & Related Beacons Rail */}
          <aside className="xl:w-80 2xl:w-96 border-t xl:border-t-0 xl:border-l border-hairline bg-surface-inset/90 p-4 space-y-4 shrink-0 xl:overflow-y-auto font-mono-tabular">
            {active && (
              <>
                <div className="border border-hairline bg-surface-panel p-3.5 space-y-2 text-caption">
                  <div className="text-micro uppercase tracking-[0.14em] text-ink">
                    Beacon Telemetry
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Designation</span>
                    <span className="text-accent-hi">#{active.beaconId}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Category</span>
                    <span className="text-ink text-right">
                      {active.beaconSet || "Visitor"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Star System</span>
                    <span className="text-status-complete text-right truncate">
                      {active.systemName || "--"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Entry Distance</span>
                    <span className="text-ink">
                      {active.distanceLs || "--"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-ink-secondary">
                    <span>Transmission</span>
                    <span className="text-ink">
                      {active.body.trim()
                        ? `${active.body.trim().split(/\s+/).length} words`
                        : "Unlogged"}
                    </span>
                  </div>
                </div>

                {sameSystemBeacons.length > 0 && (
                  <div className="border border-hairline bg-surface-panel p-3.5 space-y-2">
                    <div className="text-micro uppercase tracking-[0.14em] text-status-complete">
                      Other Beacons In {active.systemName} ({sameSystemBeacons.length})
                    </div>
                    <div className="space-y-1.5">
                      {sameSystemBeacons.map((b) => (
                        <button
                          key={b.beaconId}
                          type="button"
                          onClick={() => setSelectedId(b.beaconId)}
                          className="w-full text-left p-2 border border-hairline bg-surface-canvas hover:border-accent cursor-pointer"
                        >
                          <div className="text-micro text-accent-hi">
                            #{b.beaconId} · {b.distanceLs || "--"}
                          </div>
                          <div className="text-caption text-ink truncate">
                            {b.name}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {nearbyInSet.length > 0 && (
                  <div className="border border-hairline bg-surface-panel p-3.5 space-y-2">
                    <div className="text-micro uppercase tracking-[0.14em] text-ink-secondary">
                      Adjacent In Current Filter
                    </div>
                    <div className="space-y-1.5">
                      {nearbyInSet.map((b) => (
                        <button
                          key={b.beaconId}
                          type="button"
                          onClick={() => setSelectedId(b.beaconId)}
                          className="w-full text-left p-2 border border-hairline bg-surface-canvas hover:border-accent cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 text-micro">
                            <span className="text-accent-hi">#{b.beaconId}</span>
                            <span className="text-ink-tertiary truncate">
                              {b.systemName}
                            </span>
                          </div>
                          <div className="text-caption text-ink truncate mt-0.5">
                            {b.name}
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
