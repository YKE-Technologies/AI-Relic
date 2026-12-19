import type { ComponentType } from "react";
import {
  Orbit,
  Globe2,
  Hammer,
  Ship,
  Flag,
  Building2,
  MessageSquareLock,
  Users,
  Settings,
  Cpu,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import type { NavSection } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

interface NavItem {
  id: NavSection;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const SUBSYSTEM_ITEMS: NavItem[] = [
  { id: "orrery2d", label: "2D Orrery", icon: Orbit },
  { id: "map3d", label: "System Map", icon: Globe2 },
  { id: "construction", label: "Construction", icon: Hammer },
  { id: "carriers", label: "Carriers", icon: Ship },
  { id: "factions", label: "Factions", icon: Flag },
  { id: "economy", label: "Economy", icon: Building2 },
  { id: "settings", label: "Settings", icon: Settings },
];

const RELIC_ITEM: NavItem = {
  id: "relic",
  label: "Nadir (NDR-11)",
  icon: Cpu,
};

const SOCIAL_ITEMS: NavItem[] = [
  { id: "comms", label: "Comms", icon: MessageSquareLock },
  { id: "profile", label: "Profile & Roster", icon: Users },
];

export function NavRail() {
  const activeView = useAppStore((s) => s.activeView);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const activeLayer = useAppStore((s) => s.activeLayer);
  const aiCoreEnabled = useAppStore(
    (s) => s.aiCoreStatus?.enabled ?? s.snapshot?.aiCoreEnabled ?? false
  );
  const aiCoreRunning = useAppStore((s) => s.aiCoreStatus?.running ?? false);
  const navCollapsed = useAppStore((s) => s.navCollapsed);
  const toggleNavCollapsed = useAppStore((s) => s.toggleNavCollapsed);

  const visibleSubsystems = aiCoreEnabled
    ? [
        ...SUBSYSTEM_ITEMS.slice(0, 6),
        RELIC_ITEM,
        ...SUBSYSTEM_ITEMS.slice(6),
      ]
    : SUBSYSTEM_ITEMS;

  const activeBarColor =
    activeLayer === "global" ? "bg-[#3B9EFF]" : "bg-[#D93848]";
  const activeIconColor =
    activeLayer === "global" ? "text-[#6CC6FF]" : "text-[#F04E5E]";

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
        } py-2.5 text-left transition-colors cursor-pointer ${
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
      <nav className="py-3 flex flex-col gap-0.5">
        <div
          className={`${
            navCollapsed ? "px-2 justify-center" : "px-3.5 justify-between"
          } pb-2 flex items-center text-[10px] font-mono-tabular uppercase tracking-[0.18em] text-[#5A6275]`}
        >
          {!navCollapsed && <span>Subsystems</span>}
          <button
            type="button"
            onClick={toggleNavCollapsed}
            title={navCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
            aria-label={navCollapsed ? "Expand navigation rail" : "Collapse navigation rail"}
            className="p-1 text-[#5A6275] hover:text-[#EDF2FA] hover:bg-[#161922] transition-colors cursor-pointer"
          >
            {navCollapsed ? (
              <PanelLeftOpen className="w-3.5 h-3.5" />
            ) : (
              <PanelLeftClose className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {visibleSubsystems.map(renderNavButton)}
      </nav>

      {/* Bottom Docked Social Section & Containment Status Strip */}
      <div className="flex flex-col">
        <nav
          aria-label="Social"
          className="border-t border-[#242936] py-2 flex flex-col gap-0.5 bg-[#0E1016]"
        >
          {!navCollapsed && (
            <div className="px-3.5 pb-1 text-[10px] font-mono-tabular uppercase tracking-[0.18em] text-[#5A6275]">
              Social
            </div>
          )}
          {SOCIAL_ITEMS.map(renderNavButton)}
        </nav>

        {/* Containment Status Strip */}
        {navCollapsed ? (
          <div className="border-t border-[#242936] py-3 px-2 flex flex-col items-center gap-2.5 bg-[#0D0F14]">
            <div
              title={`Thermal Curve: ${activeLayer === "global" ? "11.4k K (Global)" : "2.4k K (Local)"}`}
              className="h-1 w-full thermal-spectrum-bar opacity-85"
            />
            <button
              type="button"
              onClick={() => setActiveView(aiCoreEnabled ? "relic" : "settings")}
              title={`AI Core: ${aiCoreEnabled ? (aiCoreRunning ? "ONLINE" : "ENABLED") : "OFF (Enable in Settings)"}`}
              className={`cursor-pointer ${
                aiCoreRunning
                  ? "text-[#4FB39A]"
                  : aiCoreEnabled
                    ? "text-[#6CC6FF]"
                    : "text-[#5A6275] hover:text-[#8B93A7]"
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="border-t border-[#242936] p-3 space-y-2.5 bg-[#0D0F14]">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-wider text-[#8B93A7]">
                <span>Thermal</span>
                <span
                  className={
                    activeLayer === "global"
                      ? "text-[#3B9EFF]"
                      : "text-[#D93848]"
                  }
                >
                  {activeLayer === "global" ? "11.4k K" : "2.4k K"}
                </span>
              </div>
              <div className="h-1 w-full thermal-spectrum-bar opacity-85" />
            </div>

            <button
              type="button"
              onClick={() => setActiveView(aiCoreEnabled ? "relic" : "settings")}
              className="w-full flex items-center justify-between pt-1 border-t border-[#242936]/70 cursor-pointer hover:text-[#EDF2FA]"
            >
              <span className="flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase tracking-wider text-[#8B93A7]">
                <Cpu
                  className={`w-3 h-3 ${
                    aiCoreRunning
                      ? "text-[#4FB39A]"
                      : aiCoreEnabled
                        ? "text-[#6CC6FF]"
                        : "text-[#5A6275]"
                  }`}
                />
                <span>AI Core</span>
              </span>
              <span
                className={`text-[10px] font-mono-tabular uppercase tracking-wider ${
                  aiCoreRunning
                    ? "text-[#4FB39A]"
                    : aiCoreEnabled
                      ? "text-[#6CC6FF]"
                      : "text-[#5A6275]"
                }`}
              >
                {aiCoreEnabled ? (aiCoreRunning ? "ONLINE" : "READY") : "OFF"}
              </span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
