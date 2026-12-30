import { Suspense, lazy, useEffect, useRef } from "react";
import {
  adaptWindowToDisplay,
  getCurrentDisplay,
  getRealtimeAuthTicket,
  listDisplays,
  setUiZoom,
  subscribeAiCoreStatusEvents,
  subscribeDisplayChanged,
  subscribeJournalPushEvents,
  subscribeSystemImportProgress,
  subscribeTelemetryPushEvents,
  syncGlobalState,
  syncLiveGalnet,
} from "./lib/ipc";
import { connectCommsRealtime } from "./lib/comms/realtime";
import {
  isWelcomeDismissed,
  WelcomeSignInModal,
} from "./components/shell/WelcomeSignInModal";
import { FirstRunGuideCard } from "./components/shell/FirstRunGuideCard";
import { diffSnapshotsForEvents } from "./lib/notifications/events";
import { installSoundEngineListener } from "./lib/notifications/soundEngine";
import { isTypingTarget, loadTabKeybinds, matchTabKeybind } from "./lib/keybinds";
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
const LoreArchivePage = lazy(() =>
  import("./components/archive/LoreArchivePage").then((m) => ({
    default: m.LoreArchivePage,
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

  // Plan 68: Keep document.title synced to the active system
  useEffect(() => {
    const sysName = snapshot?.systemName?.trim();
    document.title = sysName ? `AI-Relic // ${sysName}` : "AI-Relic";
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
    void subscribeJournalPushEvents(() => {
      void refreshJournalStatus();
    }).then((unsub) => {
      if (cancelled) {
        unsub();
      } else {
        cleanupJournal = unsub;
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

      const matchedTab = matchTabKeybind(ev, loadTabKeybinds(), enabled);
      if (matchedTab) {
        ev.preventDefault();
        st.setActiveView(matchedTab);
      }
    };
    window.addEventListener("keydown", onKey);

    // Periodic 15-second multi-commander presence heartbeat when signed into YTEC Supabase
    // Plan 52 F-05: strictly paused while Hard Local-Only Mode is active.
    const presenceTimer = window.setInterval(() => {
      const st = useAppStore.getState();
      if (
        st.authStatus?.ytec.signedIn &&
        st.authStatus.ytec.approved &&
        !st.snapshot?.localOnlyMode
      ) {
        void syncLivePresence();
      }
    }, 15_000);

    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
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
                {activeView === "archive" && <LoreArchivePage />}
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

          {/* Plan 80 (M80.3): Global contextual Squadron Comms drawer (outside <AiGate>, Zero-AI safe) */}
          <CommsDrawer />
          {/* Universal Commodity Sourcing drawer reachable from Missions, Construction, Commodities & Trade */}
          <GlobalSourcingDrawer />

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

/**
 * Keeps Supabase Realtime Comms push live for approved YTEC members (updating unread
 * badges + live Comms feed) and shows the clean first-run Discord Sign-In modal once.
 */
function AppRealtimeAndWelcomeBridge() {
  const authStatus = useAppStore((s) => s.authStatus);
  const localOnlyMode = useAppStore((s) => s.snapshot?.localOnlyMode ?? false);
  const incrementCommsUnread = useAppStore((s) => s.incrementCommsUnread);
  const bumpCommsRealtime = useAppStore((s) => s.bumpCommsRealtime);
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
    if (!authStatus?.ytec.approved || localOnlyMode) return;
    const disconnect = connectCommsRealtime(
      () => getRealtimeAuthTicket(),
      (ev, selfUserId) => {
        if (ev.senderId === selfUserId) return;
        void syncGlobalState()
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
      }
    );

    return () => {
      disconnect();
    };
  }, [
    authStatus?.ytec.approved,
    localOnlyMode,
    incrementCommsUnread,
    bumpCommsRealtime,
  ]);

  if (!signInModalOpen) return null;
  return <WelcomeSignInModal onClose={() => setSignInModalOpen(false)} />;
}
