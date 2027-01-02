import { useEffect, useState, type ComponentType } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  BookOpen,
  Briefcase,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  Library,
  Newspaper,
  Orbit,
  Globe2,
  Compass,
  Pickaxe,
  Package,
  Radar,
  Radio,
  Ship,
  Flag,
  Building2,
  Landmark,
  LayoutDashboard,
  MapPin,
  MessageSquareLock,
  Image,
  User,
  Users,
  Shield,
  Cpu,
  Dna,
  Map,
  PanelLeftClose,
  PanelLeftOpen,
  Telescope,
  TrendingUp,
  Truck,
  Wrench,
} from "lucide-react";
import {
  getMissionLedger,
  getSquadronRoleplayBundle,
  isTauriRuntime,
  listYtecMembersAdmin,
} from "../../lib/ipc";
import type { NavSection } from "../../lib/types";
import {
  loadAccountUiPrefs,
  subscribeAccountUiPrefs,
  type AccountUiPrefs,
} from "../../lib/uiPrefs";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { AiGate, useAiEnabled } from "../ai/AiGate";
import { hasYtecCapability } from "../../lib/auth/roles";
import { mapScaleForView } from "../../lib/galaxy/mapNav";
import { useI18n, type TranslationKey } from "../../lib/i18n";
import { useAppStore } from "../../store/appStore";

