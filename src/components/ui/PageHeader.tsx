import type { ReactNode } from "react";

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/**
 * Plan 91 M91.3 — Archetype #1: Page Header.
 * Sentence-case 18px heading (`text-heading`), 13px secondary subtitle, bottom hairline,
 * and right-aligned action cluster.
 */
export function PageHeader({
  title,
  subtitle,
  icon,
  meta,
  actions,
  children,
  className = "",
}: PageHeaderProps) {
  return (
    <header
      className={`border-b border-hairline bg-surface-panel/95 px-5 py-3 shrink-0 space-y-2.5 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-heading font-display font-semibold text-ink flex items-center gap-2.5">
            {icon && <span className="text-accent-hi shrink-0">{icon}</span>}
            <span className="truncate">{title}</span>
            {meta && (
              <span className="text-micro font-mono-tabular text-ink-tertiary shrink-0">
                {meta}
              </span>
            )}
          </h1>
          {subtitle && (
            <p className="text-caption text-ink-secondary mt-0.5 leading-snug">
              {subtitle}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {actions}
          </div>
        )}
      </div>
      {children}
    </header>
  );
}
