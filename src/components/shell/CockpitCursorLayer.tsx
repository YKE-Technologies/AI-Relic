/**
 * Plan 86 M86.3 — Main-build Zero-AI GPU-composited animated cursor halo layer.
 *
 * Only attaches passive pointer listeners when an animated preset is active AND
 * Reduced Motion is off. Updates a single DOM ref via `translate3d` inside rAF
 * so mouse movement triggers zero React re-renders.
 */

import { useEffect, useRef, useState } from "react";
import {
  resolveEffectiveCursorMode,
  type CockpitCursorStyleId,
} from "../../lib/cursors/cockpitCursors";
import {
  loadAccountUiPrefs,
  subscribeAccountUiPrefs,
  type UiMotionMode,
} from "../../lib/uiPrefs";
import { useAppStore } from "../../store/appStore";

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, a, [role="button"], [role="tab"], input, select, textarea, .cursor-pointer'
    )
  );
}

export function CockpitCursorLayer() {
  const userId =
    useAppStore((s) => s.snapshot?.activeProfile?.userId) ?? "local:default";

  const [prefState, setPrefState] = useState<{
    styleId: CockpitCursorStyleId;
    motion: UiMotionMode;
  }>(() => {
    const p = loadAccountUiPrefs(userId);
    return {
      styleId: p.cursorStyle ?? "os",
      motion: p.motion ?? "system",
    };
  });

  const [systemReducedMotion, setSystemReducedMotion] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    const sync = () => {
      const p = loadAccountUiPrefs(userId);
      setPrefState({
        styleId: p.cursorStyle ?? "os",
        motion: p.motion ?? "system",
      });
    };
    sync();
    return subscribeAccountUiPrefs(sync);
  }, [userId]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setSystemReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const resolved = resolveEffectiveCursorMode(
    prefState.styleId,
    prefState.motion,
    systemReducedMotion
  );

  const ringRef = useRef<HTMLDivElement | null>(null);
  const pulseRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!resolved.animateOverlay || typeof window === "undefined") return;

    let rafId = 0;
    let latestX = -200;
    let latestY = -200;
    let visible = false;
    let interactive = false;
    let pulseTimer = 0;

    const commitTransform = () => {
      rafId = 0;
      const el = ringRef.current;
      if (!el) return;
      el.style.opacity = visible ? "1" : "0";
      const scale = interactive ? 0.78 : 1;
      el.style.transform = `translate3d(${latestX}px, ${latestY}px, 0) scale(${scale})`;
      el.dataset.interactive = interactive ? "true" : "false";
    };

    const schedule = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(commitTransform);
      }
    };

    const onMove = (e: PointerEvent) => {
      latestX = e.clientX;
      latestY = e.clientY;
      visible = true;
      interactive = isInteractiveTarget(e.target);
      schedule();
    };

    const onDown = (e: PointerEvent) => {
      latestX = e.clientX;
      latestY = e.clientY;
      visible = true;
      schedule();
      const pulse = pulseRef.current;
      if (pulse) {
        pulse.style.transform = `translate3d(${latestX}px, ${latestY}px, 0)`;
        pulse.dataset.pulsing = "false";
        void pulse.offsetWidth;
        pulse.dataset.pulsing = "true";
        if (pulseTimer) window.clearTimeout(pulseTimer);
        pulseTimer = window.setTimeout(() => {
          if (pulseRef.current) pulseRef.current.dataset.pulsing = "false";
        }, 320);
      }
    };

    const onHide = () => {
      visible = false;
      schedule();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.addEventListener("pointerleave", onHide, { passive: true });
    window.addEventListener("blur", onHide);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (pulseTimer) window.clearTimeout(pulseTimer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerleave", onHide);
      window.removeEventListener("blur", onHide);
    };
  }, [resolved.animateOverlay, resolved.styleId]);

  if (!resolved.animateOverlay) return null;

  const isOrbital = resolved.styleId === "telemetry-orbital";

  return (
    <div
      aria-hidden="true"
      data-cockpit-cursor-layer={resolved.styleId}
      className="fixed inset-0 z-[115] pointer-events-none overflow-hidden select-none"
    >
      {/* Subtle GPU-composited trailing halo centered at pointer */}
      <div
        ref={ringRef}
        className="fixed top-0 left-0 opacity-0 will-change-transform transition-[opacity] duration-150"
      >
        {isOrbital ? (
          <div className="relative -left-4 -top-4 w-8 h-8 rounded-full border border-dashed border-accent/65 animate-[spin_9s_linear_infinite]">
            <span className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-accent-hi" />
            <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-accent/70" />
          </div>
        ) : (
          <div className="relative -left-3.5 -top-3.5 w-7 h-7 rounded-full border border-accent/55 shadow-[0_0_8px_rgba(var(--relic-accent-rgb),0.25)]">
            <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-px h-1.5 bg-accent-hi/80" />
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-px h-1.5 bg-accent-hi/80" />
            <span className="absolute -left-1 top-1/2 -translate-y-1/2 h-px w-1.5 bg-accent-hi/80" />
            <span className="absolute -right-1 top-1/2 -translate-y-1/2 h-px w-1.5 bg-accent-hi/80" />
          </div>
        )}
      </div>

      {/* Quiet click ripple */}
      <div
        ref={pulseRef}
        data-pulsing="false"
        className="fixed top-0 left-0 opacity-0 data-[pulsing=true]:opacity-75 transition-opacity duration-200"
      >
        <div className="relative -left-4 -top-4 w-8 h-8 rounded-full border border-accent-hi/75 scale-90" />
      </div>
    </div>
  );
}
