import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

export interface CopyNameButtonProps {
  /** Exact text copied to clipboard (station/depot name, carrier callsign, etc.). */
  value: string;
  /** Optional tooltip label override; defaults to `Copy "<value>"`. */
  title?: string;
  /** Optional ARIA label override; defaults to `Copy <value>`. */
  ariaLabel?: string;
  className?: string;
}

/**
 * Compact one-click iconized clipboard button for copying station, depot, asset,
 * or carrier names straight into Elite Dangerous or Discord.
 */
export function CopyNameButton({
  value,
  title,
  ariaLabel,
  className = "",
}: CopyNameButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const cleanValue = value.trim();
  if (!cleanValue) return null;

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(cleanValue);
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = cleanValue;
        ta.setAttribute("readonly", "");
        ta.className = "fixed opacity-0 pointer-events-none";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        // Ignore clipboard errors in headless/restricted environments
      }
    }
    setCopied(true);
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, 1500);
  };

  const tooltip = copied ? `Copied "${cleanValue}"` : (title ?? `Copy "${cleanValue}"`);

  return (
    <button
      type="button"
      onClick={(e) => void handleCopy(e)}
      data-copy-value={cleanValue}
      title={tooltip}
      aria-label={ariaLabel ?? `Copy ${cleanValue}`}
      className={`p-1 border transition-colors cursor-pointer inline-flex items-center justify-center ${
        copied
          ? "border-status-complete/55 bg-status-complete/15 text-status-complete"
          : "border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/55"
      } ${className}`.trim()}
    >
      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
    </button>
  );
}