const NAV_I18N_KEYS: Partial<Record<NavSection, TranslationKey>> = {
  dashboard: "nav.dashboard",
  galaxy: "nav.galaxy",
  map3d: "nav.map3d",
  orrery2d: "nav.orrery2d",
  planetary: "nav.planetary",
  planning: "nav.planning",
  hauling: "nav.hauling",
  carriers: "nav.carriers",
  missions: "nav.missions",
  trade: "nav.trade",
  mining: "nav.mining",
  engineering: "nav.engineering",
  economy: "nav.economy",
  factions: "nav.factions",
  comms: "nav.comms",
  squadron: "nav.squadron",
};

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
      { id: "galaxy", label: "Galactic Map", icon: Telescope },
      { id: "map3d", label: "3D Map", icon: Globe2 },
      { id: "orrery2d", label: "2D Orrery", icon: Orbit },
      { id: "planetary", label: "Planetary", icon: MapPin },
    ],
  },
  {
    label: "Trailblazers",
    items: [
      { id: "planning", label: "Planning", icon: Compass },
      { id: "hauling", label: "Hauling", icon: Truck },
      { id: "field_manual", label: "Field Manual", icon: FileText },
    ],
  },
  {
    label: "Fleet",
    items: [
      { id: "carriers", label: "Carriers", icon: Ship },
    ],
  },
  {
    label: "Economy",
    items: [
      { id: "trade", label: "Trade", icon: TrendingUp },
      { id: "commodities", label: "Commodities", icon: Package },
      { id: "economy", label: "System Economy", icon: Building2 },
    ],
  },
  {
    label: "Operations",
    items: [
      { id: "missions", label: "Missions", icon: ClipboardList },
      { id: "passengers", label: "Passengers", icon: Briefcase },
      { id: "mining", label: "Mining", icon: Pickaxe },
      { id: "engineering", label: "Engineering", icon: Wrench },
      { id: "xenobiology", label: "Xenobiology", icon: Dna },
    ],
  },
  {
    label: "Territory & BGS",
    items: [
      { id: "factions", label: "Factions", icon: Flag },
      { id: "territory", label: "Territory", icon: Map },
    ],
  },
  {
    label: "Lore Archive",
    items: [
      { id: "timeline", label: "Timeline", icon: Clock },
      { id: "wiki", label: "Galactic Wiki", icon: Library },
      { id: "galnet", label: "GalNet", icon: Newspaper },
      { id: "corporations", label: "Corporations", icon: Landmark },
      { id: "codex", label: "Codex", icon: BookOpen },
      { id: "beacons", label: "Beacons", icon: Radio },
      { id: "field_logs", label: "Field Logs", icon: FileText },
      { id: "npc_encounters", label: "NPC Registry", icon: Radar },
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
  { id: "gallery", label: "Gallery", icon: Image },
  { id: "squadron", label: "Squadron", icon: Shield },
  { id: "roster", label: "Roster", icon: Users },
  { id: "profile", label: "Profile", icon: User },
];

export function NavRail() {
  const activeView = useAppStore((s) => s.activeView);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const commsUnreadCount = useAppStore((s) => s.commsUnreadCount);
  const activeDepotCount = useAppStore(
    (s) =>
      (s.snapshot?.depots ?? []).filter((d) => !d.complete && !d.failed).length
  );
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
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const isArchitectOnline = useAppStore((s) =>
    Boolean(
      s.authStatus?.ytec.signedIn &&
        hasYtecCapability(
          "approve_members",
          s.authStatus.ytec.role,
          s.authStatus.ytec.approved
        )
    )
  );
  const [uiPrefs, setUiPrefs] = useState<AccountUiPrefs>(() =>
    loadAccountUiPrefs(userId)
  );
  const groupCollapse = useCollapsibleSet("navrail.groups", ["Lore Archive"]);
  const LORE_ARCHIVE_VIEWS = new Set<NavSection>([
    "archive",
    "wiki",
    "galnet",
    "corporations",
    "timeline",
    "codex",
    "beacons",
    "field_logs",
    "npc_encounters",
  ]);
  useEffect(() => {
    if (LORE_ARCHIVE_VIEWS.has(activeView) && groupCollapse.isCollapsed("Lore Archive")) {
      groupCollapse.toggle("Lore Archive");
    }
  }, [activeView]);
  const [compactViewport, setCompactViewport] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 1024
  );
  // Plan 81 + Plan 87: lightweight active counters for Missions, Passengers & Squadron Initiatives badges.
  const [missionBadge, setMissionBadge] = useState<{
    missions: number;
    passengers: number;
    urgentMission: boolean;
    urgentPassenger: boolean;
  }>({ missions: 0, passengers: 0, urgentMission: false, urgentPassenger: false });
  const [activeInitiativeCount, setActiveInitiativeCount] = useState<number>(0);
  const [pendingApprovalCount, setPendingApprovalCount] = useState<number>(0);
  const { t } = useI18n();

  useEffect(() => {
    let disposed = false;
    const refreshBadges = async () => {
      try {
        const [ledger, rp] = await Promise.all([
          getMissionLedger({ window: "7d" }),
          getSquadronRoleplayBundle().catch(() => null),
        ]);
        if (disposed) return;
        if (rp) setActiveInitiativeCount(rp.activeInitiativeCount);
        const now = Date.now();
        const twoHoursMs = 2 * 3600_000;
        let missions = 0;
        let passengers = 0;
        let urgentMission = false;
        let urgentPassenger = false;
        for (const m of ledger.activeMissions) {
          const exp = m.expiry ? Date.parse(m.expiry) : NaN;
          const urgent = Number.isFinite(exp) && exp - now <= twoHoursMs;
          if (m.passengerMission === true) {
            passengers += 1;
            if (urgent) urgentPassenger = true;
          } else {
            missions += 1;
            if (urgent) urgentMission = true;
          }
        }
        setMissionBadge({ missions, passengers, urgentMission, urgentPassenger });
      } catch {
        // Non-blocking badge update
      }
    };
    void refreshBadges();
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    listen("journal://updated", () => {
      void refreshBadges();
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    if (!isArchitectOnline || localOnlyMode || !isTauriRuntime()) {
      setPendingApprovalCount(0);
      return;
    }
    let disposed = false;
    const refreshPending = async () => {
      try {
        const rows = await listYtecMembersAdmin();
        if (!disposed) {
          setPendingApprovalCount(rows.filter((r) => !r.approved).length);
        }
      } catch {
        // Non-blocking architect badge poll
      }
    };
    void refreshPending();
    const timer = window.setInterval(() => {
      void refreshPending();
    }, 90_000);
    const onApprovalsChanged = () => {
      void refreshPending();
    };
    window.addEventListener("airelic:approvals-changed", onApprovalsChanged);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("airelic:approvals-changed", onApprovalsChanged);
    };
  }, [isArchitectOnline, localOnlyMode]);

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

  const activeBarColor =
    activeLayer === "global" ? "bg-accent" : "bg-ink";
  const activeIconColor =
    activeLayer === "global" ? "text-accent-hi" : "text-ink";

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
            {NAV_I18N_KEYS[item.id] ? t(NAV_I18N_KEYS[item.id]!) : item.label}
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
        {item.id === "hauling" && activeDepotCount > 0 && (
          <span
            className={`${
              navCollapsed ? "absolute top-1 right-1" : "ml-auto"
            } px-1.5 py-0.2 rounded-full text-micro font-mono-tabular font-semibold leading-tight border border-accent/55 bg-accent/15 text-accent-hi`}
          >
            {activeDepotCount}
          </span>
        )}
        {item.id === "missions" && missionBadge.missions > 0 && (
          <span
            className={`${
              navCollapsed ? "absolute top-1 right-1" : "ml-auto"
            } px-1.5 py-0.2 rounded-full text-micro font-mono-tabular font-semibold leading-tight border ${
              missionBadge.urgentMission
                ? "border-status-active/70 bg-status-active/20 text-status-active"
                : "border-accent/55 bg-accent/15 text-accent-hi"
            }`}
          >
            {missionBadge.missions}
          </span>
        )}
        {item.id === "passengers" && missionBadge.passengers > 0 && (
          <span
            className={`${
              navCollapsed ? "absolute top-1 right-1" : "ml-auto"
            } px-1.5 py-0.2 rounded-full text-micro font-mono-tabular font-semibold leading-tight border ${
              missionBadge.urgentPassenger
                ? "border-status-active/70 bg-status-active/20 text-status-active"
                : "border-accent/55 bg-accent/15 text-accent-hi"
            }`}
          >
            {missionBadge.passengers}
          </span>
        )}
        {item.id === "roster" && pendingApprovalCount > 0 && (
          <span
            title={`${pendingApprovalCount} pending member approval${pendingApprovalCount === 1 ? "" : "s"} — open Roster`}
            className={`${
              navCollapsed ? "absolute top-1 right-1" : "ml-auto"
            } px-1.5 py-0.2 rounded-full text-micro font-mono-tabular font-semibold leading-tight border border-status-active/70 bg-status-active/20 text-status-active`}
          >
            +{pendingApprovalCount}
          </span>
        )}
        {item.id === "squadron" && pendingApprovalCount > 0 && (
          <span
            title={`${pendingApprovalCount} pending member approval${pendingApprovalCount === 1 ? "" : "s"} — open Roster or Squadron > Charter`}
            className={`${
              navCollapsed ? "absolute top-1 right-1" : "ml-auto"
            } px-1.5 py-0.2 rounded-full text-micro font-mono-tabular font-semibold leading-tight border border-status-active/70 bg-status-active/20 text-status-active`}
          >
            +{pendingApprovalCount}
          </span>
        )}
        {item.id === "squadron" && pendingApprovalCount === 0 && activeInitiativeCount > 0 && (
          <span
            title={`${activeInitiativeCount} active YTEC Squadron Initiative${activeInitiativeCount === 1 ? "" : "s"}`}
            className={`${
              navCollapsed ? "absolute top-1 right-1" : "ml-auto"
            } px-1.5 py-0.2 rounded-full text-micro font-mono-tabular font-semibold leading-tight border border-status-complete/55 bg-status-complete/15 text-status-complete`}
          >
            {activeInitiativeCount}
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
            className="w-full px-3.5 pt-1.5 pb-0.5 text-caption font-mono-tabular uppercase tracking-[0.18em] text-ink-muted hover:text-ink-secondary transition-colors cursor-pointer"
          >
            <span className="w-full pb-1 border-b border-hairline/65 flex items-center justify-between">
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
            </span>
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
        navCollapsed ? "w-13" : "w-52"
      } relic-navrail bg-surface-panel border-r border-hairline flex flex-col justify-between shrink-0 select-none transition-[width] duration-150`}
    >
      {/* Plan 88 M88.1: Pinned top Workspaces bar + Dashboard anchor (never scrolls or clips MAPS) */}
      <div className="shrink-0 pt-2 pb-1.5 border-b border-hairline/70 flex flex-col gap-1">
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

        {/* Pinned Top Anchor: Dashboard */}
        <div className="flex flex-col gap-0.5">
          {renderNavButton(DASHBOARD_ITEM)}
        </div>
      </div>

      <nav className="py-1.5 flex-1 flex flex-col gap-1.5 overflow-y-auto min-h-0">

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
                  className="w-full px-3.5 pt-1.5 pb-0.5 text-caption font-mono-tabular uppercase tracking-[0.18em] text-ink-muted hover:text-ink-secondary transition-colors cursor-pointer"
                >
                  <span className="w-full pb-1 border-b border-hairline/65 flex items-center justify-between">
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
                  </span>
                </button>
              )}
              {!collapsed && visibleItems.map((item) => renderNavButton(item))}
            </div>
          );
        })}
      </nav>

      {/* Bottom Docked Squadron Section (Profile/Account lives in TitleBar Account Pill) */}
      <div className="flex flex-col shrink-0">
        <nav
          aria-label="Squadron"
          className="border-t border-hairline py-1.5 flex flex-col gap-0.5 bg-surface-inset"
        >
          {!navCollapsed && (() => {
            const collapsed = groupCollapse.isCollapsed("Squadron");
            const hasActive = SOCIAL_ITEMS.some((it) => it.id === activeView);
            return (
              <button
                type="button"
                onClick={() => groupCollapse.toggle("Squadron")}
                className="w-full px-3.5 pt-0.5 pb-0.5 text-caption font-mono-tabular uppercase tracking-[0.18em] text-ink-muted hover:text-ink-secondary transition-colors cursor-pointer"
              >
                <span className="w-full pb-1 border-b border-hairline/65 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <span>Squadron</span>
                    {collapsed && hasActive && (
                      <span className={`w-1.5 h-1.5 rounded-full ${activeBarColor}`} />
                    )}
                  </span>
                  {collapsed ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </span>
              </button>
            );
          })()}
          {(navCollapsed || !groupCollapse.isCollapsed("Squadron")) &&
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
