import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Clipboard,
  Copy,
  Maximize2,
  Scissors,
  Search,
  Settings,
  TextSelect,
  X,
} from "lucide-react";
import { useAppStore } from "../../store/appStore";

interface ContextMenuState {
  x: number;
  y: number;
  hasSelection: boolean;
  selectionText: string;
  copyTargetValue: string | null;
  isEditable: boolean;
  editableEl: HTMLInputElement | HTMLTextAreaElement | null;
}

/**
 * Replaces native WebView2 browser chrome with diegetic YTEC containment controls:
 * 1. Custom monochrome right-click context menu (preserves `<canvas>` interactions
 *    and DevTools via Shift+Right-Click in dev builds).
 * 2. Custom `Ctrl+F` in-app quick-find bar using the CSS Custom Highlight API
 *    (`CSS.highlights`) so React's DOM is never mutated.
 * 3. Suppresses stray browser shortcuts (`Ctrl+P`, `Ctrl+S`, `Ctrl+U`).
 */
export function NativeChromeOverride() {
  const setUiScale = useAppStore((s) => s.setUiScale);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);

  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [matchCount, setMatchCount] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);

  const findInputRef = useRef<HTMLInputElement | null>(null);
  const rangesRef = useRef<Range[]>([]);

  const clearHighlights = useCallback(() => {
    rangesRef.current = [];
    setMatchCount(0);
    setActiveIndex(0);
    const hl = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    if (hl) {
      hl.delete("relic-find");
      hl.delete("relic-find-active");
    }
  }, []);

  const applyActiveHighlight = useCallback((idx: number) => {
    const ranges = rangesRef.current;
    const hl = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    const HighlightCtor = (window as unknown as { Highlight?: new (...r: Range[]) => unknown })
      .Highlight;
    if (!hl || !HighlightCtor || ranges.length === 0) return;

    const wrapped = ((idx % ranges.length) + ranges.length) % ranges.length;
    setActiveIndex(wrapped);
    hl.set("relic-find-active", new HighlightCtor(ranges[wrapped]));

    const targetRange = ranges[wrapped];
    const el = targetRange.startContainer.parentElement;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    }
  }, []);

  const runSearch = useCallback(
    (query: string) => {
      clearHighlights();
      const needle = query.trim().toLowerCase();
      if (!needle) return;

      const root = document.querySelector("main") ?? document.body;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest("[data-relic-find-bar='true']")) {
            return NodeFilter.FILTER_REJECT;
          }
          const tag = parent.tagName;
          if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") {
            return NodeFilter.FILTER_REJECT;
          }
          if (parent.offsetParent === null) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });

      const found: Range[] = [];
      let current: Node | null;
      while ((current = walker.nextNode())) {
        const text = current.textContent ?? "";
        const lower = text.toLowerCase();
        let start = 0;
        while (start < lower.length && found.length < 400) {
          const pos = lower.indexOf(needle, start);
          if (pos === -1) break;
          const r = document.createRange();
          r.setStart(current, pos);
          r.setEnd(current, pos + needle.length);
          found.push(r);
          start = pos + needle.length;
        }
      }

      rangesRef.current = found;
      setMatchCount(found.length);
      if (found.length > 0) {
        const hl = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
        const HighlightCtor = (window as unknown as { Highlight?: new (...r: Range[]) => unknown })
          .Highlight;
        if (hl && HighlightCtor) {
          hl.set("relic-find", new HighlightCtor(...found));
          hl.set("relic-find-active", new HighlightCtor(found[0]));
        }
        setActiveIndex(0);
        const firstEl = found[0].startContainer.parentElement;
        if (firstEl) {
          firstEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
        }
      }
    },
    [clearHighlights]
  );

  useEffect(() => {
    if (findOpen) {
      runSearch(findQuery);
    }
  }, [findOpen, findQuery, runSearch]);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Preserve Three.js / 2D Orrery canvas drag interactions, while suppressing
      // WebView2's native browser menu in release builds.
      if (target.tagName === "CANVAS") {
        if (!import.meta.env.DEV) {
          e.preventDefault();
        }
        return;
      }
      // Allow Shift+Right-Click in dev mode to reach WebView2 DevTools Inspect
      if (import.meta.env.DEV && e.shiftKey) return;

      e.preventDefault();

      const editable =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
          ? target
          : null;
      const selText = editable
        ? editable.value.slice(editable.selectionStart ?? 0, editable.selectionEnd ?? 0)
        : (window.getSelection()?.toString() ?? "");
      const copyHost = target.closest<HTMLElement>("[data-copy-value]");
      const copyTargetValue = copyHost?.getAttribute("data-copy-value")?.trim() || null;

      const menuW = 224;
      const menuH = (editable ? 226 : 172) + (copyTargetValue ? 34 : 0);
      const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
      const y = Math.min(e.clientY, window.innerHeight - menuH - 8);

      setMenu({
        x: Math.max(8, x),
        y: Math.max(8, y),
        hasSelection: selText.length > 0,
        selectionText: selText,
        copyTargetValue,
        isEditable: editable !== null && !editable.readOnly && !editable.disabled,
        editableEl: editable,
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();

      // Intercept Ctrl+F -> custom in-app quick find
      if (mod && k === "f") {
        e.preventDefault();
        setMenu(null);
        setFindOpen(true);
        window.setTimeout(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        }, 15);
        return;
      }

      // F3 / Shift+F3 step through matches
      if (e.key === "F3" && findOpen) {
        e.preventDefault();
        applyActiveHighlight(activeIndex + (e.shiftKey ? -1 : 1));
        return;
      }

      // Suppress native browser print / save page / view source / find-next / history / downloads
      if (mod && (k === "p" || k === "s" || k === "u" || k === "g" || k === "h" || k === "j")) {
        e.preventDefault();
        return;
      }

      // Suppress Edge Caret Browsing popup (F7) and browser Alt+Left/Right history nav
      if (e.key === "F7" || (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight"))) {
        e.preventDefault();
        return;
      }

      // Suppress accidental browser reload & DevTools shortcuts in production builds
      if (
        !import.meta.env.DEV &&
        (e.key === "F5" ||
          e.key === "F12" ||
          (mod && k === "r") ||
          (mod && e.shiftKey && (k === "i" || k === "j" || k === "c")))
      ) {
        e.preventDefault();
        return;
      }

      if (e.key === "Escape") {
        if (menu) {
          setMenu(null);
        } else if (findOpen) {
          setFindOpen(false);
          clearHighlights();
        }
      }
    };

    const closeMenu = () => setMenu(null);

    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("mousedown", closeMenu);
    window.addEventListener("blur", closeMenu);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousedown", closeMenu);
      window.removeEventListener("blur", closeMenu);
    };
  }, [menu, findOpen, activeIndex, applyActiveHighlight, clearHighlights]);

  const handleCopyValue = async (val: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
    } catch {
      // Non-fatal in restricted clipboard contexts
    }
    setMenu(null);
  };

  const handleCopy = async () => {
    if (!menu?.selectionText) return;
    try {
      await navigator.clipboard.writeText(menu.selectionText);
    } catch {
      document.execCommand("copy");
    }
    setMenu(null);
  };

  const handleCut = async () => {
    const el = menu?.editableEl;
    if (!el || !menu?.hasSelection) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    try {
      await navigator.clipboard.writeText(el.value.slice(start, end));
    } catch {
      // Fallback ignored
    }
    el.focus();
    document.execCommand("delete");
    setMenu(null);
  };

  const handlePaste = async () => {
    const el = menu?.editableEl;
    if (!el) return;
    try {
      const clip = await navigator.clipboard.readText();
      el.focus();
      document.execCommand("insertText", false, clip);
    } catch {
      el.focus();
      document.execCommand("paste");
    }
    setMenu(null);
  };

  const handleSelectAll = () => {
    if (menu?.editableEl) {
      menu.editableEl.focus();
      menu.editableEl.select();
    } else {
      const main = document.querySelector("main");
      if (main) {
        const range = document.createRange();
        range.selectNodeContents(main);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
    setMenu(null);
  };

  return (
    <>
      {/* Custom Diegetic Ctrl+F Find Bar */}
      {findOpen && (
        <div
          data-relic-find-bar="true"
          className="fixed top-12 right-5 z-[95] flex items-center gap-1.5 px-2.5 py-1.5 bg-surface-panel/95 border border-accent/60 shadow-[0_8px_28px_rgba(0,0,0,0.65)] font-mono-tabular text-caption"
        >
          <Search className="w-3.5 h-3.5 text-accent shrink-0" />
          <input
            ref={findInputRef}
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyActiveHighlight(activeIndex + (e.shiftKey ? -1 : 1));
              } else if (e.key === "Escape") {
                e.preventDefault();
                setFindOpen(false);
                clearHighlights();
              }
            }}
            placeholder="Find in current view..."
            className="w-48 bg-surface-canvas border border-hairline px-2 py-0.5 text-caption text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
          />
          <span className="min-w-[44px] text-center text-micro text-ink-secondary">
            {matchCount > 0 ? `${activeIndex + 1}/${matchCount}` : findQuery.trim() ? "0/0" : "--"}
          </span>
          <button
            type="button"
            disabled={matchCount === 0}
            onClick={() => applyActiveHighlight(activeIndex - 1)}
            title="Previous match (Shift+Enter)"
            className="p-1 border border-hairline text-ink-secondary hover:text-ink hover:border-accent disabled:opacity-30 cursor-pointer"
          >
            <ChevronUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={matchCount === 0}
            onClick={() => applyActiveHighlight(activeIndex + 1)}
            title="Next match (Enter)"
            className="p-1 border border-hairline text-ink-secondary hover:text-ink hover:border-accent disabled:opacity-30 cursor-pointer"
          >
            <ChevronDown className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFindOpen(false);
              clearHighlights();
            }}
            title="Close (Esc)"
            className="p-1 border border-hairline text-ink-secondary hover:text-status-warning hover:border-status-critical cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Custom Diegetic Right-Click Context Menu */}
      {menu && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ left: `${menu.x}px`, top: `${menu.y}px` }}
          className="fixed z-[100] w-[224px] bg-surface-panel/98 border border-line-strong shadow-[0_12px_32px_rgba(0,0,0,0.75)] py-1 font-mono-tabular text-caption text-ink select-none"
        >
          {menu.copyTargetValue && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyValue(menu.copyTargetValue!)}
                className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-surface-hover cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Copy className="w-3.5 h-3.5 text-status-complete shrink-0" />
                  <span className="truncate">Copy "{menu.copyTargetValue}"</span>
                </span>
              </button>
              <div className="my-1 border-t border-hairline" />
            </>
          )}
          <button
            type="button"
            disabled={!menu.hasSelection}
            onClick={() => void handleCopy()}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-surface-hover disabled:opacity-35 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Copy className="w-3.5 h-3.5 text-accent" />
              <span>Copy</span>
            </span>
            <span className="text-micro text-ink-tertiary">Ctrl+C</span>
          </button>

          {menu.isEditable && (
            <>
              <button
                type="button"
                disabled={!menu.hasSelection}
                onClick={() => void handleCut()}
                className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-surface-hover disabled:opacity-35 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Scissors className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>Cut</span>
                </span>
                <span className="text-micro text-ink-tertiary">Ctrl+X</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePaste()}
                className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-surface-hover cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Clipboard className="w-3.5 h-3.5 text-status-complete" />
                  <span>Paste</span>
                </span>
                <span className="text-micro text-ink-tertiary">Ctrl+V</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleSelectAll}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-surface-hover cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <TextSelect className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Select All</span>
            </span>
            <span className="text-micro text-ink-tertiary">Ctrl+A</span>
          </button>

          <div className="my-1 border-t border-hairline" />

          <button
            type="button"
            onClick={() => {
              setMenu(null);
              setFindOpen(true);
              window.setTimeout(() => findInputRef.current?.focus(), 15);
            }}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-surface-hover cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-accent" />
              <span>Find In View</span>
            </span>
            <span className="text-micro text-ink-tertiary">Ctrl+F</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setUiScale(1);
              setMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-surface-hover cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Maximize2 className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Reset Zoom (100%)</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingsOpen(true);
              setMenu(null);
            }}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-surface-hover cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Settings className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Settings</span>
            </span>
          </button>

          {import.meta.env.DEV && (
            <div className="mt-1 pt-1 px-3 pb-0.5 border-t border-hairline text-micro text-ink-tertiary">
              DEV: Shift+Right-Click for DevTools
            </div>
          )}
        </div>
      )}
    </>
  );
}
