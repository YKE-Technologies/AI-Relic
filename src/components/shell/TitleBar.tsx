import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  Headphones,
  HeadphoneOff,
  LogIn,
  LogOut,
  Minus,
  Pin,
  Plus,
  RefreshCw,
  Square,
  Star,
  Copy,
  X,
  Globe,
  HardDrive,
  MessageSquareLock,
  Settings,
  User,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  getWindowAlwaysOnTop,
  isTauriRuntime,
  refreshActiveSystemAstrometry,
  setWindowAlwaysOnTop,
  signOutYtec,
} from "../../lib/ipc";
import { IconTooltip } from "../ui";
import {
  loadSoundEnginePrefs,
  saveSoundEnginePrefs,
  subscribeSoundEnginePrefs,
  type SoundEnginePrefs,
} from "../../lib/notifications/soundEngine";
import { formatGalacticUtc } from "../../lib/orbital/galacticTime";
import { reportWindowMaximized } from "../../lib/telemetry/appContext";
import { useAppStore } from "../../store/appStore";
import { useUpdaterStore } from "../../store/updaterStore";
import { FusionCoreBadge } from "./FusionCoreBadge";
import { AiGate } from "../ai/AiGate";
import {
  getCopilotDrawerState,
  subscribeCopilotDrawer,
  toggleCopilotDrawer,
} from "../../lib/shell/shellContext";
import {
  formatHistoryEntryLabel,
  loadNavHistoryPrefs,
  peekBackEntry,
  peekForwardEntry,
  subscribeNavHistoryPrefs,
  type NavHistoryPrefs,
} from "../../lib/shell/navigationHistory";
import { resolveAiEnabled } from "../../lib/ai/zeroAiMode";
import { useSyncExternalStore } from "react";
import { NotificationBell } from "./NotificationBell";

