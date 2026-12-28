import { Play, Pause, RotateCcw, FastForward, Rewind } from "lucide-react";
import { TIME_SPEED_PRESETS, useAppStore } from "../../store/appStore";

const ED_YEAR_OFFSET = 1286; // Elite Dangerous Galactic Year (e.g. 2026 -> 3312)

function formatGalacticUtc(epochS: number): string {
  const d = new Date(epochS * 1000);
  if (Number.isNaN(d.getTime())) return "----";
  const galacticYear = d.getUTCFullYear() + ED_YEAR_OFFSET;
  const rest = d.toISOString().slice(4, 19).replace("T", " ");
  return `${galacticYear}${rest} UTC`;
}

function toDatetimeLocalValue(epochS: number): string {
  const d = new Date(epochS * 1000);
  if (Number.isNaN(d.getTime())) return "";
  const galacticYear = String(d.getUTCFullYear() + ED_YEAR_OFFSET).padStart(
    4,
    "0"
  );
  return `${galacticYear}${d.toISOString().slice(4, 16)}`;
}

function formatOffsetDays(epochS: number): string {
  const diffS = epochS - Date.now() / 1000;
  if (Math.abs(diffS) < 90) return "LIVE";
  const sign = diffS >= 0 ? "+" : "-";
  const absDays = Math.abs(diffS) / 86_400;
  if (absDays < 1) {
    return `${sign}${(Math.abs(diffS) / 3600).toFixed(1)}h`;
  }
  if (absDays < 365) {
    return `${sign}${absDays.toFixed(1)}d`;
  }
  return `${sign}${(absDays / 365.25).toFixed(2)}y`;
}

const COMPACT_SPEED_LABELS: Record<string, string> = {
  live: "1×",
  "1h": "1H/s",
  "1d": "1D/s",
  "10d": "10D/s",
  "1y": "1Y/s",
};

export function TimeController() {
  const epochUtcS = useAppStore((s) => s.epochUtcS);
  const isPlaying = useAppStore((s) => s.isPlaying);
  const timeDirection = useAppStore((s) => s.timeDirection);
  const speedPresetId = useAppStore((s) => s.speedPresetId);

  const togglePlaying = useAppStore((s) => s.togglePlaying);
  const setTimeDirection = useAppStore((s) => s.setTimeDirection);
  const setSpeedPresetId = useAppStore((s) => s.setSpeedPresetId);
  const setEpochUtcS = useAppStore((s) => s.setEpochUtcS);
  const syncEpochNow = useAppStore((s) => s.syncEpochNow);

  const offsetLabel = formatOffsetDays(epochUtcS);
  const isLive = offsetLabel === "LIVE" && speedPresetId === "live" && isPlaying;

  return (
    <div className="bg-surface-panel/95 border-t border-hairline px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 select-none overflow-x-auto">
      {/* Left: Transport & Direction */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setTimeDirection(-1)}
          title="Reverse 4D propagation"
          className={`p-1.5 border text-caption transition-colors cursor-pointer ${
            timeDirection === -1
              ? "border-status-critical/70 bg-status-critical/20 text-status-warning"
              : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
          }`}
        >
          <Rewind className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={togglePlaying}
          title={isPlaying ? "Pause 4D epoch" : "Play 4D epoch"}
          className={`px-2 py-1.5 border flex items-center gap-1 text-micro font-mono-tabular uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
            isPlaying
              ? "border-accent/60 bg-accent/15 text-accent-hi"
              : "border-status-active/60 bg-status-active/15 text-status-active"
          }`}
        >
          {isPlaying ? (
            <>
              <Pause className="w-3 h-3" />
              <span>RUN</span>
            </>
          ) : (
            <>
              <Play className="w-3 h-3" />
              <span>HOLD</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setTimeDirection(1)}
          title="Forward 4D propagation"
          className={`p-1.5 border text-caption transition-colors cursor-pointer ${
            timeDirection === 1
              ? "border-accent/60 bg-accent/15 text-accent-hi"
              : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
          }`}
        >
          <FastForward className="w-3.5 h-3.5" />
        </button>

        <div className="h-4 w-px bg-hairline mx-1" />

        {/* Stepped Speed Presets */}
        <div className="flex items-center border border-hairline bg-surface-canvas">
          {TIME_SPEED_PRESETS.map((preset) => {
            const active = speedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                onClick={() => setSpeedPresetId(preset.id)}
                className={`px-2 py-1 text-micro font-mono-tabular uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? "bg-accent/20 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {COMPACT_SPEED_LABELS[preset.id] ?? preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Epoch Readout, Quick Jumps, & Direct UTC Picker */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="flex items-center gap-1">
          {[
            { label: "-1Y", delta: -365.25 * 86_400, wideOnly: true },
            { label: "-30D", delta: -30 * 86_400, wideOnly: false },
            { label: "+30D", delta: 30 * 86_400, wideOnly: false },
            { label: "+1Y", delta: 365.25 * 86_400, wideOnly: true },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={() => setEpochUtcS(epochUtcS + btn.delta)}
              className={`${
                btn.wideOnly ? "hidden xl:inline-flex" : "inline-flex"
              } px-1.5 py-1 border border-hairline bg-surface-canvas text-micro font-mono-tabular text-ink-secondary hover:text-ink hover:border-line-strong whitespace-nowrap cursor-pointer`}
            >
              {btn.label}
            </button>
          ))}
          <button
            type="button"
            onClick={syncEpochNow}
            title="Snap back to live UTC clock"
            className="px-2 py-1 border border-hairline bg-surface-canvas text-micro font-mono-tabular text-ink hover:border-accent/60 flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-accent" />
            <span>NOW</span>
          </button>
        </div>

        <div className="h-4 w-px bg-hairline" />

        <div className="flex items-center gap-1.5">
          <span
            className={`px-1.5 py-0.5 text-micro font-mono-tabular uppercase border whitespace-nowrap ${
              isLive
                ? "border-status-complete/50 bg-status-complete/15 text-status-complete"
                : "border-status-active/50 bg-status-active/15 text-status-active"
            }`}
          >
            {offsetLabel}
          </span>
          <span className="text-caption font-mono-tabular text-ink tracking-wide whitespace-nowrap">
            {formatGalacticUtc(epochUtcS)}
          </span>
          <input
            type="datetime-local"
            aria-label="Jump to Galactic UTC epoch"
            value={toDatetimeLocalValue(epochUtcS)}
            onChange={(e) => {
              if (!e.target.value) return;
              const match = /^(\d{4})-(.+)$/.exec(e.target.value);
              if (!match) return;
              const realYear = Number(match[1]) - ED_YEAR_OFFSET;
              const parsed = Date.parse(`${realYear}-${match[2]}:00Z`);
              if (!Number.isNaN(parsed)) {
                setEpochUtcS(parsed / 1000);
              }
            }}
            className="hidden xl:inline-block bg-surface-canvas border border-hairline text-micro font-mono-tabular text-ink-secondary px-1.5 py-0.5 focus:outline-none focus:border-accent"
          />
        </div>
      </div>
    </div>
  );
}
