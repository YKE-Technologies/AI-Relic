/**
 * Plan 86 M86.2 — Dev/Lab-only Multi-Agent Virtual Cursor Overlay.
 *
 * Mounted ONLY when `IS_DEV_BRIDGE_BUILD` is true (never compiled into the
 * main squadron release bundle). Renders each connected agent's reticle with
 * the Antigravity emblem inside the cursor ring plus a compact agent callsign
 * tag whenever Bridge v2 dispatches an action.
 */

import { useEffect, useState } from "react";
import {
  areAgentCursorsHiddenForCapture,
  getActiveAgentCursors,
  pruneExpiredAgentCursors,
  subscribeAgentCursors,
  type AgentCursorAccent,
  type AgentCursorRecord,
} from "../../lib/bridge/agentCursorStore";

const ACCENT_STYLE: Record<
  AgentCursorAccent,
  { ring: string; pill: string; svg: string }
> = {
  fusion: {
    ring: "border-accent/80",
    pill: "border-accent/65 bg-surface-canvas/95 text-accent-hi",
    svg: "text-accent-hi",
  },
  amber: {
    ring: "border-status-active/80",
    pill: "border-status-active/65 bg-surface-canvas/95 text-status-active",
    svg: "text-status-active",
  },
  emerald: {
    ring: "border-status-complete/80",
    pill: "border-status-complete/65 bg-surface-canvas/95 text-status-complete",
    svg: "text-status-complete",
  },
  violet: {
    ring: "border-status-critical/80",
    pill: "border-status-critical/65 bg-surface-canvas/95 text-status-warning",
    svg: "text-status-warning",
  },
};

function AntigravityEmblemSvg({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`w-4 h-4 ${className}`}
      fill="none"
      aria-hidden="true"
    >
      {/* Precision outer crosshair ticks */}
      <circle
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeDasharray="3 2.5"
        opacity="0.7"
      />
      {/* Stylized Antigravity ascending A-chevron emblem */}
      <path
        d="M12 4.8L17.4 17.6H14.9L13.6 14.3H10.4L9.1 17.6H6.6L12 4.8Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.22"
      />
      <circle cx="12" cy="11.2" r="1.4" fill="currentColor" />
    </svg>
  );
}

export function AgentCursorOverlay() {
  const [cursors, setCursors] = useState<readonly AgentCursorRecord[]>(() =>
    getActiveAgentCursors()
  );
  const [hidden, setHidden] = useState<boolean>(() =>
    areAgentCursorsHiddenForCapture()
  );
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const sync = () => {
      setCursors(getActiveAgentCursors());
      setHidden(areAgentCursorsHiddenForCapture());
      setNow(Date.now());
    };
    const unsub = subscribeAgentCursors(sync);
    const timer = window.setInterval(() => {
      if (pruneExpiredAgentCursors(Date.now()) > 0) {
        sync();
      } else if (getActiveAgentCursors().length > 0) {
        setNow(Date.now());
      }
    }, 500);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  if (hidden || cursors.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      data-agent-cursor-overlay="true"
      className="fixed inset-0 z-[120] pointer-events-none overflow-hidden select-none"
    >
      {cursors.map((c) => {
        const tone = ACCENT_STYLE[c.accent];
        const pulseActive = now - c.lastPulseAt < 450;
        const ageMs = now - c.updatedAt;
        const opacity = ageMs > 5000 ? 0.35 : 0.96;

        return (
          <div
            key={c.agentId}
            className="fixed top-0 left-0 transition-transform duration-150 ease-out will-change-transform"
            style={{
              transform: `translate3d(${c.x}px, ${c.y}px, 0)`,
              opacity,
            }}
          >
            {/* Click pulse ring */}
            {pulseActive && (
              <span
                className={`absolute -left-4 -top-4 w-8 h-8 rounded-full border ${tone.ring} animate-ping opacity-60`}
              />
            )}

            {/* Cursor reticle with embedded Antigravity emblem centered at hotspot */}
            <div className="relative -left-3 -top-3 w-6 h-6 rounded-full bg-surface-canvas/85 border border-hairline flex items-center justify-center shadow-lg">
              <AntigravityEmblemSvg className={tone.svg} />
            </div>

            {/* Agent callsign + live action tag */}
            <div
              className={`absolute left-3.5 top-2.5 px-1.5 py-0.5 border font-mono-tabular text-micro uppercase tracking-[0.12em] whitespace-nowrap shadow-md ${tone.pill}`}
            >
              <span>{c.label}</span>
              {c.action && (
                <span className="ml-1.5 opacity-75">· {c.action}</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
