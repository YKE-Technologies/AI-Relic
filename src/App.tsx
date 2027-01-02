import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import {
  adaptWindowToDisplay,
  distributeMissingChannelKeys,
  getCurrentDisplay,
  getRealtimeAuthTicket,
  listDisplays,
  setUiZoom,
  setWindowAlwaysOnTop,
  subscribeAiCoreStatusEvents,
  subscribeDisplayChanged,
  subscribeJournalPushEvents,
  subscribeSystemImportProgress,
  subscribeTelemetryPushEvents,
  syncCommsDelta,
  syncGlobalState,
  syncLiveGalnet,
} from "./lib/ipc";
import {
  connectSocialGateway,
  publishGatewayPresence,
} from "./lib/comms/realtime";
import {
  computeJitteredDelayMs,
  shouldRunBackgroundNetworkTick,
} from "./lib/comms/networkEtiquette";
import {
  isWelcomeDismissed,
  WelcomeSignInModal,
} from "./components/shell/WelcomeSignInModal";
import { FirstRunGuideCard } from "./components/shell/FirstRunGuideCard";
import { QuickJumpPalette } from "./components/shell/QuickJumpPalette";
import { ShortcutsCheatSheetModal } from "./components/shell/ShortcutsCheatSheetModal";
import { HighlightsDrawer } from "./components/ui/HighlightsDrawer";
import { dispatchTopEscape } from "./lib/shell/escapeStack";
import { diffSnapshotsForEvents } from "./lib/notifications/events";
import { evaluateConstructionPlan } from "./lib/trailblazers/planner";
import { installSoundEngineListener } from "./lib/notifications/soundEngine";
import { isTypingTarget, loadTabKeybinds, matchTabKeybind } from "./lib/keybinds";
import {
  buildPageScrollKey,
  getPageScrollTop,
  loadNavHistoryPrefs,
  resolveMouseHistoryDirection,
  savePageScrollTop,
} from "./lib/shell/navigationHistory";
import { peekPersistedSubTab, subscribeSubTabChanges } from "./lib/shell/subTabMemory";
import { IS_AI_CORE_BUILD, IS_DEV_BRIDGE_BUILD } from "./lib/buildFlags";
import { resolveAiEnabled } from "./lib/ai/zeroAiMode";
import { AiGate } from "./components/ai/AiGate";
import { installShipVoice } from "./lib/audio/shipVoiceRuntime";
import { toggleCopilotDrawer } from "./lib/shell/shellContext";
import { applyAccountUiPrefsToDocument, loadAccountUiPrefs } from "./lib/uiPrefs";
import { applyTypefaceToDocument, loadTypefacePref } from "./lib/config/typeface";
import { TitleBar } from "./components/shell/TitleBar";
import { ErrorBoundary } from "./components/shell/ErrorBoundary";
import { FlightStatusStrip } from "./components/shell/FlightStatusStrip";
import { NavRail } from "./components/shell/NavRail";
import { ToastViewport } from "./components/shell/ToastViewport";
import { NativeChromeOverride } from "./components/shell/NativeChromeOverride";
import { CockpitCursorLayer } from "./components/shell/CockpitCursorLayer";
import { CommsDrawer } from "./components/social/CommsDrawer";
import { GlobalSourcingDrawer } from "./components/construction/SourcingDrawer";
import { Cartographic3DView } from "./components/map3d/Cartographic3DView";
import { DashboardPage } from "./components/dashboard/DashboardPage";
import { hasYtecCapability } from "./lib/auth/roles";
import { useAppStore } from "./store/appStore";
import { useToastStore } from "./store/toastStore";

