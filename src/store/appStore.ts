import { create } from "zustand";
import {
  getAiCoreStatus,
  getAuthStatus,
  getJournalStatus,
  getLiveTelemetry,
  getSystemSnapshot,
  getTrailblazersCatalog,
  importLocalJournals,
  persistActiveLayer,
  setJournalPath,
  setTelemetryPrivacy as ipcSetTelemetryPrivacy,
  syncLivePresence as ipcSyncLivePresence,
} from "../lib/ipc";
import type { TrailblazersCatalog } from "../lib/trailblazers/planner";
import type {
  AiCoreStatus,
  AuthStatusBundle,
  DataLayer,
  FusionThermalMode,
  JournalStatus,
  LiveTelemetrySnapshot,
  NavSection,
  RelicChatEntry,
  RelicTurnRating,
  SystemSnapshot,
  TelemetryPrivacyMode,
} from "../lib/types";

export type MapProjectionMode = "compressed" | "true_scale";
export type MapCameraMode = "perspective" | "isometric";
export type CameraFocusPreset =
  | "whole_system"
  | "star_a"
  | "cluster_bc"
  | "gas_giants"
  | "selected_body"
  | "my_ship";

export interface TimeSpeedPreset {
  id: string;
  label: string;
  secondsPerSecond: number;
}

export const TIME_SPEED_PRESETS: TimeSpeedPreset[] = [
  { id: "live", label: "LIVE 1×", secondsPerSecond: 1 },
  { id: "1h", label: "1 HR/S", secondsPerSecond: 3600 },
  { id: "1d", label: "1 DAY/S", secondsPerSecond: 86_400 },
  { id: "10d", label: "10 D/S", secondsPerSecond: 864_000 },
  { id: "1y", label: "1 YR/S", secondsPerSecond: 31_557_600 },
];

interface AppStoreState {
  snapshot: SystemSnapshot | null;
  catalog: TrailblazersCatalog | null;
  journalStatus: JournalStatus | null;
  authStatus: AuthStatusBundle | null;
  aiCoreStatus: AiCoreStatus | null;
  liveTelemetry: LiveTelemetrySnapshot | null;
  showPilots: boolean;
  followingOwnShip: boolean;
  activeView: NavSection;
  activeLayer: DataLayer;
  selectedBodyId: number | null;
  compareBodyId: number;
  loading: boolean;
  error: string | null;

  // Shell panel visibility & display scale (persisted in localStorage)
  navCollapsed: boolean;
  inspectorOpen: boolean;
  settingsOpen: boolean;
  settingsTab: "appearance" | "audio" | "keybinds" | "general" | "cloud" | "ai" | "baseline";
  signInModalOpen: boolean;
  uiScale: number;
  activeCommsRoomId: string;
  activeCommsPeerId: string | null;
  commsUnreadCount: number;
  commsRealtimeNonce: number;
  relicChatEntries: RelicChatEntry[];

  // 4D Map & Cartography state
  epochUtcS: number;
  isPlaying: boolean;
  timeDirection: 1 | -1;
  speedPresetId: string;
  projectionMode: MapProjectionMode;
  cameraMode: MapCameraMode;
  showDropStems: boolean;
  showThermalVelocity: boolean;
  showLabels: boolean;
  showGrid: boolean;
  gridOpacity: number;
  focusRequest: { preset: CameraFocusPreset; bodyId?: number; nonce: number };

