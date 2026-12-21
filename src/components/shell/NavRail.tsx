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
  User,
  Users,
  Cpu,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import type { NavSection } from "../../lib/types";
import {
  getPaletteSpec,
  loadAccountUiPrefs,
  subscribeAccountUiPrefs,
  type AccountUiPrefs,
} from "../../lib/uiPrefs";
import { useCollapsibleSet } from "../../lib/useCollapsible";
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

const PRIMARY_GROUPS: NavGroup[] = [
  {
    label: "Home",
    items: [
      { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    ],
  },
  {
    label: "Maps",
    items: [
      { id: "map3d", label: "System Map", icon: Globe2 },
      { id: "orrery2d", label: "2D Orrery", icon: Orbit },
      { id: "planetary", label: "Planetary", icon: Compass },
    ],
  },
  {
    label: "Colony",
    items: [
      { id: "construction", label: "Construction", icon: Hammer },
      { id: "mining", label: "Mining", icon: Pickaxe },
      { id: "carriers", label: "Carriers", icon: Ship },
    ],
  },
  {
    label: "System",
    items: [
      { id: "economy", label: "Overview", icon: Building2 },
      { id: "factions", label: "Factions", icon: Flag },
    ],
  },
  {
    label: "Galactic",
    items: [
      { id: "archive", label: "Lore Archive", icon: Layers },
      { id: "commodities", label: "Commodities", icon: Package },
    ],
  },
];

const RELIC_ITEM: NavItem = {
  id: "relic",
  label: "Nadir (NDR-11)",
  icon: Cpu,
};

const SOCIAL_ITEMS: NavItem[] = [
  { id: "comms", label: "Comms", icon: MessageSquareLock },
  { id: "roster", label: "Roster", icon: Users },
  { id: "profile", label: "Profile", icon: User },
];

export function NavRail() {
  const activeView = useAppStore((s) => s.activeView);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const activeLayer = useAppStore((s) => s.activeLayer);
  const aiCoreEnabled = useAppStore(
    (s) => s.aiCoreStatus?.enabled ?? s.snapshot?.aiCoreEnabled ?? false
  );
  const aiCoreRunning = useAppStore((s) => s.aiCoreStatus?.running ?? false);
  const navCollapsedPref = useAppStore((s) => s.navCollapsed);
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

  const navCollapsed = navCollapsedPref || compactViewport;
  const hiddenSet = new Set(uiPrefs.hiddenWorkspaces);
  const paletteSpec = getPaletteSpec(uiPrefs.palette);

  const activeBarColor =
    activeLayer === "global" ? paletteSpec.barClass : "bg-[#EDF2FA]";
  const activeIconColor =
    activeLayer === "global" ? paletteSpec.textClass : "text-[#EDF2FA]";

  const renderNavButton = (item: NavItem) => {
    const Icon = item.icon;
    const active = activeView === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setActiveView(item.id)}
        title={item.label}
        className={`relative flex items-center ${
          navCollapsed ? "justify-center px-2" : "gap-2.5 px-3.5"
        } py-1.5 text-left transition-colors cursor-pointer ${
          active
            ? "bg-[#161922] text-[#E6E8EE]"
            : "text-[#8B93A7] hover:bg-[#161922]/60 hover:text-[#E6E8EE]"
        }`}
      >
        {active && (
          <span
            className={`absolute left-0 top-1 bottom-1 w-0.5 ${activeBarColor}`}
          />
        )}
        <Icon
          className={`w-4 h-4 shrink-0 ${
            active ? activeIconColor : "text-[#5A6275]"
          }`}
        />
        {!navCollapsed && (
          <span className="text-xs tracking-wide font-medium truncate">
            {item.label}
          </span>
        )}
      </button>
    );
  };

  return (
    <aside
      className={`${
        navCollapsed ? "w-13" : "w-44"
      } bg-[#101218] border-r border-[#242936] flex flex-col justify-between shrink-0 select-none transition-[width] duration-150`}
    >
      <nav className="py-2 flex flex-col gap-2 overflow-y-auto min-h-0">
        <div
          className={`${
            navCollapsed ? "px-2 justify-center" : "px-3.5 justify-between"
          } flex items-center text-[10px] font-mono-tabular uppercase tracking-[0.18em] text-[#5A6275]`}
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
            className="p-1 text-[#5A6275] hover:text-[#EDF2FA] hover:bg-[#161922] transition-colors cursor-pointer"
          >
            {navCollapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {PRIMARY_GROUPS.map((grp) => {
          const visibleItems = grp.items.filter(
            (it) => !hiddenSet.has(it.id) || it.id === activeView
          );
          if (visibleItems.length === 0) return null;
          const collapsed = !navCollapsed && groupCollapse.isCollapsed(grp.label);
          const hasActive = visibleItems.some((it) => it.id === activeView);
          return (
            <div key={grp.label} className="flex flex-col gap-0.5">
              {!navCollapsed && (
                <button
                  type="button"
                  onClick={() => groupCollapse.toggle(grp.label)}
                  className="w-full px-3.5 pt-1 pb-0.5 flex items-center justify-between text-[9.5px] font-mono-tabular uppercase tracking-[0.18em] text-[#5A6275] hover:text-[#9AA3B8] transition-colors cursor-pointer"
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
              {!collapsed && visibleItems.map(renderNavButton)}
            </div>
          );
        })}

        {aiCoreEnabled && (() => {
          const collapsed = !navCollapsed && groupCollapse.isCollapsed("Relic Core");
          const hasActive = activeView === RELIC_ITEM.id;
          return (
            <div className="flex flex-col gap-0.5">
              {!navCollapsed && (
                <button
                  type="button"
                  onClick={() => groupCollapse.toggle("Relic Core")}
                  className="w-full px-3.5 pt-1 pb-0.5 flex items-center justify-between text-[9.5px] font-mono-tabular uppercase tracking-[0.18em] text-[#5A6275] hover:text-[#9AA3B8] transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span>Relic Core</span>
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
              {!collapsed && renderNavButton(RELIC_ITEM)}
            </div>
          );
        })()}
      </nav>

      {/* Bottom Docked Social Section (Settings cogwheel lives in TitleBar) */}
      <div className="flex flex-col">
        <nav
          aria-label="Social"
          className="border-t border-[#242936] py-2 flex flex-col gap-0.5 bg-[#0E1016]"
        >
          {!navCollapsed && (() => {
            const collapsed = groupCollapse.isCollapsed("Social");
            const hasActive = SOCIAL_ITEMS.some((it) => it.id === activeView);
            return (
              <button
                type="button"
                onClick={() => groupCollapse.toggle("Social")}
                className="w-full px-3.5 pb-0.5 flex items-center justify-between text-[9.5px] font-mono-tabular uppercase tracking-[0.18em] text-[#5A6275] hover:text-[#9AA3B8] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>Social</span>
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
          {(navCollapsed || !groupCollapse.isCollapsed("Social")) &&
            SOCIAL_ITEMS.filter(
              (it) => !hiddenSet.has(it.id) || it.id === activeView
            ).map(renderNavButton)}
        </nav>

        {/* AI Core Status Strip — only visible when opted in */}
        {aiCoreEnabled &&
          (navCollapsed ? (
            <div className="border-t border-[#242936] py-2.5 px-2 flex flex-col items-center bg-[#0D0F14]">
              <button
                type="button"
                onClick={() => setActiveView("relic")}
                title={`Nadir: ${aiCoreRunning ? "ONLINE" : "READY"}`}
                className={`cursor-pointer ${
                  aiCoreRunning ? "text-[#4FB39A]" : "text-[#6CC6FF]"
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="border-t border-[#242936] px-3 py-2 bg-[#0D0F14]">
              <button
                type="button"
                onClick={() => setActiveView("relic")}
                className="w-full flex items-center justify-between cursor-pointer hover:text-[#EDF2FA]"
              >
                <span className="flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase tracking-wider text-[#8B93A7]">
                  <Cpu
                    className={`w-3 h-3 ${
                      aiCoreRunning ? "text-[#4FB39A]" : "text-[#6CC6FF]"
                    }`}
                  />
                  <span>Nadir</span>
                </span>
                <span
                  className={`text-[10px] font-mono-tabular uppercase tracking-wider ${
                    aiCoreRunning ? "text-[#4FB39A]" : "text-[#6CC6FF]"
                  }`}
                >
                  {aiCoreRunning ? "ONLINE" : "READY"}
                </span>
              </button>
            </div>
          ))}
      </div>
    </aside>
  );
}
