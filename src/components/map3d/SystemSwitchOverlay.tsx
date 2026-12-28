import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../../store/appStore";
import {
  decideOverlayTiming,
  fadeDurations,
  fallbackSystemName,
  phaseReadout,
  TRANSITION_ERROR_AUTO_DISMISS_MS,
  type OverlayStage,
} from "../../lib/map3d/systemTransition";

/**
 * Plan 38 — cockpit-styled overlay shown while the 3D map swaps star systems.
 * Timing rules (120 ms show delay, 450 ms minimum visible, fades) live in
 * lib/map3d/systemTransition.ts. No timers run while the transition is idle
 * and the overlay is hidden.
 */

const OVERLAY_CSS = `
.relic-system-switch-overlay {
  transition-property: opacity;
  transition-timing-function: ease-out;
}
.relic-system-switch-sweep {
  position: absolute;
  inset: 0 auto 0 0;
  width: 35%;
  background: linear-gradient(
    90deg,
    transparent,
    var(--relic-accent),
    var(--relic-accent-hi),
    transparent
  );
  animation: relic-system-switch-sweep 1.4s ease-in-out infinite;
}
@keyframes relic-system-switch-sweep {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(300%); }
}
@media (prefers-reduced-motion: reduce) {
  .relic-system-switch-sweep { animation: none; width: 100%; opacity: 0.45; }
}
`;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

