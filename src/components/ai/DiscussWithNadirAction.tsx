import { MessageSquare } from "lucide-react";
import { AiGate, useAiEnabled } from "../ai/AiGate";
import { openCopilotWithHandoff, type ShellEntityRef } from "../../lib/shell/shellContext";

/**
 * Plan 35 M35.2 — inline "Discuss with Nadir" handoff. Opens the co-pilot drawer
 * seeded with one exact record. Always rendered through <AiGate>, so it does not
 * exist in Zero-AI Mode.
 */
export function DiscussWithNadirAction({ entity, compact = false }: { entity: ShellEntityRef; compact?: boolean }) {
  return (
    <AiGate>
      <DiscussButton entity={entity} compact={compact} />
    </AiGate>
  );
}

function DiscussButton({ entity, compact }: { entity: ShellEntityRef; compact: boolean }) {
  const enabled = useAiEnabled();
  return (
    <button
      type="button"
      data-nadir-handoff={`${entity.kind}:${entity.id}`}
      onClick={(ev) => {
        ev.stopPropagation();
        openCopilotWithHandoff(entity, enabled);
      }}
      title={`Discuss ${entity.displayName} with Nadir`}
      aria-label={`Discuss ${entity.displayName} with Nadir`}
      className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline bg-surface-panel text-caption font-mono-tabular text-ink-secondary hover:text-accent-hi hover:border-accent/60 cursor-pointer whitespace-nowrap"
    >
      <MessageSquare className="w-3 h-3" />
      {!compact && <span>Discuss with Nadir</span>}
    </button>
  );
}

export default DiscussWithNadirAction;
