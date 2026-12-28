import type { KeyboardEvent, ReactNode } from "react";

export interface TabBarItem<T extends string = string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
  disabled?: boolean;
}

export interface TabBarProps<T extends string = string> {
  items: readonly TabBarItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function TabBar<T extends string = string>({
  items,
  activeId,
  onChange,
  ariaLabel = "Workspace sections",
  className = "",
}: TabBarProps<T>) {
  const enabled = items.filter((item) => !item.disabled);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentId: T) => {
    if (enabled.length < 2) return;
    const idx = enabled.findIndex((item) => item.id === currentId);
    if (idx === -1) return;
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % enabled.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + enabled.length) % enabled.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = enabled.length - 1;
    if (nextIdx !== -1) {
      e.preventDefault();
      onChange(enabled[nextIdx].id);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex flex-wrap items-center gap-1 border-b border-hairline pb-1 ${className}`.trim()}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => handleKeyDown(e, item.id)}
            className={`relative inline-flex items-center gap-1.5 min-h-8 px-3 py-1 rounded-md text-caption font-display font-medium transition-[background-color,color,border-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-hud)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              active
                ? "bg-accent-wash text-ink border border-accent/55 shadow-[var(--glow-accent-sm)]"
                : "bg-transparent text-ink-secondary hover:text-ink hover:bg-surface-hover border border-transparent"
            }`}
          >
            {item.icon && <span className="shrink-0">{item.icon}</span>}
            <span>{item.label}</span>
            {item.badge && <span className="shrink-0">{item.badge}</span>}
            {active && (
              <span
                aria-hidden="true"
                className="absolute left-2 right-2 -bottom-[5px] h-[2px] bg-accent rounded-full"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
