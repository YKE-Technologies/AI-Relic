import type { ReactNode } from "react";
import type { BadgeTone } from "./Badge";

export interface StatReadoutProps {
  label: ReactNode;
  value: ReactNode;
  unit?: string;
  delta?: ReactNode;
  deltaTone?: BadgeTone;
  sublabel?: ReactNode;
  size?: "md" | "kpi";
  className?: string;
}

const DELTA_TONE_CLASSES: Record<BadgeTone, string> = {
  nominal: "text-status-nominal",
  active: "text-status-active",
  warning: "text-status-warning",
  critical: "text-status-critical",
  complete: "text-status-complete",
  neutral: "text-ink-secondary",
};

export function StatReadout({
  label,
  value,
  unit,
  delta,
  deltaTone = "neutral",
  sublabel,
  size = "kpi",
  className = "",
}: StatReadoutProps) {
  return (
    <div className={`flex flex-col gap-0.5 min-w-0 ${className}`.trim()}>
      <span className="text-micro font-mono-tabular uppercase tracking-[0.12em] text-ink-tertiary truncate">
        {label}
      </span>
      <div className="flex items-baseline gap-1.5 min-w-0">
        <span
          className={`font-mono-tabular font-semibold text-ink leading-tight truncate ${
            size === "kpi" ? "text-kpi" : "text-subhead"
          }`}
        >
          {value}
        </span>
        {unit && (
          <span className="text-caption font-mono-tabular text-ink-secondary shrink-0">
            {unit}
          </span>
        )}
        {delta && (
          <span
            className={`text-caption font-mono-tabular shrink-0 ${DELTA_TONE_CLASSES[deltaTone]}`}
          >
            {delta}
          </span>
        )}
      </div>
      {sublabel && (
        <span className="text-caption text-ink-secondary truncate">{sublabel}</span>
      )}
    </div>
  );
}
