import { useState, type MouseEvent } from "react";
import { Check, Copy } from "lucide-react";

export interface CopyChipProps {
  /** Primary text copied on click (e.g. star system name for Elite Galaxy Map). */
  value: string;
  /** Optional display text; defaults to `value`. */
  label?: string;
  /** Optional secondary text copied as `"value / shiftValue"` when Shift+Clicked. */
  shiftValue?: string | null;
  compact?: boolean;
  className?: string;
  title?: string;
}

/**
 * Plan 92 Pillar 3 — Whisper-quiet 1-click copy chip with inline Check flash (zero toast spam).
 */
export function CopyChip({
  value,
  label,
  shiftValue,
  compact = false,
  className = "",
  title,
}: CopyChipProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const payload =
      e.shiftKey && shiftValue?.trim() ? `${value} / ${shiftValue.trim()}` : value;
    void navigator.clipboard?.writeText(payload).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={
        title ??
        (shiftValue
          ? `Click to copy "${value}" · Shift+Click to copy "${value} / ${shiftValue}"`
          : `Click to copy "${value}"`)
      }
      className={`group inline-flex items-center gap-1 border border-hairline/80 bg-surface-canvas/80 hover:border-accent/60 hover:text-accent-hi transition-colors cursor-pointer ${
        compact ? "px-1.5 py-0.5 text-micro" : "px-2 py-0.5 text-caption"
      } ${copied ? "border-status-complete/60 text-status-complete" : "text-ink"} ${className}`}
    >
      <span className="truncate">{label ?? value}</span>
      {copied ? (
        <Check className="w-3 h-3 shrink-0 text-status-complete" />
      ) : (
        <Copy className="w-3 h-3 shrink-0 text-ink-tertiary group-hover:text-accent-hi" />
      )}
    </button>
  );
}