export function SystemSwitchOverlay({
  currentSystemName,
}: {
  currentSystemName?: string | null;
}) {
  const transition = useAppStore((s) => s.systemTransition);
  const bodyCount = useAppStore((s) =>
    s.snapshot && s.snapshot.systemAddress === s.systemTransition.toAddress
      ? s.snapshot.bodies.filter((b) => b.bodyType !== "Barycentre").length
      : null
  );
  const endSystemTransition = useAppStore((s) => s.endSystemTransition);
  const retrySystemSwitch = useAppStore((s) => s.retrySystemSwitch);
  const dismissSystemTransition = useAppStore((s) => s.dismissSystemTransition);
  const reducedMotion = usePrefersReducedMotion();

  const [stage, setStage] = useState<OverlayStage>("hidden");
  const stageRef = useRef<OverlayStage>("hidden");
  const shownAtRef = useRef<number | null>(null);
  const shownSeqRef = useRef<number | null>(null);
  const [tick, setTick] = useState(0);

  const { phase, seq, startedAtMs } = transition;

  // Reset the "shown at" stamp when a new transition starts from hidden.
  useEffect(() => {
    if (shownSeqRef.current !== seq) {
      if (stageRef.current === "hidden") {
        shownAtRef.current = null;
      } else {
        // Rapid successive switch while the overlay is up: restart the
        // minimum-visible timer for the new seq and keep it visible.
        shownAtRef.current = Date.now();
      }
      shownSeqRef.current = seq;
    }
  }, [seq]);

  useEffect(() => {
    const decision = decideOverlayTiming({
      phase,
      nowMs: Date.now(),
      startedAtMs,
      shownAtMs: shownSeqRef.current === seq ? shownAtRef.current : null,
      stage: stageRef.current,
      reducedMotion,
    });

    if (decision.stage !== stageRef.current) {
      if (decision.stage === "visible" && stageRef.current === "hidden") {
        shownAtRef.current = Date.now();
        shownSeqRef.current = seq;
      }
      stageRef.current = decision.stage;
      setStage(decision.stage);
    }

    if (decision.finish) {
      if (phase === "settling") endSystemTransition(seq);
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    if (decision.stage === "leaving") {
      timer = setTimeout(() => {
        stageRef.current = "hidden";
        shownAtRef.current = null;
        setStage("hidden");
        const t = useAppStore.getState().systemTransition;
        if (t.seq === seq && (t.phase === "settling" || t.phase === "idle")) {
          endSystemTransition(seq);
        }
      }, decision.fadeMs);
    } else if (decision.nextCheckInMs != null) {
      timer = setTimeout(
        () => setTick((n) => n + 1),
        Math.max(0, decision.nextCheckInMs) + 1
      );
    }
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [phase, seq, startedAtMs, stage, tick, reducedMotion, endSystemTransition]);

  // Load errors auto-dismiss after a readable pause (empty-system notices stay
  // until the next switch or Dismiss, since the viewport beneath is empty).
  useEffect(() => {
    if (phase !== "error") return;
    if (transition.error?.startsWith("No orbital bodies recorded")) return;
    const timer = setTimeout(() => {
      const t = useAppStore.getState().systemTransition;
      if (t.seq === seq && t.phase === "error") dismissSystemTransition();
    }, TRANSITION_ERROR_AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [phase, seq, transition.error, dismissSystemTransition]);

  if (stage === "hidden" && phase === "idle") return null;


  const systemName =
    transition.toName ??
    (transition.toAddress != null
      ? fallbackSystemName(transition.toAddress)
      : (currentSystemName ?? "Unknown system"));
  const isError = phase === "error";
  const isEmptyNotice =
    isError && !!transition.error?.startsWith("No orbital bodies recorded");
  const visible = stage === "visible" || (stage === "hidden" && isError);
  const { fadeInMs, fadeOutMs } = fadeDurations(reducedMotion);
  const fadeMs = stage === "leaving" ? fadeOutMs : fadeInMs;
  const readout = isEmptyNotice
    ? (transition.error ?? "")
    : phaseReadout(
        phase === "idle" ? "settling" : phase,
        systemName,
        transition.statusDetail
      );

  return (
    <>
      <style>{OVERLAY_CSS}</style>
      <div
        role="status"
        aria-live="polite"
        aria-hidden={!visible}
        className="relic-system-switch-overlay absolute inset-0 z-[27] flex items-center justify-center"
        style={{
          opacity: visible ? 1 : 0,
          transitionDuration: `${fadeMs}ms`,
          pointerEvents: visible ? "auto" : "none",
          background: "color-mix(in srgb, var(--relic-void) 82%, transparent)",
          backdropFilter: "blur(3px)",
        }}
        onWheel={(e) => e.stopPropagation()}
      >
        <div
          className="relative min-w-[260px] max-w-[420px] border px-6 py-5 text-center shadow-lg"
          style={{
            background: "var(--relic-panel relic-hud-frame)",
            borderColor: "var(--relic-border-strong)",
            color: "var(--relic-text)",
          }}
        >
          <div
            className="text-micro font-mono-tabular uppercase tracking-[0.25em]"
            style={{ color: isError ? "var(--relic-accent-hi)" : "var(--relic-text-muted)" }}
          >
            {isEmptyNotice
              ? "Transit · No Bodies"
              : isError
                ? "Transit · Failed"
                : "Transit · System Switch"}
          </div>
          <div className="mt-2 text-lg font-semibold uppercase tracking-wider truncate">
            {systemName}
          </div>
          {bodyCount != null && !isError && (
            <div
              className="mt-1 text-caption font-mono-tabular uppercase tracking-wider"
              style={{ color: "var(--relic-text-dim)" }}
            >
              {bodyCount} {bodyCount === 1 ? "body" : "bodies"}
            </div>
          )}
          <div
            className="mt-3 text-caption font-mono-tabular uppercase tracking-wider"
            style={{ color: "var(--relic-text-dim)" }}
          >
            {readout}
          </div>
          {isError && transition.error && !isEmptyNotice && (
            <div
              className="mt-1 text-caption break-words"
              style={{ color: "var(--relic-text-muted)" }}
            >
              {transition.error}
            </div>
          )}

          {!isError && (
            <div
              className="relative mt-4 h-[2px] w-full overflow-hidden"
              style={{ background: "var(--relic-inset)" }}
            >
              <div className="relic-system-switch-sweep" />
            </div>
          )}

          {isError && (
            <div className="mt-4 flex items-center justify-center gap-2">
              {!isEmptyNotice && transition.toAddress != null && (
                <button
                  type="button"
                  onClick={() => {
                    void retrySystemSwitch();
                  }}
                  className="border px-3 py-1 text-micro font-mono-tabular uppercase tracking-wider cursor-pointer"
                  style={{
                    borderColor: "var(--relic-accent)",
                    color: "var(--relic-accent-hi)",
                    background: "var(--relic-elevated)",
                  }}
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissSystemTransition()}
                className="border px-3 py-1 text-micro font-mono-tabular uppercase tracking-wider cursor-pointer"
                style={{
                  borderColor: "var(--relic-border-strong)",
                  color: "var(--relic-text-dim)",
                  background: "var(--relic-inset)",
                }}
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
