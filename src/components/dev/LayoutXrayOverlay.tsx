import { useEffect, useState } from "react";
import {
  measureVisibleLayoutBoxes,
  type LayoutBoxMetric,
} from "../../lib/dev/layoutXray";

export function LayoutXrayOverlay() {
  const [boxes, setBoxes] = useState<LayoutBoxMetric[]>([]);

  useEffect(() => {
    let rafId = 0;
    const schedule = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        setBoxes(measureVisibleLayoutBoxes());
      });
    };

    schedule();
    const timer = window.setInterval(schedule, 650);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    const obs = new MutationObserver(schedule);
    const root = document.getElementById("root");
    if (root) {
      obs.observe(root, { childList: true, subtree: true });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearInterval(timer);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      obs.disconnect();
    };
  }, []);

  return (
    <div
      data-dev-xray-ignore="true"
      className="fixed inset-0 pointer-events-none z-[65] overflow-hidden select-none"
    >
      {boxes.map((b) => (
        <div
          key={`${b.id}-${b.x}-${b.y}`}
          style={{
            left: b.x,
            top: b.y,
            width: b.width,
            height: b.height,
          }}
          className={`absolute border ${
            b.oversized
              ? "border-status-active border-dashed"
              : "border-status-active/45"
          }`}
        >
          {/* High-contrast yellow ID & measurement pill */}
          <div
            className={`absolute -top-0.5 -left-0.5 px-1.5 py-0.5 text-micro font-mono-tabular font-semibold leading-none whitespace-nowrap shadow ${
              b.oversized
                ? "bg-status-active text-action-ink"
                : "bg-surface-canvas/92 text-status-active border border-status-active/60"
            }`}
          >
            {b.id} · {b.width}×{b.height} · {b.fillWPct}%W
            {b.deadBottomPx > 100 ? ` · ${b.fillHPct}%H` : ""}
          </div>

          {/* Highlight right-hand dead space when significant */}
          {b.fillWPct < 70 && b.deadRightPx > 140 && (
            <div
              style={{
                right: 2,
                top: 22,
                bottom: 2,
                width: Math.min(b.width - 12, b.deadRightPx),
                backgroundImage:
                  "repeating-linear-gradient(-45deg, rgba(245,201,123,0.16), rgba(245,201,123,0.16) 6px, transparent 6px, transparent 14px)",
              }}
              className="absolute border-l border-dashed border-status-active/70 flex items-center justify-center"
            >
              <span className="px-1.5 py-0.5 bg-surface-canvas/85 border border-status-active/60 text-micro font-mono-tabular text-status-active">
                DEAD R {b.deadRightPx}px
              </span>
            </div>
          )}

          {/* Highlight bottom dead space when significant */}
          {b.fillHPct < 65 && b.deadBottomPx > 100 && (
            <div
              style={{
                left: 2,
                right: 2,
                bottom: 2,
                height: Math.min(b.height - 26, b.deadBottomPx),
                backgroundImage:
                  "repeating-linear-gradient(-45deg, rgba(245,201,123,0.16), rgba(245,201,123,0.16) 6px, transparent 6px, transparent 14px)",
              }}
              className="absolute border-t border-dashed border-status-active/70 flex items-center justify-center"
            >
              <span className="px-1.5 py-0.5 bg-surface-canvas/85 border border-status-active/60 text-micro font-mono-tabular text-status-active">
                DEAD B {b.deadBottomPx}px
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
