import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Bookmark,
  Copy,
  Crosshair,
  Download,
  MapPin,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteBookmark,
  isTauriRuntime,
  listBookmarks,
  upsertBookmark,
  type BookmarkCategory,
  type PilotBookmark,
} from "../../lib/ipc";
import { useAppStore } from "../../store/appStore";

export interface BookmarksDrawerProps {
  open: boolean;
  onClose: () => void;
  onFocusSystem?: (systemName: string, systemAddress: number) => void;
}

const CATEGORIES: readonly BookmarkCategory[] = [
  "colony",
  "mining",
  "trade",
  "exploration",
  "scenic",
  "hazard",
  "personal",
];

/**
 * Plan 96 M96.3 — Per-User (Local) & Squadron (Global) Multi-Scale Astrometric Bookmarks Drawer.
 * Supports 1-click "Bookmark Here" (capturing live Status.json lat/lon on planetary surfaces),
 * category filters, clipboard copy, and JSON export.
 */
export function BookmarksDrawer({ open, onClose, onFocusSystem }: BookmarksDrawerProps) {
  const snapshot = useAppStore((s) => s.snapshot);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const activeLayer = useAppStore((s) => s.activeLayer);

  const [bookmarks, setBookmarks] = useState<PilotBookmark[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<BookmarkCategory | "all">("all");
  const [query, setQuery] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState<BookmarkCategory>("personal");
  const [newNotes, setNewNotes] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await listBookmarks(null, null);
      setBookmarks(rows);
    } catch {
      // Ignore in browser mock
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void load();
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    void listen("bookmarks://updated", () => {
      void load();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [open, load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookmarks.filter((b) => {
      if (categoryFilter !== "all" && b.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.systemName.toLowerCase().includes(q) ||
        (b.bodyName ?? "").toLowerCase().includes(q) ||
        (b.notes ?? "").toLowerCase().includes(q)
      );
    });
  }, [bookmarks, categoryFilter, query]);

  if (!open) return null;

  const handleBookmarkHere = async () => {
    const sysName = snapshot?.pilot.currentSystem || snapshot?.systemName || "HIP 88323";
    const sysAddr = snapshot?.systemAddress || 560182888811;
    const lat = liveTelemetry?.selfAnchor?.latLonAlt?.latitudeDeg ?? null;
    const lon = liveTelemetry?.selfAnchor?.latLonAlt?.longitudeDeg ?? null;
    const bodyId = snapshot?.pilot.currentBodyId ?? null;
    const bodyName = snapshot?.pilot.currentBodyName ?? null;
    const stationName = snapshot?.pilot.docked ? snapshot.pilot.dockedStation ?? null : null;
    const scope =
      lat != null && lon != null
        ? "surface"
        : stationName
          ? "station"
          : bodyName
            ? "body"
            : "system";
    const title =
      newTitle.trim() ||
      (scope === "surface"
        ? `${bodyName ?? sysName} (${lat!.toFixed(2)}, ${lon!.toFixed(2)})`
        : stationName ?? bodyName ?? sysName);

    await upsertBookmark({
      layer: activeLayer === "global" ? "global" : "local",
      scope,
      title,
      category: newCategory,
      systemAddress: sysAddr,
      systemName: sysName,
      bodyId,
      bodyName,
      stationName,
      latitudeDeg: lat,
      longitudeDeg: lon,
      notes: newNotes.trim() || null,
      pinned: false,
    });
    setNewTitle("");
    setNewNotes("");
    setNotice(`Bookmarked '${title}' (${scope}).`);
    await load();
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(bookmarks, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `yke-bookmarks-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-y-0 right-0 z-40 w-full max-w-md border-l border-line-strong bg-surface-panel shadow-2xl flex flex-col font-mono-tabular">
      <header className="px-4 py-3 border-b border-hairline flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink font-semibold">
          <Bookmark className="w-4 h-4 text-accent-hi" />
          <span>Astrometric Bookmarks ({bookmarks.length})</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportJson}
            title="Export bookmarks as JSON"
            className="p-1.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Quick "Bookmark Here" Bar */}
      <div className="p-3 border-b border-hairline bg-surface-inset/70 space-y-2 text-caption">
        <div className="text-micro text-ink-tertiary">
          Frontier does not export in-game bookmarks to journals. Pin systems, bodies, stations, or
          live surface lat/lon directly here.
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Label (optional — defaults to live location)"
            className="flex-1 px-2 py-1 bg-surface-canvas border border-hairline text-ink"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as BookmarkCategory)}
            className="px-2 py-1 bg-surface-canvas border border-hairline text-ink"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center justify-between gap-2">
          <input
            type="text"
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            placeholder="Notes (optional)"
            className="flex-1 px-2 py-1 bg-surface-canvas border border-hairline text-ink"
          />
          <button
            type="button"
            onClick={() => void handleBookmarkHere()}
            className="px-2.5 py-1 border border-accent/60 bg-accent/18 text-accent-hi hover:bg-accent/28 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Bookmark Here</span>
          </button>
        </div>
        {notice && <div className="text-micro text-status-complete">{notice}</div>}
      </div>

      {/* Filter & Search */}
      <div className="px-3 py-2 border-b border-hairline flex items-center gap-2 text-caption">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter bookmarks..."
          className="flex-1 px-2 py-1 bg-surface-canvas border border-hairline text-ink"
        />
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as BookmarkCategory | "all")}
          className="px-2 py-1 bg-surface-canvas border border-hairline text-ink"
        >
          <option value="all">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Bookmark List */}
      <div className="flex-1 overflow-y-auto divide-y divide-hairline">
        {filtered.length === 0 ? (
          <div className="p-4 text-caption text-ink-tertiary">
            No bookmarks match this filter. Click &quot;Bookmark Here&quot; to pin your current
            system or surface coordinates.
          </div>
        ) : (
          filtered.map((b) => (
            <div key={b.id} className="px-3.5 py-2.5 space-y-1 text-caption">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-micro uppercase">
                    <span className="text-accent-hi">{b.category}</span>
                    <span className="text-ink-tertiary">· {b.scope}</span>
                    <span className="text-ink-tertiary">
                      · {b.layer === "global" ? "Squadron" : "Personal"}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-ink truncate">{b.title}</div>
                  <div className="text-micro text-ink-secondary flex items-center gap-1">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {b.systemName}
                      {b.bodyName ? ` / ${b.bodyName}` : ""}
                      {b.latitudeDeg != null && b.longitudeDeg != null
                        ? ` (${b.latitudeDeg.toFixed(2)}°, ${b.longitudeDeg.toFixed(2)}°)`
                        : ""}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {onFocusSystem && (
                    <button
                      type="button"
                      onClick={() => onFocusSystem(b.systemName, b.systemAddress)}
                      title="Focus on map"
                      className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi cursor-pointer"
                    >
                      <Crosshair className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(b.systemName);
                      setNotice(`Copied '${b.systemName}' to clipboard.`);
                    }}
                    title="Copy system name"
                    className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteBookmark(b.id);
                      await load();
                    }}
                    title="Delete bookmark"
                    className="p-1 border border-hairline bg-surface-canvas text-ink-secondary hover:text-status-critical cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
              {b.notes && <p className="text-micro text-ink-tertiary">{b.notes}</p>}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
