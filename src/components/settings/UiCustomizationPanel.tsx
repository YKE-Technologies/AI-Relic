import { useEffect, useState } from "react";
import { Palette, RotateCcw } from "lucide-react";
import {
  HIDEABLE_WORKSPACES,
  loadAccountUiPrefs,
  saveAccountUiPrefs,
  UI_ACCENT_PALETTES,
  type AccountUiPrefs,
  type UiAccentPaletteId,
} from "../../lib/uiPrefs";
import type { NavSection } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

export function UiCustomizationPanel() {
  const userId = useAppStore(
    (s) => s.snapshot?.activeProfile?.userId ?? "local:default"
  );
  const cmdrLabel = useAppStore(
    (s) => s.snapshot?.activeProfile?.cmdrName ?? "Local Profile"
  );

  const [prefs, setPrefs] = useState<AccountUiPrefs>(() =>
    loadAccountUiPrefs(userId)
  );

  useEffect(() => {
    setPrefs(loadAccountUiPrefs(userId));
  }, [userId]);

  const commit = (next: AccountUiPrefs) => {
    setPrefs(next);
    saveAccountUiPrefs(userId, next);
  };

  const setPalette = (palette: UiAccentPaletteId) => {
    commit({ ...prefs, palette });
  };

  const toggleWorkspace = (id: NavSection) => {
    const exists = prefs.hiddenWorkspaces.includes(id);
    const hiddenWorkspaces = exists
      ? prefs.hiddenWorkspaces.filter((x) => x !== id)
      : [...prefs.hiddenWorkspaces, id];
    commit({ ...prefs, hiddenWorkspaces });
  };

  return (
    <section className="bg-[#101218] border border-[#242936] p-4 space-y-3.5 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
          <Palette className="w-4 h-4 text-[#3B9EFF]" />
          <span>Per-Account UI Customization</span>
          <span className="text-[10px] text-[#656E85] normal-case">
            ({cmdrLabel})
          </span>
        </div>
        <button
          type="button"
          onClick={() => commit({ palette: "fusion", hiddenWorkspaces: [] })}
          className="px-2 py-0.5 border border-[#242936] bg-[#090A0D] text-[#8B93A7] hover:text-[#6CC6FF] hover:border-[#3B9EFF]/60 text-[10px] uppercase inline-flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-2.5 h-2.5" />
          <span>Reset Defaults</span>
        </button>
      </div>

      {/* Accent Palette Presets */}
      <div className="space-y-1.5">
        <div className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
          Active Accent Palette
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {UI_ACCENT_PALETTES.map((p) => {
            const active = prefs.palette === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPalette(p.id)}
                className={`px-3 py-2 text-left border transition-colors cursor-pointer ${
                  active
                    ? "bg-[#161922] border-[#EDF2FA]/50 text-[#EDF2FA]"
                    : "bg-[#090A0D] border-[#242936] text-[#8B93A7] hover:border-[#32394B] hover:text-[#E6E8EE]"
                }`}
              >
                <div className="flex items-center gap-2 text-[11px] font-semibold">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: p.hex }}
                  />
                  <span>{p.name}</span>
                </div>
                <div className="text-[9.5px] font-sans text-[#656E85] mt-0.5 truncate">
                  {p.hint}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Workspace Visibility in NavRail */}
      <div className="space-y-1.5">
        <div className="text-[10px] uppercase tracking-[0.14em] text-[#8B93A7]">
          Visible Workspaces in NavRail
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {HIDEABLE_WORKSPACES.map((ws) => {
            const visible = !prefs.hiddenWorkspaces.includes(ws.id);
            return (
              <label
                key={ws.id}
                className={`px-3 py-1.5 border flex items-center justify-between gap-2 text-[11px] cursor-pointer ${
                  visible
                    ? "bg-[#090A0D] border-[#242936] text-[#E6E8EE]"
                    : "bg-[#090A0D]/50 border-[#242936]/50 text-[#5A6275]"
                }`}
              >
                <span className="truncate">{ws.label}</span>
                <input
                  type="checkbox"
                  checked={visible}
                  onChange={() => toggleWorkspace(ws.id)}
                  className="accent-[#3B9EFF]"
                />
              </label>
            );
          })}
        </div>
      </div>
    </section>
  );
}