const GalacticMapView = lazy(() =>
  import("./components/galaxy/GalacticMapView").then((m) => ({
    default: m.GalacticMapView,
  }))
);
const Orrery2DView = lazy(() =>
  import("./components/orrery2d/Orrery2DView").then((m) => ({
    default: m.Orrery2DView,
  }))
);
const PlanetaryMapView = lazy(() =>
  import("./components/planetary/PlanetaryMapView").then((m) => ({
    default: m.PlanetaryMapView,
  }))
);
const ConstructionPage = lazy(() =>
  import("./components/construction/ConstructionPage").then((m) => ({
    default: m.ConstructionPage,
  }))
);
const PlanningPage = lazy(() =>
  import("./components/construction/PlanningPage").then((m) => ({
    default: m.PlanningPage,
  }))
);
const HaulingPage = lazy(() =>
  import("./components/construction/HaulingPage").then((m) => ({
    default: m.HaulingPage,
  }))
);
const MiningPage = lazy(() =>
  import("./components/mining/MiningPage").then((m) => ({
    default: m.MiningPage,
  }))
);
const EngineeringBenchTab = lazy(() =>
  import("./components/engineering/EngineeringBenchTab").then((m) => ({
    default: m.EngineeringBenchTab,
  }))
);
const XenobiologyPage = lazy(() =>
  import("./components/science/XenobiologyPage").then((m) => ({
    default: m.XenobiologyPage,
  }))
);
const CommoditiesPage = lazy(() =>
  import("./components/commodities/CommoditiesPage").then((m) => ({
    default: m.CommoditiesPage,
  }))
);
const CarrierStagingPage = lazy(() =>
  import("./components/carriers/CarrierStagingPage").then((m) => ({
    default: m.CarrierStagingPage,
  }))
);
const FactionsPage = lazy(() =>
  import("./components/bgs/FactionsPage").then((m) => ({
    default: m.FactionsPage,
  }))
);
const MissionsPage = lazy(() =>
  import("./components/missions/MissionsPage").then((m) => ({
    default: m.MissionsPage,
  }))
);
const PassengersPage = lazy(() =>
  import("./components/missions/PassengersPage").then((m) => ({
    default: m.PassengersPage,
  }))
);
const TradePage = lazy(() =>
  import("./components/trade/TradePage").then((m) => ({
    default: m.TradePage,
  }))
);
const YtecTerritoryPanel = lazy(() =>
  import("./components/bgs/YtecTerritoryPanel").then((m) => ({
    default: m.YtecTerritoryPanel,
  }))
);
const EconomyPage = lazy(() =>
  import("./components/economy/EconomyPage").then((m) => ({
    default: m.EconomyPage,
  }))
);
const GalnetPage = lazy(() =>
  import("./components/archive/GalnetPage").then((m) => ({
    default: m.GalnetPage,
  }))
);
const TouristBeaconsPage = lazy(() =>
  import("./components/archive/TouristBeaconsPage").then((m) => ({
    default: m.TouristBeaconsPage,
  }))
);
const CodexPage = lazy(() =>
  import("./components/archive/CodexPage").then((m) => ({
    default: m.CodexPage,
  }))
);
const TimelineView = lazy(() =>
  import("./components/archive/TimelineView").then((m) => ({
    default: m.TimelineView,
  }))
);
const FieldLogsView = lazy(() =>
  import("./components/archive/FieldLogsView").then((m) => ({
    default: m.FieldLogsView,
  }))
);
const WikiEncyclopediaPage = lazy(() =>
  import("./components/archive/WikiEncyclopediaPage").then((m) => ({
    default: m.WikiEncyclopediaPage,
  }))
);
const CorporationsPage = lazy(() =>
  import("./components/archive/CorporationsPage").then((m) => ({
    default: m.CorporationsPage,
  }))
);
const NpcEncountersTab = lazy(() =>
  import("./components/archive/NpcEncountersTab").then((m) => ({
    default: m.NpcEncountersTab,
  }))
);
const FieldManualTab = lazy(() =>
  import("./components/construction/FieldManualTab").then((m) => ({
    default: m.FieldManualTab,
  }))
);
const CommsPage = lazy(() =>
  import("./components/social/CommsPage").then((m) => ({
    default: m.CommsPage,
  }))
);
const GalleryPage = lazy(() =>
  import("./components/social/GalleryPage").then((m) => ({
    default: m.GalleryPage,
  }))
);
const SquadronPage = lazy(() =>
  import("./components/social/SquadronPage").then((m) => ({
    default: m.SquadronPage,
  }))
);
const ProfileRosterPage = lazy(() =>
  import("./components/social/ProfileRosterPage").then((m) => ({
    default: m.ProfileRosterPage,
  }))
);
const SettingsPage = lazy(() =>
  import("./components/settings/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  }))
);
// Plan 86 M86.1: Compile-time isolated AI chunks (dead-code eliminated in main release builds).
const RelicChatPage = IS_AI_CORE_BUILD
  ? lazy(() =>
      import("./components/relic/RelicChatPage").then((m) => ({
        default: m.RelicChatPage,
      }))
    )
  : null;
const NadirCopilotDrawer = IS_AI_CORE_BUILD
  ? lazy(() =>
      import("./components/ai/NadirCopilotDrawer").then((m) => ({
        default: m.NadirCopilotDrawer,
      }))
    )
  : null;
const NadirLayer2Voice = IS_AI_CORE_BUILD
  ? lazy(() =>
      import("./components/ai/NadirLayer2Voice").then((m) => ({
        default: m.NadirLayer2Voice,
      }))
    )
  : null;
// Plan 86 M86.1 + M86.2: Dev/Lab-only Control Bridge & Multi-Agent Virtual Cursors.
const ControlBridgeListener = IS_DEV_BRIDGE_BUILD
  ? lazy(() =>
      import("./components/bridge/ControlBridgeListener").then((m) => ({
        default: m.ControlBridgeListener,
      }))
    )
  : null;
const AgentCursorOverlay = IS_DEV_BRIDGE_BUILD
  ? lazy(() =>
      import("./components/bridge/AgentCursorOverlay").then((m) => ({
        default: m.AgentCursorOverlay,
      }))
    )
  : null;
const DevFloatingWidget = import.meta.env.DEV
  ? lazy(() =>
      import("./components/dev/DevFloatingWidget").then((m) => ({
        default: m.DevFloatingWidget,
      }))
    )
  : null;

function ViewFallback() {
  return (
    <div
      data-view-fallback="true"
      className="flex-1 min-h-0 flex items-center justify-center bg-surface-canvas text-caption font-mono-tabular uppercase tracking-[0.2em] text-accent-hi/80"
    >
      Initializing Subsystem...
    </div>
  );
}

export function App() {
  const snapshot = useAppStore((s) => s.snapshot);
  const activeView = useAppStore((s) => s.activeView);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const uiScale = useAppStore((s) => s.uiScale);
  const currentDisplay = useAppStore((s) => s.currentDisplay);
  const activeDisplayProfile = useAppStore((s) => s.activeDisplayProfile);
  const setCurrentDisplay = useAppStore((s) => s.setCurrentDisplay);
  const setKnownDisplays = useAppStore((s) => s.setKnownDisplays);
  const error = useAppStore((s) => s.error);
  const loadSnapshot = useAppStore((s) => s.loadSnapshot);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const setLiveTelemetry = useAppStore((s) => s.setLiveTelemetry);
  const setAiCoreStatus = useAppStore((s) => s.setAiCoreStatus);
  const updateSystemImportProgress = useAppStore(
    (s) => s.updateSystemImportProgress
  );
  const syncLivePresence = useAppStore((s) => s.syncLivePresence);
  const pushToastEvent = useToastStore((s) => s.pushEvent);
  const prevSnapshotRef = useRef<typeof snapshot>(null);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);

  // Plan 92 Pillars 2, 4A, 5, 6: Global Ctrl+P Quick Jump, ? Shortcuts, Ctrl+Shift+T Pin, Esc stack
  useEffect(() => {
    const onPlan92Key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setQuickJumpOpen((v) => !v);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        setAlwaysOnTop((prev) => {
          const next = !prev;
          void setWindowAlwaysOnTop(next);
          return next;
        });
        return;
      }
      if (e.key === "Escape") {
        if (dispatchTopEscape()) {
          e.preventDefault();
          return;
        }
      }
      if (
        e.key === "?" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !isTypingTarget(e.target)
      ) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onPlan92Key);
    return () => window.removeEventListener("keydown", onPlan92Key);
  }, []);

  // Plan 92 Pillar 1: keep sub-tab navigation synced into browser-style history + restore per-page scroll position
  const prevScrollKeyRef = useRef<string>(buildPageScrollKey("dashboard", null));
  useEffect(() => {
    return subscribeSubTabChanges((key, tab) => {
      const st = useAppStore.getState();
      if (st.activeView === key) {
        st.recordSubTabHistory(st.activeView, tab);
      }
    });
  }, []);

  useEffect(() => {
    const prefs = loadNavHistoryPrefs();
    const nextKey = buildPageScrollKey(activeView, peekPersistedSubTab(activeView));
    const mainEl = document.querySelector<HTMLElement>("main.relic-main-canvas");
    const findScrollHost = (): HTMLElement | null => {
      if (!mainEl) return null;
      const candidate = mainEl.querySelector<HTMLElement>(".overflow-y-auto");
      return candidate ?? mainEl;
    };
    if (prefs.rememberScrollPosition) {
      const prevHost = findScrollHost();
      if (prevHost && prevScrollKeyRef.current !== nextKey) {
        savePageScrollTop(prevScrollKeyRef.current, prevHost.scrollTop);
      }
      const savedTop = getPageScrollTop(nextKey);
      const raf = window.requestAnimationFrame(() => {
        const nextHost = findScrollHost();
        if (nextHost && savedTop > 0) {
          nextHost.scrollTop = savedTop;
        }
      });
      prevScrollKeyRef.current = nextKey;
      return () => {
        window.cancelAnimationFrame(raf);
        const host = findScrollHost();
        if (host) {
          savePageScrollTop(nextKey, host.scrollTop);
        }
      };
    }
    prevScrollKeyRef.current = nextKey;
  }, [activeView]);

  // Plan 68: Keep document.title synced to the active system
  useEffect(() => {
    const sysName = snapshot?.systemName?.trim();
    document.title = sysName ? `YKE Network // ${sysName}` : "YKE Network";
  }, [snapshot?.systemName]);

  // Plan 30: Apply true proportional zoom via Tauri v2 webview.set_zoom (never double-scale via root font-size)
  useEffect(() => {
    document.documentElement.style.fontSize = "";
    void setUiZoom(uiScale).catch(() => {});
    void adaptWindowToDisplay(uiScale).catch(() => {});
  }, [uiScale, currentDisplay?.fingerprint]);

  // Apply per-display density & table-layout attributes to documentElement
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-density", activeDisplayProfile.density);
    root.setAttribute("data-table-layout", activeDisplayProfile.tableLayout);
    root.setAttribute(
      "data-display-profile",
      currentDisplay?.fingerprint ?? "default"
    );
  }, [
    activeDisplayProfile.density,
    activeDisplayProfile.tableLayout,
    currentDisplay?.fingerprint,
  ]);

  useEffect(() => {
    applyTypefaceToDocument(loadTypefacePref());
  }, []);

  useEffect(() => {
    const uid = snapshot?.activeProfile?.userId ?? "local:default";
    const prefs = loadAccountUiPrefs(uid);
    applyAccountUiPrefsToDocument(prefs);
  }, [snapshot?.activeProfile?.userId]);

  useEffect(() => {
    if (!snapshot) return;
    const prev = prevSnapshotRef.current;
    prevSnapshotRef.current = snapshot;
    if (!prev) return;
    const events = diffSnapshotsForEvents(prev, snapshot);
    for (const ev of events) {
      pushToastEvent(ev);
    }
  }, [snapshot, pushToastEvent]);

  useEffect(() => {
    void loadSnapshot();
    // Lightweight one-way startup check for new Frontier GalNet dispatches (skipped if Hard Local-Only Mode)
    void syncLiveGalnet().catch(() => {});
    let cancelled = false;
    let cleanupJournal = () => {};
    let cleanupTelemetry = () => {};
    let cleanupAiCore = () => {};
    let cleanupDisplay = () => {};
    let cleanupImportProgress = () => {};
    const cleanupSound = installSoundEngineListener();
    // Plan 35 M35.3a: Layer 1 deterministic ship voice (works in Zero-AI Mode).
    const cleanupShipVoice = installShipVoice();
    void getCurrentDisplay()
      .then((disp) => {
        if (!cancelled && disp) setCurrentDisplay(disp);
      })
      .catch(() => {});
    void listDisplays()
      .then((list) => {
        if (!cancelled) setKnownDisplays(list);
      })
      .catch(() => {});
    void subscribeDisplayChanged((disp) => {
      if (!cancelled) {
        setCurrentDisplay(disp);
        void listDisplays()
          .then((list) => {
            if (!cancelled) setKnownDisplays(list);
          })
          .catch(() => {});
      }
    }).then((unsub) => {
      if (cancelled) {
        unsub();
      } else {
        cleanupDisplay = unsub;
      }
    });
    let journalPushTimer: number | null = null;
    void subscribeJournalPushEvents(() => {
      void refreshJournalStatus();
      const st = useAppStore.getState();
      if (
        st.authStatus?.ytec.approved &&
        !st.snapshot?.localOnlyMode &&
        navigator.onLine !== false &&
        journalPushTimer === null
      ) {
        // Coalesce rapid journal bursts (jumps, scans, cargo transfers) into one polite sync
        journalPushTimer = window.setTimeout(() => {
          journalPushTimer = null;
          const cur = useAppStore.getState();
          if (
            cur.authStatus?.ytec.approved &&
            !cur.snapshot?.localOnlyMode &&
            navigator.onLine !== false
          ) {
            void syncGlobalState()
              .then(() => useAppStore.getState().loadSnapshot())
              .catch(() => {});
          }
        }, computeJitteredDelayMs(12_000, 0.2));
      }
    }).then((unsub) => {
      if (cancelled) {
        unsub();
      } else {
        cleanupJournal = () => {
          if (journalPushTimer !== null) {
            window.clearTimeout(journalPushTimer);
            journalPushTimer = null;
          }
          unsub();
        };
      }
    });
    void subscribeTelemetryPushEvents((snap) => {
      if (!cancelled) {
        setLiveTelemetry(snap);
      }
    }).then((unsub) => {
      if (cancelled) {
        unsub();
      } else {
        cleanupTelemetry = unsub;
      }
    });
    if (IS_AI_CORE_BUILD) {
      void subscribeAiCoreStatusEvents((status) => {
        if (!cancelled) {
          setAiCoreStatus(status);
        }
      }).then((unsub) => {
        if (cancelled) {
          unsub();
        } else {
          cleanupAiCore = unsub;
        }
      });
    }
    void subscribeSystemImportProgress((ev) => {
      if (!cancelled) {
        updateSystemImportProgress(ev);
      }
    }).then((unsub) => {
      if (cancelled) {
        unsub();
      } else {
        cleanupImportProgress = unsub;
      }
    });

    // Global keyboard shortcuts: workspace tab keybinds, Ctrl+K (Nadir), Ctrl+- / Ctrl+= / Ctrl+0 (UI scale)
    const onKey = (ev: KeyboardEvent) => {
      const st = useAppStore.getState();
      const enabled = resolveAiEnabled({
        aiCoreStatus: st.aiCoreStatus,
        snapshot: st.snapshot,
      });

      if (ev.ctrlKey || ev.metaKey) {
        const key = ev.key.toLowerCase();
        if (key === "k") {
          if (!enabled) return;
          ev.preventDefault();
          // Plan 35 M35.2: Ctrl+K toggles the co-pilot drawer in place; the full
          // Nadir tab stays reachable from the NavRail.
          toggleCopilotDrawer(enabled);
          return;
        } else if (ev.key === "-" || ev.key === "_") {
          ev.preventDefault();
          st.stepUiScale(-1);
          return;
        } else if (ev.key === "=" || ev.key === "+") {
          ev.preventDefault();
          st.stepUiScale(1);
          return;
        } else if (ev.key === "0") {
          ev.preventDefault();
          st.setUiScale(1);
          return;
        }
      }

      if (
        ev.key === "Escape" &&
        !ev.defaultPrevented &&
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.altKey &&
        !isTypingTarget(ev.target) &&
        !st.settingsOpen &&
        !st.signInModalOpen &&
        !document.querySelector('[aria-modal="true"], [role="dialog"], [role="menu"]')
      ) {
        if (st.stepUpMapScale()) {
          ev.preventDefault();
          return;
        }
      }

      // Plan 92 Pillar 1: Alt+Left / Alt+Right browser-style navigation parity
      if (
        ev.altKey &&
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.shiftKey &&
        !isTypingTarget(ev.target)
      ) {
        const navPrefs = loadNavHistoryPrefs();
        if (navPrefs.altArrowEnabled) {
          if (ev.key === "ArrowLeft") {
            ev.preventDefault();
            st.navigateBack();
            return;
          }
          if (ev.key === "ArrowRight") {
            ev.preventDefault();
            st.navigateForward();
            return;
          }
        }
      }

      const matchedTab = matchTabKeybind(ev, loadTabKeybinds(), enabled);
      if (matchedTab) {
        ev.preventDefault();
        st.setActiveView(matchedTab);
      }
    };
    window.addEventListener("keydown", onKey);

    // Plan 92 Pillar 1: Mouse 4 (Back, button 3) & Mouse 5 (Forward, button 4) navigation
    // Intercepted in capture phase to prevent Chromium/WebView2 native back/forward reload.
    let lastMouseNavAtMs = 0;
    const isInsideThumbTester = (target: EventTarget | null): boolean => {
      return (
        target instanceof Element &&
        Boolean(target.closest('[data-mouse-history-tester="true"]'))
      );
    };
    const onMouseDownNav = (ev: MouseEvent) => {
      if (ev.button !== 3 && ev.button !== 4) return;
      if (isInsideThumbTester(ev.target)) return;
      const navPrefs = loadNavHistoryPrefs();
      if (!navPrefs.enabled) return;
      // Suppress Chromium/WebView2 built-in browser back/forward navigation.
      ev.preventDefault();
      ev.stopPropagation();

      if (document.querySelector('[data-capture-input="true"]')) return;
      const st = useAppStore.getState();
      // Ignore while non-Settings blocking modal dialogs (e.g. Sign-In / Annotator) are open.
      if (st.signInModalOpen) return;
      if (
        !st.settingsOpen &&
        document.querySelector('[aria-modal="true"], [role="dialog"]')
      ) {
        return;
      }

      const dir = resolveMouseHistoryDirection(ev.button, ev.buttons, navPrefs);
      if (!dir) return;
      const now = Date.now();
      if (now - lastMouseNavAtMs < 80) return;
      lastMouseNavAtMs = now;
      if (dir === "back") {
        st.navigateBack();
      } else {
        st.navigateForward();
      }
    };
    const suppressMouseUpOrAux = (ev: MouseEvent) => {
      if (ev.button !== 3 && ev.button !== 4) return;
      if (isInsideThumbTester(ev.target)) return;
      if (!loadNavHistoryPrefs().enabled) return;
      ev.preventDefault();
      ev.stopPropagation();
    };
    window.addEventListener("mousedown", onMouseDownNav, true);
    window.addEventListener("mouseup", suppressMouseUpOrAux, true);
    window.addEventListener("auxclick", suppressMouseUpOrAux, true);

    // Periodic multi-commander kinematic presence heartbeat when signed into YTEC Supabase.
    // Runs every 45s while the Realtime Gateway is connected (instant online/offline lives on
    // WebSocket Presence with zero Postgres writes) and 15s when reconnecting.
    // Plan 52 F-05: strictly paused while Hard Local-Only Mode is active.
    let presenceTickCount = 0;
    const presenceTimer = window.setInterval(() => {
      presenceTickCount += 1;
      const st = useAppStore.getState();
      if (
        st.authStatus?.ytec.signedIn &&
        st.authStatus.ytec.approved &&
        !st.snapshot?.localOnlyMode
      ) {
        const effectiveTick =
          st.realtimeStatus === "connected"
            ? presenceTickCount % 3 === 0
              ? Math.floor(presenceTickCount / 3)
              : -1
            : presenceTickCount;
        if (effectiveTick < 0) return;
        if (
          !shouldRunBackgroundNetworkTick({
            online: typeof navigator === "undefined" || navigator.onLine !== false,
            visibilityState: document.visibilityState,
            tickCount: effectiveTick,
            hiddenMultiplier: 4,
          })
        ) {
          return;
        }
        void syncLivePresence();
      }
    }, 15_000);

    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouseDownNav, true);
      window.removeEventListener("mouseup", suppressMouseUpOrAux, true);
      window.removeEventListener("auxclick", suppressMouseUpOrAux, true);
      window.clearInterval(presenceTimer);
      cleanupJournal();
      cleanupTelemetry();
      cleanupAiCore();
      cleanupDisplay();
      cleanupImportProgress();
      cleanupSound();
      cleanupShipVoice();
    };
  }, [
    loadSnapshot,
    refreshJournalStatus,
    setLiveTelemetry,
    setAiCoreStatus,
    updateSystemImportProgress,
    setCurrentDisplay,
    setKnownDisplays,
    syncLivePresence,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col bg-surface-canvas text-ink overflow-hidden border border-hairline">
      <TitleBar />
      <ToastViewport />
      <NativeChromeOverride />
      <CockpitCursorLayer />
      {IS_DEV_BRIDGE_BUILD && ControlBridgeListener && (
        <Suspense fallback={null}>
          <ControlBridgeListener />
        </Suspense>
      )}
      {IS_DEV_BRIDGE_BUILD && AgentCursorOverlay && (
        <Suspense fallback={null}>
          <AgentCursorOverlay />
        </Suspense>
      )}
      <AppRealtimeAndWelcomeBridge />
      {import.meta.env.DEV && DevFloatingWidget && (
        <Suspense fallback={null}>
          <DevFloatingWidget />
        </Suspense>
      )}

      <div className="flex flex-1 min-h-0">
        <NavRail />

        <main className="relic-main-canvas relative flex-1 min-w-0 min-h-0 flex flex-col hud-grid-bg overflow-hidden">
          {error && (
            <div className="mx-5 mt-3 p-3 border border-status-critical/60 bg-status-critical/10 text-xs font-mono-tabular text-status-critical shrink-0">
              CONTAINMENT FAULT: {error}
            </div>
          )}

          <FirstRunGuideCard />

          {/* Active Subsystem View (Plan 52 F-13: isolated per-page ErrorBoundary) */}
          <ErrorBoundary key={activeView} inline>
            {activeView === "dashboard" && <DashboardPage />}
            {activeView === "map3d" && <Cartographic3DView />}
            {activeView !== "map3d" && activeView !== "dashboard" && (
              <Suspense fallback={<ViewFallback />}>
                {activeView === "galaxy" && <GalacticMapView />}
                {activeView === "orrery2d" && <Orrery2DView />}
                {activeView === "planetary" && <PlanetaryMapView />}
                {activeView === "planning" && <PlanningPage />}
                {activeView === "hauling" && <HaulingPage />}
                {activeView === "construction" && <ConstructionPage />}
                {activeView === "mining" && <MiningPage />}
                {activeView === "engineering" && (
                  <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
                    <div className="w-full space-y-4">
                      <EngineeringBenchTab />
                    </div>
                  </div>
                )}
                {activeView === "xenobiology" && <XenobiologyPage />}
                {activeView === "commodities" && <CommoditiesPage />}
                {activeView === "carriers" && <CarrierStagingPage />}
                {activeView === "missions" && <MissionsPage />}
                {activeView === "passengers" && <PassengersPage />}
                {activeView === "trade" && <TradePage />}
                {activeView === "factions" && <FactionsPage />}
                {activeView === "territory" && (
                  <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
                    <div className="w-full space-y-4">
                      <YtecTerritoryPanel />
                    </div>
                  </div>
                )}
                {activeView === "economy" && <EconomyPage />}
                {activeView === "galnet" && <GalnetPage />}
                {activeView === "beacons" && <TouristBeaconsPage />}
                {activeView === "codex" && <CodexPage />}
                {(activeView === "timeline" || activeView === "archive") && <TimelineView />}
                {activeView === "field_logs" && <FieldLogsView />}
                {activeView === "wiki" && <WikiEncyclopediaPage />}
                {activeView === "corporations" && <CorporationsPage />}
                {activeView === "npc_encounters" && <NpcEncountersTab />}
                {activeView === "field_manual" && <FieldManualRoute />}
                {activeView === "relic" && IS_AI_CORE_BUILD && RelicChatPage && (
                  <AiGate>
                    <RelicChatPage />
                  </AiGate>
                )}
                {activeView === "comms" && <CommsPage />}
                {activeView === "gallery" && <GalleryPage />}
                {activeView === "squadron" && <SquadronPage />}
                {activeView === "roster" && <ProfileRosterPage mode="roster" />}
                {activeView === "profile" && <ProfileRosterPage mode="my_profile" />}
              </Suspense>
            )}
          </ErrorBoundary>

          {/* Settings Modal Overlay (preserves active workspace underneath) */}
          {settingsOpen && (
            <Suspense fallback={null}>
              <SettingsPage />
            </Suspense>
          )}

          {/* Plan 92 Pillars 2 & 6: Zero-AI Quick Jump Palette (Ctrl+P) & Live Shortcuts (?) */}
          <QuickJumpPalette
            open={quickJumpOpen}
            onClose={() => setQuickJumpOpen(false)}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            alwaysOnTop={alwaysOnTop}
            onToggleAlwaysOnTop={() => setAlwaysOnTop((v) => !v)}
          />
          <ShortcutsCheatSheetModal
            open={shortcutsOpen}
            onClose={() => setShortcutsOpen(false)}
          />

          {/* Plan 80 (M80.3): Global contextual Squadron Comms drawer (outside <AiGate>, Zero-AI safe) */}
          <CommsDrawer />
          {/* Universal Commodity Sourcing drawer reachable from Missions, Construction, Commodities & Trade */}
          <GlobalSourcingDrawer />
          {/* Plan 103: Global Multi-Tab Text Highlights Drawer */}
          <HighlightsDrawer />

          {/* Plan 35 M35.2 / M35.3b + Plan 86 M86.1 — AI-only drawer + Layer 2 voice */}
          {IS_AI_CORE_BUILD && NadirCopilotDrawer && NadirLayer2Voice && (
            <AiGate>
              <Suspense fallback={null}>
                <NadirCopilotDrawer />
                <NadirLayer2Voice />
              </Suspense>
            </AiGate>
          )}

          {/* Footer status bar — Plan 31 glanceable flight & hauling status strip */}
          <FlightStatusStrip />
        </main>
      </div>
    </div>
  );
}

