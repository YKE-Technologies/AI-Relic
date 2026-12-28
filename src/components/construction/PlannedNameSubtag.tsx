import { useEffect, useMemo, useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { useAppStore } from "../../store/appStore";
import {
  HIP_88323_ADDRESS,
  plannedNameSubtag,
  resolvePlannedNames,
  sanitizePlannedName,
  stableAssetKey,
  MAX_PLANNED_NAME_LEN,
  type RenameSite,
} from "../../lib/construction/plannedNames";

export interface PlannedNameTarget {
  key: string;
  marketId?: number | null;
  bodyId: number | null;
  /** Real in-game name (primary label, never replaced). */
  realName: string;
  kind: string;
}

function toSite(t: PlannedNameTarget): RenameSite {
  const stable = stableAssetKey({ key: t.key, marketId: t.marketId ?? null });
  const aliases = new Set([t.key, stable]);
  const m = /^market:(\d+)$/.exec(stable);
  if (m) {
    aliases.add(`depot:${m[1]}`);
    aliases.add(`station:${m[1]}`);
  }
  return {
    key: t.key,
    stableKey: stable,
    aliases: [...aliases],
    bodyId: t.bodyId,
    name: t.realName,
    slotKind: "orbital",
    state: "built",
    detail: "",
    kind: t.kind,
    marketId: t.marketId ?? null,
    source: null,
    planId: t.key.startsWith("plan:") ? t.key.slice(5) : null,
  };
}

/**
 * Secondary planned-name badge rendered beneath the real in-game name.
 * Renders nothing when no planned name exists for this asset in the active system.
 */
export function PlannedNameSubtag({
  target,
  editable = false,
  className = "",
}: {
  target: PlannedNameTarget;
  editable?: boolean;
  className?: string;
}) {
  const plannedNames = useAppStore((s) => s.plannedNames);
  const plannedNamesSystem = useAppStore((s) => s.plannedNamesSystemAddress);
  const snapshotSystem = useAppStore((s) => s.snapshot?.systemAddress ?? HIP_88323_ADDRESS);
  const savePlannedName = useAppStore((s) => s.savePlannedName);
  const clearPlannedName = useAppStore((s) => s.clearPlannedName);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  usePlannedNamesForActiveSystem();

  const resolved = useMemo(() => {
    if (plannedNamesSystem !== snapshotSystem) return null;
    const records = Object.values(plannedNames).filter((r) => r.systemAddress === snapshotSystem);
    if (records.length === 0) return null;
    const res = resolvePlannedNames([toSite(target)], records);
    return res.bySiteKey.get(target.key) ?? null;
  }, [plannedNames, plannedNamesSystem, snapshotSystem, target.key, target.marketId, target.bodyId, target.realName, target.kind]);

  const info = resolved ? plannedNameSubtag(target.realName, resolved.record) : null;

  const startEdit = () => {
    setDraft(resolved?.record.plannedName ?? "");
    setEditing(true);
  };

  const commit = () => {
    const clean = sanitizePlannedName(draft);
    setEditing(false);
    if (!clean) return;
    void savePlannedName({
      assetKey: resolved?.storedKey ?? stableAssetKey({ key: target.key, marketId: target.marketId ?? null }),
      marketId: target.marketId ?? null,
      bodyId: target.bodyId,
      assetKind: target.kind,
      originalName: resolved?.record.originalName ?? target.realName,
      plannedName: clean,
    });
  };

  if (editing) {
    return (
      <div className={`flex items-center gap-1 mt-0.5 ${className}`}>
        <span className="text-caption text-ink-secondary">Planned:</span>
        <input
          autoFocus
          value={draft}
          maxLength={MAX_PLANNED_NAME_LEN}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setEditing(false);
          }}
          onBlur={commit}
          placeholder="Desired name"
          aria-label={`Planned name for ${target.realName}`}
          className="bg-surface-inset border border-hairline px-1.5 py-0.5 text-caption text-ink w-44"
        />
        <button
          type="button"
          title="Cancel"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setEditing(false)}
          className="p-0.5 text-ink-secondary hover:text-ink cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    );
  }

  if (!info && !editable) return null;

  const tone =
    info?.kind === "applied"
      ? "text-status-complete"
      : info?.kind === "orphaned"
        ? "text-status-active"
        : "text-accent-hi";

  return (
    <div className={`flex items-center gap-1.5 mt-0.5 text-caption ${className}`}>
      {info && (
        <span className={`inline-flex items-center gap-1 ${tone}`} title={`Real in-game name: ${target.realName}`}>
          {info.kind === "applied" ? <Check className="w-3 h-3" /> : <span aria-hidden="true">↳</span>}
          <span>{info.text}</span>
        </span>
      )}
      {editable && (
        <button
          type="button"
          title={info ? "Edit planned name" : "Plan a name for this asset"}
          onClick={startEdit}
          className="p-0.5 text-ink-secondary hover:text-accent-hi cursor-pointer"
        >
          <Pencil className="w-3 h-3" />
        </button>
      )}
      {editable && resolved && (
        <button
          type="button"
          title="Clear planned name"
          onClick={() => void clearPlannedName(resolved.storedKey)}
          className="p-0.5 text-ink-secondary hover:text-ink cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}

export function usePlannedNamesForActiveSystem(): void {
  const systemAddress = useAppStore((s) => s.snapshot?.systemAddress ?? null);
  const loadedFor = useAppStore((s) => s.plannedNamesSystemAddress);
  const loadPlannedNames = useAppStore((s) => s.loadPlannedNames);
  useEffect(() => {
    if (systemAddress != null && loadedFor !== systemAddress) {
      void loadPlannedNames(systemAddress);
    }
  }, [systemAddress, loadedFor, loadPlannedNames]);
}
