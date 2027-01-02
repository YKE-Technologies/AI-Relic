import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, Compass, X } from "lucide-react";
import type { NavSection } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

export const PILOT_WALKTHROUGH_KEY = "airelic.walkthrough.completed.v1";

export function markWalkthroughCompleted(): void {
  try {
    localStorage.setItem(PILOT_WALKTHROUGH_KEY, "1");
  } catch {
    // ignore
  }
}

export function isWalkthroughCompleted(): boolean {
  try {
    return localStorage.getItem(PILOT_WALKTHROUGH_KEY) === "1";
  } catch {
    return false;
  }
}

const WALKTHROUGH_STEPS: ReadonlyArray<{
  title: string;
  body: string;
  view?: NavSection;
  viewLabel?: string;
}> = [
  {
    title: "1. Local-First & Private by Design",
    body: "YKE Network reads your local Elite Dangerous journals directly on disk. Nothing is ever sent to public third-party networks (EDDN, EDSM, or Inara), and you can toggle Local-Only Mode at any time.",
    view: "dashboard",
    viewLabel: "Open Dashboard",
  },
  {
    title: "2. Squadron Sync & Architect Approval",
    body: "Sign in with Discord under Settings -> Account & Cloud to sync with YKE Technologies. Once an Architect approves your account in-app, E2EE channel keys distribute automatically with zero manual key sharing.",
    view: "roster",
    viewLabel: "Open Roster",
  },
  {
    title: "3. Trailblazers Planning & Hauling",
    body: "Plan orbital and surface slots in Trailblazers -> Planning, then track live depot deficits, cargo-hold matches, and estimated remaining landings in Hauling.",
    view: "hauling",
    viewLabel: "Open Hauling",
  },
  {
    title: "4. Encrypted Comms, Voice Wing & Lore",
    body: "Coordinate in end-to-end encrypted Squadron Comms with built-in P2P Voice Wing, or highlight passages and cross-reference canon across the Lore Archive.",
    view: "comms",
    viewLabel: "Open Comms",
  },
  {
    title: "5. Fast Cockpit Navigation",
    body: "Press Ctrl+P anywhere to open the Quick Jump Palette, Mouse 4/5 or Alt+Left/Right to step back/forward, Ctrl+Shift+T to pin Always-on-Top over Elite, and ? to inspect all active shortcuts.",
  },
];

export interface PilotWalkthroughModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Plan 108 M108.3 — Concise 5-step dismissible First-Time Pilot Walkthrough.
 */
export function PilotWalkthroughModal({ open, onClose }: PilotWalkthroughModalProps) {
  const setActiveView = useAppStore((s) => s.setActiveView);
  const [step, setStep] = useState(0);

  if (!open) return null;

  const cur = WALKTHROUGH_STEPS[step] ?? WALKTHROUGH_STEPS[0];
  const isLast = step === WALKTHROUGH_STEPS.length - 1;

  const finish = () => {
    markWalkthroughCompleted();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-surface-void/80 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={finish}
    >
      <div
        className="w-full max-w-lg bg-surface-panel border border-line-strong shadow-2xl overflow-hidden font-mono-tabular"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-hairline bg-surface-card flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-ink font-semibold">
            <Compass className="w-4 h-4 text-accent-hi" />
            <span>YKE Network Pilot Walkthrough</span>
          </div>
          <button
            type="button"
            onClick={finish}
            className="text-ink-secondary hover:text-ink cursor-pointer"
            title="Skip walkthrough"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center gap-1">
            {WALKTHROUGH_STEPS.map((_, idx) => (
              <div
                key={idx}
                className={`h-1 flex-1 ${
                  idx <= step ? "bg-accent" : "bg-surface-inset"
                }`}
              />
            ))}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-ink">{cur.title}</h3>
            <p className="text-xs font-sans text-ink-secondary leading-relaxed">
              {cur.body}
            </p>
          </div>

          {cur.view && cur.viewLabel && (
            <button
              type="button"
              onClick={() => {
                setActiveView(cur.view!);
                finish();
              }}
              className="px-3 py-1.5 text-micro uppercase border border-accent/50 bg-accent/15 text-accent-hi hover:bg-accent/25 cursor-pointer"
            >
              {cur.viewLabel}
            </button>
          )}
        </div>

        <div className="px-4 py-3 border-t border-hairline bg-surface-base flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={finish}
            className="text-micro uppercase text-ink-tertiary hover:text-ink cursor-pointer"
          >
            Skip
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="px-2.5 py-1 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink disabled:opacity-35 inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-3 h-3" />
              <span>Back</span>
            </button>
            {isLast ? (
              <button
                type="button"
                onClick={finish}
                className="px-3 py-1 text-micro uppercase border border-status-complete bg-status-complete/15 text-status-complete hover:bg-status-complete/25 inline-flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3 h-3" />
                <span>Finish</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(WALKTHROUGH_STEPS.length - 1, s + 1))}
                className="px-3 py-1 text-micro uppercase border border-accent bg-accent/20 text-accent-hi hover:bg-accent/30 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