export default App;

function FieldManualRoute() {
  const catalog = useAppStore((s) => s.catalog);
  const snapshot = useAppStore((s) => s.snapshot);
  const ledger = useMemo(() => {
    if (!catalog) return null;
    return evaluateConstructionPlan(
      snapshot?.plans ?? [],
      catalog,
      snapshot?.bodies ?? []
    );
  }, [snapshot?.plans, snapshot?.bodies, catalog]);
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-surface-canvas relic-page-pad">
      <div className="max-w-[1680px] mx-auto w-full">
        <FieldManualTab catalog={catalog} ledger={ledger} />
      </div>
    </div>
  );
}

/**
 * Keeps Supabase Realtime Comms push live for approved YTEC members (updating unread
 * badges + live Comms feed) and shows the clean first-run Discord Sign-In modal once.
 */
function AppRealtimeAndWelcomeBridge() {
  const authStatus = useAppStore((s) => s.authStatus);
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const activeProfile = useAppStore((s) => s.snapshot?.activeProfile ?? null);
  const systemName = useAppStore((s) => s.snapshot?.systemName ?? null);
  const selfAnchor = useAppStore((s) => s.liveTelemetry?.selfAnchor ?? null);
  const incrementCommsUnread = useAppStore((s) => s.incrementCommsUnread);
  const bumpCommsRealtime = useAppStore((s) => s.bumpCommsRealtime);
  const setRealtimeStatus = useAppStore((s) => s.setRealtimeStatus);
  const setOnlinePresence = useAppStore((s) => s.setOnlinePresence);
  const recordTypingIndicator = useAppStore((s) => s.recordTypingIndicator);
  const pruneExpiredTyping = useAppStore((s) => s.pruneExpiredTyping);
  const resetSocialRuntimeState = useAppStore((s) => s.resetSocialRuntimeState);
  const signInModalOpen = useAppStore((s) => s.signInModalOpen);
  const setSignInModalOpen = useAppStore((s) => s.setSignInModalOpen);

  useEffect(() => {
    if (!authStatus) return;
    if (!authStatus.ytec.signedIn && !isWelcomeDismissed()) {
      setSignInModalOpen(true);
    } else if (authStatus.ytec.signedIn) {
      setSignInModalOpen(false);
    }
  }, [authStatus, setSignInModalOpen]);

  useEffect(() => {
    if (!authStatus?.ytec.approved || localOnlyMode) {
      resetSocialRuntimeState();
      return;
    }
    const isStaff = hasYtecCapability(
      "approve_members",
      authStatus.ytec.role,
      authStatus.ytec.approved
    );
    const curState = useAppStore.getState();
    const initProf = curState.snapshot?.activeProfile;
    const initAnchor = curState.liveTelemetry?.selfAnchor;
    let opSyncTimer: number | null = null;
    let opSyncInFlight = false;
    let lastOpSyncCompletedMs = 0;
    const scheduleOperationalSync = (delayMs: number, ignoreCooldown = false) => {
      if (opSyncTimer !== null || opSyncInFlight) return;
      if (!ignoreCooldown && Date.now() - lastOpSyncCompletedMs < 8_000) return;
      opSyncTimer = window.setTimeout(() => {
        opSyncTimer = null;
        if (opSyncInFlight) return;
        const st = useAppStore.getState();
        if (!st.authStatus?.ytec.approved || st.snapshot?.localOnlyMode) return;
        opSyncInFlight = true;
        void syncGlobalState()
          .then(() => {
            bumpCommsRealtime();
            return useAppStore.getState().loadSnapshot();
          })
          .catch(() => {})
          .finally(() => {
            lastOpSyncCompletedMs = Date.now();
            opSyncInFlight = false;
          });
      }, delayMs);
    };

    const gateway = connectSocialGateway(
      () => getRealtimeAuthTicket(),
      (ev, selfUserId) => {
        if (ev.senderId === selfUserId) return;
        void syncCommsDelta()
          .then(() => {
            bumpCommsRealtime();
            const cur = useAppStore.getState();
            const isViewingRoom =
              (cur.activeView === "comms" && cur.activeCommsRoomId === ev.roomId) ||
              cur.commsDrawer?.roomId === ev.roomId;
            if (!isViewingRoom) {
              incrementCommsUnread(ev.roomId);
            }
            if (cur.activeView !== "comms" && cur.commsDrawer?.roomId !== ev.roomId) {
              const isDm = ev.roomId.startsWith("dm:");
              useToastStore.getState().pushSimpleToast({
                title: isDm
                  ? `Encrypted DM from CMDR ${ev.senderCmdr}`
                  : `Comms · CMDR ${ev.senderCmdr}`,
                detail: isDm
                  ? "New end-to-end encrypted message received."
                  : `New encrypted dispatch in ${ev.roomId.replace("channel:", "#")}.`,
                severity: "info",
                durationMs: 3600,
              });
            }
          })
          .catch(() => {});
      },
      {
        subscribeMembers: isStaff,
        initialPresence: {
          cmdrName: initProf?.cmdrName ?? authStatus.ytec.cmdrName ?? "YTEC Pilot",
          handle: initProf?.handle ?? null,
          shipType: initAnchor?.shipType ?? null,
          systemName: curState.snapshot?.systemName ?? null,
          mode: initAnchor?.mode ?? null,
        },
        onStatusChange: (status) => setRealtimeStatus(status),
        onPresenceChange: (members) => setOnlinePresence(members),
        onTyping: (ev) => recordTypingIndicator(ev),
        onConnected: () => {
          // Jittered sync on boot/reconnect avoids multi-pilot thundering herds after server restarts
          scheduleOperationalSync(computeJitteredDelayMs(1_500, 0.7));
        },
        onOperationalChange: () => {
          // Debounce bursts from live plans/depots/carriers/claims/roleplay updates
          scheduleOperationalSync(computeJitteredDelayMs(1_800, 0.25));
        },
        onMessageDelete: () => {
          void syncCommsDelta()
            .then(() => bumpCommsRealtime())
            .catch(() => {});
        },
        onReactionChange: () => {
          bumpCommsRealtime();
        },
        onMemberChange: () => {
          window.dispatchEvent(new CustomEvent("airelic:approvals-changed"));
        },
        onChannelKeyChange: () => {
          void syncCommsDelta()
            .then(() => bumpCommsRealtime())
            .catch(() => {});
        },
        onProfileKeyChange: (newcomerUserId) => {
          void distributeMissingChannelKeys(newcomerUserId)
            .then(() => useAppStore.getState().loadSnapshot())
            .catch(() => {});
        },
      }
    );

    const typingPruneTimer = window.setInterval(() => {
      pruneExpiredTyping(Date.now());
    }, 2_000);

    // Plan 99 M99.3 + Network Etiquette: Jittered 5-minute delta poll covers bulk tables
    // trimmed from Realtime while staying silent offline or while minimized.
    let periodicDeltaTimer: number | null = null;
    const scheduleNextPeriodicDelta = () => {
      periodicDeltaTimer = window.setTimeout(() => {
        periodicDeltaTimer = null;
        const online = typeof navigator === "undefined" || navigator.onLine !== false;
        if (online && document.visibilityState === "visible") {
          scheduleOperationalSync(computeJitteredDelayMs(600, 0.5), true);
        }
        scheduleNextPeriodicDelta();
      }, computeJitteredDelayMs(5 * 60 * 1000, 0.15));
    };
    scheduleNextPeriodicDelta();

    return () => {
      if (opSyncTimer !== null) window.clearTimeout(opSyncTimer);
      window.clearInterval(typingPruneTimer);
      if (periodicDeltaTimer !== null) window.clearTimeout(periodicDeltaTimer);
      gateway.disconnect();
    };
  }, [
    authStatus?.ytec.approved,
    authStatus?.ytec.role,
    authStatus?.ytec.cmdrName,
    localOnlyMode,
    incrementCommsUnread,
    bumpCommsRealtime,
    setRealtimeStatus,
    setOnlinePresence,
    recordTypingIndicator,
    pruneExpiredTyping,
    resetSocialRuntimeState,
  ]);

  // Keep Realtime Presence metadata in sync with active ship, system, and flight mode
  useEffect(() => {
    if (!authStatus?.ytec.approved || localOnlyMode || !activeProfile) return;
    publishGatewayPresence({
      cmdrName: activeProfile.cmdrName,
      handle: activeProfile.handle ?? null,
      shipType: selfAnchor?.shipType ?? null,
      systemName: systemName ?? null,
      mode: selfAnchor?.mode ?? null,
    });
  }, [
    authStatus?.ytec.approved,
    localOnlyMode,
    activeProfile?.cmdrName,
    activeProfile?.handle,
    selfAnchor?.shipType,
    selfAnchor?.mode,
    systemName,
  ]);

  if (!signInModalOpen) return null;
  return <WelcomeSignInModal onClose={() => setSignInModalOpen(false)} />;
}
