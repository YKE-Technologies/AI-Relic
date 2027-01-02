import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Command, Copy, Search, Star, X } from "lucide-react";
import { WORKSPACE_TAXONOMY } from "../../lib/shell/workspaceTaxonomy";
import { registerEscapeHandler } from "../../lib/shell/escapeStack";
import { useAppStore } from "../../store/appStore";
import { setWindowAlwaysOnTop, syncGlobalState } from "../../lib/ipc";
import type { NavSection } from "../../lib/types";

export interface QuickJumpItem {
  id: string;
  group: "Workspace" | "System" | "Carrier" | "Depot" | "Action";
  label: string;
  detail: string;
  keywords: string;
  copyText?: string;
  run: () => void;
}

export function scoreQuickJumpMatch(query: string, item: Pick<QuickJumpItem, "label" | "detail" | "keywords">): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const label = item.label.toLowerCase();
  const hay = `${label} ${item.detail.toLowerCase()} ${item.keywords.toLowerCase()}`;
  if (label === q) return 100;
  if (label.startsWith(q)) return 80;
  if (label.includes(q)) return 60;
  if (hay.includes(q)) return 40;
  // Subsequence fuzzy match
  let qi = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (hay[i] === q[qi]) qi++;
  }
  return qi === q.length ? 20 : 0;
}

export interface QuickJumpPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenShortcuts: () => void;
  alwaysOnTop: boolean;
  onToggleAlwaysOnTop: () => void;
}

/**
 * Plan 92 Pillar 2 — Zero-AI Universal Quick Jump & Action Palette (`Ctrl+P`).
 * Always mounted outside `<AiGate>` and works 100% offline.
 */
