import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Bell,
  Camera,
  Check,
  ClipboardList,
  FileCheck2,
  GripVertical,
  Images,
  LayoutGrid,
  Pencil,
  RotateCw,
  StickyNote,
  Trash2,
  Type,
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
import { IS_DEV_BRIDGE_BUILD } from "../../lib/buildFlags";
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

const FontAuditionLabModal = IS_DEV_BRIDGE_BUILD
  ? lazy(() =>
      import("./FontAuditionLabModal").then((m) => ({
        default: m.FontAuditionLabModal,
      }))
    )
  : null;

const DevChangelogModal = IS_DEV_BRIDGE_BUILD
  ? lazy(() =>
      import("./DevChangelogModal").then((m) => ({
        default: m.DevChangelogModal,
      }))
    )
  : null;

const DevPlanningStudioModal = IS_DEV_BRIDGE_BUILD
  ? lazy(() =>
      import("./DevPlanningStudioModal").then((m) => ({
        default: m.DevPlanningStudioModal,
      }))
    )
  : null;

const DEV_WIDGET_POS_KEY = "airelic.devWidget.pos.v1";
const DEV_WIDGET_MARGIN_X = 8;
const DEV_WIDGET_MIN_TOP = 48;
const DEV_WIDGET_MARGIN_BOTTOM = 12;
const DEFAULT_PILL_SIZE = { width: 172, height: 34 };

export interface DevWidgetViewport {
  width: number;
  height: number;
}

export interface DevWidgetSize {
  width: number;
  height: number;
}

export interface DevWidgetAnchor {
  rx: number;
  ry: number;
}

function getViewportBounds(): DevWidgetViewport {
  if (typeof window === "undefined") {
    return { width: 1280, height: 760 };
  }
  const docW = document.documentElement?.clientWidth || 0;
  const docH = document.documentElement?.clientHeight || 0;
  const width = docW > 0 ? docW : window.innerWidth || 1280;
  const height = docH > 0 ? docH : window.innerHeight || 760;
  return { width, height };
}

function widgetTravelRange(
  viewport: DevWidgetViewport,
  size: DevWidgetSize = DEFAULT_PILL_SIZE
) {
  const safeW = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : 1280;
  const safeH = Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 760;
  const pillW = Number.isFinite(size.width) && size.width > 0 ? size.width : DEFAULT_PILL_SIZE.width;
  const pillH = Number.isFinite(size.height) && size.height > 0 ? size.height : DEFAULT_PILL_SIZE.height;
  const minX = DEV_WIDGET_MARGIN_X;
  const maxX = Math.max(minX, Math.floor(safeW - pillW - DEV_WIDGET_MARGIN_X));
  const minY = DEV_WIDGET_MIN_TOP;
  const maxY = Math.max(minY, Math.floor(safeH - pillH - DEV_WIDGET_MARGIN_BOTTOM));
  return { minX, maxX, minY, maxY };
}

export function clampDevWidgetPosition(
  pos: { x: number; y: number },
  viewport: DevWidgetViewport,
  size: DevWidgetSize = DEFAULT_PILL_SIZE
): { x: number; y: number } {
  const { minX, maxX, minY, maxY } = widgetTravelRange(viewport, size);
  const rawX = Number.isFinite(pos.x) ? pos.x : minX;
  const rawY = Number.isFinite(pos.y) ? pos.y : maxY;
  return {
    x: Math.round(Math.max(minX, Math.min(maxX, rawX))),
    y: Math.round(Math.max(minY, Math.min(maxY, rawY))),
  };
}

export function toDevWidgetAnchor(
  pos: { x: number; y: number },
  viewport: DevWidgetViewport,
  size: DevWidgetSize = DEFAULT_PILL_SIZE
): DevWidgetAnchor {
  const { minX, maxX, minY, maxY } = widgetTravelRange(viewport, size);
  const clamped = clampDevWidgetPosition(pos, viewport, size);
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  return {
    rx: spanX > 0 ? (clamped.x - minX) / spanX : 0,
    ry: spanY > 0 ? (clamped.y - minY) / spanY : 1,
  };
}

export function fromDevWidgetAnchor(
  anchor: DevWidgetAnchor,
  viewport: DevWidgetViewport,
  size: DevWidgetSize = DEFAULT_PILL_SIZE
): { x: number; y: number } {
  const { minX, maxX, minY, maxY } = widgetTravelRange(viewport, size);
  const rx = Number.isFinite(anchor.rx) ? Math.max(0, Math.min(1, anchor.rx)) : 0;
  const ry = Number.isFinite(anchor.ry) ? Math.max(0, Math.min(1, anchor.ry)) : 1;
  return {
    x: Math.round(minX + rx * (maxX - minX)),
    y: Math.round(minY + ry * (maxY - minY)),
  };
}

