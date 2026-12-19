import { Suspense, lazy, useEffect } from "react";
import {
  subscribeAiCoreStatusEvents,
  subscribeJournalPushEvents,
  subscribeTelemetryPushEvents,
} from "./lib/ipc";
import { TitleBar } from "./components/shell/TitleBar";
import { NavRail } from "./components/shell/NavRail";
import { Cartographic3DView } from "./components/map3d/Cartographic3DView";
import { useAppStore } from "./store/appStore";

const Orrery2DView = lazy(() =>
  import("./components/orrery2d/Orrery2DView").then((m) => ({
    default: m.Orrery2DView,
  }))
);
const ConstructionPage = lazy(() =>
  import("./components/construction/ConstructionPage").then((m) => ({
    default: m.ConstructionPage,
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
const EconomyPage = lazy(() =>
  import("./components/status/EconomyPage").then((m) => ({
    default: m.EconomyPage,
  }))
);
const CommsPage = lazy(() =>
  import("./components/social/CommsPage").then((m) => ({
    default: m.CommsPage,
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
  const activeLayer = useAppStore((s) => s.activeLayer);
  const error = useAppStore((s) => s.error);
  const loadSnapshot = useAppStore((s) => s.loadSnapshot);
  const refreshJournalStatus = useAppStore((s) => s.refreshJournalStatus);
  const setLiveTelemetry = useAppStore((s) => s.setLiveTelemetry);
  const setAiCoreStatus = useAppStore((s) => s.setAiCoreStatus);
  const syncLivePresence = useAppStore((s) => s.syncLivePresence);

  useEffect(() => {
    void loadSnapshot();
    let cancelled = false;
    let cleanupJournal = () => {};
    let cleanupTelemetry = () => {};
    let cleanupAiCore = () => {};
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

    // Ctrl+K jumps directly to the Nadir tab whenever AI Core is enabled for this account
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
        const st = useAppStore.getState();
        const enabled = st.aiCoreStatus?.enabled ?? st.snapshot?.aiCoreEnabled ?? false;
        if (!enabled) return;
        ev.preventDefault();
        st.setActiveView(st.activeView === "relic" ? "map3d" : "relic");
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
    };
  }, [
    loadSnapshot,
    refreshJournalStatus,
    setLiveTelemetry,
    setAiCoreStatus,
    syncLivePresence,
  ]);

  const accentText =
    activeLayer === "global" ? "text-[#6CC6FF]" : "text-[#F04E5E]";

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090A0D] text-[#E6E8EE] overflow-hidden border border-[#242936]">
      <TitleBar />

      <div className="flex flex-1 min-h-0">
        <NavRail />

        <main className="flex-1 min-w-0 min-h-0 flex flex-col hud-grid-bg overflow-hidden">
          {/* Sub-header telemetry strip */}
          <div className="h-10 px-5 border-b border-[#242936] bg-[#101218]/90 flex items-center justify-between text-[11px] font-mono-tabular shrink-0">
            <div className="flex items-center gap-4">
              <span className="uppercase tracking-[0.16em] text-[#E6E8EE]">
                {activeView === "map3d" && "HIP 88323 System Map"}
                {activeView === "orrery2d" && "2D Schematic Orrery"}
                {activeView === "construction" && "Trailblazers Construction Ledger"}
                {activeView === "carriers" && "Fleet Carrier Staging"}
                {activeView === "factions" && "HIP 88323 System Factions (BGS)"}
                {activeView === "economy" && "HIP 88323 Colony Economy"}
                {activeView === "relic" && "Nadir (NDR-11) Relic Core"}
                {activeView === "comms" && "YTEC Encrypted Comms"}
                {activeView === "profile" && "Commander Profile & YTEC Roster"}
                {activeView === "settings" && "Settings, Sync & Security"}
              </span>
              <span className="text-[#32394B]">|</span>
              <span className={accentText}>
                LAYER: {activeLayer === "global" ? "GLOBAL YTEC" : "LOCAL JOURNAL"}
              </span>
            </div>

            <div className="flex items-center gap-4 text-[#8B93A7]">
              <span>
                COORDS:{" "}
                <span className="text-[#E6E8EE]">
                  {snapshot
                    ? snapshot.starPosLy.map((v) => v.toFixed(2)).join(", ")
                    : "--"}
                </span>
              </span>
              <span className="hidden md:inline text-[#32394B]">|</span>
              <span className="hidden md:inline text-[#4FB39A]">
                {snapshot?.localOnlyMode
                  ? "LOCAL-ONLY AIRGAP: ON"
                  : "OUTBOUND PUBLIC TELEMETRY: OFF"}
              </span>
            </div>
          </div>

          {error && (
            <div className="mx-5 mt-3 p-3 border border-[#FF4D5E]/60 bg-[#FF4D5E]/10 text-xs font-mono-tabular text-[#FFD4D8] shrink-0">
              CONTAINMENT FAULT: {error}
            </div>
          )}

          {/* Active Subsystem View */}
          {activeView === "map3d" && <Cartographic3DView />}
          {activeView !== "map3d" && (
            <Suspense fallback={<ViewFallback />}>
              {activeView === "orrery2d" && <Orrery2DView />}
              {activeView === "construction" && <ConstructionPage />}
              {activeView === "carriers" && <CarrierStagingPage />}
              {activeView === "factions" && <FactionsPage />}
              {activeView === "economy" && <EconomyPage />}
              {activeView === "relic" && aiCoreEnabled && <RelicChatPage />}
              {activeView === "comms" && <CommsPage />}
              {activeView === "profile" && <ProfileRosterPage />}
              {activeView === "settings" && <SettingsPage />}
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
                ? `WATCHER: LIVE (${journalStatus.filesTracked} FILES) // ALL PHASES OPERATIONAL`
                : "ALL SUBSYSTEMS OPERATIONAL // YTEC HIP 88323"}
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}

export default App;