export function QuickJumpPalette({
  open,
  onClose,
  onOpenShortcuts,
  alwaysOnTop,
  onToggleAlwaysOnTop,
}: QuickJumpPaletteProps) {
  const snapshot = useAppStore((s) => s.snapshot);
  const managedSystems = snapshot?.managedSystems ?? [];
  const activeLayer = useAppStore((s) => s.activeLayer);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const setActiveLayer = useAppStore((s) => s.setActiveLayer);
  const setUiScale = useAppStore((s) => s.setUiScale);
  const openSettingsTab = useAppStore((s) => s.openSettingsTab);
  const switchManagedSystem = useAppStore((s) => s.switchManagedSystem);
  const navigateBack = useAppStore((s) => s.navigateBack);
  const navigateForward = useAppStore((s) => s.navigateForward);

  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 10);
    return registerEscapeHandler("quick-jump-palette", 85, () => {
      onClose();
      return true;
    });
  }, [open, onClose]);

  const allItems = useMemo<QuickJumpItem[]>(() => {
    const items: QuickJumpItem[] = [];
    const activeSystemName = snapshot?.systemName ?? "HIP 88323";

    // 1. Workspaces
    const skipViews = new Set<NavSection>(["construction", "archive", "settings", "relic"]);
    for (const entry of Object.values(WORKSPACE_TAXONOMY)) {
      if (skipViews.has(entry.id)) continue;
      items.push({
        id: `ws:${entry.id}`,
        group: "Workspace",
        label: entry.label,
        detail: `${entry.category} · ${entry.scopeLabel}`,
        keywords: `${entry.id} ${entry.category} ${entry.scopeLabel}`,
        run: () => setActiveView(entry.id),
      });
    }

    // 2. Settings shortcuts
    items.push(
      {
        id: "action:settings-appearance",
        group: "Action",
        label: "Settings: Appearance Studio",
        detail: "Monochrome base, additive tint, APCA contrast & element scale",
        keywords: "theme color font scale appearance settings",
        run: () => openSettingsTab("appearance"),
      },
      {
        id: "action:settings-updates",
        group: "Action",
        label: "Settings: Updates & Local Directories",
        detail: "Stable/Nightly updater channel & local data folders",
        keywords: "update channel folder directory journals settings",
        run: () => openSettingsTab("general"),
      },
      {
        id: "action:settings-keybinds",
        group: "Action",
        label: "Settings: Keybinds & Mouse 4/5",
        detail: "Configure workspace hotkeys and thumb-button navigation",
        keywords: "keybinds shortcuts mouse back forward",
        run: () => openSettingsTab("keybinds"),
      },
      {
        id: "action:copy-system",
        group: "Action",
        label: `Copy Active System: ${activeSystemName}`,
        detail: "Copy to clipboard for Elite Dangerous Galaxy Map",
        keywords: `copy system ${activeSystemName}`,
        copyText: activeSystemName,
        run: () => void navigator.clipboard?.writeText(activeSystemName),
      },
      {
        id: "action:toggle-layer",
        group: "Action",
        label: `Switch Layer to ${activeLayer === "global" ? "Local" : "Global"}`,
        detail: `Currently viewing ${activeLayer.toUpperCase()} state`,
        keywords: "layer local global switch",
        run: () => void setActiveLayer(activeLayer === "global" ? "local" : "global"),
      },
      {
        id: "action:sync-global",
        group: "Action",
        label: "Sync Global Squadron State",
        detail: "Pull latest shared colony, market, and roster updates",
        keywords: "sync cloud refresh supabase",
        run: () => void syncGlobalState(),
      },
      {
        id: "action:pin-top",
        group: "Action",
        label: alwaysOnTop ? "Unpin Window (Disable Always-on-Top)" : "Pin Window Always-on-Top",
        detail: "Ctrl+Shift+T · Keep YKE Network visible over borderless Elite",
        keywords: "pin always on top overlay monitor",
        run: () => {
          onToggleAlwaysOnTop();
          void setWindowAlwaysOnTop(!alwaysOnTop);
        },
      },
      {
        id: "action:zoom-reset",
        group: "Action",
        label: "Reset UI Zoom to 100%",
        detail: "Ctrl+0",
        keywords: "zoom scale reset 100",
        run: () => setUiScale(1),
      },
      {
        id: "action:nav-back",
        group: "Action",
        label: "Navigate Back",
        detail: "Mouse 4 / Alt+Left",
        keywords: "back history previous",
        run: () => navigateBack(),
      },
      {
        id: "action:nav-forward",
        group: "Action",
        label: "Navigate Forward",
        detail: "Mouse 5 / Alt+Right",
        keywords: "forward history next",
        run: () => navigateForward(),
      },
      {
        id: "action:shortcuts",
        group: "Action",
        label: "Open Keyboard Shortcuts Cheat Sheet",
        detail: "Press ? anywhere outside inputs",
        keywords: "shortcuts help cheat sheet keys",
        run: () => onOpenShortcuts(),
      }
    );

    // 3. Managed star systems
    for (const sys of managedSystems.slice(0, 60)) {
      items.push({
        id: `sys:${sys.systemAddress}`,
        group: "System",
        label: sys.name,
        detail: sys.isHome ? "Primary Home System" : "Managed Colony System",
        keywords: `${sys.name} ${sys.systemAddress}`,
        copyText: sys.name,
        run: () => void switchManagedSystem(sys.systemAddress),
      });
    }

    // 4. Tracked carriers
    for (const c of (snapshot?.carriers ?? []).slice(0, 20)) {
      items.push({
        id: `carrier:${c.marketId}`,
        group: "Carrier",
        label: `${c.name || c.callsign} [${c.callsign}]`,
        detail: c.currentSystem || "Fleet Carrier",
        keywords: `${c.name} ${c.callsign} ${c.currentSystem ?? ""}`,
        copyText: c.callsign,
        run: () => setActiveView("carriers"),
      });
    }

    // 5. Active depots
    for (const d of (snapshot?.depots ?? []).filter((x) => !x.complete && !x.failed).slice(0, 20)) {
      items.push({
        id: `depot:${d.marketId}`,
        group: "Depot",
        label: d.stationName || `Depot #${d.marketId}`,
        detail: `${Math.round(d.progress * 100)}% complete · ${activeSystemName}`,
        keywords: `${d.stationName ?? ""} depot hauling construction`,
        copyText: d.stationName ?? undefined,
        run: () => setActiveView("hauling"),
      });
    }

    return items;
  }, [
    snapshot,
    managedSystems,
    activeLayer,
    alwaysOnTop,
    setActiveView,
    openSettingsTab,
    setActiveLayer,
    setUiScale,
    switchManagedSystem,
    navigateBack,
    navigateForward,
    onOpenShortcuts,
    onToggleAlwaysOnTop,
  ]);

  const results = useMemo(() => {
    const scored = allItems
      .map((item) => ({ item, score: scoreQuickJumpMatch(query, item) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 24)
      .map((x) => x.item);
    return scored;
  }, [allItems, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  const executeSelected = (idx: number) => {
    const target = results[idx];
    if (!target) return;
    onClose();
    target.run();
  };

  return (
    <div
      className="fixed inset-0 z-[94] bg-surface-void/80 backdrop-blur-xs flex items-start justify-center pt-16 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-surface-panel border border-line-strong shadow-2xl overflow-hidden font-mono-tabular"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 py-2.5 border-b border-hairline bg-surface-card flex items-center gap-2.5">
          <Search className="w-4 h-4 text-accent-hi shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => (results.length ? (i + 1) % results.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) =>
                  results.length ? (i - 1 + results.length) % results.length : 0
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                executeSelected(selectedIdx);
              } else if (e.key === "Tab" && results[selectedIdx]?.copyText) {
                e.preventDefault();
                void navigator.clipboard?.writeText(results[selectedIdx].copyText!);
              }
            }}
            placeholder="Jump to workspace, system, carrier, depot, or action..."
            className="flex-1 bg-transparent text-sm font-sans text-ink placeholder:text-ink-tertiary focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-ink-secondary hover:text-ink cursor-pointer"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-hairline/50">
          {results.length === 0 ? (
            <div className="px-4 py-6 text-xs text-ink-tertiary text-center">
              No matching workspaces, systems, or actions.
            </div>
          ) : (
            results.map((item, idx) => {
              const active = idx === selectedIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => executeSelected(idx)}
                  className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-3 cursor-pointer ${
                    active ? "bg-accent/15 text-ink" : "hover:bg-surface-hover text-ink"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 text-micro uppercase border border-hairline bg-surface-canvas text-ink-secondary shrink-0">
                        {item.group}
                      </span>
                      <span className="text-xs font-medium truncate flex items-center gap-1">
                        {item.group === "System" && item.detail.includes("Primary") && (
                          <Star className="w-3 h-3 text-accent-hi shrink-0" />
                        )}
                        {item.label}
                      </span>
                    </div>
                    <div className="mt-0.5 text-micro font-sans text-ink-tertiary truncate">
                      {item.detail}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-ink-tertiary">
                    {item.copyText && <Copy className="w-3 h-3" />}
                    <ArrowRight className={`w-3.5 h-3.5 ${active ? "text-accent-hi" : ""}`} />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-1.5 border-t border-hairline bg-surface-base flex items-center justify-between text-micro text-ink-tertiary">
          <span className="inline-flex items-center gap-1.5">
            <Command className="w-3 h-3" />
            <span>Up/Down select · Enter jump · Tab copy · Esc close</span>
          </span>
          <span>Ctrl+P</span>
        </div>
      </div>
    </div>
  );
}