export function TitleBar() {
  const snapshot = useAppStore((s) => s.snapshot);
  const authStatus = useAppStore((s) => s.authStatus);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const toggleSettingsOpen = useAppStore((s) => s.toggleSettingsOpen);
  const openSettingsTab = useAppStore((s) => s.openSettingsTab);
  const setSignInModalOpen = useAppStore((s) => s.setSignInModalOpen);
  const activeLayer = useAppStore((s) => s.activeLayer);
  const updateCheck = useUpdaterStore((s) => s.checkResult);
  const dismissedUpdateVersion = useUpdaterStore((s) => s.dismissedVersion);
  const runUpdateCheck = useUpdaterStore((s) => s.runCheck);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void getWindowAlwaysOnTop().then(setAlwaysOnTop).catch(() => {});
  }, []);

  const handleToggleAlwaysOnTop = () => {
    const next = !alwaysOnTop;
    setAlwaysOnTop(next);
    void setWindowAlwaysOnTop(next).catch(() => setAlwaysOnTop(!next));
  };
  const availableUpdateVersion =
    updateCheck?.status === "available" &&
    updateCheck.availableVersion &&
    updateCheck.availableVersion !== dismissedUpdateVersion
      ? updateCheck.availableVersion
      : null;

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timer = window.setTimeout(() => {
      void runUpdateCheck(false);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [runUpdateCheck]);
  const setActiveLayer = useAppStore((s) => s.setActiveLayer);
  const activeView = useAppStore((s) => s.activeView);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const navHistory = useAppStore((s) => s.navHistory);
  const navigateBack = useAppStore((s) => s.navigateBack);
  const navigateForward = useAppStore((s) => s.navigateForward);
  const aiCoreStatus = useAppStore((s) => s.aiCoreStatus);
  const liveTelemetry = useAppStore((s) => s.liveTelemetry);
  const commsUnreadCount = useAppStore((s) => s.commsUnreadCount);
  const commsDrawer = useAppStore((s) => s.commsDrawer);
  const openCommsDrawer = useAppStore((s) => s.openCommsDrawer);
  const closeCommsDrawer = useAppStore((s) => s.closeCommsDrawer);
  const switchManagedSystem = useAppStore((s) => s.switchManagedSystem);
  const applyAdoptedSnapshot = useAppStore((s) => s.applyAdoptedSnapshot);
  const autoFollowStatus = useAppStore((s) => s.autoFollowStatus);
  const clearAutoFollowStatus = useAppStore((s) => s.clearAutoFollowStatus);
  const uiScale = useAppStore((s) => s.uiScale);
  const setUiScale = useAppStore((s) => s.setUiScale);
  const stepUiScale = useAppStore((s) => s.stepUiScale);
  const currentDisplay = useAppStore((s) => s.currentDisplay);
  const compactTitleBar = useAppStore(
    (s) => s.activeDisplayProfile.compactTitleBar
  );
  const thermalMode = useAppStore((s) => s.getThermalMode());
  const profile = snapshot?.activeProfile;
  const managedSystems = snapshot?.managedSystems ?? [];
  const colonyRegions = snapshot?.colonyRegions ?? [];
  const activeSystemObj = managedSystems.find(
    (m) => m.systemAddress === snapshot?.systemAddress
  );
  const activeRegionObj = colonyRegions.find(
    (r) => r.id === activeSystemObj?.regionId
  );
  const [systemMenuOpen, setSystemMenuOpen] = useState(false);
  const [systemSearch, setSystemSearch] = useState("");
  const [collapsedRegionIds, setCollapsedRegionIds] = useState<Record<string, boolean>>({});
  const [refreshingAstrometry, setRefreshingAstrometry] = useState(false);
  const systemMenuRef = useRef<HTMLDivElement | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [soundPrefs, setSoundPrefs] = useState<SoundEnginePrefs>(() =>
    loadSoundEnginePrefs()
  );
  const [navPrefs, setNavPrefs] = useState<NavHistoryPrefs>(() =>
    loadNavHistoryPrefs()
  );
  const [galacticUtc, setGalacticUtc] = useState<string>(() =>
    formatGalacticUtc()
  );

  const inTauri = isTauriRuntime();

  useEffect(() => {
    return subscribeSoundEnginePrefs(() =>
      setSoundPrefs(loadSoundEnginePrefs())
    );
  }, []);

  useEffect(() => {
    return subscribeNavHistoryPrefs(() => setNavPrefs(loadNavHistoryPrefs()));
  }, []);

  const aiEnabled = resolveAiEnabled({ aiCoreStatus, snapshot });
  const backTarget = peekBackEntry(
    navHistory,
    (e) => e.view !== "relic" || aiEnabled
  );
  const forwardTarget = peekForwardEntry(
    navHistory,
    (e) => e.view !== "relic" || aiEnabled
  );

  const toggleMusicMute = () => {
    const cur = loadSoundEnginePrefs();
    saveSoundEnginePrefs({ ...cur, musicEnabled: !cur.musicEnabled });
  };

  const toggleSfxMute = () => {
    const cur = loadSoundEnginePrefs();
    saveSoundEnginePrefs({ ...cur, enabled: !cur.enabled });
  };

  useEffect(() => {
    const id = window.setInterval(() => {
      setGalacticUtc(formatGalacticUtc());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!systemMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        systemMenuRef.current &&
        !systemMenuRef.current.contains(e.target as Node)
      ) {
        setSystemMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSystemMenuOpen(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [systemMenuOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(e.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAccountMenuOpen(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (!inTauri) return;
    const win = getCurrentWindow();
    win
      .isMaximized()
      .then((m) => {
        setMaximized(m);
        reportWindowMaximized(m);
      })
      .catch(() => {});
    const unlistenPromise = win.onResized(() => {
      win
        .isMaximized()
        .then((m) => {
          setMaximized(m);
          reportWindowMaximized(m);
        })
        .catch(() => {});
    });
    return () => {
      unlistenPromise.then((fn) => fn()).catch(() => {});
    };
  }, [inTauri]);

  const handleMinimize = () => {
    if (inTauri) getCurrentWindow().minimize().catch(() => {});
  };

  const handleToggleMaximize = () => {
    if (inTauri) getCurrentWindow().toggleMaximize().catch(() => {});
  };

  const handleClose = () => {
    if (inTauri) getCurrentWindow().close().catch(() => {});
  };

  const thermalAccent =
    thermalMode === "sync_lock"
      ? "text-accent border-accent/40 bg-accent/10"
      : thermalMode === "thermal_alert"
        ? "text-status-active border-status-active/40 bg-status-active/10"
        : "text-status-critical border-status-critical/40 bg-status-critical/10";

  return (
    <header
      className={`${
        compactTitleBar ? "h-10" : "h-12"
      } relic-titlebar bg-surface-panel border-b border-hairline flex items-center justify-between select-none shrink-0`}
    >
      {/* Left drag region: Fusion Core + YTEC Relic Identification */}
      <div
        data-tauri-drag-region
        className={`flex items-center ${
          compactTitleBar ? "gap-2 pl-2 pr-2" : "gap-3 pl-3 pr-4"
        } h-full flex-1 min-w-0`}
      >
        <FusionCoreBadge mode={thermalMode} size={compactTitleBar ? 22 : 28} />
        <div
          data-tauri-drag-region
          className={`flex items-center ${compactTitleBar ? "gap-1.5" : "gap-2.5"} min-w-0`}
        >
          <span
            data-tauri-drag-region
            className="text-xs font-semibold tracking-[0.18em] text-ink uppercase truncate"
          >
            YKE NETWORK
          </span>
          {!compactTitleBar && (
            <>
              <span className="hidden md:inline text-ink-disabled">/</span>
              <span
                data-tauri-drag-region
                className="hidden md:inline text-caption tracking-[0.14em] text-ink-secondary uppercase truncate"
              >
                YKE TECHNOLOGIES
              </span>
            </>
          )}
          {navPrefs.showTitleBarButtons && (
            <div className="inline-flex items-center border border-hairline bg-surface-canvas/85 shrink-0">
              <button
                type="button"
                disabled={!backTarget && !settingsOpen}
                onClick={() => navigateBack()}
                title={
                  settingsOpen
                    ? "Back: Close Settings (Mouse 4)"
                    : backTarget
                      ? `Back: ${formatHistoryEntryLabel(backTarget)} (Mouse 4)`
                      : "No previous page"
                }
                className="w-6 h-6 inline-flex items-center justify-center text-ink-secondary hover:text-accent-hi hover:bg-surface-hover disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!forwardTarget || settingsOpen}
                onClick={() => navigateForward()}
                title={
                  forwardTarget
                    ? `Forward: ${formatHistoryEntryLabel(forwardTarget)} (Mouse 5)`
                    : "No forward page"
                }
                className="w-6 h-6 border-l border-hairline inline-flex items-center justify-center text-ink-secondary hover:text-accent-hi hover:bg-surface-hover disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div ref={systemMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setSystemMenuOpen((o) => !o);
                setSystemSearch("");
              }}
              aria-expanded={systemMenuOpen}
              aria-haspopup="menu"
              title={
                managedSystems.length > 1
                  ? `Switch active colony (${managedSystems.length} managed systems)`
                  : "Active colony workspace (adopt more via Squadron)"
              }
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-caption font-mono-tabular uppercase tracking-wider border cursor-pointer transition-colors ${thermalAccent}`}
            >
              {(activeSystemObj?.isHome ?? snapshot?.systemAddress === 560182888811) && (
                <Star className="w-2.5 h-2.5 fill-current shrink-0" />
              )}
              <span>{snapshot?.systemName ?? "HIP 88323"}</span>
              {managedSystems.length > 1 && (
                <span className="text-caption opacity-75">
                  ({managedSystems.length})
                </span>
              )}
              <ChevronDown
                className={`w-2.5 h-2.5 transition-transform ${
                  systemMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {systemMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 top-full mt-1.5 w-80 bg-surface-panel border border-line-strong shadow-[0_16px_40px_rgba(0,0,0,0.85)] z-[95] font-mono-tabular py-1"
              >
                <div className="px-3 py-1.5 border-b border-hairline flex items-center justify-between gap-2 text-caption uppercase tracking-wider text-ink-secondary">
                  <span>
                    Territory Regions ({colonyRegions.filter((r) => r.systemCount > 0).length || 1} · {managedSystems.length || 1} sys)
                  </span>
                  {!snapshot?.localOnlyMode && (
                    <button
                      type="button"
                      disabled={refreshingAstrometry}
                      title="Refresh active system bodies, ring hotspots & stations from Spansh"
                      onClick={() => {
                        setRefreshingAstrometry(true);
                        void refreshActiveSystemAstrometry()
                          .then((nextSnap) => {
                            applyAdoptedSnapshot(nextSnap);
                          })
                          .catch(() => {})
                          .finally(() => setRefreshingAstrometry(false));
                      }}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline text-caption text-accent-hi hover:border-accent cursor-pointer disabled:opacity-40"
                    >
                      <RefreshCw
                        className={`w-2.5 h-2.5 ${refreshingAstrometry ? "animate-spin" : ""}`}
                      />
                      <span>Refresh</span>
                    </button>
                  )}
                </div>
                {activeRegionObj && (
                  <div className="px-3 py-1 border-b border-hairline bg-surface-inset text-caption flex items-center gap-1.5 text-ink-secondary">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: activeRegionObj.colorHex }}
                    />
                    <span className="truncate">
                      Active Region: <strong className="text-ink">{activeRegionObj.name}</strong>
                    </span>
                  </div>
                )}
                {autoFollowStatus && (
                  <div
                    role="status"
                    className="px-3 py-1.5 border-b border-hairline bg-status-active/10 text-caption text-status-active flex items-center justify-between gap-2"
                  >
                    <span className="leading-snug">{autoFollowStatus}</span>
                    <button
                      type="button"
                      onClick={clearAutoFollowStatus}
                      aria-label="Dismiss auto-follow status"
                      className="text-ink-secondary hover:text-ink shrink-0 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                )}
                <div className="px-2.5 py-1.5 border-b border-hairline">
                  <input
                    type="text"
                    value={systemSearch}
                    onChange={(e) => setSystemSearch(e.target.value)}
                    placeholder="Filter system, region, economy..."
                    className="w-full px-2 py-1 text-caption bg-surface-canvas border border-hairline text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                  />
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-hairline">
                  {(() => {
                    const list =
                      managedSystems.length > 0
                        ? managedSystems
                        : [
                            {
                              systemAddress: snapshot?.systemAddress ?? 560182888811,
                              name: snapshot?.systemName ?? "HIP 88323",
                              starPosLy: snapshot?.starPosLy ?? [-253.4375, 138.15625, 47.375],
                              overseenFaction: "YKE Technologies",
                              isHome: true,
                              bodyCount: snapshot?.physicalBodyCount ?? 38,
                              regionId: "hip-88323-frontier",
                              hydrated: true,
                              primaryEconomy: "Refinery",
                              adoptedAt: "",
                            },
                          ];
                    const q = systemSearch.trim().toLowerCase();
                    const regById = new Map(colonyRegions.map((r) => [r.id, r]));
                    const filtered = list.filter((m) => {
                      if (!q) return true;
                      const regName = (m.regionId ? regById.get(m.regionId)?.name : "") ?? "";
                      return (
                        m.name.toLowerCase().includes(q) ||
                        m.overseenFaction.toLowerCase().includes(q) ||
                        (m.primaryEconomy ?? "").toLowerCase().includes(q) ||
                        regName.toLowerCase().includes(q)
                      );
                    });
                    const groups = new Map<string, typeof filtered>();
                    for (const m of filtered) {
                      const gid = m.regionId || "unassigned";
                      const arr = groups.get(gid) ?? [];
                      arr.push(m);
                      groups.set(gid, arr);
                    }
                    const orderedKeys = [
                      ...colonyRegions.map((r) => r.id).filter((id) => groups.has(id)),
                      ...[...groups.keys()].filter((k) => !regById.has(k)),
                    ];

                    return orderedKeys.map((gid) => {
                      const members = groups.get(gid) ?? [];
                      const reg = regById.get(gid);
                      const isCollapsed = !q && Boolean(collapsedRegionIds[gid]);
                      return (
                        <div key={gid}>
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedRegionIds((prev) => ({
                                ...prev,
                                [gid]: !prev[gid],
                              }))
                            }
                            className="w-full px-2.5 py-1.5 bg-surface-inset hover:bg-surface-hover flex items-center justify-between gap-2 text-caption uppercase tracking-wider cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              {isCollapsed ? (
                                <ChevronRight className="w-3 h-3 text-ink-muted shrink-0" />
                              ) : (
                                <ChevronDown className="w-3 h-3 text-ink-muted shrink-0" />
                              )}
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: reg?.colorHex ?? "#3B9EFF" }}
                              />
                              <span className="truncate text-ink">
                                {reg?.name ?? "Colony Systems"}
                              </span>
                            </span>
                            <span className="text-ink-muted shrink-0">
                              {members.length}
                            </span>
                          </button>
                          {!isCollapsed &&
                            members.map((m) => {
                              const active = m.systemAddress === snapshot?.systemAddress;
                              return (
                                <button
                                  key={m.systemAddress}
                                  type="button"
                                  onClick={() => {
                                    setSystemMenuOpen(false);
                                    if (!active) {
                                      void switchManagedSystem(m.systemAddress);
                                    }
                                  }}
                                  className={`w-full pl-6 pr-3 py-1.5 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                    active
                                      ? "bg-accent/14 text-ink"
                                      : "hover:bg-surface-hover text-ink"
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 text-caption font-semibold truncate">
                                      {m.isHome && (
                                        <Star className="w-3 h-3 text-status-active fill-status-active shrink-0" />
                                      )}
                                      <span className="truncate">{m.name}</span>
                                      {m.isHome && (
                                        <span className="text-caption uppercase px-1 border border-status-active/40 text-status-active">
                                          Home
                                        </span>
                                      )}
                                      {m.hydrated && !m.isHome && (
                                        <span className="text-caption uppercase px-1 border border-status-complete/45 text-status-complete">
                                          3D
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-caption text-ink-secondary truncate">
                                      {m.overseenFaction || "Squadron Territory"}
                                      {m.primaryEconomy ? ` · ${m.primaryEconomy}` : ""}
                                    </div>
                                  </div>
                                  {active && (
                                    <Check className="w-3.5 h-3.5 text-accent shrink-0" />
                                  )}
                                </button>
                              );
                            })}
                        </div>
                      );
                    });
                  })()}
                </div>
                <div className="px-2.5 py-1.5 border-t border-hairline">
                  <button
                    type="button"
                    onClick={() => {
                      setSystemMenuOpen(false);
                      setActiveView("squadron");
                    }}
                    className="w-full px-2 py-1 text-caption uppercase tracking-wider text-accent-hi hover:text-ink hover:bg-surface-hover border border-hairline flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Galactic Regions &amp; Bulk Import (Squadron)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
          {autoFollowStatus && (
            <span
              role="status"
              title={autoFollowStatus}
              className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 text-caption font-mono-tabular border border-status-active/40 bg-status-active/10 text-status-active max-w-[230px]"
            >
              <span className="truncate">{autoFollowStatus}</span>
              <button
                type="button"
                onClick={clearAutoFollowStatus}
                aria-label="Dismiss auto-follow status"
                className="text-status-active/80 hover:text-status-active leading-none cursor-pointer shrink-0"
              >
                ×
              </button>
            </span>
          )}
          {!compactTitleBar && (
            <span
              data-tauri-drag-region
              title="Live Elite Dangerous Galactic Standard Time (UTC + 1286 years)"
              className="hidden xl:inline text-caption font-mono-tabular text-ink-secondary whitespace-nowrap"
            >
              {galacticUtc}
            </span>
          )}
        </div>
      </div>

      {/* Right controls: Squadron Live Comms + Account Pill + Local/Global Layer Switch + Native Window Controls */}
      <div className="flex items-center h-full">
        {(() => {
          const remoteOnlineCount = (liveTelemetry?.remoteAnchors ?? []).filter(
            (a) => !a.isSelf && a.mode !== "offline"
          ).length;
          const defaultRoom =
            activeView === "construction" || activeView === "missions"
              ? { id: "channel:hauling-dispatch", label: "#hauling-dispatch" }
              : activeView === "carriers"
                ? { id: "channel:carrier-traffic", label: "#carrier-traffic" }
                : { id: "channel:colony-ops", label: "#colony-ops" };
          const drawerOpen = Boolean(commsDrawer);
          return (
            <button
              type="button"
              onClick={() => {
                if (drawerOpen) {
                  closeCommsDrawer();
                } else {
                  openCommsDrawer({
                    roomId: defaultRoom.id,
                    roomKind: "channel",
                    title: defaultRoom.label,
                    subtitle: `${snapshot?.systemName ?? "HIP 88323"} · Quick Squadron Comms`,
                  });
                }
              }}
              title={`Squadron Comms Drawer (${remoteOnlineCount} online · ${commsUnreadCount} unread)`}
              aria-label="Toggle contextual squadron comms drawer"
              aria-expanded={drawerOpen}
              className={`mr-2 inline-flex items-center gap-1.5 px-2 py-1 border text-caption font-mono-tabular transition-colors cursor-pointer ${
                drawerOpen
                  ? "border-accent/70 bg-accent/15 text-accent-hi"
                  : "border-hairline bg-surface-canvas text-ink-secondary hover:border-accent/60 hover:text-ink"
              }`}
            >
              <MessageSquareLock className="w-3.5 h-3.5 text-accent-hi shrink-0" />
              {remoteOnlineCount > 0 && (
                <span className="inline-flex items-center gap-1 text-status-complete tabular-nums">
                  <Users className="w-3 h-3" />
                  <span>{remoteOnlineCount}</span>
                </span>
              )}
              {commsUnreadCount > 0 && (
                <span className="px-1 text-micro font-semibold bg-accent/25 border border-accent/60 text-accent-hi tabular-nums">
                  {commsUnreadCount > 99 ? "99+" : commsUnreadCount}
                </span>
              )}
            </button>
          );
        })()}
        {profile && (
          <div ref={accountMenuRef} className="relative mr-2.5">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((o) => !o)}
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              title={`Account: ${profile.cmdrName}${profile.handle ? ` (@${profile.handle})` : ""} · Ship cap ${profile.shipCargoCapacity}t`}
              className={`inline-flex items-center gap-1.5 px-2 py-1 border bg-surface-canvas text-caption font-mono-tabular transition-colors cursor-pointer ${
                accountMenuOpen
                  ? "border-accent/70 text-ink"
                  : "border-hairline hover:border-accent/60"
              }`}
            >
              {profile.avatarDataUrl ? (
                <img
                  src={profile.avatarDataUrl}
                  alt=""
                  className="w-4 h-4 rounded-full object-cover border border-line-strong shrink-0"
                />
              ) : (
                <User
                  className={`w-3 h-3 ${
                    profile.authProvider === "discord_ytec"
                      ? "text-accent-hi"
                      : "text-ink-secondary"
                  }`}
                />
              )}
              <span className="hidden sm:inline text-ink max-w-[120px] truncate">
                {profile.handle ? `@${profile.handle}` : profile.cmdrName}
              </span>
              <span
                className={`hidden md:inline px-1 text-caption uppercase border ${
                  profile.authProvider === "discord_ytec"
                    ? profile.approved
                      ? "border-accent/50 text-accent-hi bg-accent/10"
                      : "border-status-active/50 text-status-active bg-status-active/10"
                    : "border-line-strong text-ink-secondary"
                }`}
              >
                {profile.authProvider === "discord_ytec"
                  ? profile.approved
                    ? profile.role
                    : "pending"
                  : "local"}
              </span>
              <ChevronDown
                className={`w-3 h-3 text-ink-secondary transition-transform ${
                  accountMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-60 bg-surface-panel border border-line-strong shadow-[0_16px_40px_rgba(0,0,0,0.85)] z-[90] font-mono-tabular py-1"
              >
                <div className="px-3 py-2 border-b border-hairline space-y-0.5">
                  <div className="text-caption font-semibold text-ink truncate">
                    CMDR {profile.cmdrName}
                  </div>
                  <div className="text-caption text-ink-secondary flex items-center justify-between gap-2">
                    <span className="truncate">
                      {profile.handle ? `@${profile.handle}` : "Local Profile"}
                    </span>
                    <span
                      className={
                        authStatus?.ytec.signedIn
                          ? "text-status-complete uppercase text-caption"
                          : "text-ink-secondary uppercase text-caption"
                      }
                    >
                      {authStatus?.ytec.signedIn ? "YTEC Synced" : "Local Only"}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setActiveView("profile");
                  }}
                  className="w-full px-3 py-2 text-left text-caption text-ink hover:bg-surface-hover hover:text-accent-hi flex items-center gap-2 cursor-pointer"
                >
                  <User className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>Profile &amp; Account Security</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    openSettingsTab("cloud");
                  }}
                  className="w-full px-3 py-2 text-left text-caption text-ink hover:bg-surface-hover hover:text-accent-hi flex items-center gap-2 cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>YTEC Cloud &amp; Sync Settings</span>
                </button>

                <div className="my-1 border-t border-hairline" />

                {authStatus?.ytec.signedIn ? (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={signingOut}
                    onClick={async () => {
                      setSigningOut(true);
                      try {
                        await signOutYtec();
                        await refreshJournalStatus();
                        setAccountMenuOpen(false);
                      } finally {
                        setSigningOut(false);
                      }
                    }}
                    className="w-full px-3 py-2 text-left text-caption text-status-warning hover:bg-status-critical/15 flex items-center gap-2 cursor-pointer disabled:opacity-40"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{signingOut ? "Signing Out..." : "Sign Out"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setSignInModalOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left text-caption text-accent-hi hover:bg-accent/15 flex items-center gap-2 cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Sign In to YTEC</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Plan 35 M35.2 — co-pilot drawer toggle (AI-only, behind <AiGate>) */}
        <AiGate>
          <NadirDrawerToggle />
        </AiGate>

        {/* Colony Event Notification Center */}
        <NotificationBell />

        {/* Quick Music & SFX Mute/Unmute Toggles */}
        <button
          type="button"
          onClick={toggleMusicMute}
          title={
            soundPrefs.musicEnabled
              ? "Mute Ambient Music"
              : "Unmute Ambient Music"
          }
          aria-label="Toggle ambient music"
          className={`mr-1.5 p-1.5 border transition-colors cursor-pointer ${
            soundPrefs.musicEnabled
              ? "border-accent/50 bg-accent/12 text-accent-hi"
              : "border-hairline bg-surface-canvas text-ink-muted hover:text-ink-secondary hover:border-line-strong"
          }`}
        >
          {soundPrefs.musicEnabled ? (
            <Headphones className="w-3.5 h-3.5" />
          ) : (
            <HeadphoneOff className="w-3.5 h-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={toggleSfxMute}
          title={soundPrefs.enabled ? "Mute Sound Effects" : "Unmute Sound Effects"}
          aria-label="Toggle sound effects"
          className={`mr-2 p-1.5 border transition-colors cursor-pointer ${
            soundPrefs.enabled
              ? "border-accent/50 bg-accent/12 text-accent-hi"
              : "border-hairline bg-surface-canvas text-ink-muted hover:text-ink-secondary hover:border-line-strong"
          }`}
        >
          {soundPrefs.enabled ? (
            <Volume2 className="w-3.5 h-3.5" />
          ) : (
            <VolumeX className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Iconized Settings Cogwheel (opens Settings Modal over active workspace) */}
        <button
          type="button"
          onClick={toggleSettingsOpen}
          title="Settings & Containment"
          aria-label="Settings"
          className={`mr-2 p-1.5 border transition-colors cursor-pointer ${
            settingsOpen
              ? "border-accent/60 bg-accent/15 text-accent-hi"
              : "border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60"
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        {availableUpdateVersion && (
          <button
            type="button"
            onClick={() => openSettingsTab("general")}
            title={`YKE Network v${availableUpdateVersion} is available — click to review and install`}
            className="mr-2 px-2 py-1 border border-accent/60 bg-accent/15 hover:bg-accent/25 text-accent-hi font-mono-tabular text-micro uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3 h-3 shrink-0" />
            <span>Update v{availableUpdateVersion}</span>
          </button>
        )}

        {/* Plan 92 Pillar 4A: Always-on-Top Pin (Ctrl+Shift+T) */}
        <IconTooltip
          label={alwaysOnTop ? "Unpin Window" : "Pin Always-on-Top"}
          shortcut="Ctrl+Shift+T"
          detail="Keep YKE Network above borderless Elite Dangerous"
        >
          <button
            type="button"
            onClick={handleToggleAlwaysOnTop}
            aria-label={alwaysOnTop ? "Unpin Window" : "Pin Always-on-Top"}
            className={`mr-2 p-1.5 border transition-colors cursor-pointer ${
              alwaysOnTop
                ? "border-accent/60 bg-accent/15 text-accent-hi"
                : "border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60"
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
        </IconTooltip>

        {/* UI Proportional Zoom Control (75%–200%, Ctrl+- / Ctrl+= / Ctrl+0) */}
        <div
          className={`flex items-center ${compactTitleBar ? "mr-1.5" : "mr-2"} border border-hairline bg-surface-canvas font-mono-tabular text-caption`}
          title={`${
            currentDisplay ? `${currentDisplay.name} · ` : ""
          }Proportional WebView Zoom (${Math.round(uiScale * 100)}% · Ctrl+- / Ctrl+= / Ctrl+0 to reset)`}
        >
          <button
            type="button"
            onClick={() => stepUiScale(-1)}
            disabled={uiScale <= 0.75}
            aria-label="Zoom out UI"
            className="px-1.5 py-1 text-ink-secondary hover:text-ink hover:bg-surface-hover disabled:opacity-35 cursor-pointer"
          >
            −
          </button>
          <button
            type="button"
            onClick={() => setUiScale(1)}
            title="Reset active display zoom to 100%"
            className={`px-1.5 py-1 border-x border-hairline cursor-pointer ${
              uiScale === 1
                ? "text-ink-secondary hover:text-ink"
                : "text-accent-hi bg-accent/10"
            }`}
          >
            {Math.round(uiScale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => stepUiScale(1)}
            disabled={uiScale >= 2.0}
            aria-label="Zoom in UI"
            className="px-1.5 py-1 text-ink-secondary hover:text-ink hover:bg-surface-hover disabled:opacity-35 cursor-pointer"
          >
            +
          </button>
        </div>

        <div
          className={`flex items-center ${compactTitleBar ? "mr-1.5" : "mr-2.5"} border border-hairline bg-surface-canvas p-0.5`}
          title="Switch between Global YTEC server state and Local journal/sandbox state"
        >
          <button
            type="button"
            onClick={() => void setActiveLayer("global")}
            className={`flex items-center gap-1 ${
              compactTitleBar ? "px-1.5 py-0.5" : "px-2.5 py-1"
            } text-caption font-mono-tabular uppercase tracking-wider transition-colors cursor-pointer ${
              activeLayer === "global"
                ? "bg-accent/20 text-accent-hi border border-accent/50"
                : "text-ink-secondary hover:text-ink border border-transparent"
            }`}
          >
            <Globe className="w-3 h-3" />
            <span>Global</span>
          </button>
          <button
            type="button"
            onClick={() => void setActiveLayer("local")}
            className={`flex items-center gap-1 ${
              compactTitleBar ? "px-1.5 py-0.5" : "px-2.5 py-1"
            } text-caption font-mono-tabular uppercase tracking-wider transition-colors cursor-pointer ${
              activeLayer === "local"
                ? "bg-ink/15 text-ink border border-ink/55"
                : "text-ink-secondary hover:text-ink border border-transparent"
            }`}
          >
            <HardDrive className="w-3 h-3" />
            <span>Local</span>
          </button>
        </div>

        <div className="flex items-center h-full border-l border-hairline">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimize"
            className="h-full w-11 flex items-center justify-center text-ink-secondary hover:bg-surface-hover hover:text-ink transition-colors cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label={maximized ? "Restore" : "Maximize"}
            className="h-full w-11 flex items-center justify-center text-ink-secondary hover:bg-surface-hover hover:text-ink transition-colors cursor-pointer"
          >
            {maximized ? (
              <Copy className="w-3 h-3" />
            ) : (
              <Square className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="h-full w-11 flex items-center justify-center text-ink-secondary hover:bg-status-critical hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}

function NadirDrawerToggle() {
  const drawer = useSyncExternalStore(
    subscribeCopilotDrawer,
    getCopilotDrawerState,
    getCopilotDrawerState
  );
  return (
    <button
      type="button"
      onClick={() => toggleCopilotDrawer(true)}
      title={drawer.open ? "Close Nadir co-pilot drawer (Ctrl+K)" : "Open Nadir co-pilot drawer (Ctrl+K)"}
      aria-label="Toggle Nadir co-pilot drawer"
      aria-pressed={drawer.open}
      data-nadir-drawer-toggle="true"
      className={`mr-2 px-2 py-1 border text-caption font-mono-tabular uppercase tracking-[0.08em] transition-colors cursor-pointer ${
        drawer.open
          ? "border-accent/60 bg-accent/15 text-accent-hi"
          : "border-hairline bg-surface-canvas text-ink-secondary hover:text-accent-hi hover:border-accent/60"
      }`}
    >
      Nadir
    </button>
  );
}
