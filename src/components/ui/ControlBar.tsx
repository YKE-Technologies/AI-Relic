import type { ReactNode } from "react";

export interface ControlBarProps {
  children: ReactNode;
  trailing?: ReactNode;
  className?: string;
}

/**
 * Plan 91 M91.3 — Archetype #8: Control Strip / Filter Bar.
 * Consistent flex alignment, 32-34px control rhythm, and clean hairline framing.
 */
export function ControlBar({ children, trailing, className = "" }: ControlBarProps) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-hairline bg-surface-panel/80 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">{children}</div>
      {trailing && <div className="flex flex-wrap items-center gap-2 shrink-0">{trailing}</div>}
    </div>
  );
}
