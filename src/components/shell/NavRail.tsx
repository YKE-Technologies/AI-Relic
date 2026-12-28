import { useEffect, useState, type ComponentType } from "react";
import {
  ChevronDown,
  ChevronRight,
  Orbit,
  Globe2,
  Compass,
  Hammer,
  Pickaxe,
  Package,
  Ship,
  Flag,
  Building2,
  Layers,
  LayoutDashboard,
  MessageSquareLock,
  Image,
  Users,
  Shield,
  Cpu,
  Map,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
} from "lucide-react";
import type { NavSection } from "../../lib/types";
import {
  getPaletteSpec,
  loadAccountUiPrefs,
  subscribeAccountUiPrefs,
  type AccountUiPrefs,
} from "../../lib/uiPrefs";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { AiGate, useAiEnabled } from "../ai/AiGate";
import { mapScaleForView } from "../../lib/galaxy/mapNav";
import { useAppStore } from "../../store/appStore";

interface NavItem {
  id: NavSection;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Plan 51: depth of each Maps entry in the Galaxy > System > Body zoom ladder. */
type LadderDepth = 0 | 1 | 2;

const MAP_LADDER_DEPTH: Partial<Record<NavSection, LadderDepth>> = {
  galaxy: 0,
  map3d: 1,
  orrery2d: 1,
  planetary: 2,
};

const DASHBOARD_ITEM: NavItem = {
  id: "dashboard",
  label: "Dashboard",
  icon: LayoutDashboard,
};

const PRIMARY_GROUPS: NavGroup[] = [
  {
    label: "Maps",
    items: [
      { id: "galaxy", label: "Galactic Map", icon: Sparkles },
      { id: "map3d", label: "3D Map", icon: Globe2 },
      { id: "orrery2d", label: "2D Orrery", icon: Orbit },
      { id: "planetary", label: "Planetary", icon: Compass },
    ],
  },
  {
    label: "Colony Ops",
    items: [
      { id: "construction", label: "Construction", icon: Hammer },
      { id: "commodities", label: "Commodities", icon: Package },
      { id: "carriers", label: "Carriers", icon: Ship },
      { id: "mining", label: "Mining", icon: Pickaxe },
    ],
  },
  {
    label: "System & BGS",
    items: [
      { id: "economy", label: "Overview", icon: Building2 },
      { id: "factions", label: "Factions", icon: Flag },
      { id: "territory", label: "Territory", icon: Map },
    ],
  },
  {
    label: "Archive",
    items: [
      { id: "archive", label: "Lore Archive", icon: Layers },
    ],
  },
];

const RELIC_ITEM: NavItem = {
  id: "relic",
  label: "Nadir (NDR-11)",
  icon: Cpu,
};

const SOCIAL_ITEMS: NavItem[] = [
  { id: "comms", label: "Forums", icon: MessageSquareLock },
  { id: "gallery", label: "Gallery", icon: Image },
  { id: "squadron", label: "Squadron", icon: Shield },
  { id: "roster", label: "Roster", icon: Users },
];

export function NavRail() {
  const activeView = useAppStore((s) => s.activeView);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const commsUnreadCount = useAppStore((s) => s.commsUnreadCount);
  const activeLayer = useAppStore((s) => s.activeLayer);
  // Plan 35 M35.1: Zero-AI Mode hides the Nadir nav item and status strip entirely
  const aiCoreEnabled = useAiEnabled();
  const aiCoreRunning = useAppStore((s) => s.aiCoreStatus?.running ?? false);
  const navCollapsedPref = useAppStore((s) => s.navCollapsed);
  const navRailProfileMode = useAppStore((s) => s.activeDisplayProfile.navRail);
  const toggleNavCollapsed = useAppStore((s) => s.toggleNavCollapsed);
  const userId = useAppStore(
    (s) => s.snapshot?.activeProfile?.userId ?? "local:default"
  );
  const [uiPrefs, setUiPrefs] = useState<AccountUiPrefs>(() =>
    loadAccountUiPrefs(userId)
  );
  const groupCollapse = useCollapsibleSet("navrail.groups");
  const [compactViewport, setCompactViewport] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 1024
  );

