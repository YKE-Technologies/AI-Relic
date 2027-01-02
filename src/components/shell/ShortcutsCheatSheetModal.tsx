import { useEffect, useMemo } from "react";
import { Keyboard, X } from "lucide-react";
import { loadTabKeybinds } from "../../lib/keybinds";
import { registerEscapeHandler } from "../../lib/shell/escapeStack";

export interface ShortcutsCheatSheetModalProps {
  open: boolean;
  onClose: () => void;
}

const COCKPIT_SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: "Ctrl + P", desc: "Quick Jump & Action Palette" },
  { keys: "Mouse 4 / Alt + Left", desc: "Navigate Back in History" },
  { keys: "Mouse 5 / Alt + Right", desc: "Navigate Forward in History" },
  { keys: "Ctrl + Shift + T", desc: "Toggle Always-on-Top Pin" },
  { keys: "Ctrl + = / - / 0", desc: "Zoom UI In / Out / Reset 100%" },
  { keys: "?", desc: "Toggle This Shortcuts Cheat Sheet" },
  { keys: "Esc", desc: "Dismiss Topmost Overlay / Modal" },
];

/**
 * Plan 92 Pillar 6 — Auto-Synced Live Shortcuts Cheat Sheet (`?`).
 */
export function ShortcutsCheatSheetModal({
  open,
  onClose,
}: ShortcutsCheatSheetModalProps) {
  useEffect(() => {
    if (!open) return;
    return registerEscapeHandler("shortcuts-cheat-sheet", 80, () => {
      onClose();
      return true;
    });
  }, [open, onClose]);

  const workspaceBindings = useMemo(() => {
    if (!open) return [];
    const map = loadTabKeybinds();
    return Object.entries(map)
      .filter(([, combo]) => Boolean(combo))
      .map(([section, combo]) => ({
        section: section.replace(/_/g, " "),
        combo: String(combo),
      }));
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[93] bg-surface-void/80 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[80vh] flex flex-col bg-surface-panel border border-line-strong shadow-2xl overflow-hidden font-mono-tabular"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-hairline bg-surface-card flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-accent-hi" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">
              Cockpit Shortcuts Cheat Sheet
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <h3 className="text-micro uppercase tracking-wider text-ink-secondary">
              Navigation &amp; Shell
            </h3>
            <div className="divide-y divide-hairline border border-hairline bg-surface-canvas">
              {COCKPIT_SHORTCUTS.map((row) => (
                <div
                  key={row.keys}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-caption"
                >
                  <span className="font-sans text-ink-secondary">{row.desc}</span>
                  <kbd className="px-1.5 py-0.5 border border-hairline bg-surface-panel text-micro text-accent-hi shrink-0">
                    {row.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-micro uppercase tracking-wider text-ink-secondary">
              Active Workspace Keybinds ({workspaceBindings.length})
            </h3>
            <div className="divide-y divide-hairline border border-hairline bg-surface-canvas max-h-72 overflow-y-auto">
              {workspaceBindings.length === 0 ? (
                <div className="px-3 py-3 text-caption font-sans text-ink-tertiary">
                  No custom workspace hotkeys bound. Configure in Settings &gt; Keybinds.
                </div>
              ) : (
                workspaceBindings.map((b) => (
                  <div
                    key={b.section}
                    className="px-3 py-1.5 flex items-center justify-between gap-2 text-caption"
                  >
                    <span className="capitalize text-ink">{b.section}</span>
                    <kbd className="px-1.5 py-0.5 border border-hairline bg-surface-panel text-micro text-ink-secondary shrink-0">
                      {b.combo}
                    </kbd>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
