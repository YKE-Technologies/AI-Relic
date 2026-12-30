/**
 * Plan 80 (M80.3): Universal Commander Identity Chip + Live Presence Popover.
 *
 * Stamp this anywhere a human commander's identity appears (Galactic Map,
 * Construction/Hauling, Carriers, Factions, Missions, Gallery, NPC sightings)
 * so pilots can see live presence, ship, active system, and shift time, and
 * jump directly to Map Locate, Contextual DM Drawer, or Roster.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Clock,
  Crosshair,
  MessageSquareLock,
  Radio,
  Shield,
  Ship,
  User,
  Users,
} from "lucide-react";
import {
  buildSquadronPresenceIndex,
  type SquadronPilotPresence,
} from "../../lib/social/presenceIndex";
import { useAppStore } from "../../store/appStore";

export interface CommanderChipProps {
  userId?: string | null;
  cmdrName?: string | null;
  pilot?: SquadronPilotPresence | null;
  subtitle?: string | null;
  compact?: boolean;
  className?: string;
}

export function CommanderChip({
  userId,
  cmdrName,
  pilot: explicitPilot,
  subtitle,
  compact = false,
  className = "",
}: CommanderChipProps) {
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const openDirectMessageInDrawer = useAppStore((s) => s.openDirectMessageInDrawer);
  const openDirectMessage = useAppStore((s) => s.openDirectMessage);
  const openGalaxyWithPreset = useAppStore((s) => s.openGalaxyWithPreset);
  const setActiveView = useAppStore((s) => s.setActiveView);

  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const resolved = useMemo(() => {
    if (explicitPilot) return explicitPilot;
    const idx = buildSquadronPresenceIndex({
      roster: snapshot?.roster,
      remoteAnchors: liveTelemetry?.remoteAnchors,
      selfAnchor: liveTelemetry?.selfAnchor,
      activeProfile: snapshot?.activeProfile,
      managedSystems: snapshot?.managedSystems,
      activeWing: liveTelemetry?.activeWing,
    });
    return idx.resolvePilot({ userId, cmdrName });
  }, [
    explicitPilot,
    snapshot?.roster,
    snapshot?.activeProfile,
    snapshot?.managedSystems,
    liveTelemetry?.remoteAnchors,
    liveTelemetry?.selfAnchor,
    liveTelemetry?.activeWing,
    userId,
    cmdrName,
  ]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const displayName = resolved?.cmdrName || cmdrName?.trim() || "Unknown CMDR";
  const online = resolved?.online ?? false;
  const isInWing = resolved?.isInWing ?? false;
  const isSelf = resolved?.isSelf ?? false;
  const targetUserId = resolved?.userId ?? userId ?? null;
  const canDm = Boolean(targetUserId && !isSelf && !targetUserId.startsWith("local:"));
  const canLocate = resolved?.systemAddress != null;

  return (
    <div ref={rootRef} className={`relative inline-flex ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={
          resolved
            ? `CMDR ${displayName} · ${resolved.modeLabel}${
                resolved.systemName ? ` in ${resolved.systemName}` : ""
              }`
            : `CMDR ${displayName}`
        }
        className={`inline-flex items-center gap-1.5 border font-mono-tabular transition-colors cursor-pointer ${
          compact ? "px-1.5 py-0.5 text-micro" : "px-2 py-0.5 text-caption"
        } ${
          isInWing
            ? "border-accent/60 bg-accent/15 text-accent-hi hover:border-accent"
            : online
              ? "border-status-complete/55 bg-status-complete/10 text-ink hover:border-status-complete"
              : "border-hairline bg-surface-canvas text-ink-secondary hover:border-line-strong hover:text-ink"
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            isInWing
              ? "bg-accent-hi"
              : online
                ? "bg-status-complete"
                : "bg-ink-tertiary"
          }`}
          aria-hidden
        />
        <span className="truncate max-w-36 font-medium">
          {isSelf ? `${displayName} (You)` : displayName}
        </span>
        {isInWing && (
          <span className="px-1 text-micro uppercase border border-accent/50 bg-accent/20 text-accent-hi">
            Wing
          </span>
        )}
        {subtitle && !compact && (
          <span className="text-ink-tertiary truncate max-w-28">{subtitle}</span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`Commander ${displayName}`}
          className="absolute left-0 top-full mt-1.5 w-64 bg-surface-panel border border-line-strong shadow-xl z-50 p-3 space-y-2.5 font-mono-tabular"
        >
          <div className="flex items-start justify-between gap-2 border-b border-hairline pb-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-ink truncate">
                CMDR {displayName}
              </div>
              <div className="text-micro text-ink-secondary flex items-center gap-1.5 flex-wrap mt-0.5">
                {resolved?.handle && <span>@{resolved.handle}</span>}
                {resolved?.role && (
                  <span className="px-1 uppercase border border-hairline text-ink-secondary">
                    {resolved.role}
                  </span>
                )}
                {isInWing && (
                  <span className="px-1 uppercase border border-accent/50 text-accent-hi bg-accent/15">
                    In Wing
                  </span>
                )}
              </div>
            </div>
            <span
              className={`shrink-0 px-1.5 py-0.5 text-micro uppercase border ${
                online
                  ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                  : "border-hairline bg-surface-canvas text-ink-tertiary"
              }`}
            >
              {online ? "Live" : "Offline"}
            </span>
          </div>

          <div className="space-y-1 text-micro text-ink-secondary">
            <div className="flex items-center gap-1.5">
              <Radio className="w-3 h-3 text-accent-hi shrink-0" />
              <span className="truncate">
                {resolved?.modeLabel ?? "Status unavailable"}
                {resolved?.systemName ? ` · ${resolved.systemName}` : ""}
              </span>
            </div>
            {resolved?.locationDetail && (
              <div className="pl-4 text-ink-tertiary truncate">
                {resolved.locationDetail}
              </div>
            )}
            {resolved?.shipType && (
              <div className="flex items-center gap-1.5">
                <Ship className="w-3 h-3 text-ink-tertiary shrink-0" />
                <span className="truncate">{resolved.shipType}</span>
              </div>
            )}
            {resolved?.localClockLabel && (
              <div className="flex items-center gap-1.5">
                <Clock className="w-3 h-3 text-ink-tertiary shrink-0" />
                <span>
                  Local shift: {resolved.localClockLabel}
                  {resolved.timezone ? ` (${resolved.timezone})` : ""}
                </span>
              </div>
            )}
            {resolved?.squadronTitle && (
              <div className="flex items-center gap-1.5">
                <Shield className="w-3 h-3 text-ink-tertiary shrink-0" />
                <span className="truncate">{resolved.squadronTitle}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-hairline">
            {canLocate && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openGalaxyWithPreset({
                    cameraPreset: { focusSystemAddress: resolved!.systemAddress! },
                    showSquadron: true,
                  });
                }}
                className="flex items-center justify-center gap-1 px-2 py-1 text-micro uppercase border border-accent/55 bg-accent/15 text-accent-hi hover:bg-accent/25 cursor-pointer"
              >
                <Crosshair className="w-3 h-3" />
                <span>Locate</span>
              </button>
            )}
            {canDm && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openDirectMessageInDrawer(targetUserId!, displayName);
                }}
                className="flex items-center justify-center gap-1 px-2 py-1 text-micro uppercase border border-hairline bg-surface-canvas text-ink hover:border-accent/60 hover:text-accent-hi cursor-pointer"
              >
                <MessageSquareLock className="w-3 h-3" />
                <span>Quick DM</span>
              </button>
            )}
            {canDm && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  openDirectMessage(targetUserId!);
                }}
                className="flex items-center justify-center gap-1 px-2 py-1 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
              >
                <User className="w-3 h-3" />
                <span>Full DM</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setActiveView("roster");
              }}
              className="flex items-center justify-center gap-1 px-2 py-1 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
            >
              <Users className="w-3 h-3" />
              <span>Roster</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