  loadSnapshot: (layer?: DataLayer) => Promise<void>;
  refreshJournalStatus: () => Promise<void>;
  triggerJournalRescan: (fullReset?: boolean) => Promise<void>;
  updateJournalPath: (path: string) => Promise<void>;
  setActiveView: (view: NavSection) => void;
  setSettingsOpen: (open: boolean) => void;
  setSettingsTab: (
    tab: "appearance" | "audio" | "keybinds" | "general" | "cloud" | "ai" | "baseline"
  ) => void;
  openSettingsTab: (
    tab: "appearance" | "audio" | "keybinds" | "general" | "cloud" | "ai" | "baseline"
  ) => void;
  toggleSettingsOpen: () => void;
  setSignInModalOpen: (open: boolean) => void;
  setActiveLayer: (layer: DataLayer) => Promise<void>;
  setSelectedBodyId: (bodyId: number | null) => void;
  setCompareBodyId: (bodyId: number) => void;
  toggleNavCollapsed: () => void;
  toggleInspectorOpen: () => void;
  setUiScale: (scale: number) => void;
  stepUiScale: (delta: -1 | 1) => void;
  setAiCoreStatus: (status: AiCoreStatus) => void;
  appendRelicChatEntry: (entry: RelicChatEntry) => void;
  setRelicChatEntryRating: (entryId: string, rating: RelicTurnRating) => void;
  clearRelicChatEntries: () => void;
  setActiveCommsRoom: (roomId: string, peerId?: string | null) => void;
  incrementCommsUnread: () => void;
  clearCommsUnread: () => void;
  bumpCommsRealtime: () => void;
  openDirectMessage: (peerUserId: string) => void;
  getThermalMode: () => FusionThermalMode;

