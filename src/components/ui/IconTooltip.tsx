import { useEffect, useRef, useState, type ReactNode } from "react";

export interface IconTooltipProps {
  label: string;
  detail?: string;
  shortcut?: string;
  children: ReactNode;
  align?: "left" | "center" | "right";
}

/**
 * Plan 92 Pillar 9 — Structured delayed hover/focus tooltip for icon-only buttons.
 */
export function IconTooltip({
  label,
  detail,
  shortcut,
  children,
  align = "center",
}: IconTooltipProps) {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<number | null>(null);

  const show = () => {
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setVisible(true), 200);
  };

  const hide = () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setVisible(false);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const alignClass =
    align === "left"
      ? "left-0"
      : align === "right"
        ? "right-0"
        : "left-1/2 -translate-x-1/2";

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {children}
      {visible && (
        <span
          role="tooltip"
          className={`pointer-events-none absolute top-full mt-1.5 z-[96] w-max max-w-xs px-2.5 py-1.5 border border-line-strong bg-surface-panel shadow-lg font-mono-tabular text-left ${alignClass}`}
        >
          <span className="flex items-center gap-2 text-micro text-ink font-medium">
            <span>{label}</span>
            {shortcut && (
              <kbd className="px-1 py-0.5 border border-hairline bg-surface-canvas text-micro text-accent-hi">
                {shortcut}
              </kbd>
            )}
          </span>
          {detail && (
            <span className="block mt-0.5 text-micro font-sans text-ink-secondary">
              {detail}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
