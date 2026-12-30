export interface QuietDeltaBadgeProps {
  /** Signed percentage or numeric delta (0 renders quietly without a box border). */
  value: number;
  suffix?: string;
  decimals?: number;
  /** Optional custom text for zero value (defaults to "0.0%" when suffix="%"). */
  zeroLabel?: string;
  className?: string;
}

/**
 * Plan 85 M85.4: Quiet-default delta badge.
 * Strips rectangular borders off zero-change values so real positive/negative
 * telemetry swings dominate eye-flow without adding extra visual clutter.
 */
export function QuietDeltaBadge({
  value,
  suffix = "%",
  decimals = 1,
  zeroLabel,
  className = "",
}: QuietDeltaBadgeProps) {
  const safe = Number.isFinite(value) ? value : 0;
  const formattedAbs = Math.abs(safe).toFixed(decimals);
  if (safe > 0) {
    return (
      <span
        className={`text-micro font-mono-tabular px-1.5 py-0.5 border border-status-complete/40 bg-status-complete/10 text-status-complete ${className}`.trim()}
      >
        +{formattedAbs}
        {suffix}
      </span>
    );
  }
  if (safe < 0) {
    return (
      <span
        className={`text-micro font-mono-tabular px-1.5 py-0.5 border border-status-critical/40 bg-status-critical/10 text-status-warning ${className}`.trim()}
      >
        -{formattedAbs}
        {suffix}
      </span>
    );
  }
  return (
    <span className={`text-micro font-mono-tabular text-ink-tertiary ${className}`.trim()}>
      {zeroLabel ?? `0.${"0".repeat(Math.max(0, decimals))}${suffix}`}
    </span>
  );
}