  // 4D Map actions
  setEpochUtcS: (epochUtcS: number) => void;
  advanceEpoch: (deltaRealSec: number) => void;
  syncEpochNow: () => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlaying: () => void;
  setTimeDirection: (dir: 1 | -1) => void;
  setSpeedPresetId: (presetId: string) => void;
  setProjectionMode: (mode: MapProjectionMode) => void;
  setCameraMode: (mode: MapCameraMode) => void;
  setShowDropStems: (show: boolean) => void;
  setShowThermalVelocity: (show: boolean) => void;
  setShowLabels: (show: boolean) => void;
  setShowGrid: (show: boolean) => void;
  setShowPilots: (show: boolean) => void;
  setFollowingOwnShip: (following: boolean) => void;
  setLiveTelemetry: (snap: LiveTelemetrySnapshot) => void;
  setTelemetryPrivacy: (mode: TelemetryPrivacyMode) => Promise<void>;
  syncLivePresence: () => Promise<void>;
  setGridOpacity: (opacity: number) => void;
  requestCameraFocus: (preset: CameraFocusPreset, bodyId?: number) => void;
}

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function writeBoolPref(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

function initialRelicEntries(): RelicChatEntry[] {
  return [
    {
      id: "boot",
      role: "relic",
      text: "Nadir (NDR-11) Containment Core online. Local transcripts stay on this machine. All 5 HIP 88323 sandbox tools are ready.",
      modeTag: "CONTAINMENT",
      ts: new Date().toISOString().slice(11, 19),
    },
  ];
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  snapshot: null,
  catalog: null,
  journalStatus: null,
  authStatus: null,
  aiCoreStatus: null,
  liveTelemetry: null,
  showPilots: true,
  followingOwnShip: false,
  activeView: "dashboard",
  activeLayer: "local",
  selectedBodyId: 1,
  compareBodyId: 3, // HIP 88323 B default pair comparison
  loading: true,
  error: null,

  navCollapsed: readBoolPref("relic.ui.navCollapsed", false),
  inspectorOpen: readBoolPref("relic.ui.inspectorOpen", true),
  settingsOpen: false,
  settingsTab: "appearance",
  signInModalOpen: false,
  uiScale: (() => {
    try {
      const raw = window.localStorage.getItem("relic.ui.scale");
      const n = raw ? Number(raw) : 1;
      if (Number.isFinite(n) && n >= 0.7 && n <= 1.35) return n;
    } catch {
      // ignore
    }
    return 1;
  })(),
  activeCommsRoomId: "channel:colony-ops",
  activeCommsPeerId: null,
  commsUnreadCount: 0,
  commsRealtimeNonce: 0,
  relicChatEntries: initialRelicEntries(),

  epochUtcS: Math.floor(Date.now() / 1000),
  isPlaying: true,
  timeDirection: 1,
  speedPresetId: "live",
  projectionMode: "compressed",
  cameraMode: "isometric",
  showDropStems: true,
  showThermalVelocity: false,
  showLabels: true,
  showGrid: true,
  gridOpacity: 0.55,
  focusRequest: { preset: "whole_system", nonce: 0 },

  loadSnapshot: async (layer) => {
    set({ loading: true, error: null });
    try {
      const [snap, jStatus, catalog, authStatus, aiCoreStatus, liveTelemetry] =
        await Promise.all([
          getSystemSnapshot(layer),
          getJournalStatus(),
          getTrailblazersCatalog(),
          getAuthStatus(),
          getAiCoreStatus(),
          getLiveTelemetry(),
        ]);
      set((s) => ({
        snapshot: snap,
        catalog,
        journalStatus: jStatus,
        authStatus,
        aiCoreStatus,
        liveTelemetry,
        activeLayer: snap.activeLayer,
        activeView:
          s.activeView === "relic" && !(aiCoreStatus.enabled || snap.aiCoreEnabled)
            ? "map3d"
            : s.activeView,
        loading: false,
      }));
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  refreshJournalStatus: async () => {
    try {
      const [snap, jStatus, authStatus, aiCoreStatus] = await Promise.all([
        getSystemSnapshot(get().activeLayer),
        getJournalStatus(),
        getAuthStatus(),
        getAiCoreStatus(),
      ]);
      set((s) => ({
        snapshot: snap,
        journalStatus: jStatus,
        authStatus,
        aiCoreStatus,
        activeView:
          s.activeView === "relic" && !(aiCoreStatus.enabled || snap.aiCoreEnabled)
            ? "map3d"
            : s.activeView,
      }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  triggerJournalRescan: async (fullReset = false) => {
    try {
      const jStatus = await importLocalJournals(fullReset);
      const snap = await getSystemSnapshot(get().activeLayer);
      set({ snapshot: snap, journalStatus: jStatus, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  updateJournalPath: async (path) => {
    try {
      const jStatus = await setJournalPath(path);
      const snap = await getSystemSnapshot(get().activeLayer);
      set({ snapshot: snap, journalStatus: jStatus, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  setActiveView: (view) => {
    if (view === "settings") {
      set({ settingsOpen: true });
      return;
    }
    set((s) => ({
      activeView: view,
      settingsOpen: false,
      commsUnreadCount: view === "comms" ? 0 : s.commsUnreadCount,
    }));
  },

  incrementCommsUnread: () =>
    set((s) => ({ commsUnreadCount: Math.min(99, s.commsUnreadCount + 1) })),
  clearCommsUnread: () => set({ commsUnreadCount: 0 }),
  bumpCommsRealtime: () =>
    set((s) => ({ commsRealtimeNonce: s.commsRealtimeNonce + 1 })),

  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  openSettingsTab: (tab) => set({ settingsOpen: true, settingsTab: tab }),
  toggleSettingsOpen: () => set((s) => ({ settingsOpen: !s.settingsOpen })),
  setSignInModalOpen: (open) => set({ signInModalOpen: open }),

  setActiveLayer: async (layer) => {
    set({ activeLayer: layer });
    try {
      await persistActiveLayer(layer);
      const snap = await getSystemSnapshot(layer);
      set({ snapshot: snap, activeLayer: snap.activeLayer });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  setSelectedBodyId: (bodyId) => set({ selectedBodyId: bodyId }),
  setCompareBodyId: (bodyId) => set({ compareBodyId: bodyId }),
  toggleNavCollapsed: () =>
    set((s) => {
      const next = !s.navCollapsed;
      writeBoolPref("relic.ui.navCollapsed", next);
      return { navCollapsed: next };
    }),
  toggleInspectorOpen: () =>
    set((s) => {
      const next = !s.inspectorOpen;
      writeBoolPref("relic.ui.inspectorOpen", next);
      return { inspectorOpen: next };
    }),
  setUiScale: (scale) => {
    const clamped = Math.round(Math.min(1.25, Math.max(0.75, scale)) * 100) / 100;
    try {
      window.localStorage.setItem("relic.ui.scale", String(clamped));
    } catch {
      // ignore
    }
    set({ uiScale: clamped });
  },
  stepUiScale: (delta) =>
    set((s) => {
      const steps = [0.75, 0.85, 0.9, 1, 1.1, 1.25];
      let idx = steps.findIndex((v) => Math.abs(v - s.uiScale) < 0.02);
      if (idx === -1) {
        idx = steps.reduce(
          (best, v, i) =>
            Math.abs(v - s.uiScale) < Math.abs(steps[best] - s.uiScale) ? i : best,
          3
        );
      }
      const next = steps[Math.min(steps.length - 1, Math.max(0, idx + delta))];
      try {
        window.localStorage.setItem("relic.ui.scale", String(next));
      } catch {
        // ignore
      }
      return { uiScale: next };
    }),
  setAiCoreStatus: (aiCoreStatus) =>
    set((s) => ({
      aiCoreStatus,
      snapshot: s.snapshot
        ? { ...s.snapshot, aiCoreEnabled: aiCoreStatus.enabled }
        : s.snapshot,
      activeView:
        s.activeView === "relic" && !aiCoreStatus.enabled ? "map3d" : s.activeView,
    })),
  appendRelicChatEntry: (entry) =>
    set((s) => ({ relicChatEntries: [...s.relicChatEntries, entry] })),
  setRelicChatEntryRating: (entryId, rating) =>
    set((s) => ({
      relicChatEntries: s.relicChatEntries.map((e) =>
        e.id === entryId ? { ...e, rating } : e
      ),
    })),
  clearRelicChatEntries: () => set({ relicChatEntries: initialRelicEntries() }),
  setActiveCommsRoom: (roomId, peerId = null) =>
    set({ activeCommsRoomId: roomId, activeCommsPeerId: peerId }),
  openDirectMessage: (peerUserId) =>
    set((s) => {
      const myId = s.snapshot?.activeProfile?.userId ?? "local:default";
      const pair = [myId, peerUserId].sort();
      return {
        activeView: "comms",
        activeCommsRoomId: `dm:${pair[0]}__${pair[1]}`,
        activeCommsPeerId: peerUserId,
      };
    }),

  getThermalMode: () => {
    const state = get();
    if (state.error) return "thermal_alert";
    return state.activeLayer === "global" ? "sync_lock" : "standby";
  },

  setEpochUtcS: (epochUtcS) => set({ epochUtcS }),

  advanceEpoch: (deltaRealSec) => {
    const state = get();
    if (!state.isPlaying) return;
    const preset =
      TIME_SPEED_PRESETS.find((p) => p.id === state.speedPresetId) ??
      TIME_SPEED_PRESETS[0];
    set({
      epochUtcS:
        state.epochUtcS +
        deltaRealSec * preset.secondsPerSecond * state.timeDirection,
    });
  },

  syncEpochNow: () =>
    set({
      epochUtcS: Date.now() / 1000,
      speedPresetId: "live",
      timeDirection: 1,
      isPlaying: true,
    }),

  setIsPlaying: (isPlaying) => set({ isPlaying }),
  togglePlaying: () => set((s) => ({ isPlaying: !s.isPlaying })),
  setTimeDirection: (timeDirection) => set({ timeDirection }),
  setSpeedPresetId: (speedPresetId) => set({ speedPresetId }),
  setProjectionMode: (projectionMode) => set({ projectionMode }),
  setCameraMode: (cameraMode) => set({ cameraMode }),
  setShowDropStems: (showDropStems) => set({ showDropStems }),
  setShowThermalVelocity: (showThermalVelocity) =>
    set({ showThermalVelocity }),
  setShowLabels: (showLabels) => set({ showLabels }),
  setShowGrid: (showGrid) => set({ showGrid }),
  setShowPilots: (showPilots) => set({ showPilots }),
  setFollowingOwnShip: (followingOwnShip) => set({ followingOwnShip }),
  setLiveTelemetry: (liveTelemetry) => set({ liveTelemetry }),
  setTelemetryPrivacy: async (mode) => {
    const updated = await ipcSetTelemetryPrivacy(mode);
    set({ liveTelemetry: updated });
  },
  syncLivePresence: async () => {
    try {
      const updated = await ipcSyncLivePresence();
      set({ liveTelemetry: updated });
    } catch {
      // ignore transient network errors during background presence sync
    }
  },
  setGridOpacity: (gridOpacity) =>
    set({ gridOpacity: Math.max(0, Math.min(1, gridOpacity)) }),
  requestCameraFocus: (preset, bodyId) =>
    set((s) => ({
      selectedBodyId: bodyId ?? s.selectedBodyId,
      followingOwnShip: preset === "my_ship",
      focusRequest: { preset, bodyId, nonce: s.focusRequest.nonce + 1 },
    })),
}));
