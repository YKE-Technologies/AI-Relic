import { useEffect, useState, useSyncExternalStore } from "react";
import { Sparkles, X } from "lucide-react";
import { useAppStore } from "../../store/appStore";
import {
  deriveVerifiedBriefs,
  dismissBrief,
  getShellContext,
  isBriefDismissed,
  openCopilotWithHandoff,
  pickVisibleBrief,
  subscribeShellSelection,
} from "../../lib/shell/shellContext";

/**
 * Plan 35 M35.2 — quiet ambient brief pill for the Plan 31 status strip.
 * Shows one verified insight; one click opens the drawer on it, one click dismisses.
 * Never a modal, never a sound. Only mounted inside <AiGate>.
 */
export function NadirBriefPill({ compact = false }: { compact?: boolean }) {
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const [, force] = useState(0);
  useEffect(() => subscribeShellSelection(() => force((n) => n + 1)), []);
  void snapshot;
  void liveTelemetry;
  useSyncExternalStore(subscribeShellSelection, () => 0, () => 0);

  const brief = pickVisibleBrief(deriveVerifiedBriefs(getShellContext()), isBriefDismissed);
  if (!brief) return null;

  return (
    <span
      data-nadir-brief={brief.id}
      className="shrink-0 inline-flex items-center border border-accent/50 bg-accent/12 text-caption font-mono-tabular"
    >
      <button
        type="button"
        onClick={() => openCopilotWithHandoff({ kind: "brief", id: brief.id, displayName: brief.text }, true)}
        title={`Nadir brief: ${brief.text} · Open co-pilot drawer`}
        className="flex items-center gap-1 px-2 py-0.5 text-accent-hi hover:text-ink cursor-pointer whitespace-nowrap"
      >
        <Sparkles className="w-3 h-3" />
        <span className="truncate max-w-[220px]">{compact ? "BRIEF" : brief.text}</span>
      </button>
      <button
        type="button"
        onClick={() => {
          dismissBrief(brief.id);
          force((n) => n + 1);
        }}
        title="Dismiss brief for this session"
        aria-label="Dismiss Nadir brief"
        className="px-1 py-0.5 border-l border-accent/40 text-ink-muted hover:text-ink cursor-pointer"
      >
        <X className="w-3 h-3" />
      </button>
    </span>
  );
}

export default NadirBriefPill;
