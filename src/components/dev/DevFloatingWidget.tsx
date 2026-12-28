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
  StickyNote,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import {
  appendDevNote,
  captureUiReviewSnapshot,
  clearDevNotes,
  isTauriRuntime,
  readDevNotes,
} from "../../lib/ipc";
import {
  isLayoutXrayEnabled,
  measureVisibleLayoutBoxes,
  subscribeLayoutXray,
  toggleLayoutXray,
} from "../../lib/dev/layoutXray";
import { getAppContextSnapshot } from "../../lib/telemetry/appContext";
import { subscribeCaptureHide } from "../../lib/bridge/controlBridge";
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

export function extractStemFromPath(path: string | null): string | null {
  if (!path) return null;
  const base = path.split(/[\\/]/).pop() ?? "";
  return base.toLowerCase().endsWith(".png") ? base.slice(0, -4) : null;
}

export async function runDevUiSnapshotCapture(opts: {
  inTauri: boolean;
  activeView: string;
  xrayOn: boolean;
  openAnnotatorAfter?: boolean;
  delayMs?: number;
}): Promise<{ saved: string | null; stem: string | null; error: string | null }> {
  if (!opts.inTauri) {
    return { saved: null, stem: null, error: null };
  }
  const delay = opts.delayMs ?? 90;
  if (delay > 0) {
    await new Promise((r) => setTimeout(r, delay));
  }
  try {
    const ctx = {
      ...getAppContextSnapshot(),
      ...(opts.xrayOn ? { layoutXray: measureVisibleLayoutBoxes() } : {}),
    };
    const saved = await captureUiReviewSnapshot(opts.activeView, JSON.stringify(ctx));
    const stem = extractStemFromPath(saved);
    if (saved && !opts.openAnnotatorAfter) {
      useToastStore.getState().pushSimpleToast({
        title: "UI Snapshot Saved",
        detail: `Captured ${opts.activeView} + telemetry sidecar to ui-captures/.`,
        severity: "success",
        durationMs: 3000,
      });
    }
    return { saved, stem, error: null };
  } catch (err) {
    return {
      saved: null,
      stem: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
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
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [notesPreviewOpen, setNotesPreviewOpen] = useState(false);
  const [savedNotesText, setSavedNotesText] = useState("");
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);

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

  // Plan 53 M53.2: hide transient dev floating overlays while the shared ControlBridgeListener captures
  useEffect(() => {
    return subscribeCaptureHide((hidden) => {
      if (hidden) {
        setExpanded(false);
        setNoteOpen(false);
      }
      setCapturingHide(hidden);
    });
  }, []);

  const handleUiSnapshot = async (openAnnotatorAfter = false): Promise<string | null> => {
    if (!inTauri || snapBusy) return null;
    setSnapBusy(true);
    setExpanded(false);
    setCapturingHide(true);
    try {
      const res = await runDevUiSnapshotCapture({
        inTauri,
        activeView,
        xrayOn,
        openAnnotatorAfter,
      });
      if (res.error) return null;
      setSnapSaved(true);
      if (openAnnotatorAfter && res.stem) {
        setAnnotatorStem(res.stem);
        setAnnotatorOpen(true);
      }
      window.setTimeout(() => setSnapSaved(false), 1600);
      return res.stem;
    } finally {
      setCapturingHide(false);
      setSnapBusy(false);
    }
  };

  const openNoteComposer = () => {
    setExpanded(false);
    setNoteOpen((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => noteInputRef.current?.focus(), 20);
        void readDevNotes().then(setSavedNotesText).catch(() => {});
      }
      return next;
    });
  };

  const handleSaveNote = async () => {
    const clean = noteDraft.trim();
    if (!clean || noteSaving) return;
    setNoteSaving(true);
    try {
      const ctx = getAppContextSnapshot();
      const ctxLine = `Layer: ${ctx.navigation.activeLayer.toUpperCase()} · Scale: ${Math.round(ctx.viewport.uiScale * 100)}% · Viewport: ${ctx.viewport.innerWidth}×${ctx.viewport.innerHeight}${ctx.navigation.selectedBodyName ? ` · Body: ${ctx.navigation.selectedBodyName}` : ""}`;
      await appendDevNote(activeView, ctxLine, clean);
      setNoteDraft("");
      const updated = await readDevNotes();
      setSavedNotesText(updated);
      useToastStore.getState().pushSimpleToast({
        title: "Dev Note Saved",
        detail: `Logged for "${activeView}" in ui-captures/DEV_NOTES.md`,
        severity: "success",
        durationMs: 2600,
      });
    } catch {
      // ignore
    } finally {
      setNoteSaving(false);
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
      } else if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === "n") {
        ev.preventDefault();
        openNoteComposer();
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
          {noteOpen && (
            <div className="mb-1.5 w-80 bg-surface-panel/98 border border-status-active/60 shadow-2xl p-3 space-y-2 text-caption">
              <div className="flex items-center justify-between gap-2 text-micro uppercase tracking-[0.14em]">
                <span className="text-status-active inline-flex items-center gap-1.5">
                  <StickyNote className="w-3.5 h-3.5" />
                  <span>Note · {activeView}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setNoteOpen(false)}
                  className="text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                ref={noteInputRef}
                rows={3}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    void handleSaveNote();
                  } else if (e.key === "Escape") {
                    setNoteOpen(false);
                  }
                }}
                placeholder={`Quick note for "${activeView}"... (Ctrl+Enter to save)`}
                className="w-full resize-none bg-surface-canvas border border-hairline px-2.5 py-2 text-caption text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-status-active"
              />
              <div className="flex items-center justify-between gap-2 text-micro">
                <button
                  type="button"
                  onClick={() => {
                    setNotesPreviewOpen((v) => !v);
                    void readDevNotes().then(setSavedNotesText).catch(() => {});
                  }}
                  className="text-ink-secondary hover:text-accent-hi uppercase cursor-pointer"
                >
                  {notesPreviewOpen ? "Hide Log" : "View Log"}
                </button>
                <div className="flex items-center gap-1.5">
                  {savedNotesText.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        void clearDevNotes().then(() => setSavedNotesText(""));
                      }}
                      title="Clear ui-captures/DEV_NOTES.md"
                      className="px-2 py-1 border border-status-critical/40 text-status-warning hover:bg-status-critical/15 uppercase inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Clear</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={noteSaving || !noteDraft.trim()}
                    onClick={() => void handleSaveNote()}
                    className="px-2.5 py-1 border border-status-active/60 bg-status-active/15 text-status-active hover:bg-status-active/25 uppercase cursor-pointer disabled:opacity-40"
                  >
                    {noteSaving ? "Saving..." : "Save Note"}
                  </button>
                </div>
              </div>
              {notesPreviewOpen && (
                <pre className="max-h-40 overflow-y-auto p-2 bg-surface-canvas border border-hairline text-micro text-ink-secondary whitespace-pre-wrap leading-relaxed">
                  {savedNotesText.trim() || "No dev notes logged yet."}
                </pre>
              )}
            </div>
          )}

          {expanded && (
            <div className="mb-1.5 w-56 bg-surface-panel border border-hairline shadow-2xl py-1 text-caption">
              <div className="px-2.5 py-1 flex items-center justify-between text-micro uppercase tracking-[0.14em] text-status-active border-b border-hairline/80">
                <span>Dev Tools (Stripped in Build)</span>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="text-ink-secondary hover:text-ink cursor-pointer"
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
                    className="w-full px-2.5 py-1.5 text-left text-ink hover:bg-surface-hover hover:text-accent-hi flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-ink-secondary" />
                    <span>Capture View (Ctrl+Shift+S)</span>
                  </button>
                  <button
                    type="button"
                    disabled={snapBusy}
                    onClick={() => void handleUiSnapshot(true)}
                    className="w-full px-2.5 py-1.5 text-left text-ink hover:bg-surface-hover hover:text-accent-hi flex items-center gap-2 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-status-active" />
                    <span>Capture &amp; Annotate Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded(false);
                      setAnnotatorStem(null);
                      setAnnotatorOpen(true);
                    }}
                    className="w-full px-2.5 py-1.5 text-left text-ink hover:bg-surface-hover hover:text-accent-hi flex items-center gap-2 cursor-pointer"
                  >
                    <Images className="w-3.5 h-3.5 text-status-complete" />
                    <span>Open Capture Gallery</span>
                  </button>
                  <div className="my-1 border-t border-hairline/80" />
                </>
              )}
              <button
                type="button"
                onClick={() => toggleLayoutXray()}
                className="w-full px-2.5 py-1.5 text-left text-ink hover:bg-surface-hover hover:text-status-active flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <LayoutGrid className="w-3.5 h-3.5 text-status-active" />
                  <span>Layout X-Ray (Ctrl+Shift+X)</span>
                </span>
                <span
                  className={`px-1 text-micro uppercase border ${
                    xrayOn
                      ? "border-status-active/70 bg-status-active/15 text-status-active"
                      : "border-hairline text-ink-tertiary"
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
                className="w-full px-2.5 py-1.5 text-left text-ink hover:bg-surface-hover hover:text-accent-hi flex items-center gap-2 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5 text-ink-secondary" />
                <span>Fire Test Toast</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full px-2.5 py-1.5 text-left text-ink hover:bg-surface-hover hover:text-accent-hi flex items-center gap-2 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5 text-ink-secondary" />
                <span>Reload Dev View</span>
              </button>
            </div>
          )}

          {/* Compact Draggable Pill */}
          <div className="inline-flex items-center bg-surface-panel/95 border border-status-active/50 shadow-lg text-micro">
            <div
              onPointerDown={onDragStart}
              onPointerMove={onDragMove}
              onPointerUp={onDragEnd}
              title="Drag Dev Widget"
              className="px-1 py-1.5 text-ink-secondary hover:text-ink cursor-grab active:cursor-grabbing"
            >
              <GripVertical className="w-3 h-3" />
            </div>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="pr-2 py-1.5 inline-flex items-center gap-1.5 text-status-active hover:text-ink uppercase tracking-wider cursor-pointer"
            >
              <Wrench className="w-3 h-3" />
              <span>DEV</span>
              {xrayOn && <span className="w-1.5 h-1.5 rounded-full bg-status-active" />}
            </button>
            {inTauri && (
              <>
                <button
                  type="button"
                  onClick={openNoteComposer}
                  title="Quick Page Note (Ctrl+Shift+N)"
                  className={`px-2 py-1.5 border-l border-hairline cursor-pointer ${
                    noteOpen
                      ? "text-status-active bg-status-active/15"
                      : "text-ink-secondary hover:text-status-active"
                  }`}
                >
                  <StickyNote className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={snapBusy}
                  onClick={() => void handleUiSnapshot(false)}
                  title="Quick Capture (Ctrl+Shift+S)"
                  className={`px-2 py-1.5 border-l border-hairline cursor-pointer ${
                    snapSaved
                      ? "text-status-complete"
                      : "text-ink-secondary hover:text-accent-hi"
                  }`}
                >
                  {snapSaved ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Camera className="w-3 h-3" />
                  )}
                </button>
              </>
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
