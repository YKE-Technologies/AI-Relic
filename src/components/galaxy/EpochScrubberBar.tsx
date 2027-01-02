import { useEffect, useMemo, useState } from "react";
import { Flag, Pause, Play, RotateCcw, X } from "lucide-react";
import type {
  CareerMilestone,
  FlightExpeditionSummary,
  GalaxyEpochSummary,
} from "../../lib/ipc";

export interface EpochScrubberBarProps {
  open: boolean;
  summary: GalaxyEpochSummary | null;
  minEpoch: number;
  maxEpoch: number;
  cursorEpoch: number;
  onRangeChange: (minEpoch: number, maxEpoch: number, cursorEpoch: number) => void;
  onFocusMilestone: (m: CareerMilestone) => void;
  onSelectExpedition: (exp: FlightExpeditionSummary) => void;
  onClose: () => void;
}

function formatEpochDate(sec: number): string {
  if (!sec || sec <= 0) return "All Time";
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

export function EpochScrubberBar({
  open,
  summary,
  minEpoch,
  maxEpoch,
  cursorEpoch,
  onRangeChange,
  onFocusMilestone,
  onSelectExpedition,
  onClose,
}: EpochScrubberBarProps) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 5 | 20>(5);

  const spanMin = summary?.minEpoch ?? 0;
  const spanMax = summary?.maxEpoch ?? 0;
  const hasRange = spanMax > spanMin;

  useEffect(() => {
    if (!playing || !hasRange) return;
    const stepPerTick = Math.max(86400, Math.round(((spanMax - spanMin) / 240) * (speed / 5)));
    const timer = setInterval(() => {
      const nextCursor = (cursorEpoch > spanMin ? cursorEpoch : minEpoch || spanMin) + stepPerTick;
      if (nextCursor >= spanMax) {
        onRangeChange(minEpoch || spanMin, spanMax, spanMax);
        setPlaying(false);
      } else {
        onRangeChange(minEpoch || spanMin, nextCursor, nextCursor);
      }
    }, 80);
    return () => clearInterval(timer);
  }, [playing, hasRange, spanMin, spanMax, speed, cursorEpoch, minEpoch, onRangeChange]);

  const maxBinJumps = useMemo(() => {
    const hist = summary?.histogram ?? [];
    return Math.max(1, ...hist.map((b) => b.jumpCount));
  }, [summary?.histogram]);

  if (!open) return null;

  const effectiveMin = minEpoch || spanMin;
  const effectiveMax = maxEpoch || spanMax;

  return (
    <div className="absolute bottom-3 left-14 right-56 z-30 rounded-sm border border-relic-border bg-relic-panel/95 px-3 py-2 shadow-xl backdrop-blur">
      <div className="flex items-center justify-between gap-2 pb-1.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasRange}
            onClick={() => {
              if (!playing && effectiveMax >= spanMax) {
                onRangeChange(spanMin, spanMin, spanMin);
              }
              setPlaying((p) => !p);
            }}
            className="flex h-6 w-6 items-center justify-center rounded-sm border border-relic-accent/60 bg-relic-accent/15 text-relic-accent hover:bg-relic-accent/25 disabled:opacity-40"
            title={playing ? "Pause Playback" : "Play Expedition Timeline"}
          >
            {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => setSpeed((s) => (s === 1 ? 5 : s === 5 ? 20 : 1))}
            className="rounded-sm border border-relic-border px-1.5 py-0.5 font-mono text-micro text-relic-text-dim hover:text-relic-text"
            title="Playback Speed"
          >
            {speed}x
          </button>
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              onRangeChange(0, 0, 0);
            }}
            className="rounded-sm border border-relic-border p-1 text-relic-text-muted hover:text-relic-text"
            title="Reset Epoch Filter"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
          <span className="font-mono text-caption text-relic-text">
            {formatEpochDate(effectiveMin)} &rarr; {formatEpochDate(effectiveMax)}
          </span>
          {summary && (
            <span className="font-mono text-micro text-relic-text-muted">
              {summary.totalJumps.toLocaleString()} jumps · {Math.round(summary.totalDistanceLy).toLocaleString()} LY
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-relic-text-muted hover:text-relic-text"
          title="Close Epoch Scrubber"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Monthly jump cadence sparkline */}
      {summary && summary.histogram.length > 0 && (
        <div className="mb-1.5 flex h-7 items-end gap-[2px] overflow-hidden rounded-sm bg-relic-void/70 px-1 py-0.5">
          {summary.histogram.map((bin) => {
            const pct = Math.max(8, Math.round((bin.jumpCount / maxBinJumps) * 100));
            const inRange =
              !hasRange ||
              (bin.epochEnd >= effectiveMin && bin.epochStart <= effectiveMax);
            return (
              <div
                key={bin.month}
                title={`${bin.month}: ${bin.jumpCount} jumps (${Math.round(bin.distLy)} LY)`}
                style={{ height: `${pct}%` }}
                className={`min-w-[3px] flex-1 rounded-t-[1px] transition-colors ${
                  inRange ? "bg-relic-accent/80" : "bg-relic-border/40"
                }`}
              />
            );
          })}
        </div>
      )}

      {/* Dual epoch range sliders */}
      {hasRange ? (
        <div className="grid grid-cols-2 gap-2">
          <input
            type="range"
            min={spanMin}
            max={spanMax}
            value={effectiveMin}
            onChange={(e) => {
              const v = Math.min(Number(e.target.value), effectiveMax);
              setPlaying(false);
              onRangeChange(v, effectiveMax, effectiveMax);
            }}
            className="h-1.5 w-full accent-relic-accent"
            aria-label="Start epoch"
          />
          <input
            type="range"
            min={spanMin}
            max={spanMax}
            value={effectiveMax}
            onChange={(e) => {
              const v = Math.max(Number(e.target.value), effectiveMin);
              setPlaying(false);
              onRangeChange(effectiveMin, v, v);
            }}
            className="h-1.5 w-full accent-relic-accent"
            aria-label="End epoch"
          />
        </div>
      ) : (
        <div className="font-mono text-micro text-relic-text-muted">
          Run Atlas Ingest or import flight logs to populate your career jump timeline.
        </div>
      )}

      {/* Career Milestones & Auto-Segmented Expeditions */}
      {summary && (summary.milestones.length > 0 || summary.expeditions.length > 0) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-relic-border/60 pt-1.5">
          {summary.milestones.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onFocusMilestone(m)}
              className="flex items-center gap-1 rounded-sm border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-micro text-amber-300 hover:bg-amber-500/20"
              title={`${m.label}: ${m.systemName} (${m.detail})`}
            >
              <Flag className="h-2.5 w-2.5" />
              <span>{m.systemName}</span>
            </button>
          ))}
          {summary.expeditions.slice(-4).map((exp) => (
            <button
              key={exp.id}
              type="button"
              onClick={() => {
                setPlaying(false);
                onRangeChange(exp.startEpoch, exp.endEpoch, exp.endEpoch);
                onSelectExpedition(exp);
              }}
              className="rounded-sm border border-relic-border bg-relic-elevated/60 px-1.5 py-0.5 font-mono text-micro text-relic-text-dim hover:border-relic-accent/60 hover:text-relic-text"
              title={`${exp.title}: ${exp.jumpCount} jumps, ${Math.round(exp.totalDistLy)} LY`}
            >
              {exp.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
