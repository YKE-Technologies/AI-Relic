import type { ReactNode } from "react";
import { Check, Copy, X } from "lucide-react";

export type ToastTone = "info" | "success" | "warning" | "critical";

export interface ToastProps {
  tone?: ToastTone;
  title: string;
  detail: string;
  category?: string;
  icon?: ReactNode;
  onOpen?: () => void;
  onCopy?: () => void;
  copied?: boolean;
  onDismiss: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  className?: string;
}

const TONE_BORDER: Record<ToastTone, string> = {
  info: "border-l-status-nominal",
  success: "border-l-status-complete",
  warning: "border-l-status-active",
  critical: "border-l-status-critical",
};

export function Toast({
  tone = "info",
  title,
  detail,
  category,
  icon,
  onOpen,
  onCopy,
  copied = false,
  onDismiss,
  onMouseEnter,
  onMouseLeave,
  className = "",
}: ToastProps) {
  return (
    <div
      role="status"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`pointer-events-auto w-80 rounded-md bg-surface-popover/96 border border-line-strong border-l-2 ${TONE_BORDER[tone]} shadow-[var(--shadow-panel)] backdrop-blur-sm transition-all duration-[var(--motion-fast)] ${className}`.trim()}
    >
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
        <button
          type="button"
          onClick={onOpen}
          className={`flex-1 min-w-0 text-left ${
            onOpen ? "cursor-pointer group" : "cursor-default"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption font-display font-semibold text-ink group-hover:text-accent-hi transition-colors truncate">
              {title}
            </span>
            {category && (
              <span className="text-micro font-mono-tabular uppercase text-ink-tertiary shrink-0">
                {category}
              </span>
            )}
          </div>
          <p className="text-caption text-ink-secondary leading-snug mt-0.5 break-words">
            {detail}
          </p>
        </button>
        {onCopy && (
          <button
            type="button"
            title="Copy diagnostic report to clipboard"
            aria-label="Copy diagnostic report"
            onClick={onCopy}
            className="px-1.5 py-0.5 rounded-sm border border-line-strong bg-surface-inset hover:border-accent text-micro font-mono-tabular text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-2.5 h-2.5 text-status-complete" />
                <span className="text-status-complete">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-2.5 h-2.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        )}
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={onDismiss}
          className="text-ink-tertiary hover:text-ink p-0.5 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