  useEffect(() => {
    setUiPrefs(loadAccountUiPrefs(userId));
    return subscribeAccountUiPrefs(() => setUiPrefs(loadAccountUiPrefs(userId)));
  }, [userId]);

  useEffect(() => {
    const onResize = () => setCompactViewport(window.innerWidth < 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const navCollapsed =
    navRailProfileMode === "collapsed"
      ? true
      : navRailProfileMode === "expanded"
        ? false
        : navCollapsedPref || compactViewport;
  const hiddenSet = new Set(uiPrefs.hiddenWorkspaces);
  const paletteSpec = getPaletteSpec(uiPrefs.palette);

  const activeBarColor =
    activeLayer === "global" ? paletteSpec.barClass : "bg-ink";
  const activeIconColor =
    activeLayer === "global" ? paletteSpec.textClass : "text-ink";

  // Plan 51: the ladder mirrors Plan 39's scale of the active map view.
  const activeScale = mapScaleForView(activeView);
  const preferredSystemMap = useAppStore((s) => s.mapNav.preferredSystemMap);

  /**
   * Plan 51: a ladder rung is "on the path" when it is an ancestor scale of the
   * active map view (Galaxy while in a system or body view; the preferred
   * system map while in Planetary). Ancestors get a faint marker only, never
   * the active background, so exactly one entry reads as current.
   */
  const isLadderAncestor = (id: NavSection): boolean => {
    if (id === activeView || activeScale === "none") return false;
    if (id === "galaxy") return activeScale === "system" || activeScale === "body";
    if (id === "map3d" || id === "orrery2d") {
      return activeScale === "body" && id === preferredSystemMap;
    }
    return false;
  };

  const renderNavButton = (
    item: NavItem,
    opts?: { ladderDepth?: LadderDepth }
  ) => {
    const Icon = item.icon;
    const active = activeView === item.id;
    const depth = opts?.ladderDepth;
    const inLadder = depth !== undefined;
    const ancestor = inLadder && isLadderAncestor(item.id);
    // Expanded ladder: indent system rungs one step, body rung two steps.
    const expandedPad =
      depth === 1 ? "gap-2 pl-6 pr-3.5" : depth === 2 ? "gap-2 pl-9 pr-3.5" : "gap-2.5 px-3.5";
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setActiveView(item.id)}
        title={item.label}
        aria-current={active ? "page" : undefined}
        data-ladder-depth={inLadder ? depth : undefined}
        data-ladder-ancestor={ancestor ? "true" : undefined}
        className={`relative flex items-center ${
          navCollapsed ? "justify-center px-2" : expandedPad
        } py-1.5 text-left transition-colors cursor-pointer ${
          active
            ? "bg-surface-elevated text-ink"
            : "text-ink-secondary hover:bg-surface-hover/60 hover:text-ink"
        }`}
      >
        {active && (
          <span
            className={`absolute left-0 top-1 bottom-1 w-0.5 ${activeBarColor}`}
          />
        )}
        {ancestor && (
          <span
            aria-hidden="true"
            className={`absolute w-0.5 rounded-full bg-ink-muted/60 ${
              navCollapsed ? "left-0 top-2 bottom-2" : "left-0 top-2.5 bottom-2.5"
            }`}
          />
        )}
        <Icon
          className={`w-4 h-4 shrink-0 ${
            active ? activeIconColor : ancestor ? "text-ink-secondary" : "text-ink-muted"
          }`}
        />
        {!navCollapsed && (
          <span className="text-xs tracking-wide font-medium truncate">
            {item.label}
          </span>
        )}
        {item.id === "comms" && commsUnreadCount > 0 && (
          <span
            className={`${
              navCollapsed ? "absolute top-1 right-1" : "ml-auto"
            } px-1.5 py-0.2 rounded-full bg-status-complete text-action-ink text-caption font-mono-tabular font-bold leading-tight`}
          >
            {commsUnreadCount > 9 ? "9+" : commsUnreadCount}
          </span>
        )}
      </button>
    );
  };

  /**
   * Plan 51: Maps renders as a nested zoom ladder
   *   Galactic Map
   *     3D Map / 2D Orrery   (system scale, siblings)
   *       Planetary         (body scale)
   * The group header keeps its existing collapse toggle and active dot.
   * Collapsed rail: ordered scale icons with a faint connector at the left edge.
   */
  const renderMapsLadder = (
    label: string,
    visibleItems: NavItem[],
    collapsed: boolean,
    hasActive: boolean
  ) => {
    const ladderItems = [...visibleItems].sort(
      (a, b) => (MAP_LADDER_DEPTH[a.id] ?? 0) - (MAP_LADDER_DEPTH[b.id] ?? 0)
    );
    const firstSystemIdx = ladderItems.findIndex(
      (it) => (MAP_LADDER_DEPTH[it.id] ?? 0) >= 1
    );
    return (
      <div key={label} className="flex flex-col gap-0.5">
        {!navCollapsed && (
          <button
            type="button"
            onClick={() => groupCollapse.toggle(label)}
            aria-expanded={!collapsed}
            className="w-full px-3.5 pt-1 pb-0.5 flex items-center justify-between text-caption font-mono-tabular uppercase tracking-[0.18em] text-ink-muted hover:text-ink-secondary transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <span>{label}</span>
              {collapsed && hasActive && (
                <span className={`w-1.5 h-1.5 rounded-full ${activeBarColor}`} />
              )}
            </span>
            {collapsed ? (
              <ChevronRight className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>
        )}
        {!collapsed && (
          <div
            role="group"
            aria-label="Map zoom ladder: Galaxy, System, Body"
            className="relative flex flex-col gap-0.5"
          >
            {ladderItems.map((it, idx) => {
              const depth = MAP_LADDER_DEPTH[it.id] ?? 0;
              const showRail = idx > 0 && firstSystemIdx !== -1 && idx >= firstSystemIdx;
              return (
                <div key={it.id} className="relative flex flex-col">
                  {showRail && !navCollapsed && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute top-0 bottom-0 w-px bg-hairline ${
                        depth === 2 ? "left-[26px]" : "left-[17px]"
                      }`}
                    />
                  )}
                  {showRail && navCollapsed && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-[3px] top-0 bottom-0 w-px bg-hairline"
                    />
                  )}
                  {renderNavButton(it, { ladderDepth: depth })}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      className={`${
        navCollapsed ? "w-13" : "w-44"
      } relic-navrail bg-surface-panel border-r border-hairline flex flex-col justify-between shrink-0 select-none transition-[width] duration-150`}
    >
      <nav className="py-2 flex flex-col gap-2 overflow-y-auto min-h-0">
        <div
          className={`${
            navCollapsed ? "px-2 justify-center" : "px-3.5 justify-between"
          } flex items-center text-caption font-mono-tabular uppercase tracking-[0.18em] text-ink-muted`}
        >
          {!navCollapsed && <span>Workspaces</span>}
          <button
            type="button"
            onClick={toggleNavCollapsed}
            title={
              navCollapsed ? "Expand navigation rail" : "Collapse navigation rail"
            }
            aria-label={
              navCollapsed ? "Expand navigation rail" : "Collapse navigation rail"
            }
            className="p-1 text-ink-muted hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer"
          >
            {navCollapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Pinned Top Anchor: Dashboard (no redundant single-item group) */}
        <div className="flex flex-col gap-0.5">
          {renderNavButton(DASHBOARD_ITEM)}
        </div>

        {PRIMARY_GROUPS.map((grp) => {
          const groupItems =
            grp.label === "Archive" && aiCoreEnabled
              ? [...grp.items, RELIC_ITEM]
              : grp.items;
          const visibleItems = groupItems.filter(
            (it) => !hiddenSet.has(it.id) || it.id === activeView
          );
          if (visibleItems.length === 0) return null;
          const collapsed = !navCollapsed && groupCollapse.isCollapsed(grp.label);
          const hasActive = visibleItems.some((it) => it.id === activeView);
          if (grp.label === "Maps") {
            return renderMapsLadder(grp.label, visibleItems, collapsed, hasActive);
          }
          return (
            <div key={grp.label} className="flex flex-col gap-0.5">
              {!navCollapsed && (
                <button
                  type="button"
                  onClick={() => groupCollapse.toggle(grp.label)}
                  className="w-full px-3.5 pt-1 pb-0.5 flex items-center justify-between text-caption font-mono-tabular uppercase tracking-[0.18em] text-ink-muted hover:text-ink-secondary transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span>{grp.label}</span>
                    {collapsed && hasActive && (
                      <span className={`w-1.5 h-1.5 rounded-full ${activeBarColor}`} />
                    )}
                  </span>
                  {collapsed ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
              )}
              {!collapsed && visibleItems.map((item) => renderNavButton(item))}
            </div>
          );
        })}
      </nav>

      {/* Bottom Docked Comms Section (Profile/Account lives in TitleBar Account Pill) */}
      <div className="flex flex-col">
        <nav
          aria-label="Comms"
          className="border-t border-hairline py-2 flex flex-col gap-0.5 bg-surface-inset"
        >
          {!navCollapsed && (() => {
            const collapsed = groupCollapse.isCollapsed("Comms");
            const hasActive = SOCIAL_ITEMS.some((it) => it.id === activeView);
            return (
              <button
                type="button"
                onClick={() => groupCollapse.toggle("Comms")}
                className="w-full px-3.5 pb-0.5 flex items-center justify-between text-caption font-mono-tabular uppercase tracking-[0.18em] text-ink-muted hover:text-ink-secondary transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>Comms</span>
                  {collapsed && hasActive && (
                    <span className={`w-1.5 h-1.5 rounded-full ${activeBarColor}`} />
                  )}
                </span>
                {collapsed ? (
                  <ChevronRight className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>
            );
          })()}
          {(navCollapsed || !groupCollapse.isCollapsed("Comms")) &&
            SOCIAL_ITEMS.filter(
              (it) => !hiddenSet.has(it.id) || it.id === activeView
            ).map((item) => renderNavButton(item))}
        </nav>

        {/* AI Core Status Strip — only visible when opted in */}
        <AiGate>
          {navCollapsed ? (
            <div className="border-t border-hairline py-2.5 px-2 flex flex-col items-center bg-surface-inset">
              <button
                type="button"
                onClick={() => setActiveView("relic")}
                title={`Nadir: ${aiCoreRunning ? "ONLINE" : "READY"}`}
                className={`cursor-pointer ${
                  aiCoreRunning ? "text-status-complete" : "text-accent-hi"
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="border-t border-hairline px-3 py-2 bg-surface-inset">
              <button
                type="button"
                onClick={() => setActiveView("relic")}
                className="w-full flex items-center justify-between cursor-pointer hover:text-ink"
              >
                <span className="flex items-center gap-1.5 text-caption font-mono-tabular uppercase tracking-wider text-ink-secondary">
                  <Cpu
                    className={`w-3 h-3 ${
                      aiCoreRunning ? "text-status-complete" : "text-accent-hi"
                    }`}
                  />
                  <span>Nadir</span>
                </span>
                <span
                  className={`text-caption font-mono-tabular uppercase tracking-wider ${
                    aiCoreRunning ? "text-status-complete" : "text-accent-hi"
                  }`}
                >
                  {aiCoreRunning ? "ONLINE" : "READY"}
                </span>
              </button>
            </div>
          )}
        </AiGate>
      </div>
    </aside>
  );
}
