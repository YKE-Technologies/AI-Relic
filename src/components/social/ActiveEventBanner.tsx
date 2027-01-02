import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Calendar, Check, ExternalLink, Radio, X } from "lucide-react";
import {
  isTauriRuntime,
  listSquadronEventsFull,
  setSquadronEventSignup,
  type EventDomainId,
  type SquadronEventFull,
} from "../../lib/ipc";
import { findMatchingActiveEvents } from "../../lib/social/eventEngine";
import { useAppStore } from "../../store/appStore";

export interface ActiveEventBannerProps {
  domain: EventDomainId;
}

/**
 * Plan 90 M90.3 — Quiet single-row cockpit strip shown ONLY when a matching
 * Squadron Event is `live` or starting within 60 minutes. Dismissible per session.
 */
export function ActiveEventBanner({ domain }: ActiveEventBannerProps) {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const activeShip = useAppStore((s) => s.snapshot?.pilot.shipType ?? null);

  const [events, setEvents] = useState<SquadronEventFull[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await listSquadronEventsFull(null);
      setEvents(list);
    } catch {
      // Silent fail in browser mock or transient DB state
    }
  }, []);

  useEffect(() => {
    void load();
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    void listen("squadron-events://updated", () => {
      void load();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [load]);

  const active = useMemo(() => {
    const matches = findMatchingActiveEvents(events, domain);
    return matches.find((ev) => !dismissedIds.has(ev.id)) ?? null;
  }, [events, domain, dismissedIds]);

  if (!active) return null;

  const modProg = active.moduleProgress.find((m) => m.moduleId === domain) ?? active.moduleProgress[0];
  const isJoined = active.rsvpStatus === "going";

  const toggleJoin = async () => {
    setBusy(true);
    try {
      await setSquadronEventSignup(
        active.id,
        isJoined ? "none" : "going",
        active.roleSlots[0]?.slotId ?? null,
        activeShip
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-b border-accent/45 bg-accent/10 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-caption shrink-0">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="px-1.5 py-0.2 border border-accent/60 bg-accent/18 text-micro uppercase text-accent-hi inline-flex items-center gap-1">
          {active.status === "live" ? (
            <Radio className="w-3 h-3" />
          ) : (
            <Calendar className="w-3 h-3" />
          )}
          <span>{active.status === "live" ? "LIVE OP" : "STARTING SOON"}</span>
        </span>
        <span className="text-ink font-semibold truncate">{active.title}</span>
        {modProg && (
          <span className="text-ink-secondary">
            {modProg.totalProgress.toLocaleString()} / {modProg.goalAmount.toLocaleString()}{" "}
            {modProg.unit}
          </span>
        )}
        {active.stagingSystem && (
          <span className="text-ink-tertiary hidden sm:inline">
            · Staging: {active.stagingSystem}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggleJoin()}
          className={`px-2 py-0.5 border text-micro uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
            isJoined
              ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
              : "border-accent/60 bg-surface-canvas text-accent-hi hover:bg-accent/18"
          }`}
        >
          {isJoined && <Check className="w-3 h-3" />}
          <span>{isJoined ? "Joined" : "Join Live Event"}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveView("squadron")}
          className="text-micro uppercase text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
        >
          <span>Details</span>
          <ExternalLink className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => setDismissedIds((prev) => new Set(prev).add(active.id))}
          title="Dismiss banner for this session"
          className="text-ink-tertiary hover:text-ink cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
