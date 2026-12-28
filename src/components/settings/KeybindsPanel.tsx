import { useEffect, useState } from "react";
import { Keyboard, RotateCcw } from "lucide-react";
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
import type { NavSection } from "../../lib/types";
import { useAiEnabled } from "../ai/AiGate";

export function KeybindsPanel() {
  // Plan 35 M35.1: Nadir keybind rows are absent in Zero-AI Mode
  const aiCoreEnabled = useAiEnabled();
  const [config, setConfig] = useState<TabKeybindConfig>(() => loadTabKeybinds());
  const [listeningFor, setListeningFor] = useState<NavSection | null>(null);

  const commit = (next: TabKeybindConfig) => {
    setConfig(next);
    saveTabKeybinds(next);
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
    <section className="bg-surface-panel border border-hairline p-4 space-y-3 font-mono-tabular">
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
  );
}
