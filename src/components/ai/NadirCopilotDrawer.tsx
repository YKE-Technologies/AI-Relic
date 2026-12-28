import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useAppStore } from "../../store/appStore";
import {
  describeShellFocus,
  getCopilotDrawerState,
  getShellContext,
  handoffPrompt,
  resetCopilotDrawer,
  setCopilotDrawerOpen,
  subscribeCopilotDrawer,
  subscribeShellSelection,
  type ShellContext,
} from "../../lib/shell/shellContext";

// Shares the full Nadir conversation (store-backed relicChatEntries) with the Nadir tab.
const RelicChatPage = lazy(() =>
  import("../relic/RelicChatPage").then((m) => ({ default: m.RelicChatPage }))
);

function useDrawerState() {
  return useSyncExternalStore(subscribeCopilotDrawer, getCopilotDrawerState, getCopilotDrawerState);
}

/**
 * Plan 35 M35.2 — collapsible co-pilot drawer mounted at shell level.
 * Slide-over on standard profiles; compact docked strip on compact / tablet-hud
 * (DISPLAY2) profiles so it never covers the Plan 31 status strip.
 * Only mounted inside <AiGate>.
 */
export function NadirCopilotDrawer() {
  const state = useDrawerState();
  const density = useAppStore((s) => s.activeDisplayProfile.density);
  const activeView = useAppStore((s) => s.activeView);
  const selectedBodyId = useAppStore((s) => s.selectedBodyId);
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const [, force] = useState(0);
  const panelRef = useRef<HTMLElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => subscribeShellSelection(() => force((n) => n + 1)), []);
  // Unmounting means <AiGate> closed (Nadir switched off): forget the open state.
  useEffect(() => () => resetCopilotDrawer(), []);

  const close = () => {
    setCopilotDrawerOpen(false, true);
    const el = returnFocusRef.current;
    if (el && typeof el.focus === "function") el.focus();
  };

  useEffect(() => {
    if (!state.open) return;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open]);

  if (!state.open) return null;
  // The full Nadir tab already shows the conversation.
  if (activeView === "relic") return null;

  // Live context: re-read on render; dependencies above trigger re-renders on selection changes.
  void selectedBodyId;
  void snapshot;
  void liveTelemetry;
  const live: Readonly<ShellContext> = getShellContext();
  const compact = density === "compact" || density === "tablet-hud";
  const focusLabel = describeShellFocus(live, state.handoff);

  const layout = compact
    ? "absolute left-0 right-0 bottom-0 h-[42%] border-t"
    : "absolute top-0 right-0 bottom-0 w-[min(460px,46%)] border-l";

  return (
    <aside
      ref={panelRef}
      role="complementary"
      aria-label="Nadir co-pilot drawer"
      data-nadir-drawer={compact ? "docked" : "slide-over"}
      className={`${layout} z-30 flex flex-col min-h-0 bg-surface-panel border-hairline shadow-2xl font-mono-tabular`}
    >
      <header className="shrink-0 px-3 py-2 border-b border-hairline flex items-center gap-2 text-caption">
        <span className="uppercase tracking-[0.14em] text-accent-hi font-semibold">Nadir Co-pilot</span>
        <span className="text-ink-muted truncate" title={`About: ${focusLabel}`}>
          · {focusLabel}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={close}
          title="Close co-pilot drawer (Esc)"
          aria-label="Close Nadir co-pilot drawer"
          className="p-1 border border-hairline text-ink-secondary hover:text-ink cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </header>

      <div className="shrink-0 px-3 py-1.5 border-b border-hairline text-caption text-ink-secondary flex flex-wrap gap-x-3 gap-y-0.5">
        <span>
          View <span className="text-ink">{live.activeView}{live.activeSubTab ? `/${live.activeSubTab}` : ""}</span>
        </span>
        <span>
          System <span className="text-ink">{live.selectedSystem.name ?? "--"}</span>
        </span>
        <span>
          Body <span className="text-ink">{live.selectedBody?.name ?? "--"}</span>
        </span>
        {live.selectedDepot && (
          <span>
            Depot <span className="text-ink">{live.selectedDepot.displayName}</span>
          </span>
        )}
        <span>
          Flight <span className="text-ink">{live.flight.modeLabel}</span>
        </span>
        <span>
          Hold{" "}
          <span className="text-ink tabular-nums">
            {live.flight.cargoTons}/{live.flight.cargoCapacity} t
          </span>
        </span>
      </div>

      {state.handoff && (
        <div className="shrink-0 px-3 py-1.5 border-b border-hairline text-caption text-ink-secondary">
          <span className="uppercase tracking-[0.1em] text-accent-hi">Handoff</span>{" "}
          <span className="text-ink">{state.handoff.displayName}</span>
          <span className="block text-ink-muted truncate" title={handoffPrompt(state.handoff)}>
            Suggested: {handoffPrompt(state.handoff)}
          </span>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center text-caption uppercase tracking-[0.2em] text-accent-hi/80">
              Loading Nadir...
            </div>
          }
        >
          <RelicChatPage />
        </Suspense>
      </div>
    </aside>
  );
}

export default NadirCopilotDrawer;
