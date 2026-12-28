import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  eyebrow?: ReactNode;
  hudFrame?: boolean;
  maxWidthClass?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  eyebrow,
  hudFrame = true,
  maxWidthClass = "max-w-lg",
  footer,
  children,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-4 bg-surface-canvas/80 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${maxWidthClass} rounded-xl bg-surface-popover border border-line-strong shadow-[var(--shadow-panel)] ${
          hudFrame ? "relic-hud-frame relic-hud-chamfer" : ""
        }`}
      >
        {(title || eyebrow) && (
          <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-hairline">
            <div className="flex items-center gap-2 min-w-0">
              <span aria-hidden="true" className="w-0.5 h-4 bg-accent rounded-sm shrink-0" />
              <div className="min-w-0">
                {eyebrow && (
                  <div className="text-micro font-mono-tabular uppercase tracking-[0.14em] text-ink-tertiary truncate">
                    {eyebrow}
                  </div>
                )}
                {title && (
                  <h2 className="text-subhead font-display font-semibold text-ink truncate">
                    {title}
                  </h2>
                )}
              </div>
            </div>
            <button
              type="button"
              aria-label="Close dialog"
              onClick={onClose}
              className="p-1 rounded-md text-ink-secondary hover:text-ink hover:bg-surface-hover cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </header>
        )}
        <div className="p-4">{children}</div>
        {footer && (
          <footer className="flex items-center justify-end gap-2 px-4 py-3 border-t border-hairline">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
