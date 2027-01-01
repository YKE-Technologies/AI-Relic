import { useEffect, useState } from "react";
import { ArrowLeftRight, Keyboard, Mouse, RotateCcw } from "lucide-react";
import {
  eventToBindingToken,
  FKEY_PRESET,
  formatBindingToken,
  loadTabKeybinds,
  NUMPAD_PRESET,
  saveTabKeybinds,
  WORKSPACE_KEYBIND_TARGETS,
  type TabKeybindConfig,
} from "../../lib/keybinds";
import {
  DEFAULT_NAV_HISTORY_PREFS,
  loadNavHistoryPrefs,
  resolveMouseHistoryDirection,
  saveNavHistoryPrefs,
  type NavHistoryPrefs,
} from "../../lib/shell/navigationHistory";
import type { NavSection } from "../../lib/types";
import { useAiEnabled } from "../ai/AiGate";

export function KeybindsPanel() {
  // Plan 35 M35.1: Nadir keybind rows are absent in Zero-AI Mode
  const aiCoreEnabled = useAiEnabled();
  const [config, setConfig] = useState<TabKeybindConfig>(() => loadTabKeybinds());
  const [listeningFor, setListeningFor] = useState<NavSection | null>(null);
  const [navPrefs, setNavPrefs] = useState<NavHistoryPrefs>(() => loadNavHistoryPrefs());
  const [lastThumbTest, setLastThumbTest] = useState<string | null>(null);

  const commit = (next: TabKeybindConfig) => {
    setConfig(next);
    saveTabKeybinds(next);
  };

  const commitNavPrefs = (patch: Partial<NavHistoryPrefs>) => {
    const next = saveNavHistoryPrefs({ ...navPrefs, ...patch });
    setNavPrefs(next);
  };

  useEffect(() => {
    if (!listeningFor) return;
    const onKey = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === "Escape") {
        setListeningFor(null);
        return;
      }
      if (ev.key === "Backspace" || ev.key === "Delete") {
        const nextBindings = { ...config.bindings };
        delete nextBindings[listeningFor];
        commit({ ...config, bindings: nextBindings });
        setListeningFor(null);
        return;
      }
      const token = eventToBindingToken(ev);
      if (!token) return;
      const nextBindings = { ...config.bindings };
      // Clear duplicate if another workspace already uses this exact key
      for (const [k, v] of Object.entries(nextBindings)) {
        if (v === token) delete nextBindings[k as NavSection];
      }
      nextBindings[listeningFor] = token;
      commit({ ...config, bindings: nextBindings });
      setListeningFor(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listeningFor, config]);

  const visibleTargets = WORKSPACE_KEYBIND_TARGETS.filter(
    (t) => !t.requiresAiCore || aiCoreEnabled
  );

  return (
    <div className="space-y-4">
      {/* Plan 92 Pillar 1: Browser-Style Mouse 4 / Mouse 5 Navigation History */}
      <section className="bg-surface-panel border border-hairline p-4 space-y-3 font-mono-tabular">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Mouse className="w-4 h-4 text-accent" />
            <span>Mouse 4 / Mouse 5 Back &amp; Forward History</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-micro">
            <label className="inline-flex items-center gap-1.5 text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={navPrefs.enabled}
                onChange={(e) => commitNavPrefs({ enabled: e.target.checked })}
                className="accent-accent"
              />
              <span>Enabled</span>
            </label>
            <button
              type="button"
              onClick={() => commitNavPrefs(DEFAULT_NAV_HISTORY_PREFS)}
              title="Reset navigation history options to defaults"
              className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60 uppercase inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>Defaults</span>
            </button>
          </div>
        </div>

        <p className="text-caption font-sans text-ink-secondary leading-relaxed">
          Step backward and forward through recently visited workspaces and sub-tabs using your mouse thumb buttons (ignored during active 3D map drags).
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-caption">
          <div className="px-3 py-2 bg-surface-canvas border border-hairline flex items-center justify-between gap-2">
            <span className="text-ink">History Scope</span>
            <div className="inline-flex border border-hairline text-micro">
              <button
                type="button"
                onClick={() => commitNavPrefs({ scope: "pages_and_subtabs" })}
                className={`px-2 py-0.5 uppercase cursor-pointer ${
                  navPrefs.scope === "pages_and_subtabs"
                    ? "bg-accent/20 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                Pages + Tabs
              </button>
              <button
                type="button"
                onClick={() => commitNavPrefs({ scope: "pages_only" })}
                className={`px-2 py-0.5 border-l border-hairline uppercase cursor-pointer ${
                  navPrefs.scope === "pages_only"
                    ? "bg-accent/20 text-accent-hi"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                Pages Only
              </button>
            </div>
          </div>

          <label className="px-3 py-2 bg-surface-canvas border border-hairline flex items-center justify-between gap-2 cursor-pointer">
            <span className="inline-flex items-center gap-1.5 text-ink">
              <ArrowLeftRight className="w-3.5 h-3.5 text-ink-secondary" />
              <span>Swap Mouse 4 / Mouse 5</span>
            </span>
            <input
              type="checkbox"
              checked={navPrefs.swapMouseButtons}
              onChange={(e) => commitNavPrefs({ swapMouseButtons: e.target.checked })}
              className="accent-accent"
            />
          </label>

          <label className="px-3 py-2 bg-surface-canvas border border-hairline flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-ink">Alt + Left / Right Shortcuts</span>
            <input
              type="checkbox"
              checked={navPrefs.altArrowEnabled}
              onChange={(e) => commitNavPrefs({ altArrowEnabled: e.target.checked })}
              className="accent-accent"
            />
          </label>

          <label className="px-3 py-2 bg-surface-canvas border border-hairline flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-ink">Remember Page Scroll Position</span>
            <input
              type="checkbox"
              checked={navPrefs.rememberScrollPosition}
              onChange={(e) => commitNavPrefs({ rememberScrollPosition: e.target.checked })}
              className="accent-accent"
            />
          </label>

          <label className="px-3 py-2 bg-surface-canvas border border-hairline flex items-center justify-between gap-2 cursor-pointer sm:col-span-2">
            <span className="text-ink">Show Compact Back / Forward Arrows in TitleBar</span>
            <input
              type="checkbox"
              checked={navPrefs.showTitleBarButtons}
              onChange={(e) => commitNavPrefs({ showTitleBarButtons: e.target.checked })}
              className="accent-accent"
            />
          </label>
        </div>

        {/* Live Mouse 4 / Mouse 5 Detection Tester */}
        <div
          data-mouse-history-tester="true"
          onMouseDown={(e) => {
            if (e.button === 3 || e.button === 4) {
              e.preventDefault();
              e.stopPropagation();
              const dir = resolveMouseHistoryDirection(e.button, e.buttons, {
                enabled: true,
                swapMouseButtons: navPrefs.swapMouseButtons,
              });
              const btnName = e.button === 3 ? "Mouse 4" : "Mouse 5";
              setLastThumbTest(
                `${btnName} detected -> ${dir === "back" ? "Back" : "Forward"}`
              );
            }
          }}
          onMouseUp={(e) => {
            if (e.button === 3 || e.button === 4) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onAuxClick={(e) => {
            if (e.button === 3 || e.button === 4) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          className="px-3 py-2 border border-dashed border-accent/45 bg-surface-canvas/80 flex flex-wrap items-center justify-between gap-2 text-micro select-none"
        >
          <span className="text-ink-secondary">
            Live Tester: click Mouse 4 or Mouse 5 inside this box to verify detection
          </span>
          <span
            className={`px-2 py-0.5 border uppercase ${
              lastThumbTest
                ? "border-status-complete/60 bg-status-complete/15 text-status-complete"
                : "border-hairline text-ink-tertiary"
            }`}
          >
            {lastThumbTest ?? "Waiting for thumb click..."}
          </span>
        </div>
      </section>

      <section
        data-capture-input={listeningFor ? "true" : undefined}
        className="bg-surface-panel border border-hairline p-4 space-y-3 font-mono-tabular"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
            <Keyboard className="w-4 h-4 text-accent" />
            <span>Workspace Tab Keybinds</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-micro">
            <label className="inline-flex items-center gap-1.5 mr-1 text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => commit({ ...config, enabled: e.target.checked })}
                className="accent-accent"
              />
              <span>Enabled</span>
            </label>
            <button
              type="button"
              onClick={() =>
                commit({ enabled: true, bindings: { ...FKEY_PRESET } })
              }
              className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60 uppercase cursor-pointer"
            >
              F-Keys
            </button>
            <button
              type="button"
              onClick={() =>
                commit({ enabled: true, bindings: { ...NUMPAD_PRESET } })
              }
              className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60 uppercase cursor-pointer"
            >
              Numpad
            </button>
            <button
              type="button"
              onClick={() => commit({ ...config, bindings: {} })}
              title="Clear all workspace keybinds"
              className="px-2 py-0.5 border border-hairline bg-surface-canvas text-ink-secondary hover:text-status-warning hover:border-status-critical/60 uppercase inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        <p className="text-caption font-sans text-ink-secondary leading-relaxed">
          Click any binding to assign a key (Function keys, Numpad, or modifier combos). Press{" "}
          <span className="font-mono-tabular text-ink">Backspace</span> while recording to unbind, or{" "}
          <span className="font-mono-tabular text-ink">Esc</span> to cancel. Ignored while typing in text fields.
        </p>

        <div
          className={`grid grid-cols-1 sm:grid-cols-2 gap-1.5 ${
            config.enabled ? "" : "opacity-45 pointer-events-none"
          }`}
        >
          {visibleTargets.map((target) => {
            const isListening = listeningFor === target.id;
            const bound = config.bindings[target.id];
            return (
              <div
                key={target.id}
                className="px-3 py-2 bg-surface-canvas border border-hairline flex items-center justify-between gap-2 text-caption"
              >
                <span className="text-ink truncate">{target.label}</span>
                <button
                  type="button"
                  onClick={() => setListeningFor(isListening ? null : target.id)}
                  className={`min-w-[56px] px-2 py-0.5 border text-micro text-center whitespace-nowrap cursor-pointer ${
                    isListening
                      ? "border-status-active bg-status-active/15 text-status-active"
                      : bound
                        ? "border-accent/45 bg-accent/10 text-accent-hi hover:border-accent"
                        : "border-hairline text-ink-tertiary hover:text-ink-secondary"
                  }`}
                >
                  {isListening ? "Key..." : formatBindingToken(bound)}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
