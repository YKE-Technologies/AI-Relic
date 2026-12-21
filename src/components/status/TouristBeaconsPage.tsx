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

  useEffect(() => {
    void listTouristBeacons(2000)
      .then((rows) => {
        setBeacons(rows);
        if (rows.length > 0) setSelectedId(rows[0].beaconId);
      })
      .catch(() => {});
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
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#07080B]">
      {/* Page Header + Category Filter Bar */}
      <header className="border-b border-[#262D3D] bg-[#11141C]/95 px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-display font-semibold text-[#EEF1F7] flex items-center gap-2.5">
              <Radio className="w-4 h-4 text-[#6CC6FF] shrink-0" />
              <span>Tourist Beacons</span>
              <span className="text-[10px] font-mono-tabular uppercase tracking-[0.14em] text-[#656E85]">
                · {filtered.length} / {beacons.length} shown
              </span>
            </h1>
            <p className="text-xs text-[#9AA3B5] mt-0.5">
              Galactic visitor &amp; lore beacon transmissions cached locally for offline search.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#656E85] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ID, system, site, or lore..."
                className="w-56 sm:w-72 pl-8 pr-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-xs text-[#E6E8EE] placeholder:text-[#5A6275] focus:outline-none focus:border-[#3B9EFF]"
              />
            </div>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as BeaconSortMode)}
              className="px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-[11px] text-[#E6E8EE] focus:outline-none focus:border-[#3B9EFF]"
            >
              <option value="id">Sort: Beacon ID</option>
              <option value="system">Sort: System A–Z</option>
              <option value="distance">Sort: Closest Entry</option>
            </select>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[10px] uppercase text-[#8B93A7] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyWithText}
                onChange={(e) => setOnlyWithText(e.target.checked)}
                className="accent-[#3B9EFF]"
              />
              <span>Lore Text Only</span>
            </label>

            <button
              type="button"
              onClick={pickRandom}
              disabled={filtered.length === 0}
              title="Jump to a random beacon in the current filter"
              className="px-2.5 py-1.5 border border-[#242936] bg-[#090A0D] text-[10px] uppercase text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Shuffle className="w-3 h-3" />
              <span>Random</span>
            </button>
          </div>
        </div>

        {/* One-Click Beacon Type Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-[10px] uppercase">
          {setOptions.map(([label, count]) => {
            const isActive = activeSet === label;
            return (
              <button
                key={label}
                type="button"
                onClick={() => setActiveSet(label)}
                className={`px-2.5 py-1 border transition-colors cursor-pointer ${
                  isActive
                    ? "border-[#3B9EFF] bg-[#3B9EFF]/18 text-[#EDF2FA]"
                    : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#32394B]"
                }`}
              >
                <span>{label}</span>
                <span className="ml-1.5 text-[#5A6275]">{count}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Full-Width 3-Column Master / Reader / Telemetry Rail */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Beacon Roster */}
        <aside className="w-72 sm:w-80 xl:w-96 border-r border-[#242936] bg-[#0B0D12]/90 overflow-y-auto shrink-0 divide-y divide-[#1A202D]">
          {filtered.length === 0 ? (
            <div className="p-5 text-xs font-mono-tabular text-[#5A6275]">
              {beacons.length === 0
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
                      ? "bg-[#3B9EFF]/14 border-l-2 border-[#3B9EFF]"
                      : "hover:bg-[#131722]/70 border-l-2 border-transparent"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular uppercase">
                    <span className="text-[#6CC6FF] font-semibold">
                      #{b.beaconId}
                    </span>
                    <span className="text-[#5A6275] truncate max-w-[150px]">
                      {b.beaconSet || "Visitor"}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-[#EDF2FA] mt-0.5 truncate">
                    {b.name}
                  </div>
                  <div className="text-[10px] font-mono-tabular text-[#8B93A7] mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate">{b.systemName || "Unknown System"}</span>
                    {b.distanceLs && (
                      <span className="shrink-0 text-[#5A6275]">{b.distanceLs}</span>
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
              <article className="flex flex-col bg-[#101218]/92 border border-[#2B3345] shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                {/* Transmission Header Strip */}
                <div className="px-5 py-3 border-b border-[#242936] bg-[#141822]/90 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px] uppercase tracking-[0.16em]">
                  <span className="text-[#6CC6FF] inline-flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5" />
                    <span>NAV BEACON TRANSMISSION // #{active.beaconId}</span>
                  </span>

                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 border border-[#32394B] bg-[#090A0D] text-[#8B93A7]">
                      {active.beaconSet || "TOURIST BEACON"}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepBeacon(-1)}
                      title="Previous beacon"
                      className="p-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#3B9EFF] cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10px] text-[#5A6275] px-1">
                      {activeIdx + 1}/{filtered.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepBeacon(1)}
                      title="Next beacon"
                      className="p-1 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#EDF2FA] hover:border-[#3B9EFF] cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Title & System Bar */}
                <div className="px-6 py-5 border-b border-[#242936]/80 flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <h2 className="text-xl font-display font-semibold text-[#EDF2FA] tracking-wide">
                      {active.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular text-[#8B93A7]">
                      <span className="inline-flex items-center gap-1.5 text-[#4FB39A]">
                        <Compass className="w-3.5 h-3.5" />
                        <span>{active.systemName || "System Unrecorded"}</span>
                      </span>
                      {active.distanceLs && (
                        <span className="text-[#5A6275]">
                          ENTRY DIST:{" "}
                          <strong className="text-[#E6E8EE]">{active.distanceLs}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  {active.systemName && (
                    <button
                      type="button"
                      onClick={handleCopySystem}
                      className="px-2.5 py-1.5 border border-[#32394B] bg-[#161922] text-[10px] font-mono-tabular uppercase text-[#E6E8EE] hover:border-[#4FB39A] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {copiedSys ? (
                        <>
                          <Check className="w-3 h-3 text-[#4FB39A]" />
                          <span className="text-[#4FB39A]">System Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-[#6CC6FF]" />
                          <span>Copy System</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Transmission Body */}
                <div className="p-6 text-[13.5px] leading-7 text-[#D4DAE6] whitespace-pre-wrap">
                  {active.body.trim()
                    ? active.body.replace(/\s*\/\s*/g, "\n\n")
                    : "No transmission text logged for this beacon yet."}
                </div>
              </article>
            ) : (
              <div className="p-6 border border-[#242936] bg-[#101218]/90 text-xs font-mono-tabular text-[#8B93A7]">
                Select a Tourist Beacon from the roster to inspect its transmission log.
              </div>
            )}
          </section>

          {/* Right Context & Related Beacons Rail */}
          <aside className="xl:w-80 2xl:w-96 border-t xl:border-t-0 xl:border-l border-[#242936] bg-[#0B0D12]/90 p-4 space-y-4 shrink-0 xl:overflow-y-auto font-mono-tabular">
            {active && (
              <>
                <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2 text-[11px]">
                  <div className="text-[10px] uppercase tracking-[0.14em] text-[#EDF2FA]">
                    Beacon Telemetry
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Designation</span>
                    <span className="text-[#6CC6FF]">#{active.beaconId}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Category</span>
                    <span className="text-[#E6E8EE] text-right">
                      {active.beaconSet || "Visitor"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Star System</span>
                    <span className="text-[#4FB39A] text-right truncate">
                      {active.systemName || "--"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Entry Distance</span>
                    <span className="text-[#E6E8EE]">
                      {active.distanceLs || "--"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 text-[#8B93A7]">
                    <span>Transmission</span>
                    <span className="text-[#E6E8EE]">
                      {active.body.trim()
                        ? `${active.body.trim().split(/\s+/).length} words`
                        : "Unlogged"}
                    </span>
                  </div>
                </div>

                {sameSystemBeacons.length > 0 && (
                  <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2">
                    <div className="text-[10px] uppercase tracking-[0.14em] text-[#4FB39A]">
                      Other Beacons In {active.systemName} ({sameSystemBeacons.length})
                    </div>
                    <div className="space-y-1.5">
                      {sameSystemBeacons.map((b) => (
                        <button
                          key={b.beaconId}
                          type="button"
                          onClick={() => setSelectedId(b.beaconId)}
                          className="w-full text-left p-2 border border-[#242936] bg-[#090A0D] hover:border-[#3B9EFF] cursor-pointer"
                        >
                          <div className="text-[10px] text-[#6CC6FF]">
                            #{b.beaconId} · {b.distanceLs || "--"}
                          </div>
                          <div className="text-[11px] text-[#EDF2FA] truncate">
                            {b.name}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {nearbyInSet.length > 0 && (
                  <div className="border border-[#242936] bg-[#101218] p-3.5 space-y-2">
                    <div className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
                      Adjacent In Current Filter
                    </div>
                    <div className="space-y-1.5">
                      {nearbyInSet.map((b) => (
                        <button
                          key={b.beaconId}
                          type="button"
                          onClick={() => setSelectedId(b.beaconId)}
                          className="w-full text-left p-2 border border-[#242936] bg-[#090A0D] hover:border-[#3B9EFF] cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="text-[#6CC6FF]">#{b.beaconId}</span>
                            <span className="text-[#5A6275] truncate">
                              {b.systemName}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#E6E8EE] truncate mt-0.5">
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
