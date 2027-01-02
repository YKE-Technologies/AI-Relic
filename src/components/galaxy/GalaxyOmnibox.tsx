import { useEffect, useMemo, useRef, useState } from "react";
import { Compass, Globe, Search, Sparkles, X } from "lucide-react";
import { GALACTIC_REGIONS, getGalacticRegionName } from "../../lib/galaxy/galacticRegions";
import { searchGalaxyCatalog, type GalaxySearchHit } from "../../lib/ipc";

export interface GalaxyOmniboxProps {
  open: boolean;
  onClose: () => void;
  onSelectSystem: (hit: {
    systemAddress: number;
    name: string;
    posLy: [number, number, number];
  }) => void;
  onSelectRegion: (region: {
    id: number;
    name: string;
    centerLy: [number, number, number];
  }) => void;
}

type OmniboxItem =
  | { kind: "system"; hit: GalaxySearchHit }
  | { kind: "region"; id: number; name: string; centerLy: [number, number, number] };

export function GalaxyOmnibox({
  open,
  onClose,
  onSelectSystem,
  onSelectRegion,
}: GalaxyOmniboxProps) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<GalaxySearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      setHits([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      void searchGalaxyCatalog(q, 20)
        .then((res) => {
          if (!cancelled) {
            setHits(res);
            setActiveIdx(0);
          }
        })
        .catch(() => {
          if (!cancelled) setHits([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const regionMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GALACTIC_REGIONS.slice(0, 6);
    return GALACTIC_REGIONS.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 6);
  }, [query]);

  const items: OmniboxItem[] = useMemo(() => {
    const list: OmniboxItem[] = [];
    for (const hit of hits) list.push({ kind: "system", hit });
    for (const r of regionMatches) {
      list.push({ kind: "region", id: r.id, name: r.name, centerLy: r.centerLy });
    }
    return list;
  }, [hits, regionMatches]);

  const commitItem = (item: OmniboxItem) => {
    if (item.kind === "system") {
      onSelectSystem({
        systemAddress: item.hit.systemAddress,
        name: item.hit.name,
        posLy: item.hit.posLy,
      });
    } else {
      onSelectRegion({ id: item.id, name: item.name, centerLy: item.centerLy });
    }
    onClose();
  };

  if (!open) return null;

  return (
    <div
      className="absolute left-1/2 top-14 z-40 w-[440px] max-w-[calc(100%-64px)] -translate-x-1/2 rounded-sm border border-relic-accent/60 bg-relic-panel/95 shadow-2xl backdrop-blur"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          setActiveIdx((i) => Math.min(Math.max(0, items.length - 1), i + 1));
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setActiveIdx((i) => Math.max(0, i - 1));
        } else if (e.key === "Enter" && items[activeIdx]) {
          e.preventDefault();
          commitItem(items[activeIdx]);
        }
      }}
    >
      <div className="flex items-center gap-2 border-b border-relic-border px-3 py-2">
        <Search className="h-3.5 w-3.5 text-relic-accent" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search systems, anchors, or 42 galactic regions..."
          className="flex-1 bg-transparent font-mono text-xs text-relic-text outline-none placeholder:text-relic-text-muted"
        />
        {loading && (
          <span className="font-mono text-micro text-relic-text-muted">...</span>
        )}
        <button
          type="button"
          onClick={onClose}
          className="text-relic-text-muted hover:text-relic-text"
          title="Close (Esc)"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="max-h-72 overflow-y-auto divide-y divide-relic-border/40">
        {items.length === 0 ? (
          <div className="px-3 py-4 text-center font-mono text-caption text-relic-text-muted">
            {query.trim()
              ? "No matching systems or galactic regions."
              : "Type a star name or pick a Galactic Region below."}
          </div>
        ) : (
          items.map((item, idx) => {
            const active = idx === activeIdx;
            if (item.kind === "system") {
              const h = item.hit;
              return (
                <button
                  key={`sys-${h.systemAddress}`}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => commitItem(item)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                    active ? "bg-relic-accent/15 text-relic-text" : "text-relic-text-dim hover:bg-relic-elevated/50"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {h.isManaged ? (
                      <Sparkles className="h-3 w-3 shrink-0 text-relic-accent" />
                    ) : (
                      <Compass className="h-3 w-3 shrink-0 text-relic-text-muted" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs text-relic-text">{h.name}</div>
                      <div className="truncate font-mono text-micro text-relic-text-muted">
                        {getGalacticRegionName(h.regionId)}
                        {h.visitCount > 0 ? ` · ${h.visitCount} visits` : ""}
                        {h.isAnchor ? " · Anchor" : ""}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-micro text-relic-text-muted">
                    {Math.round(h.posLy[0])}, {Math.round(h.posLy[1])}, {Math.round(h.posLy[2])}
                  </span>
                </button>
              );
            }
            return (
              <button
                key={`reg-${item.id}`}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => commitItem(item)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                  active ? "bg-relic-accent/15 text-relic-text" : "text-relic-text-dim hover:bg-relic-elevated/50"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Globe className="h-3 w-3 shrink-0 text-amber-400" />
                  <div className="truncate font-mono text-xs text-relic-text">{item.name}</div>
                </div>
                <span className="shrink-0 font-mono text-micro text-amber-400/80">
                  REGION #{item.id}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
