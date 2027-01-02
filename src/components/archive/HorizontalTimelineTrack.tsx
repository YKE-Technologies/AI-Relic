import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  buildTimelineYearBuckets,
  type TimelineTrackItem,
} from "../../lib/archive/timelineTrack";

export interface HorizontalTimelineTrackProps<T extends TimelineTrackItem> {
  entries: readonly T[];
  activeKey: string | null;
  onSelectKey: (key: string) => void;
  dotClassForLane: (lane: string) => string;
}

/**
 * Plan 110 M110.2 — Interactive Horizontal Chronology Track (`2026` -> `3312`).
 * Supports smooth center-on-select, wheel horizontal scrub, pointer drag-to-pan,
 * year density bars, hover preview, and Left/Right arrow stepping.
 */
export function HorizontalTimelineTrack<T extends TimelineTrackItem>({
  entries,
  activeKey,
  onSelectKey,
  dotClassForLane,
}: HorizontalTimelineTrackProps<T>) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const activeNodeRef = useRef<HTMLButtonElement | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; scrollLeft: number }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
  });
  const [hovered, setHovered] = useState<T | null>(null);

  const buckets = useMemo(() => buildTimelineYearBuckets(entries), [entries]);
  const activeIdx = useMemo(
    () => entries.findIndex((e) => e.key === activeKey),
    [entries, activeKey]
  );
  const activeItem = activeIdx >= 0 ? entries[activeIdx] : entries[0] ?? null;

  // Smoothly scroll the selected node into horizontal center
  useEffect(() => {
    const node = activeNodeRef.current;
    if (!node) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [activeKey]);

  // ArrowLeft / ArrowRight stepping when not typing
  useEffect(() => {
    if (entries.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowRight" && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const next = Math.min(entries.length - 1, (activeIdx < 0 ? 0 : activeIdx) + 1);
        if (entries[next]) {
          e.preventDefault();
          onSelectKey(entries[next].key);
        }
      } else if (e.key === "ArrowLeft" && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const prev = Math.max(0, (activeIdx < 0 ? 0 : activeIdx) - 1);
        if (entries[prev]) {
          e.preventDefault();
          onSelectKey(entries[prev].key);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [entries, activeIdx, onSelectKey]);

  const stepBy = (delta: number) => {
    if (entries.length === 0) return;
    const next = Math.max(0, Math.min(entries.length - 1, (activeIdx < 0 ? 0 : activeIdx) + delta));
    onSelectKey(entries[next].key);
  };

  if (entries.length === 0) return null;

  const previewItem = hovered ?? activeItem;

  return (
    <div className="border-b border-hairline bg-surface-panel/90 px-4 py-2.5 shrink-0 select-none">
      {/* Top Meta Bar: Active/Hovered Readout + Stepper Controls */}
      <div className="flex items-center justify-between gap-3 mb-2 font-mono-tabular">
        <div className="min-w-0 flex items-center gap-2 text-micro">
          <span className="px-1.5 py-0.5 border border-accent/50 bg-accent/15 text-accent-hi font-semibold shrink-0">
            {previewItem?.dateLabel ?? "--"}
          </span>
          <span className="text-ink truncate font-sans text-xs font-medium">
            {previewItem?.title ?? ""}
          </span>
          <span className="text-ink-tertiary shrink-0">
            ({activeIdx >= 0 ? activeIdx + 1 : 1} / {entries.length})
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => stepBy(-1)}
            disabled={activeIdx <= 0}
            title="Previous event (Left Arrow)"
            className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent disabled:opacity-35 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => stepBy(1)}
            disabled={activeIdx >= entries.length - 1}
            title="Next event (Right Arrow)"
            className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-accent disabled:opacity-35 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Horizontal Interactive Scrubber Rail */}
      <div
        ref={railRef}
        onWheel={(e) => {
          const el = railRef.current;
          if (!el) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            el.scrollLeft += e.deltaY;
          }
        }}
        onPointerDown={(e) => {
          const el = railRef.current;
          if (!el) return;
          dragRef.current = {
            active: true,
            startX: e.clientX,
            scrollLeft: el.scrollLeft,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active || !railRef.current) return;
          railRef.current.scrollLeft =
            dragRef.current.scrollLeft - (e.clientX - dragRef.current.startX);
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setHovered(null);
        }}
        className="relative overflow-x-auto pb-1.5 cursor-grab active:cursor-grabbing"
      >
        <div className="relative inline-flex items-end gap-3 px-4 pt-3 pb-5 min-w-full">
          {/* Continuous Horizontal Axis Line */}
          <div className="pointer-events-none absolute left-0 right-0 bottom-5 h-px bg-line-strong/80" />

          {buckets.map((bucket) => {
            const yearEvents = entries.filter((e) => e.year === bucket.year);
            const hasActive = yearEvents.some((e) => e.key === activeItem?.key);
            return (
              <div
                key={bucket.year}
                className="relative flex flex-col items-center shrink-0"
              >
                {/* Density Sparkline Bar */}
                <div className="h-5 flex items-end mb-1">
                  <div
                    className={`w-1.5 transition-all duration-300 ${
                      hasActive ? "bg-accent" : "bg-ink-tertiary/35"
                    }`}
                    style={{ height: `${Math.round(bucket.densityNorm * 100)}%` }}
                    title={`${bucket.year}: ${bucket.count} event${bucket.count === 1 ? "" : "s"}`}
                  />
                </div>

                {/* Event Nodes for this Year */}
                <div className="flex items-center gap-1.5 px-1">
                  {yearEvents.map((ev) => {
                    const isSelected = ev.key === activeItem?.key;
                    return (
                      <button
                        key={ev.key}
                        ref={isSelected ? activeNodeRef : undefined}
                        type="button"
                        onClick={() => onSelectKey(ev.key)}
                        onMouseEnter={() => setHovered(ev)}
                        onMouseLeave={() => setHovered(null)}
                        title={`${ev.dateLabel}: ${ev.title}`}
                        className={`relative rounded-full transition-all duration-200 cursor-pointer ${
                          isSelected
                            ? "w-3.5 h-3.5 bg-accent ring-4 ring-accent/30 scale-110 z-10"
                            : `w-2.5 h-2.5 ${dotClassForLane(ev.lane)} opacity-75 hover:opacity-100 hover:scale-125`
                        }`}
                      />
                    );
                  })}
                </div>

                {/* Year Tick Label */}
                <button
                  type="button"
                  onClick={() => onSelectKey(bucket.firstKey)}
                  className={`mt-1.5 text-micro font-mono-tabular cursor-pointer transition-colors ${
                    hasActive
                      ? "text-accent-hi font-semibold"
                      : "text-ink-tertiary hover:text-ink"
                  }`}
                >
                  {bucket.year}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
