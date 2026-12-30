import type { ReactNode } from "react";

export type MagnitudeBarTone = "accent" | "active" | "complete" | "critical";

export interface MagnitudeBarRowProps {
  /** Proportional bar fill from 0 to 100. */
  pct: number;
  tone?: MagnitudeBarTone;
  /** Optional vertical reference tick mark (0..100, e.g. 75 for BGS expansion threshold). */
  thresholdPct?: number;
  thresholdTitle?: string;
  /** Left side content (label, badges, pills). */
  left: ReactNode;
  /** Right side content (tabular readout, percentage, runs). */
  right: ReactNode;
  className?: string;
  title?: string;
}

const FILL_CLASSES: Record<MagnitudeBarTone, string> = {
  accent: "bg-accent/14 border-r border-accent/35",
  active: "bg-status-active/14 border-r border-status-active/35",
  complete: "bg-status-complete/14 border-r border-status-complete/35",
  critical: "bg-status-critical/14 border-r border-status-critical/35",
};

/**
 * Plan 85 M85.4: Embedded proportional magnitude bar row.
 * Turns flat numeric rows into instant-scan cockpit spectrographs while keeping
 * crisp tabular typography and strict semantic token discipline.
 */
export function MagnitudeBarRow({
  pct,
  tone = "active",
  thresholdPct,
  thresholdTitle,
  left,
  right,
  className = "",
  title,
}: MagnitudeBarRowProps) {
  const safePct = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
  const safeThreshold =
    thresholdPct != null && Number.isFinite(thresholdPct)
      ? Math.max(0, Math.min(100, thresholdPct))
      : null;

  return (
    <div
      title={title}
      className={`relative overflow-hidden px-3 py-2 flex items-center justify-between gap-2 font-mono-tabular text-xs ${className}`.trim()}
    >
      {safePct > 0 && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-200 ${FILL_CLASSES[tone]}`}
          style={{ width: `${safePct}%` }}
        />
      )}
      {safeThreshold != null && (
        <div
          aria-hidden="true"
          title={thresholdTitle}
          className="pointer-events-none absolute inset-y-0 w-px bg-ink/30"
          style={{ left: `${safeThreshold}%` }}
        />
      )}
      <div className="relative flex items-center gap-2 min-w-0">{left}</div>
      <div className="relative flex items-baseline gap-2 shrink-0">{right}</div>
    </div>
  );
}
