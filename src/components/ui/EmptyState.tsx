import type { ReactNode } from "react";

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/**
 * Plan 91 M91.3 — Archetype #14: Empty State.
 * Compact recessed L-1 block with dashed hairline, clear 14px title, and 1-line guidance.
 */
export function EmptyState({
  title,
  description,
  icon,
  action,
  className = "",
}: EmptyStateProps) {
  return (
    <div
      className={`border border-dashed border-hairline bg-surface-inset/70 px-5 py-8 text-center flex flex-col items-center justify-center gap-2 ${className}`.trim()}
    >
      {icon && <div className="text-ink-tertiary">{icon}</div>}
      <div className="text-body font-semibold text-ink">{title}</div>
      {description && (
        <p className="text-caption text-ink-secondary max-w-md leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
