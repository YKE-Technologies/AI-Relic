import { Clock, CheckCircle2, Navigation } from "lucide-react";
import type { CarrierJumpScheduleEntry } from "../../lib/types";

export const DEPARTURE_PASSED_LABEL =
  "Departure time passed · awaiting CarrierLocation";

export type JumpCountdownState =
  | { state: "countdown"; label: string; remainingMs: number }
  | { state: "passed"; label: string }
  | { state: "invalid"; label: string };

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

/**
 * Computes a client-side countdown string from an ISO-8601 `DepartureTime`.
 * Returns `passed` once `nowMs >= departureMs`.
 */
export function formatJumpCountdown(
  departureTimeIso: string,
  nowMs: number,
): JumpCountdownState {
  const depMs = Date.parse(departureTimeIso);
  if (!Number.isFinite(depMs)) {
    return { state: "invalid", label: "--:--" };
  }
  const remainingMs = depMs - nowMs;
  if (remainingMs <= 0) {
    return { state: "passed", label: DEPARTURE_PASSED_LABEL };
  }
  const totalSec = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const label =
    hours > 0
      ? `T-${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`
      : `T-${pad2(mins)}:${pad2(secs)}`;
  return { state: "countdown", label, remainingMs };
}

export function formatJumpTimeUtc(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  const yyyy = d.getUTCFullYear();
  const mm = pad2(d.getUTCMonth() + 1);
  const dd = pad2(d.getUTCDate());
  const hh = pad2(d.getUTCHours());
  const min = pad2(d.getUTCMinutes());
  const ss = pad2(d.getUTCSeconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss} UTC`;
}

export function formatJumpTimeLocal(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  try {
    return d.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZoneName: "short",
    });
  } catch {
    return d.toLocaleTimeString();
  }
}

export function formatJumpDestination(
  entry: Pick<CarrierJumpScheduleEntry, "destinationSystem" | "destinationBody">,
): string {
  const sys = entry.destinationSystem?.trim() || null;
  const body = entry.destinationBody?.trim() || null;
  if (sys && body && body !== sys) {
    return `${sys} · ${body}`;
  }
  return body ?? sys ?? "Unknown destination";
}

export function CarrierJumpCountdown({
  entry,
  nowMs,
}: {
  entry: CarrierJumpScheduleEntry | undefined;
  nowMs: number;
}) {
  if (!entry) return null;

  if (entry.status === "scheduled") {
    const countdown = formatJumpCountdown(entry.departureTime, nowMs);
    const dest = formatJumpDestination(entry);
    const utcStr = formatJumpTimeUtc(entry.departureTime);
    const localStr = formatJumpTimeLocal(entry.departureTime);
    const isPassed = countdown.state === "passed";

    return (
      <div
        className={
          isPassed
            ? "border border-status-active/60 bg-status-active/10 px-3 py-2 text-caption space-y-1"
            : "border border-accent/50 bg-accent/10 px-3 py-2 text-caption space-y-1"
        }
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-ink font-semibold">
            <Navigation className="w-3.5 h-3.5 text-accent-hi" />
            <span>Jump Scheduled: {dest}</span>
          </span>
          <span
            className={
              isPassed
                ? "inline-flex items-center gap-1 text-status-active font-semibold"
                : "inline-flex items-center gap-1 text-accent-hi font-semibold text-xs"
            }
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{countdown.label}</span>
          </span>
        </div>
        <div className="text-micro text-ink-secondary">
          Departure: <span className="text-ink">{utcStr}</span> · Local{" "}
          <span className="text-ink">{localStr}</span>
        </div>
      </div>
    );
  }

  if (entry.status === "completed") {
    const completedIso = entry.completedAt ?? entry.departureTime;
    const utcStr = formatJumpTimeUtc(completedIso);
    const localStr = formatJumpTimeLocal(completedIso);
    return (
      <div className="flex items-center gap-1.5 text-micro text-ink-secondary bg-surface-canvas border border-hairline px-2.5 py-1.5">
        <CheckCircle2 className="w-3 h-3 text-status-complete shrink-0" />
        <span>
          Last jump completed <span className="text-ink">{utcStr}</span>{" "}
          (Local {localStr})
        </span>
      </div>
    );
  }

  return null;
}
