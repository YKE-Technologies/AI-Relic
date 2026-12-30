import type { ReactNode } from "react";

export type SpatialIconTone = "accent" | "active" | "complete" | "critical" | "neutral";

export interface SpatialIconRailItem {
  id: string;
  label: string;
  title?: string;
  icon: ReactNode;
  active?: boolean;
  tone?: SpatialIconTone;
  dividerBefore?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export interface SpatialIconRailProps {
  items: readonly SpatialIconRailItem[];
  /** Optional compact footer readout/action button (e.g., grid opacity cycle "55"). */
  footer?: ReactNode;
  ariaLabel?: string;
  className?: string;
}

const ACTIVE_TONE: Record<SpatialIconTone, string> = {
  accent: "bg-accent/18 text-accent-hi",
  active: "bg-status-active/18 text-status-active",
  complete: "bg-status-complete/18 text-status-complete",
  critical: "bg-status-critical/15 text-status-warning",
  neutral: "bg-surface-elevated text-ink",
};

/**
 * Plan 85 M85.4: Edge-docked 36 px vertical spatial icon rail.
 * Shared across Galactic Map, 3D System Map, and upcoming Plan 84 viewports so
 * canvas overlays stay collision-free at 150% DPI scaling.
 */
export function SpatialIconRail({
  items,
  footer,
  ariaLabel = "Map visual controls",
  className = "",
}: SpatialIconRailProps) {
  return (
    <div
      role="toolbar"
      aria-label={ariaLabel}
      aria-orientation="vertical"
      className={`pointer-events-auto flex flex-col items-center border border-hairline bg-surface-panel/90 backdrop-blur-xs ${className}`.trim()}
    >
      {items.map((item, idx) => {
        const tone = item.tone ?? "accent";
        return (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            aria-label={item.label}
            aria-pressed={item.active !== undefined ? item.active : undefined}
            title={item.title ?? item.label}
            onClick={item.onClick}
            className={`w-8 h-8 flex items-center justify-center cursor-pointer transition-colors disabled:opacity-35 ${
              idx > 0
                ? item.dividerBefore
                  ? "border-t-2 border-line-strong"
                  : "border-t border-hairline"
                : ""
            } ${
              item.active
                ? ACTIVE_TONE[tone]
                : "text-ink-tertiary hover:text-ink hover:bg-surface-hover/60"
            }`}
          >
            {item.icon}
          </button>
        );
      })}
      {footer}
    </div>
  );
}
