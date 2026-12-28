import type { HTMLAttributes, ReactNode } from "react";

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode;
  eyebrow?: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  hudFrame?: boolean;
  chamfer?: boolean;
  padded?: boolean;
  as?: "section" | "div" | "article";
  children: ReactNode;
}

export function Panel({
  title,
  eyebrow,
  icon,
  badge,
  actions,
  hudFrame = true,
  chamfer = true,
  padded = true,
  as: Tag = "section",
  className = "",
  children,
  ...rest
}: PanelProps) {
  const hasHeader = Boolean(title || eyebrow || icon || badge || actions);
  const frameCls = hudFrame ? "relic-hud-frame" : "";
  const chamferCls = hudFrame && chamfer ? "relic-hud-chamfer" : "";

  return (
    <Tag
      className={`relic-panel rounded-lg ${frameCls} ${chamferCls} ${className}`.trim()}
      {...rest}
    >
      {hasHeader && (
        <header className="flex items-center justify-between gap-2 px-[var(--space-panel-pad)] py-2.5 border-b border-hairline">
          <div className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className="w-0.5 h-3.5 bg-accent shrink-0 rounded-sm"
            />
            {icon && <span className="text-accent shrink-0">{icon}</span>}
            <div className="min-w-0">
              {eyebrow && (
                <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary truncate">
                  {eyebrow}
                </div>
              )}
              {title && (
                <h2 className="text-caption font-display font-semibold uppercase tracking-[0.14em] text-ink truncate">
                  {title}
                </h2>
              )}
            </div>
            {badge && <div className="shrink-0">{badge}</div>}
          </div>
          {actions && (
            <div className="flex items-center gap-1.5 shrink-0">{actions}</div>
          )}
        </header>
      )}
      <div className={padded ? "p-[var(--space-panel-pad)]" : ""}>{children}</div>
    </Tag>
  );
}