function loadInitialWidgetPlacement(): {
  pos: { x: number; y: number };
  anchor: DevWidgetAnchor;
} {
  const vp = getViewportBounds();
  const defaultPos = clampDevWidgetPosition(
    { x: 16, y: vp.height - 82 },
    vp,
    DEFAULT_PILL_SIZE
  );
  const defaultAnchor = toDevWidgetAnchor(defaultPos, vp, DEFAULT_PILL_SIZE);

  if (typeof window === "undefined") {
    return { pos: defaultPos, anchor: defaultAnchor };
  }
  try {
    const raw = window.localStorage.getItem(DEV_WIDGET_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        x?: number;
        y?: number;
        rx?: number;
        ry?: number;
      };
      if (
        typeof parsed.rx === "number" &&
        typeof parsed.ry === "number" &&
        Number.isFinite(parsed.rx) &&
        Number.isFinite(parsed.ry)
      ) {
        const anchor = {
          rx: Math.max(0, Math.min(1, parsed.rx)),
          ry: Math.max(0, Math.min(1, parsed.ry)),
        };
        return {
          pos: fromDevWidgetAnchor(anchor, vp, DEFAULT_PILL_SIZE),
          anchor,
        };
      }
      if (
        typeof parsed.x === "number" &&
        typeof parsed.y === "number" &&
        Number.isFinite(parsed.x) &&
        Number.isFinite(parsed.y)
      ) {
        const clamped = clampDevWidgetPosition(
          { x: parsed.x, y: parsed.y },
          vp,
          DEFAULT_PILL_SIZE
        );
        return {
          pos: clamped,
          anchor: toDevWidgetAnchor(clamped, vp, DEFAULT_PILL_SIZE),
        };
      }
    }
  } catch {
    // ignore
  }
  return { pos: defaultPos, anchor: defaultAnchor };
}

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
  userNotes?: string;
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
    const trimmedNotes = opts.userNotes?.trim() ?? "";
    const ctx = {
      ...getAppContextSnapshot(),
      activeView: opts.activeView,
      ...(trimmedNotes ? { userNotes: trimmedNotes, annotations: [] } : {}),
      ...(opts.xrayOn ? { layoutXray: measureVisibleLayoutBoxes() } : {}),
    };
    const saved = await captureUiReviewSnapshot(opts.activeView, JSON.stringify(ctx));
    const stem = extractStemFromPath(saved);
    if (saved && !opts.openAnnotatorAfter) {
      useToastStore.getState().pushSimpleToast({
        title: trimmedNotes ? "Screenshot & Note Saved" : "UI Snapshot Saved",
        detail: trimmedNotes
          ? `Attached note to ${stem ?? opts.activeView}.png in ui-captures/.`
          : `Captured ${opts.activeView} + telemetry sidecar to ui-captures/.`,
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
  const uiScale = useAppStore((s) => s.uiScale);
  const displayFingerprint = useAppStore(
    (s) => s.currentDisplay?.fingerprint ?? null
  );
  const inTauri = isTauriRuntime();

  const [expanded, setExpanded] = useState(false);
  const [capturingHide, setCapturingHide] = useState(false);
  const [snapBusy, setSnapBusy] = useState(false);
  const [snapSaved, setSnapSaved] = useState(false);
  const [annotatorOpen, setAnnotatorOpen] = useState(false);
  const [annotatorStem, setAnnotatorStem] = useState<string | null>(null);
  const [fontLabOpen, setFontLabOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [planningStudioOpen, setPlanningStudioOpen] = useState(false);
  const [xrayOn, setXrayOn] = useState(() => isLayoutXrayEnabled());
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteAttachShot, setNoteAttachShot] = useState(true);
  const [noteSaving, setNoteSaving] = useState(false);
  const [notesPreviewOpen, setNotesPreviewOpen] = useState(false);
  const [savedNotesText, setSavedNotesText] = useState("");
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);

  // Draggable floating position with viewport-relative anchor so moving across monitors
  // or changing display DPI/zoom keeps the widget strictly inside the visible viewport.
  const initialPlacement = useRef<{
    pos: { x: number; y: number };
    anchor: DevWidgetAnchor;
  } | null>(null);
  if (initialPlacement.current === null) {
    initialPlacement.current = loadInitialWidgetPlacement();
  }
  const [pos, setPos] = useState<{ x: number; y: number }>(
    () => initialPlacement.current!.pos
  );
  const latestPosRef = useRef<{ x: number; y: number }>(initialPlacement.current.pos);
  const anchorRef = useRef<DevWidgetAnchor>(initialPlacement.current.anchor);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    pillSize: DevWidgetSize;
  } | null>(null);

  const measurePillSize = (): DevWidgetSize => {
    const rect = pillRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      return { width: rect.width, height: rect.height };
    }
    return DEFAULT_PILL_SIZE;
  };

  const syncPositionToViewport = () => {
    if (dragRef.current) return;
    const vp = getViewportBounds();
    const size = measurePillSize();
    const next = fromDevWidgetAnchor(anchorRef.current, vp, size);
    latestPosRef.current = next;
    setPos((prev) => (prev.x === next.x && prev.y === next.y ? prev : next));
  };

  useEffect(() => {
    return subscribeLayoutXray(() => setXrayOn(isLayoutXrayEnabled()));
  }, []);

  // Re-clamp/re-project whenever the window resizes, crosses monitors, or changes DPI/zoom
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onViewportChange = () => syncPositionToViewport();
    onViewportChange();
    const rafId = window.requestAnimationFrame(onViewportChange);
    // Follow-up timer catches async Tauri setUiZoom / adaptWindowToDisplay after monitor drag
    const settleTimer = window.setTimeout(onViewportChange, 180);

    window.addEventListener("resize", onViewportChange);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", onViewportChange);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && document.documentElement) {
      ro = new ResizeObserver(onViewportChange);
      ro.observe(document.documentElement);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
      window.removeEventListener("resize", onViewportChange);
      vv?.removeEventListener("resize", onViewportChange);
      ro?.disconnect();
    };
  }, [uiScale, displayFingerprint]);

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

  const handleSaveNote = async (opts?: { openAnnotatorAfter?: boolean }) => {
    const clean = noteDraft.trim();
    if (!clean || noteSaving) return;
    const attachShot = inTauri && (opts?.openAnnotatorAfter || noteAttachShot);
    setNoteSaving(true);
    try {
      const ctx = getAppContextSnapshot();
      let capturedStem: string | null = null;
      if (attachShot) {
        setExpanded(false);
        setNoteOpen(false);
        setCapturingHide(true);
        try {
          const cap = await runDevUiSnapshotCapture({
            inTauri,
            activeView,
            xrayOn,
            userNotes: clean,
            openAnnotatorAfter: opts?.openAnnotatorAfter,
          });
          capturedStem = cap.stem;
        } finally {
          setCapturingHide(false);
        }
      }

      const shotTag = capturedStem
        ? `Screenshot: ui-captures/${capturedStem}.png · `
        : "";
      const ctxLine = `${shotTag}Layer: ${ctx.navigation.activeLayer.toUpperCase()} · Scale: ${Math.round(ctx.viewport.uiScale * 100)}% · Viewport: ${ctx.viewport.innerWidth}×${ctx.viewport.innerHeight}${ctx.navigation.selectedBodyName ? ` · Body: ${ctx.navigation.selectedBodyName}` : ""}`;
      await appendDevNote(activeView, ctxLine, clean);
      setNoteDraft("");
      const updated = await readDevNotes();
      setSavedNotesText(updated);

      if (opts?.openAnnotatorAfter && capturedStem) {
        setAnnotatorStem(capturedStem);
        setAnnotatorOpen(true);
      } else if (!attachShot) {
        useToastStore.getState().pushSimpleToast({
          title: "Dev Note Saved",
          detail: `Logged for "${activeView}" in ui-captures/DEV_NOTES.md`,
          severity: "success",
          durationMs: 2600,
        });
      }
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
      origX: latestPosRef.current.x,
      origY: latestPosRef.current.y,
      pillSize: measurePillSize(),
    };
  };

  const onDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const vp = getViewportBounds();
    const next = clampDevWidgetPosition(
      {
        x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
        y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
      },
      vp,
      dragRef.current.pillSize
    );
    latestPosRef.current = next;
    anchorRef.current = toDevWidgetAnchor(next, vp, dragRef.current.pillSize);
    setPos(next);
  };

  const finishDrag = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      window.localStorage.setItem(
        DEV_WIDGET_POS_KEY,
        JSON.stringify({
          x: latestPosRef.current.x,
          y: latestPosRef.current.y,
          rx: anchorRef.current.rx,
          ry: anchorRef.current.ry,
        })
      );
    } catch {
      // ignore
    }
  };

  const viewportNow = getViewportBounds();
  const openPopoverBelow = pos.y < viewportNow.height * 0.45;
  const alignPopoverRight = pos.x > viewportNow.width * 0.55;
  const popoverPositionClass = `absolute z-10 ${
    openPopoverBelow ? "top-full mt-1.5" : "bottom-full mb-1.5"
  } ${alignPopoverRight ? "right-0" : "left-0"}`;

  return (
    <>
      {!capturingHide && (
        <div
          data-dev-xray-ignore="true"
          style={{ left: pos.x, top: pos.y }}
          className="fixed z-[72] select-none font-mono-tabular"
        >
          {noteOpen && (
            <div
              className={`${popoverPositionClass} w-80 bg-surface-panel/98 border border-status-active/60 shadow-2xl p-3 space-y-2 text-caption`}
            >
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
              {inTauri && (
                <label className="flex items-center justify-between gap-2 text-micro text-ink-secondary cursor-pointer select-none">
                  <span className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={noteAttachShot}
                      onChange={(e) => setNoteAttachShot(e.target.checked)}
                      className="accent-accent cursor-pointer"
                    />
                    <span>Attach screenshot of "{activeView}"</span>
                  </span>
                  <span className="text-ink-tertiary">ui-captures/</span>
                </label>
              )}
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
                  {inTauri && (
                    <button
                      type="button"
                      disabled={noteSaving || !noteDraft.trim()}
                      onClick={() => void handleSaveNote({ openAnnotatorAfter: true })}
                      title="Capture screenshot with this note and open the annotator"
                      className="px-2 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Annotate</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={noteSaving || !noteDraft.trim()}
                    onClick={() => void handleSaveNote()}
                    className="px-2.5 py-1 border border-status-active/60 bg-status-active/15 text-status-active hover:bg-status-active/25 uppercase cursor-pointer disabled:opacity-40"
                  >
                    {noteSaving ? "Saving..." : noteAttachShot && inTauri ? "Save + Shot" : "Save Note"}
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
            <div
              className={`${popoverPositionClass} w-56 bg-surface-panel border border-hairline shadow-2xl py-1 text-caption`}
            >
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
              {DevChangelogModal && (
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    setChangelogOpen(true);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-ink hover:bg-surface-hover hover:text-status-complete flex items-center gap-2 cursor-pointer"
                >
                  <FileCheck2 className="w-3.5 h-3.5 text-status-complete" />
                  <span>Review Changelog (By Plan)</span>
                </button>
              )}
              {DevPlanningStudioModal && (
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    setPlanningStudioOpen(true);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-ink hover:bg-surface-hover hover:text-accent-hi flex items-center gap-2 cursor-pointer"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-accent-hi" />
                  <span>Planning Studio (Backlog)</span>
                </button>
              )}
              {FontAuditionLabModal && (
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    setFontLabOpen(true);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-ink hover:bg-surface-hover hover:text-accent-hi flex items-center gap-2 cursor-pointer"
                >
                  <Type className="w-3.5 h-3.5 text-accent-hi" />
                  <span>Font Audition Lab</span>
                </button>
              )}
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
          <div
            ref={pillRef}
            className="inline-flex items-center bg-surface-panel/95 border border-status-active/50 shadow-lg text-micro"
          >
            <div
              onPointerDown={onDragStart}
              onPointerMove={onDragMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              onLostPointerCapture={finishDrag}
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
                  title="Quick Page Note + Screenshot (Ctrl+Shift+N)"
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
                  onClick={() => void handleUiSnapshot(true)}
                  title="Capture & Annotate Page with Notes"
                  className="px-2 py-1.5 border-l border-hairline cursor-pointer text-ink-secondary hover:text-status-active"
                >
                  <Pencil className="w-3 h-3" />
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
            activeView={activeView}
            onClose={() => setAnnotatorOpen(false)}
            onRequestCaptureNow={() => handleUiSnapshot(true)}
          />
        </Suspense>
      )}

      {fontLabOpen && FontAuditionLabModal && (
        <Suspense fallback={null}>
          <FontAuditionLabModal
            open={fontLabOpen}
            onClose={() => setFontLabOpen(false)}
          />
        </Suspense>
      )}

      {changelogOpen && DevChangelogModal && (
        <Suspense fallback={null}>
          <DevChangelogModal
            open={changelogOpen}
            onClose={() => setChangelogOpen(false)}
          />
        </Suspense>
      )}

      {planningStudioOpen && DevPlanningStudioModal && (
        <Suspense fallback={null}>
          <DevPlanningStudioModal
            open={planningStudioOpen}
            onClose={() => setPlanningStudioOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}
