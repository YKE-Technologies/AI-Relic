import type { ButtonHTMLAttributes, ReactNode } from "react";

export interface ListRowProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title"> {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  selected?: boolean;
}

/**
 * Plan 91 M91.3 — Archetype #6: List / Feed Row.
 * 44px minimum target height, 14px primary title, 13px secondary metadata, tabular trailing value.
 */
export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  selected = false,
  className = "",
  ...rest
}: ListRowProps) {
  return (
    <button
      type="button"
      className={`w-full min-h-11 px-3.5 py-2.5 text-left flex items-center gap-3 border-l-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent ${
        selected
          ? "bg-accent/14 border-accent text-ink"
          : "border-transparent hover:bg-surface-hover/70 text-ink"
      } ${className}`.trim()}
      {...rest}
    >
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        <div className="text-body font-medium text-ink truncate">{title}</div>
        {subtitle && (
          <div className="text-caption text-ink-secondary truncate mt-0.5">
            {subtitle}
          </div>
        )}
      </div>
      {trailing && (
        <div className="shrink-0 text-caption font-mono-tabular text-ink-secondary">
          {trailing}
        </div>
      )}
    </button>
  );
}
