import type { FusionThermalMode } from "../../lib/types";

interface FusionCoreBadgeProps {
  mode: FusionThermalMode;
  size?: number;
}

export function FusionCoreBadge({ mode, size = 28 }: FusionCoreBadgeProps) {
  const palette =
    mode === "sync_lock"
      ? {
          outer: "#3B9EFF",
          inner: "#6CC6FF",
          core: "#EDF2FA",
          glow: "rgba(59, 158, 255, 0.55)",
          kelvin: "11,400 K",
        }
      : mode === "thermal_alert"
        ? {
            outer: "#D99B38",
            inner: "#FF4D5E",
            core: "#FFE8C8",
            glow: "rgba(217, 155, 56, 0.55)",
            kelvin: "4,800 K",
          }
        : {
            outer: "#D93848",
            inner: "#F04E5E",
            core: "#FFD4D8",
            glow: "rgba(217, 56, 72, 0.55)",
            kelvin: "2,400 K",
          };

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      title={`Fusion Containment Core // ${palette.kelvin}`}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        style={{ filter: `drop-shadow(0 0 6px ${palette.glow})` }}
      >
        {/* Outer containment housing ticks */}
        <circle
          cx="20"
          cy="20"
          r="18"
          stroke="var(--relic-border-strong)"
          strokeWidth="1"
          strokeDasharray="2 3"
        />

        {/* Rotating segmented magnetic containment ring */}
        <g className="animate-core-spin">
          <circle
            cx="20"
            cy="20"
            r="14.5"
            stroke={palette.outer}
            strokeWidth="1.6"
            strokeDasharray="16 6.75"
            strokeLinecap="butt"
          />
        </g>

        {/* Counter-rotating inner field ring */}
        <g className="animate-core-spin-rev">
          <circle
            cx="20"
            cy="20"
            r="9.8"
            stroke={palette.inner}
            strokeWidth="1.1"
            strokeDasharray="8 7.4"
            opacity="0.9"
          />
        </g>

        {/* Suspended Relic Plasma Core */}
        <circle
          cx="20"
          cy="20"
          r="5.2"
          fill={palette.outer}
          opacity="0.35"
          className="animate-core-pulse"
        />
        <circle
          cx="20"
          cy="20"
          r="3.2"
          fill={palette.core}
          className="animate-core-pulse"
        />
      </svg>
    </div>
  );
}
