import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Camera,
  Check,
  Circle,
  Eraser,
  Pencil,
  RefreshCw,
  Save,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import {
  appendDevNote,
  deleteUiReviewSnapshot,
  listUiReviewSnapshots,
  readUiReviewSnapshot,
  saveUiReviewAnnotation,
  type UiReviewSnapshotDetail,
  type UiReviewSnapshotInfo,
} from "../../lib/ipc";
import { useToastStore } from "../../store/toastStore";

type ToolKind = "pen" | "circle" | "rect" | "arrow" | "text";

interface Point {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

type AnnotationItem =
  | {
      kind: "pen";
      color: string;
      width: number;
      points: Point[];
    }
  | {
      kind: "circle" | "rect" | "arrow";
      color: string;
      width: number;
      start: Point;
      end: Point;
    }
  | {
      kind: "text";
      color: string;
      width: number;
      pos: Point;
      text: string;
    };

const COLORS = [
  { hex: "#F04E5E", label: "Issue / Bug" },
  { hex: "#F5C97B", label: "Polish / Nitpick" },
  { hex: "#3B9EFF", label: "Idea / Feature" },
  { hex: "#4FB39A", label: "Good / Keep" },
] as const;

const WIDTHS = [
  { px: 3, label: "S" },
  { px: 5, label: "M" },
  { px: 8, label: "L" },
] as const;

function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  item: AnnotationItem,
  w: number,
  h: number
) {
  const scaleFactor = Math.max(1, w / 1280);
  const lineWidth = item.width * scaleFactor;
  ctx.save();
  ctx.strokeStyle = item.color;
  ctx.fillStyle = item.color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (item.kind === "pen") {
    if (item.points.length < 2) {
      ctx.restore();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(item.points[0].x * w, item.points[0].y * h);
    for (let i = 1; i < item.points.length; i++) {
      ctx.lineTo(item.points[i].x * w, item.points[i].y * h);
    }
    ctx.stroke();
  } else if (item.kind === "rect") {
    const x0 = item.start.x * w;
    const y0 = item.start.y * h;
    const x1 = item.end.x * w;
    const y1 = item.end.y * h;
    ctx.strokeRect(
      Math.min(x0, x1),
      Math.min(y0, y1),
      Math.abs(x1 - x0),
      Math.abs(y1 - y0)
    );
  } else if (item.kind === "circle") {
    const cx = ((item.start.x + item.end.x) / 2) * w;
    const cy = ((item.start.y + item.end.y) / 2) * h;
    const rx = (Math.abs(item.end.x - item.start.x) / 2) * w;
    const ry = (Math.abs(item.end.y - item.start.y) / 2) * h;
    if (rx > 1 && ry > 1) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (item.kind === "arrow") {
    const x0 = item.start.x * w;
    const y0 = item.start.y * h;
    const x1 = item.end.x * w;
    const y1 = item.end.y * h;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    const angle = Math.atan2(y1 - y0, x1 - x0);
    const headLen = Math.max(14, lineWidth * 3.8);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(
      x1 - headLen * Math.cos(angle - Math.PI / 6),
      y1 - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      x1 - headLen * Math.cos(angle + Math.PI / 6),
      y1 - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
  } else if (item.kind === "text") {
    const fontSize = Math.round((14 + item.width * 1.4) * scaleFactor);
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const padX = Math.round(7 * scaleFactor);
    const padY = Math.round(4 * scaleFactor);
    const metrics = ctx.measureText(item.text);
    const boxW = metrics.width + padX * 2;
    const boxH = fontSize + padY * 2;
    const x = item.pos.x * w;
    const y = item.pos.y * h;

    ctx.fillStyle = "rgba(9, 10, 13, 0.88)";
    ctx.fillRect(x, y - boxH + padY, boxW, boxH);
    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(1.5, scaleFactor * 1.5);
    ctx.strokeRect(x, y - boxH + padY, boxW, boxH);
    ctx.fillStyle = item.color;
    ctx.fillText(item.text, x + padX, y);
  }

  ctx.restore();
}

function formatStamp(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  return d.toLocaleString([], {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface UiCaptureAnnotatorModalProps {
  open: boolean;
  initialStem: string | null;
  activeView?: string;
  onClose: () => void;
  onRequestCaptureNow: () => Promise<string | null>;
}

export function UiCaptureAnnotatorModal({
  open,
  initialStem,
  activeView,
  onClose,
  onRequestCaptureNow,
}: UiCaptureAnnotatorModalProps) {
  const [items, setItems] = useState<UiReviewSnapshotInfo[]>([]);
  const [pageFilter, setPageFilter] = useState<"all" | "page">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "shipped">("all");
  const [selectedStem, setSelectedStem] = useState<string | null>(initialStem);
  const [detail, setDetail] = useState<UiReviewSnapshotDetail | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingImage, setLoadingImage] = useState(false);

  const [tool, setTool] = useState<ToolKind>("pen");
  const [color, setColor] = useState<string>(COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(WIDTHS[1].px);
  const [annotations, setAnnotations] = useState<AnnotationItem[]>([]);
  const [draftItem, setDraftItem] = useState<AnnotationItem | null>(null);
  const [pendingTextPos, setPendingTextPos] = useState<Point | null>(null);
  const [textInput, setTextInput] = useState("");
  const [userNotes, setUserNotes] = useState("");
  const [reviewStatus, setReviewStatus] = useState<"open" | "shipped">("open");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const lastLoggedNoteByStemRef = useRef<Record<string, string>>({});

  const refreshList = useCallback(async (preferStem?: string | null) => {
    setLoadingList(true);
    try {
      const list = await listUiReviewSnapshots();
      setItems(list);
      setSelectedStem((prev) => {
        if (preferStem && list.some((i) => i.stem === preferStem)) {
          return preferStem;
        }
        if (prev && list.some((i) => i.stem === prev)) {
          return prev;
        }
        return list[0]?.stem ?? null;
      });
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void refreshList(initialStem);
  }, [open, initialStem, refreshList]);

  useEffect(() => {
    if (!open || !selectedStem) {
      setDetail(null);
      setAnnotations([]);
      setUserNotes("");
      setDirty(false);
      return;
    }
    let cancelled = false;
    setLoadingImage(true);
    setPendingTextPos(null);
    void readUiReviewSnapshot(selectedStem)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        if (res?.sidecarJson) {
          try {
            const parsed = JSON.parse(res.sidecarJson.replace(/^\uFEFF/, "")) as {
              userNotes?: string;
              annotations?: AnnotationItem[];
            };
            const rawNotes = typeof parsed.userNotes === "string" ? parsed.userNotes : "";
            const isShipped = /^\[SHIPPED\]\s*/i.test(rawNotes);
            setReviewStatus(isShipped ? "shipped" : "open");
            setUserNotes(rawNotes.replace(/^\[(SHIPPED|OPEN)\]\s*/i, ""));
            setAnnotations(
              Array.isArray(parsed.annotations) ? parsed.annotations : []
            );
          } catch {
            setReviewStatus("open");
            setUserNotes("");
            setAnnotations([]);
          }
        } else {
          setReviewStatus("open");
          setUserNotes("");
          setAnnotations([]);
        }
        setDirty(false);
      })
      .finally(() => {
        if (!cancelled) setLoadingImage(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedStem]);

  const redrawOverlay = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const rect = img.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (const item of annotations) {
      drawAnnotation(ctx, item, w, h);
    }
    if (draftItem) {
      drawAnnotation(ctx, draftItem, w, h);
    }
  }, [annotations, draftItem]);

  useEffect(() => {
    redrawOverlay();
  }, [redrawOverlay, detail]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => redrawOverlay();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open, redrawOverlay]);

  useEffect(() => {
    if (pendingTextPos && textInputRef.current) {
      textInputRef.current.focus();
    }
  }, [pendingTextPos]);

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const pt = getNormPoint(e);
    if (tool === "text") {
      setPendingTextPos(pt);
      setTextInput("");
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === "pen") {
      setDraftItem({
        kind: "pen",
        color,
        width: strokeWidth,
        points: [pt],
      });
    } else {
      setDraftItem({
        kind: tool,
        color,
        width: strokeWidth,
        start: pt,
        end: pt,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draftItem) return;
    const pt = getNormPoint(e);
    if (draftItem.kind === "pen") {
      const last = draftItem.points[draftItem.points.length - 1];
      const dx = pt.x - last.x;
      const dy = pt.y - last.y;
      if (dx * dx + dy * dy < 0.000004) return;
      setDraftItem({
        ...draftItem,
        points: [...draftItem.points, pt],
      });
    } else if (draftItem.kind !== "text") {
      setDraftItem({ ...draftItem, end: pt });
    }
  };

  const handlePointerUp = () => {
    if (!draftItem) return;
    if (draftItem.kind === "pen" && draftItem.points.length < 2) {
      setDraftItem(null);
      return;
    }
    if (
      draftItem.kind === "rect" ||
      draftItem.kind === "circle" ||
      draftItem.kind === "arrow"
    ) {
      const dx = draftItem.end.x - draftItem.start.x;
      const dy = draftItem.end.y - draftItem.start.y;
      if (dx * dx + dy * dy < 0.000025) {
        setDraftItem(null);
        return;
      }
    }
    setAnnotations((prev) => [...prev, draftItem]);
    setDraftItem(null);
    setDirty(true);
  };

  const commitTextAnnotation = () => {
    const clean = textInput.trim();
    if (pendingTextPos && clean) {
      setAnnotations((prev) => [
        ...prev,
        {
          kind: "text",
          color,
          width: strokeWidth,
          pos: pendingTextPos,
          text: clean,
        },
      ]);
      setDirty(true);
    }
    setPendingTextPos(null);
    setTextInput("");
  };

  const handleSave = useCallback(async () => {
    if (!detail || !imgRef.current || saving) return;
    setSaving(true);
    try {
      const img = imgRef.current;
      const nw = img.naturalWidth || 1280;
      const nh = img.naturalHeight || 720;
      const offscreen = document.createElement("canvas");
      offscreen.width = nw;
      offscreen.height = nh;
      const ctx = offscreen.getContext("2d");
      if (!ctx) throw new Error("Canvas context unavailable");

      ctx.drawImage(img, 0, 0, nw, nh);
      for (const item of annotations) {
        drawAnnotation(ctx, item, nw, nh);
      }

      const dataUrl = offscreen.toDataURL("image/png");
      const trimmedBody = userNotes.trim();
      const stampedNote =
        reviewStatus === "shipped"
          ? `[SHIPPED]${trimmedBody ? ` ${trimmedBody}` : ""}`
          : trimmedBody;
      await saveUiReviewAnnotation(
        detail.stem,
        dataUrl,
        JSON.stringify(annotations),
        stampedNote
      );

      // Keep ui-captures/DEV_NOTES.md indexed with every annotated screenshot note
      // so all page notes + image links can be reviewed together in the next session.
      if (stampedNote && lastLoggedNoteByStemRef.current[detail.stem] !== stampedNote) {
        const currentItem = items.find((i) => i.stem === detail.stem);
        const pageLabel = currentItem?.viewName || activeView || "capture";
        const ctxLine = `Annotated Screenshot (${reviewStatus.toUpperCase()}): ui-captures/${detail.stem}_annotated.png · Drawings: ${annotations.length}`;
        try {
          await appendDevNote(pageLabel, ctxLine, stampedNote);
          lastLoggedNoteByStemRef.current[detail.stem] = stampedNote;
        } catch {
          // Non-fatal: sidecar JSON + annotated PNG are already saved.
        }
      }

      setDirty(false);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1600);
      await refreshList(detail.stem);
      useToastStore.getState().pushSimpleToast({
        title: "Annotated Snapshot Saved",
        detail: stampedNote
          ? `Saved ${detail.stem}_annotated.png (${reviewStatus.toUpperCase()}) + page note to ui-captures/ & DEV_NOTES.md.`
          : `Saved ${detail.stem}_annotated.png to ui-captures/.`,
        severity: "success",
        durationMs: 3000,
      });
    } catch (e) {
      useToastStore.getState().pushSimpleToast({
        title: "Failed to Save Annotation",
        detail: e instanceof Error ? e.message : String(e),
        severity: "critical",
        durationMs: 4000,
      });
    } finally {
      setSaving(false);
    }
  }, [detail, annotations, userNotes, reviewStatus, saving, refreshList, items, activeView]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (pendingTextPos) {
          setPendingTextPos(null);
        } else {
          onClose();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (
          document.activeElement?.tagName !== "INPUT" &&
          document.activeElement?.tagName !== "TEXTAREA"
        ) {
          e.preventDefault();
          setAnnotations((prev) => {
            if (prev.length === 0) return prev;
            setDirty(true);
            return prev.slice(0, -1);
          });
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, pendingTextPos, onClose, handleSave]);

  const handleDelete = async (stem: string) => {
    await deleteUiReviewSnapshot(stem);
    await refreshList(selectedStem === stem ? null : selectedStem);
  };

  const isSnapshotShipped = (item: UiReviewSnapshotInfo) =>
    /^\[SHIPPED\]/i.test(item.notePreview ?? "");

  const activeViewNorm = activeView?.trim().toLowerCase() ?? "";
  const pageScopedItems =
    pageFilter === "page" && activeViewNorm
      ? items.filter((i) => i.viewName.toLowerCase() === activeViewNorm)
      : items;
  const pageItemsCount = activeViewNorm
    ? items.filter((i) => i.viewName.toLowerCase() === activeViewNorm).length
    : 0;
  const shippedCount = pageScopedItems.filter(isSnapshotShipped).length;
  const openCount = pageScopedItems.length - shippedCount;
  const visibleItems = pageScopedItems.filter((item) => {
    if (statusFilter === "shipped") return isSnapshotShipped(item);
    if (statusFilter === "open") return !isSnapshotShipped(item);
    return true;
  });
  const selectedItemInfo = items.find((i) => i.stem === selectedStem) ?? null;

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] bg-surface-canvas/95 backdrop-blur-sm flex flex-col select-none">
      {/* Top Bar */}
      <div className="h-11 px-4 border-b border-hairline bg-surface-panel flex items-center justify-between gap-3 shrink-0 font-mono-tabular">
        <div className="flex items-center gap-2.5 min-w-0">
          <Camera className="w-4 h-4 text-accent-hi shrink-0" />
          <span className="text-xs uppercase tracking-[0.16em] text-ink font-semibold">
            Dev UI Capture & Annotator
          </span>
          {detail && (
            <span className="text-micro text-ink-secondary truncate">
              {detail.fileName}
            </span>
          )}
          {dirty && (
            <span className="px-1.5 py-0.5 text-micro uppercase border border-status-active/60 bg-status-active/15 text-status-active">
              Unsaved
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {detail && (
            <button
              type="button"
              onClick={() => {
                setReviewStatus((prev) => (prev === "shipped" ? "open" : "shipped"));
                setDirty(true);
              }}
              title="Toggle whether this annotated capture is still OPEN or already SHIPPED"
              className={`px-2.5 py-1 border text-caption uppercase inline-flex items-center gap-1 cursor-pointer ${
                reviewStatus === "shipped"
                  ? "border-status-complete/65 bg-status-complete/15 text-status-complete"
                  : "border-status-active/55 bg-status-active/12 text-status-active"
              }`}
            >
              <span>{reviewStatus === "shipped" ? "Shipped" : "Open"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!detail || saving}
            className={`px-3 py-1 border text-caption uppercase inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
              savedFlash
                ? "border-status-complete bg-status-complete/20 text-status-complete"
                : "border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25"
            }`}
          >
            {savedFlash ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{savedFlash ? "Saved" : "Save Annotated (Ctrl+S)"}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink hover:border-line-strong cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body: Left Gallery + Right Canvas Editor */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Gallery */}
        <aside className="w-64 border-r border-hairline bg-surface-inset flex flex-col shrink-0">
          <div className="p-2.5 border-b border-hairline flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={async () => {
                onClose();
                window.setTimeout(() => {
                  void onRequestCaptureNow();
                }, 140);
              }}
              className="flex-1 px-2.5 py-1.5 border border-accent/50 bg-accent/12 text-accent-hi hover:bg-accent/22 text-micro font-mono-tabular uppercase inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3 h-3" />
              <span>Capture Current</span>
            </button>
            <button
              type="button"
              onClick={() => void refreshList(selectedStem)}
              title="Refresh capture list"
              className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingList ? "animate-spin" : ""}`}
              />
            </button>
          </div>

          {activeViewNorm && (
            <div className="px-2.5 py-1.5 border-b border-hairline flex items-center gap-1 font-mono-tabular text-micro">
              <button
                type="button"
                onClick={() => setPageFilter("all")}
                className={`flex-1 px-2 py-1 border uppercase cursor-pointer ${
                  pageFilter === "all"
                    ? "border-accent/60 bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                All ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setPageFilter("page")}
                className={`flex-1 px-2 py-1 border uppercase truncate cursor-pointer ${
                  pageFilter === "page"
                    ? "border-accent/60 bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
                title={`Filter captures for page "${activeView}"`}
              >
                {activeView} ({pageItemsCount})
              </button>
            </div>
          )}

          <div className="px-2.5 py-1.5 border-b border-hairline flex items-center gap-1 font-mono-tabular text-micro">
            {(
              [
                ["all", `All (${pageScopedItems.length})`],
                ["open", `Open (${openCount})`],
                ["shipped", `Shipped (${shippedCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`flex-1 px-1.5 py-1 border uppercase cursor-pointer ${
                  statusFilter === key
                    ? key === "shipped"
                      ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                      : key === "open"
                        ? "border-status-active/60 bg-status-active/15 text-status-active"
                        : "border-accent/60 bg-accent/15 text-accent-hi"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {visibleItems.length === 0 ? (
              <div className="p-3 text-caption font-mono-tabular text-ink-tertiary leading-relaxed">
                {pageFilter === "page" && activeView
                  ? `No screenshots for "${activeView}" yet. Click Capture Current above.`
                  : "No screenshots in ui-captures/ yet. Click the camera icon or press Ctrl+Shift+S on any page."}
              </div>
            ) : (
              visibleItems.map((item) => {
                const active = item.stem === selectedStem;
                const shipped = isSnapshotShipped(item);
                return (
                  <div
                    key={item.stem}
                    onClick={() => setSelectedStem(item.stem)}
                    className={`group p-2 border cursor-pointer transition-colors ${
                      active
                        ? "border-accent/60 bg-accent/12"
                        : "border-hairline/70 bg-surface-panel hover:border-line-strong"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 font-mono-tabular text-caption">
                      <span className="text-ink uppercase truncate font-semibold">
                        {item.viewName}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          title={shipped ? "Implemented / Shipped" : "Open / Unimplemented"}
                          className={`px-1 text-micro uppercase border ${
                            shipped
                              ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                              : "border-status-active/60 bg-status-active/15 text-status-active"
                          }`}
                        >
                          {shipped ? "Shipped" : "Open"}
                        </span>
                        {item.hasNotes && (
                          <span
                            title="Has attached page note"
                            className="px-1 text-micro uppercase border border-status-active/60 bg-status-active/15 text-status-active"
                          >
                            Note
                          </span>
                        )}
                        {(item.hasAnnotated || item.annotationCount > 0) && (
                          <span
                            title={`${item.annotationCount} drawing${item.annotationCount === 1 ? "" : "s"}`}
                            className="px-1 text-micro uppercase border border-status-warning/60 bg-status-warning/15 text-status-critical"
                          >
                            {item.annotationCount > 0 ? `${item.annotationCount}×` : "Draw"}
                          </span>
                        )}
                        <button
                          type="button"
                          title="Delete capture"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(item.stem);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-0.5 text-ink-secondary hover:text-status-warning cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-0.5 text-micro font-mono-tabular text-ink-tertiary">
                      {formatStamp(item.modifiedMs)}
                    </div>
                    {item.notePreview && (
                      <div className="mt-1 text-micro text-ink line-clamp-2">
                        {item.notePreview}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Main Editor Area */}
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
          {/* Drawing Toolbar */}
          <div className="px-4 py-2 border-b border-hairline bg-surface-panel/90 flex flex-wrap items-center justify-between gap-3 shrink-0 font-mono-tabular text-micro">
            {/* Tools */}
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "pen", label: "Pen", Icon: Pencil },
                  { id: "circle", label: "Circle", Icon: Circle },
                  { id: "rect", label: "Box", Icon: Square },
                  { id: "arrow", label: "Arrow", Icon: ArrowUpRight },
                  { id: "text", label: "Text", Icon: Type },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTool(id);
                    setPendingTextPos(null);
                  }}
                  className={`px-2.5 py-1 border inline-flex items-center gap-1.5 uppercase cursor-pointer ${
                    tool === id
                      ? "border-accent bg-accent/18 text-ink"
                      : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Colors & Stroke Width */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                {COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.label}
                    onClick={() => setColor(c.hex)}
                    className={`w-5 h-5 border cursor-pointer transition-transform ${
                      color === c.hex
                        ? "border-white scale-110"
                        : "border-hairline opacity-75 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>

              <div className="flex items-center border border-hairline bg-surface-canvas">
                {WIDTHS.map((w) => (
                  <button
                    key={w.px}
                    type="button"
                    onClick={() => setStrokeWidth(w.px)}
                    className={`px-2 py-0.5 cursor-pointer ${
                      strokeWidth === w.px
                        ? "bg-accent/20 text-ink"
                        : "text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={annotations.length === 0}
                  onClick={() => {
                    setAnnotations((prev) => prev.slice(0, -1));
                    setDirty(true);
                  }}
                  title="Undo (Ctrl+Z)"
                  className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink disabled:opacity-35 inline-flex items-center gap-1 uppercase cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  disabled={annotations.length === 0}
                  onClick={() => {
                    setAnnotations([]);
                    setDirty(true);
                  }}
                  title="Clear all drawings on this capture"
                  className="px-2 py-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-status-warning disabled:opacity-35 inline-flex items-center gap-1 uppercase cursor-pointer"
                >
                  <Eraser className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          </div>

          {/* Canvas Viewport */}
          <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-auto bg-surface-canvas">
            {loadingImage ? (
              <div className="text-xs font-mono-tabular text-ink-secondary">
                Loading screenshot...
              </div>
            ) : !detail ? (
              <div className="text-xs font-mono-tabular text-ink-tertiary">
                Select a screenshot from the left or capture the current view.
              </div>
            ) : (
              <div className="relative inline-block max-w-full max-h-full border border-hairline shadow-2xl">
                <img
                  ref={imgRef}
                  src={detail.imageDataUrl}
                  alt={detail.fileName}
                  onLoad={redrawOverlay}
                  draggable={false}
                  className="block max-w-full max-h-[calc(100vh-270px)] object-contain select-none"
                />
                <canvas
                  ref={canvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="absolute inset-0 w-full h-full cursor-crosshair touch-none"
                />

                {/* Inline Text Label Input */}
                {pendingTextPos && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitTextAnnotation();
                    }}
                    style={{
                      left: `${pendingTextPos.x * 100}%`,
                      top: `${pendingTextPos.y * 100}%`,
                    }}
                    className="absolute -translate-y-1/2 z-10 flex items-center gap-1 bg-surface-canvas border p-1 shadow-lg"
                  >
                    <input
                      ref={textInputRef}
                      type="text"
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      onBlur={commitTextAnnotation}
                      placeholder="Label..."
                      style={{ color }}
                      className="w-40 bg-transparent text-xs font-mono-tabular px-1 focus:outline-none placeholder:text-ink-tertiary"
                    />
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Bottom Page-Dedicated Screenshot Notes Panel */}
          <div className="px-4 py-2.5 border-t border-hairline bg-surface-panel space-y-1.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-micro font-mono-tabular">
              <span className="uppercase tracking-wider text-status-active font-semibold">
                Page Note · {selectedItemInfo?.viewName ?? activeView ?? "capture"}
                {annotations.length > 0 ? ` · ${annotations.length} drawing${annotations.length === 1 ? "" : "s"}` : ""}
              </span>
              <span className="text-ink-tertiary">
                Saved to sidecar JSON + indexed in ui-captures/DEV_NOTES.md (Ctrl+Enter / Ctrl+S)
              </span>
            </div>
            <textarea
              rows={3}
              disabled={!detail}
              value={userNotes}
              onChange={(e) => {
                setUserNotes(e.target.value);
                setDirty(true);
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleSave();
                }
              }}
              placeholder="Write page-dedicated notes tied to this screenshot & markup (bugs, layout tweaks, polish ideas)..."
              className="w-full resize-y min-h-[60px] max-h-36 bg-surface-canvas border border-hairline px-3 py-2 text-xs font-sans text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent disabled:opacity-40"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
