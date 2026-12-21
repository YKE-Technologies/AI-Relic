import { Suspense, lazy, useEffect, useRef } from "react";
import {
  getRealtimeAuthTicket,
  subscribeAiCoreStatusEvents,
  subscribeJournalPushEvents,
  subscribeTelemetryPushEvents,
  syncGlobalState,
  syncLiveGalnet,
} from "./lib/ipc";
import { connectCommsRealtime } from "./lib/comms/realtime";
import {
  isWelcomeDismissed,
  WelcomeSignInModal,
} from "./components/shell/WelcomeSignInModal";
import { diffSnapshotsForEvents } from "./lib/notifications/events";
import { installSoundEngineListener } from "./lib/notifications/soundEngine";
import { loadTabKeybinds, matchTabKeybind } from "./lib/keybinds";
import { applyUiPaletteToDocument, loadAccountUiPrefs } from "./lib/uiPrefs";
import { TitleBar } from "./components/shell/TitleBar";
import { NavRail } from "./components/shell/NavRail";
import { ToastViewport } from "./components/shell/ToastViewport";
import { NativeChromeOverride } from "./components/shell/NativeChromeOverride";
import { Cartographic3DView } from "./components/map3d/Cartographic3DView";
import { DashboardPage } from "./components/dashboard/DashboardPage";
import { useAppStore } from "./store/appStore";
import { useToastStore } from "./store/toastStore";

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
const MiningPage = lazy(() =>
  import("./components/mining/MiningPage").then((m) => ({
    default: m.MiningPage,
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
  import("./components/status/FactionsPage").then((m) => ({
    default: m.FactionsPage,
  }))
);
const YtecTerritoryPanel = lazy(() =>
  import("./components/status/YtecTerritoryPanel").then((m) => ({
    default: m.YtecTerritoryPanel,
  }))
);
const EconomyPage = lazy(() =>
  import("./components/status/EconomyPage").then((m) => ({
    default: m.EconomyPage,
  }))
);
const GalnetPage = lazy(() =>
  import("./components/status/GalnetPage").then((m) => ({
    default: m.GalnetPage,
  }))
);
const TouristBeaconsPage = lazy(() =>
  import("./components/status/TouristBeaconsPage").then((m) => ({
    default: m.TouristBeaconsPage,
  }))
);
const CodexPage = lazy(() =>
  import("./components/status/CodexPage").then((m) => ({
    default: m.CodexPage,
  }))
);
const LoreArchivePage = lazy(() =>
  import("./components/status/LoreArchivePage").then((m) => ({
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
const RelicChatPage = lazy(() =>
  import("./components/relic/RelicChatPage").then((m) => ({
    default: m.RelicChatPage,
  }))
);
const DevFloatingWidget = import.meta.env.DEV
  ? lazy(() =>
      import("./components/dev/DevFloatingWidget").then((m) => ({
        default: m.DevFloatingWidget,
      }))
    )
  : null;

function ViewFallback() {
  return (
    <div className="flex-1 min-h-0 flex items-center justify-center bg-[#090A0D] text-[11px] font-mono-tabular uppercase tracking-[0.2em] text-[#6CC6FF]/80">
      Initializing Subsystem...
    </div>
  );
}

export function App() {
  const snapshot = useAppStore((s) => s.snapshot);
  const journalStatus = useAppStore((s) => s.journalStatus);
  const aiCoreEnabled = useAppStore(
    (s) => s.aiCoreStatus?.enabled ?? s.snapshot?.aiCoreEnabled ?? false
  );
  const activeView = useAppStore((s) => s.activeView);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const uiScale = useAppStore((s) => s.uiScale);
  const error = useAppStore((s) => s.error);
  const loadSnapshot = useAppStore((s) => s.loadSnapshot);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const setLiveTelemetry = useAppStore((s) => s.setLiveTelemetry);
  const setAiCoreStatus = useAppStore((s) => s.setAiCoreStatus);
  const syncLivePresence = useAppStore((s) => s.syncLivePresence);
  const pushToastEvent = useToastStore((s) => s.pushEvent);
  const prevSnapshotRef = useRef<typeof snapshot>(null);

  useEffect(() => {
    document.documentElement.style.fontSize = `${(16 * uiScale).toFixed(2)}px`;
  }, [uiScale]);

  useEffect(() => {
    const uid = snapshot?.activeProfile?.userId ?? "local:default";
    applyUiPaletteToDocument(loadAccountUiPrefs(uid).palette);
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
    const cleanupSound = installSoundEngineListener();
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

    // Global keyboard shortcuts: workspace tab keybinds, Ctrl+K (Nadir), Ctrl+- / Ctrl+= / Ctrl+0 (UI scale)
    const onKey = (ev: KeyboardEvent) => {
      const st = useAppStore.getState();
      const enabled = st.aiCoreStatus?.enabled ?? st.snapshot?.aiCoreEnabled ?? false;

      if (ev.ctrlKey || ev.metaKey) {
        const key = ev.key.toLowerCase();
        if (key === "k") {
          if (!enabled) return;
          ev.preventDefault();
          st.setActiveView(st.activeView === "relic" ? "map3d" : "relic");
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

      const matchedTab = matchTabKeybind(ev, loadTabKeybinds(), enabled);
      if (matchedTab) {
        ev.preventDefault();
        st.setActiveView(matchedTab);
      }
    };
    window.addEventListener("keydown", onKey);

    // Periodic 15-second multi-commander presence heartbeat when signed into YTEC Supabase
    const presenceTimer = window.setInterval(() => {
      const st = useAppStore.getState();
      if (st.authStatus?.ytec.signedIn && st.authStatus.ytec.approved) {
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
      cleanupSound();
    };
  }, [
    loadSnapshot,
    refreshJournalStatus,
    setLiveTelemetry,
    setAiCoreStatus,
    syncLivePresence,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090A0D] text-[#E6E8EE] overflow-hidden border border-[#242936]">
      <TitleBar />
      <ToastViewport />
      <NativeChromeOverride />
      <AppRealtimeAndWelcomeBridge />
      {import.meta.env.DEV && DevFloatingWidget && (
        <Suspense fallback={null}>
          <DevFloatingWidget />
        </Suspense>
      )}

      <div className="flex flex-1 min-h-0">
        <NavRail />

        <main className="flex-1 min-w-0 min-h-0 flex flex-col hud-grid-bg overflow-hidden">
          {error && (
            <div className="mx-5 mt-3 p-3 border border-[#FF4D5E]/60 bg-[#FF4D5E]/10 text-xs font-mono-tabular text-[#FFD4D8] shrink-0">
              CONTAINMENT FAULT: {error}
            </div>
          )}

          {/* Active Subsystem View */}
          {activeView === "dashboard" && <DashboardPage />}
          {activeView === "map3d" && <Cartographic3DView />}
          {activeView !== "map3d" && activeView !== "dashboard" && (
            <Suspense fallback={<ViewFallback />}>
              {activeView === "orrery2d" && <Orrery2DView />}
              {activeView === "planetary" && <PlanetaryMapView />}
              {activeView === "construction" && <ConstructionPage />}
              {activeView === "mining" && <MiningPage />}
              {activeView === "commodities" && <CommoditiesPage />}
              {activeView === "carriers" && <CarrierStagingPage />}
              {activeView === "factions" && <FactionsPage />}
              {activeView === "territory" && (
                <div className="flex-1 min-h-0 overflow-y-auto bg-[#07080B] relic-page-pad">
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
              {activeView === "relic" && aiCoreEnabled && <RelicChatPage />}
              {activeView === "comms" && <CommsPage />}
              {activeView === "gallery" && <GalleryPage />}
              {activeView === "roster" && <ProfileRosterPage mode="roster" />}
              {activeView === "profile" && <ProfileRosterPage mode="my_profile" />}
            </Suspense>
          )}

          {/* Settings Modal Overlay (preserves active workspace underneath) */}
          {settingsOpen && (
            <Suspense fallback={null}>
              <SettingsPage />
            </Suspense>
          )}

          {/* Footer status bar */}
          <footer className="h-7 px-4 border-t border-[#242936] bg-[#101218] flex items-center justify-between text-[10px] font-mono-tabular text-[#5A6275] shrink-0">
            <span className="truncate">
              {snapshot?.pilot.cmdrName
                ? `CMDR ${snapshot.pilot.cmdrName.toUpperCase()} · ${snapshot.pilot.shipType ?? "SHIP"} · SYS: ${snapshot.pilot.currentSystem ?? "--"} · CARGO: ${snapshot.pilot.cargoCount}t`
                : "SALVAGE ID: CALIFORNIA-NEBULA-01 // CONTAINMENT: NOMINAL"}
            </span>
            <span className="shrink-0 ml-4">
              {journalStatus?.watching
                ? `WATCHER: LIVE (${journalStatus.filesTracked} FILES) // TELEMETRY NOMINAL`
                : "YTEC HIP 88323 // TELEMETRY NOMINAL"}
            </span>
          </footer>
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
    let disconnect: (() => void) | null = null;
    let cancelled = false;

    void getRealtimeAuthTicket()
      .then((ticket) => {
        if (cancelled || !ticket) return;
        disconnect = connectCommsRealtime(ticket, (ev) => {
          if (ev.senderId === ticket.userId) return;
          void syncGlobalState()
            .then(() => {
              bumpCommsRealtime();
              if (useAppStore.getState().activeView !== "comms") {
                incrementCommsUnread();
                useToastStore.getState().pushSimpleToast({
                  title: ev.encrypted
                    ? `Encrypted DM from CMDR ${ev.senderCmdr}`
                    : `Comms · CMDR ${ev.senderCmdr}`,
                  detail: ev.encrypted
                    ? "New end-to-end encrypted message received."
                    : `New message in ${ev.roomId.replace("channel:", "#")}.`,
                  severity: "info",
                  durationMs: 3600,
                });
              }
            })
            .catch(() => {});
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (disconnect) disconnect();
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
