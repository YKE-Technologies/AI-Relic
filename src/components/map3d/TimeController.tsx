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
    <div className="bg-[#101218]/95 border-t border-[#242936] px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 select-none overflow-x-auto">
      {/* Left: Transport & Direction */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setTimeDirection(-1)}
          title="Reverse 4D propagation"
          className={`p-1.5 border text-[11px] transition-colors cursor-pointer ${
            timeDirection === -1
              ? "border-[#D93848]/70 bg-[#D93848]/20 text-[#F04E5E]"
              : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
          }`}
        >
          <Rewind className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={togglePlaying}
          title={isPlaying ? "Pause 4D epoch" : "Play 4D epoch"}
          className={`px-2 py-1.5 border flex items-center gap-1 text-[10px] font-mono-tabular uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
            isPlaying
              ? "border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF]"
              : "border-[#D99B38]/60 bg-[#D99B38]/15 text-[#D99B38]"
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
          className={`p-1.5 border text-[11px] transition-colors cursor-pointer ${
            timeDirection === 1
              ? "border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF]"
              : "border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#E6E8EE]"
          }`}
        >
          <FastForward className="w-3.5 h-3.5" />
        </button>

        <div className="h-4 w-px bg-[#242936] mx-1" />

        {/* Stepped Speed Presets */}
        <div className="flex items-center border border-[#242936] bg-[#090A0D]">
          {TIME_SPEED_PRESETS.map((preset) => {
            const active = speedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                onClick={() => setSpeedPresetId(preset.id)}
                className={`px-2 py-1 text-[10px] font-mono-tabular uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? "bg-[#3B9EFF]/20 text-[#6CC6FF]"
                    : "text-[#8B93A7] hover:text-[#E6E8EE]"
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
              } px-1.5 py-1 border border-[#242936] bg-[#090A0D] text-[10px] font-mono-tabular text-[#8B93A7] hover:text-[#E6E8EE] hover:border-[#32394B] whitespace-nowrap cursor-pointer`}
            >
              {btn.label}
            </button>
          ))}
          <button
            type="button"
            onClick={syncEpochNow}
            title="Snap back to live UTC clock"
            className="px-2 py-1 border border-[#242936] bg-[#090A0D] text-[10px] font-mono-tabular text-[#E6E8EE] hover:border-[#3B9EFF]/60 flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3 h-3 text-[#3B9EFF]" />
            <span>NOW</span>
          </button>
        </div>

        <div className="h-4 w-px bg-[#242936]" />

        <div className="flex items-center gap-1.5">
          <span
            className={`px-1.5 py-0.5 text-[9px] font-mono-tabular uppercase border whitespace-nowrap ${
              isLive
                ? "border-[#4FB39A]/50 bg-[#4FB39A]/15 text-[#4FB39A]"
                : "border-[#D99B38]/50 bg-[#D99B38]/15 text-[#D99B38]"
            }`}
          >
            {offsetLabel}
          </span>
          <span className="text-[11px] font-mono-tabular text-[#E6E8EE] tracking-wide whitespace-nowrap">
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
            className="hidden xl:inline-block bg-[#090A0D] border border-[#242936] text-[10px] font-mono-tabular text-[#8B93A7] px-1.5 py-0.5 focus:outline-none focus:border-[#3B9EFF]"
          />
        </div>
      </div>
    </div>
  );
}
