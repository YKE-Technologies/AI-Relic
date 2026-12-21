import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Bell,
  Camera,
  Check,
  GripVertical,
  Images,
  LayoutGrid,
  Pencil,
  RotateCw,
  Wrench,
  X,
} from "lucide-react";
import { captureUiReviewSnapshot, isTauriRuntime } from "../../lib/ipc";
import {
  isLayoutXrayEnabled,
  measureVisibleLayoutBoxes,
  subscribeLayoutXray,
  toggleLayoutXray,
} from "../../lib/dev/layoutXray";
import { getAppContextSnapshot } from "../../lib/telemetry/appContext";
import { useAppStore } from "../../store/appStore";
import { useToastStore } from "../../store/toastStore";

const UiCaptureAnnotatorModal = lazy(() =>
  import("./UiCaptureAnnotatorModal").then((m) => ({
    default: m.UiCaptureAnnotatorModal,
  }))
);

const LayoutXrayOverlay = lazy(() =>
  import("./LayoutXrayOverlay").then((m) => ({
    default: m.LayoutXrayOverlay,
  }))
);

function extractStemFromPath(path: string | null): string | null {
  if (!path) return null;
  const base = path.split(/[\\/]/).pop() ?? "";
  return base.toLowerCase().endsWith(".png") ? base.slice(0, -4) : null;
}

