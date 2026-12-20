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
import { useAppStore } from "../../store/appStore";

export function KeybindsPanel() {
  const aiCoreEnabled = useAppStore(
    (s) => s.aiCoreStatus?.enabled ?? s.snapshot?.aiCoreEnabled ?? false
  );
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
    <section className="bg-[#101218] border border-[#242936] p-4 space-y-3 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
          <Keyboard className="w-4 h-4 text-[#3B9EFF]" />
          <span>Workspace Tab Keybinds</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          <label className="inline-flex items-center gap-1.5 mr-1 text-[#C8D0E0] cursor-pointer">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(e) => commit({ ...config, enabled: e.target.checked })}
              className="accent-[#3B9EFF]"
            />
            <span>Enabled</span>
          </label>
          <button
            type="button"
            onClick={() =>
              commit({ enabled: true, bindings: { ...FKEY_PRESET } })
            }
            className="px-2 py-0.5 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF]/60 uppercase cursor-pointer"
          >
            F-Keys
          </button>
          <button
            type="button"
            onClick={() =>
              commit({ enabled: true, bindings: { ...NUMPAD_PRESET } })
            }
            className="px-2 py-0.5 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF]/60 uppercase cursor-pointer"
          >
            Numpad
          </button>
          <button
            type="button"
            onClick={() => commit({ ...config, bindings: {} })}
            title="Clear all workspace keybinds"
            className="px-2 py-0.5 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#F04E5E] hover:border-[#D93848]/60 uppercase inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      <p className="text-[11px] font-sans text-[#8B93A7] leading-relaxed">
        Click any binding to assign a key (Function keys, Numpad, or modifier combos). Press{" "}
        <span className="font-mono-tabular text-[#E6E8EE]">Backspace</span> while recording to unbind, or{" "}
        <span className="font-mono-tabular text-[#E6E8EE]">Esc</span> to cancel. Ignored while typing in text fields.
      </p>

      <div
        className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 ${
          config.enabled ? "" : "opacity-45 pointer-events-none"
        }`}
      >
        {visibleTargets.map((target) => {
          const isListening = listeningFor === target.id;
          const bound = config.bindings[target.id];
          return (
            <div
              key={target.id}
              className="px-3 py-2 bg-[#090A0D] border border-[#242936] flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="text-[#C8D0E0] truncate">{target.label}</span>
              <button
                type="button"
                onClick={() => setListeningFor(isListening ? null : target.id)}
                className={`min-w-[56px] px-2 py-0.5 border text-[10px] text-center whitespace-nowrap cursor-pointer ${
                  isListening
                    ? "border-[#D99B38] bg-[#D99B38]/15 text-[#F5C97B]"
                    : bound
                      ? "border-[#3B9EFF]/45 bg-[#3B9EFF]/10 text-[#6CC6FF] hover:border-[#3B9EFF]"
                      : "border-[#242936] text-[#5A6275] hover:text-[#9AA3B8]"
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
