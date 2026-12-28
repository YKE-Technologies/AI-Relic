import type { HTMLAttributes, ReactNode } from "react";

export type BadgeTone =
  | "nominal"
  | "active"
  | "warning"
  | "critical"
  | "complete"
  | "neutral";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  children: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  nominal: "bg-status-nominal-wash text-status-nominal border-status-nominal/40",
  active: "bg-status-active-wash text-status-active border-status-active/40",
  warning: "bg-status-warning-wash text-status-warning border-status-warning/40",
  critical: "bg-status-critical-wash text-status-critical border-status-critical/45",
  complete: "bg-status-complete-wash text-status-complete border-status-complete/40",
  neutral: "bg-surface-elevated text-ink-secondary border-hairline",
};

export function Badge({
  tone = "neutral",
  className = "",
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border text-micro font-mono-tabular uppercase tracking-[0.08em] leading-none ${TONE_CLASSES[tone]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </span>
  );
}