export function DevFloatingWidget() {
  const activeView = useAppStore((s) => s.activeView);
  const inTauri = isTauriRuntime();

  const [expanded, setExpanded] = useState(false);
  const [capturingHide, setCapturingHide] = useState(false);
  const [snapBusy, setSnapBusy] = useState(false);
  const [snapSaved, setSnapSaved] = useState(false);
  const [annotatorOpen, setAnnotatorOpen] = useState(false);
  const [annotatorStem, setAnnotatorStem] = useState<string | null>(null);
  const [xrayOn, setXrayOn] = useState(() => isLayoutXrayEnabled());

  // Draggable floating position (bottom-right offset by default, safely above footer)
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    try {
      const raw = window.localStorage.getItem("airelic.devWidget.pos.v1");
      if (raw) {
        const p = JSON.parse(raw) as { x: number; y: number };
        if (Number.isFinite(p.x) && Number.isFinite(p.y)) return p;
      }
    } catch {
      // ignore
    }
    return { x: 16, y: Math.max(60, (typeof window !== "undefined" ? window.innerHeight : 760) - 82) };
  });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  useEffect(() => {
    return subscribeLayoutXray(() => setXrayOn(isLayoutXrayEnabled()));
  }, []);

  const handleUiSnapshot = async (openAnnotatorAfter = false): Promise<string | null> => {
    if (!inTauri || snapBusy) return null;
    setSnapBusy(true);
    setExpanded(false);
    setCapturingHide(true);
    await new Promise((r) => window.setTimeout(r, 90));
    try {
      const ctx = {
        ...getAppContextSnapshot(),
        ...(xrayOn ? { layoutXray: measureVisibleLayoutBoxes() } : {}),
      };
      const saved = await captureUiReviewSnapshot(activeView, JSON.stringify(ctx));
      const stem = extractStemFromPath(saved);
      setSnapSaved(true);
      if (saved && !openAnnotatorAfter) {
        useToastStore.getState().pushSimpleToast({
          title: "UI Snapshot Saved",
          detail: `Captured ${activeView} + telemetry sidecar to ui-captures/.`,
          severity: "success",
          durationMs: 3000,
        });
      }
      if (openAnnotatorAfter && stem) {
        setAnnotatorStem(stem);
        setAnnotatorOpen(true);
      }
      window.setTimeout(() => setSnapSaved(false), 1600);
      return stem;
    } catch {
      return null;
    } finally {
      setCapturingHide(false);
      setSnapBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        void handleUiSnapshot(false);
      } else if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === "x") {
        ev.preventDefault();
        toggleLayoutXray();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onDragStart = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const onDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const nx = Math.max(8, Math.min(window.innerWidth - 90, dragRef.current.origX + (e.clientX - dragRef.current.startX)));
    const ny = Math.max(48, Math.min(window.innerHeight - 44, dragRef.current.origY + (e.clientY - dragRef.current.startY)));
    setPos({ x: nx, y: ny });
  };

  const onDragEnd = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      window.localStorage.setItem("airelic.devWidget.pos.v1", JSON.stringify(pos));
    } catch {
      // ignore
    }
  };

  return (
    <>
      {!capturingHide && (
        <div
          data-dev-xray-ignore="true"
          style={{ left: pos.x, top: pos.y }}
          className="fixed z-[72] select-none font-mono-tabular"
        >
          {expanded && (
            <div className="mb-1.5 w-56 bg-[#101218] border border-[#242936] shadow-2xl py-1 text-[11px]">
              <div className="px-2.5 py-1 flex items-center justify-between text-[9px] uppercase tracking-[0.14em] text-[#F5C97B] border-b border-[#242936]/80">
                <span>Dev Tools (Stripped in Build)</span>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="text-[#8B93A7] hover:text-[#EDF2FA] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              {inTauri && (
                <>
                  <button
                    type="button"
                    disabled={snapBusy}
                    onClick={() => void handleUiSnapshot(false)}
                    className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#6CC6FF] flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#8B93A7]" />
                    <span>Capture View (Ctrl+Shift+S)</span>
                  </button>
                  <button
                    type="button"
                    disabled={snapBusy}
                    onClick={() => void handleUiSnapshot(true)}
                    className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#6CC6FF] flex items-center gap-2 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#F5C97B]" />
                    <span>Capture &amp; Annotate Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded(false);
                      setAnnotatorStem(null);
                      setAnnotatorOpen(true);
                    }}
                    className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#6CC6FF] flex items-center gap-2 cursor-pointer"
                  >
                    <Images className="w-3.5 h-3.5 text-[#4FB39A]" />
                    <span>Open Capture Gallery</span>
                  </button>
                  <div className="my-1 border-t border-[#242936]/80" />
                </>
              )}
              <button
                type="button"
                onClick={() => toggleLayoutXray()}
                className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#F5C97B] flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <LayoutGrid className="w-3.5 h-3.5 text-[#F5C97B]" />
                  <span>Layout X-Ray (Ctrl+Shift+X)</span>
                </span>
                <span
                  className={`px-1 text-[9px] uppercase border ${
                    xrayOn
                      ? "border-[#F5C97B]/70 bg-[#F5C97B]/15 text-[#F5C97B]"
                      : "border-[#242936] text-[#5A6275]"
                  }`}
                >
                  {xrayOn ? "ON" : "OFF"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  useToastStore.getState().pushSimpleToast({
                    title: "Dev Test Alert",
                    detail: "In-app toast & sound pack check.",
                    severity: "info",
                    durationMs: 3000,
                  });
                }}
                className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#6CC6FF] flex items-center gap-2 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5 text-[#8B93A7]" />
                <span>Fire Test Toast</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full px-2.5 py-1.5 text-left text-[#E6E8EE] hover:bg-[#161922] hover:text-[#6CC6FF] flex items-center gap-2 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5 text-[#8B93A7]" />
                <span>Reload Dev View</span>
              </button>
            </div>
          )}

          {/* Compact Draggable Pill */}
          <div className="inline-flex items-center bg-[#101218]/95 border border-[#F5C97B]/50 shadow-lg text-[10px]">
            <div
              onPointerDown={onDragStart}
              onPointerMove={onDragMove}
              onPointerUp={onDragEnd}
              title="Drag Dev Widget"
              className="px-1 py-1.5 text-[#8B93A7] hover:text-[#EDF2FA] cursor-grab active:cursor-grabbing"
            >
              <GripVertical className="w-3 h-3" />
            </div>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="pr-2 py-1.5 inline-flex items-center gap-1.5 text-[#F5C97B] hover:text-[#EDF2FA] uppercase tracking-wider cursor-pointer"
            >
              <Wrench className="w-3 h-3" />
              <span>DEV</span>
              {xrayOn && <span className="w-1.5 h-1.5 rounded-full bg-[#F5C97B]" />}
            </button>
            {inTauri && (
              <button
                type="button"
                disabled={snapBusy}
                onClick={() => void handleUiSnapshot(false)}
                title="Quick Capture (Ctrl+Shift+S)"
                className={`px-2 py-1.5 border-l border-[#242936] cursor-pointer ${
                  snapSaved
                    ? "text-[#4FB39A]"
                    : "text-[#8B93A7] hover:text-[#6CC6FF]"
                }`}
              >
                {snapSaved ? (
                  <Check className="w-3 h-3" />
                ) : (
                  <Camera className="w-3 h-3" />
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {xrayOn && !annotatorOpen && (
        <Suspense fallback={null}>
          <LayoutXrayOverlay />
        </Suspense>
      )}

      {annotatorOpen && (
        <Suspense fallback={null}>
          <UiCaptureAnnotatorModal
            open={annotatorOpen}
            initialStem={annotatorStem}
            onClose={() => setAnnotatorOpen(false)}
            onRequestCaptureNow={() => handleUiSnapshot(true)}
          />
        </Suspense>
      )}
    </>
  );
}
