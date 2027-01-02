import { useEffect, useState, type ReactNode } from "react";
import { Bookmark, Globe, Highlighter, Trash2, X } from "lucide-react";
import { RoleGate } from "../auth/RoleGate";
import type { HighlightColorKey, HighlightScope } from "../../lib/annotations/quoteAnchor";
import {
  useHighlightsStore,
  type HighlightVisibilityMode,
} from "../../store/highlightsStore";
import type { NavSection } from "../../lib/types";

const INK_CHOICES: ReadonlyArray<{
  key: HighlightColorKey;
  label: string;
  swatchClass: string;
}> = [
  { key: "amber", label: "Study", swatchClass: "bg-status-active" },
  { key: "blue", label: "Cross-Ref", swatchClass: "bg-accent" },
  { key: "emerald", label: "Canon", swatchClass: "bg-status-complete" },
  { key: "crimson", label: "Alert", swatchClass: "bg-status-critical" },
];

export interface HighlightsToolbarStripProps {
  docKey?: string;
}

/**
 * Plan 103 — Compact per-page visibility filter (`All | Mine | Global | Off`) + Drawer trigger.
 */
export function HighlightsToolbarStrip({ docKey }: HighlightsToolbarStripProps) {
  const highlights = useHighlightsStore((s) => s.highlights);
  const visibility = useHighlightsStore((s) => s.visibility);
  const setVisibility = useHighlightsStore((s) => s.setVisibility);
  const setDrawerOpen = useHighlightsStore((s) => s.setDrawerOpen);
  const refreshHighlights = useHighlightsStore((s) => s.refreshHighlights);

  useEffect(() => {
    void refreshHighlights();
  }, [refreshHighlights]);

  const docCount = docKey
    ? highlights.filter((h) => h.docKey === docKey).length
    : highlights.length;

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5 font-mono-tabular text-micro">
      <div className="inline-flex border border-hairline bg-surface-canvas uppercase">
        {(
          [
            ["all", "All"],
            ["local", "Mine"],
            ["global", "Global"],
            ["off", "Off"],
          ] as const satisfies ReadonlyArray<readonly [HighlightVisibilityMode, string]>
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            onClick={() => setVisibility(mode)}
            className={`px-2 py-0.5 cursor-pointer ${
              visibility === mode
                ? "bg-accent/20 text-accent-hi font-semibold"
                : "text-ink-secondary hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        className="px-2 py-0.5 border border-hairline bg-surface-canvas hover:border-accent text-ink-secondary hover:text-accent-hi inline-flex items-center gap-1 cursor-pointer"
        title="Open global Highlights Index"
      >
        <Highlighter className="w-3 h-3" />
        <span>Highlights ({docCount})</span>
      </button>
    </div>
  );
}

export interface HighlightableDocumentProps {
  docKey: string;
  docTitle: string;
  category?: string;
  navView: NavSection;
  children: ReactNode;
  className?: string;
}

/**
 * Plan 103 — Selection-to-highlight wrapper supporting private Local & Admin/Moderator Global highlights.
 */
export function HighlightableDocument({
  docKey,
  docTitle,
  category = "lore",
  navView,
  children,
  className = "",
}: HighlightableDocumentProps) {
  const highlights = useHighlightsStore((s) => s.highlights);
  const visibility = useHighlightsStore((s) => s.visibility);
  const saveHighlight = useHighlightsStore((s) => s.saveHighlight);
  const removeHighlight = useHighlightsStore((s) => s.removeHighlight);

  const [pendingSelection, setPendingSelection] = useState<{
    exactText: string;
    prefix: string;
    suffix: string;
  } | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [scope, setScope] = useState<HighlightScope>("local");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const docHighlights = highlights.filter((h) => {
    if (h.docKey !== docKey) return false;
    if (visibility === "off") return false;
    if (visibility === "local") return h.scope === "local";
    if (visibility === "global") return h.scope === "global";
    return true;
  });

  const handleMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const exact = sel.toString().trim();
    if (exact.length < 3 || exact.length > 1200) return;

    const anchorText = sel.anchorNode?.textContent ?? "";
    const idx = anchorText.indexOf(exact);
    const prefix = idx > 0 ? anchorText.slice(Math.max(0, idx - 32), idx) : "";
    const suffix =
      idx >= 0 ? anchorText.slice(idx + exact.length, idx + exact.length + 32) : "";

    setPendingSelection({ exactText: exact, prefix, suffix });
    setNoteDraft("");
    setScope("local");
    setErrorMsg(null);
  };

  const commitHighlight = async (colorKey: HighlightColorKey) => {
    if (!pendingSelection) return;
    try {
      await saveHighlight({
        docKey,
        docTitle,
        category,
        navView,
        scope,
        colorKey,
        exactText: pendingSelection.exactText,
        prefix: pendingSelection.prefix,
        suffix: pendingSelection.suffix,
        note: noteDraft.trim(),
      });
      setPendingSelection(null);
      setNoteDraft("");
      window.getSelection()?.removeAllRanges();
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  return (
    <div onMouseUp={handleMouseUp} className={`relative space-y-3 ${className}`}>
      {pendingSelection && (
        <div className="sticky top-2 z-20 p-2.5 border border-accent/60 bg-surface-panel shadow-xl space-y-2 font-mono-tabular">
          <div className="flex items-center justify-between gap-2 text-micro">
            <span className="text-accent-hi uppercase inline-flex items-center gap-1.5">
              <Highlighter className="w-3.5 h-3.5" />
              <span>Save Highlight ({pendingSelection.exactText.length} chars)</span>
            </span>
            <button
              type="button"
              onClick={() => setPendingSelection(null)}
              className="text-ink-secondary hover:text-ink cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="text-caption font-sans italic text-ink-secondary line-clamp-2 border-l-2 border-accent/50 pl-2">
            &ldquo;{pendingSelection.exactText}&rdquo;
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Optional margin note..."
              className="flex-1 min-w-[180px] px-2 py-1 text-caption font-sans bg-surface-canvas border border-hairline text-ink placeholder:text-ink-tertiary focus:outline-none focus:border-accent"
            />
            <RoleGate capability="upload_global_media">
              <button
                type="button"
                onClick={() => setScope((s) => (s === "global" ? "local" : "global"))}
                className={`px-2 py-1 text-micro uppercase border inline-flex items-center gap-1 cursor-pointer ${
                  scope === "global"
                    ? "border-status-complete bg-status-complete/15 text-status-complete"
                    : "border-hairline bg-surface-canvas text-ink-secondary hover:text-ink"
                }`}
              >
                <Globe className="w-3 h-3" />
                <span>{scope === "global" ? "Global YTEC" : "Personal"}</span>
              </button>
            </RoleGate>
            <div className="flex items-center gap-1">
              {INK_CHOICES.map((ink) => (
                <button
                  key={ink.key}
                  type="button"
                  onClick={() => void commitHighlight(ink.key)}
                  title={`Highlight as ${ink.label}`}
                  className="px-2 py-1 text-micro border border-hairline bg-surface-canvas hover:border-accent text-ink inline-flex items-center gap-1 cursor-pointer"
                >
                  <span className={`w-2 h-2 rounded-full ${ink.swatchClass}`} />
                  <span>{ink.label}</span>
                </button>
              ))}
            </div>
          </div>
          {errorMsg && <div className="text-micro text-status-critical">{errorMsg}</div>}
        </div>
      )}

      {children}

      {docHighlights.length > 0 && (
        <div className="pt-3 border-t border-hairline/70 space-y-2 font-mono-tabular">
          <div className="text-micro uppercase tracking-wider text-ink-tertiary flex items-center gap-1.5">
            <Bookmark className="w-3 h-3 text-accent-hi" />
            <span>Saved Highlights on this Document ({docHighlights.length})</span>
          </div>
          <div className="space-y-1.5">
            {docHighlights.map((hl) => (
              <div
                key={hl.id}
                className={`p-2.5 border bg-surface-canvas space-y-1 ${
                  hl.scope === "global"
                    ? "border-status-complete/50 border-l-2 border-l-status-complete"
                    : "border-hairline border-l-2 border-l-accent"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-micro">
                  <span className="uppercase text-ink-secondary">
                    {hl.scope === "global"
                      ? `Global YTEC · CMDR ${hl.ownerCmdr}`
                      : "Personal Highlight"}
                  </span>
                  <button
                    type="button"
                    onClick={() => void removeHighlight(hl.id)}
                    title="Delete highlight"
                    className="text-ink-tertiary hover:text-status-warning cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
                <p className="text-caption font-sans text-ink">
                  &ldquo;{hl.exactText}&rdquo;
                </p>
                {hl.note && (
                  <p className="text-micro font-sans text-ink-secondary">{hl.note}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
