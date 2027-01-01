import { create } from "zustand";
import {
  dismissFirstRunGuide,
  isFirstRunGuideDismissed,
  resetFirstRunGuideDismissed,
} from "../components/shell/FirstRunGuideCard";
import {
  getAiCoreStatus,
  getAuthStatus,
  getJournalStatus,
  getLiveTelemetry,
  getSystemSnapshot,
  getTrailblazersCatalog,
  importLocalJournals,
  persistActiveLayer,
  setActiveSystem,
  setJournalPath,
  setTelemetryPrivacy as ipcSetTelemetryPrivacy,
  syncGlobalState as ipcSyncGlobalState,
  syncLivePresence as ipcSyncLivePresence,
  type SystemImportProgressEvent,
} from "../lib/ipc";
import type { TrailblazersCatalog } from "../lib/trailblazers/planner";
import {
  HIP_88323_ADDRESS as PLANNED_NAMES_HIP,
  sanitizePlannedName,
  type AssetPlannedName,
} from "../lib/construction/plannedNames";
import {
  deletePlannedName as persistDeletePlannedName,
  listPlannedNames,
  upsertPlannedName as persistUpsertPlannedName,
} from "../lib/construction/plannedNamesStorage";
import { IS_AI_CORE_BUILD } from "../lib/buildFlags";
import { redirectViewForAiState, resolveAiEnabled } from "../lib/ai/zeroAiMode";
import { applyPageSubTab } from "../lib/bridge/controlBridge";
import {
  createNavHistory,
  loadNavHistoryPrefs,
  pushNavHistory,
  stepNavHistoryBack,
  stepNavHistoryForward,
  type NavHistoryState,
} from "../lib/shell/navigationHistory";
import {
  peekPersistedSubTab,
  setPersistedSubTab,
} from "../lib/shell/subTabMemory";
import {
  clearPersistedChatEntries,
  loadPersistedChatEntries,
  savePersistedChatEntries,
} from "../lib/relic/conversationMemory";
import type {
  OnlinePresenceMember,
  RealtimeConnectionState,
  TypingIndicatorEvent,
} from "../lib/comms/realtime";
import type {
  AiCoreStatus,
  AuthStatusBundle,
  DataLayer,
  DisplayInfo,
  DisplayProfile,
  FusionThermalMode,
  JournalStatus,
  LiveTelemetrySnapshot,
  NavSection,
  RelicChatEntry,
  RelicTurnRating,
  SystemSnapshot,
  TelemetryPrivacyMode,
} from "../lib/types";
import {
  clampUiZoom,
  loadDisplayProfiles,
  resetAllDisplayProfiles,
  displayProfileKeysForDisplay,
  resetDisplayProfileKeys,
  resolveDisplayProfile,
  saveDisplayProfile,
  stepUiZoom,
  suggestedDisplayProfile,
} from "../lib/uiPrefs";
import {
  applyImportProgress,
  beginTransition,
  endTransition,
  IDLE_SYSTEM_TRANSITION,
  markTransitionPhase,
  TRANSITION_IMPORT_SAFETY_TIMEOUT_MS,
  TRANSITION_SAFETY_TIMEOUT_MS,
  transitionForAddressChange,
  type SystemTransition,
  type SystemTransitionPhase,
} from "../lib/map3d/systemTransition";
import {
  computeEnterBody,
  computeStepUpTarget,
  createInitialMapNavState,
  isMapView,
  savePreferredSystemMap,
  saveZoomOutStepUpPref,
  type MapNavState,
  type PreferredSystemMap,
} from "../lib/galaxy/mapNav";
import type { GalaxyCameraState, GalaxyMapPreset } from "../lib/galaxy/types";
import { useToastStore } from "./toastStore";

export type { SystemTransition, SystemTransitionPhase, MapNavState, PreferredSystemMap };

export interface CommsDrawerTarget {
  roomId: string;
  roomKind: "channel" | "depot" | "dm";
  peerId?: string | null;
  title?: string;
  subtitle?: string;
  draft?: string;
}

export interface SourcingDrawerTarget {
  name: string;
  deficit: number;
  availableDeficits?: Array<{
    name: string;
    deficit: number;
    rewardCredits?: number;
    missionCount?: number;
  }>;
  /** Optional star system name to anchor the LY search radius (e.g. mission turn-in system). */
  referenceSystem?: string | null;
  /** Optional context subtitle shown inside the universal sourcing drawer. */
  contextLabel?: string | null;
}

export interface PlanningFocusRequest {
  bodyId?: number | null;
  slotKind?: "orbital" | "surface" | null;
  marketId?: number | null;
  stationName?: string | null;
  inferredFacilityKey?: string | null;
}

export interface HaulingFocusRequest {
  planId?: string | null;
  marketId?: number | null;
}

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

export interface PlannedNameInput {
  assetKey: string;
  marketId: number | null;
  bodyId: number | null;
  assetKind: string;
  originalName: string;
  plannedName: string;
  excluded?: boolean;
  appliedAt?: string | null;
}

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
  /** Plan 92 Pillar 1: browser-style linear navigation history (Mouse 4 / Mouse 5 / Alt+Arrows). */
  navHistory: NavHistoryState;
  activeLayer: DataLayer;
  selectedBodyId: number | null;
  compareBodyId: number;
  loading: boolean;
  error: string | null;
  /** Plan 37: planned / desired asset names for the active system, keyed by stored asset key. */
  plannedNames: Record<string, AssetPlannedName>;
  plannedNamesSystemAddress: number | null;

  /** Plan 38: 3D map star-system switch transition (separate from the generic loading flag). */
  systemTransition: SystemTransition;

  /** Plan 39: multi-scale map navigation stack (Galaxy -> System -> Body). */
  mapNav: MapNavState;

  /** Plan 79: declarative preset handoff from embeddable <GalaxyMapCard /> to full GalacticMapView. */
  pendingGalaxyPreset: GalaxyMapPreset | null;

  /** Plan 62: opt-in auto-follow of the pilot's in-game star system (OFF by default). */
  autoFollowInGameSystem: boolean;
  /** Plan 62: non-blocking inline status when auto-follow skips or fails a system switch. */
  autoFollowStatus: string | null;
  /** Plan 62: last pilot currentSystemAddress evaluated so manual selection wins until the next jump. */
  lastEvaluatedInGameAddress: number | null;

  // Shell panel visibility & display scale (persisted in localStorage)
  navCollapsed: boolean;
  inspectorOpen: boolean;
  settingsOpen: boolean;
  settingsTab: "appearance" | "audio" | "keybinds" | "general" | "cloud" | "ai" | "baseline" | "diagnostics";
  signInModalOpen: boolean;
  firstRunGuideDismissed: boolean;
  uiScale: number;
  globalUiScale: number;
  currentDisplay: DisplayInfo | null;
  knownDisplays: DisplayInfo[];
  displayProfiles: Record<string, DisplayProfile>;
  activeDisplayProfile: DisplayProfile;
  activeDisplayProfileSaved: boolean;
  /** Stored key the active profile was resolved from (may differ from the current fingerprint via fallback). */
  activeDisplayProfileMatchedKey: string | null;
  activeCommsRoomId: string;
  activeCommsPeerId: string | null;
  commsUnreadCount: number;
  commsUnreadByRoom: Record<string, number>;
  commsRealtimeNonce: number;
  realtimeStatus: RealtimeConnectionState;
  onlinePresenceByUserId: Record<string, OnlinePresenceMember>;
  typingByRoom: Record<string, TypingIndicatorEvent[]>;
  commsDrawer: CommsDrawerTarget | null;
  sourcingDrawer: SourcingDrawerTarget | null;
  pendingPlanningFocus: PlanningFocusRequest | null;
  pendingHaulingFocus: HaulingFocusRequest | null;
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

  loadPlannedNames: (systemAddress?: number) => Promise<void>;
  savePlannedName: (input: PlannedNameInput) => Promise<void>;
  clearPlannedName: (assetKey: string) => Promise<void>;
  markPlannedNameApplied: (assetKey: string, applied: boolean) => Promise<void>;

  loadSnapshot: (layer?: DataLayer) => Promise<void>;
  switchManagedSystem: (
    systemAddress: number,
    options?: { preserveError?: boolean }
  ) => Promise<boolean>;
  setAutoFollowInGameSystem: (enabled: boolean) => void;
  clearAutoFollowStatus: () => void;
  maybeFollowInGameSystem: () => Promise<void>;
  applyAdoptedSnapshot: (snap: SystemSnapshot) => void;
  beginSystemTransition: (
    toAddress: number,
    toName?: string | null,
    fromAddress?: number | null,
    seq?: number
  ) => number;
  markSystemTransitionPhase: (
    seq: number,
    phase: SystemTransitionPhase,
    error?: string | null
  ) => void;
  endSystemTransition: (seq: number) => void;
  updateSystemImportProgress: (ev: SystemImportProgressEvent) => void;
  retrySystemSwitch: () => Promise<boolean>;
  dismissSystemTransition: () => void;
  enterSystemFromGalaxy: (
    systemAddress: number,
    camera?: GalaxyCameraState | null
  ) => Promise<boolean>;
  enterBodyFromSystem: (bodyId: number) => void;
  stepUpMapScale: () => boolean;
  setLastGalaxyCamera: (camera: GalaxyCameraState | null) => void;
  setPreferredSystemMap: (view: PreferredSystemMap) => void;
  setZoomOutStepUpEnabled: (enabled: boolean) => void;
  refreshJournalStatus: () => Promise<void>;
  triggerJournalRescan: (fullReset?: boolean) => Promise<void>;
  updateJournalPath: (path: string) => Promise<void>;
  setActiveView: (view: NavSection) => void;
  navigateBack: () => boolean;
  navigateForward: () => boolean;
  recordSubTabHistory: (view: NavSection, subTab: string) => void;
  setSettingsOpen: (open: boolean) => void;
  setSettingsTab: (
    tab: "appearance" | "audio" | "keybinds" | "general" | "cloud" | "ai" | "baseline" | "diagnostics"
  ) => void;
  openSettingsTab: (
    tab: "appearance" | "audio" | "keybinds" | "general" | "cloud" | "ai" | "baseline" | "diagnostics"
  ) => void;
  toggleSettingsOpen: () => void;
  setSignInModalOpen: (open: boolean) => void;
  dismissFirstRunGuideCard: () => void;
  reopenFirstRunGuideCard: () => void;
  setActiveLayer: (layer: DataLayer) => Promise<void>;
  setSelectedBodyId: (bodyId: number | null) => void;
  setCompareBodyId: (bodyId: number) => void;
  toggleNavCollapsed: () => void;
  toggleInspectorOpen: () => void;
  setUiScale: (scale: number) => void;
  stepUiScale: (delta: -1 | 1) => void;
  setCurrentDisplay: (display: DisplayInfo | null) => void;
  setKnownDisplays: (displays: DisplayInfo[]) => void;
  updateCurrentDisplayProfile: (patch: Partial<DisplayProfile>) => void;
  resetCurrentDisplayProfile: () => void;
  resetDisplayProfileByKey: (fingerprint: string) => void;
  resetAllDisplays: () => void;
  setAiCoreStatus: (status: AiCoreStatus) => void;
  appendRelicChatEntry: (entry: RelicChatEntry) => void;
  setRelicChatEntryRating: (entryId: string, rating: RelicTurnRating) => void;
  clearRelicChatEntries: () => void;
  setActiveCommsRoom: (roomId: string, peerId?: string | null) => void;
  incrementCommsUnread: (roomId?: string) => void;
  clearCommsUnread: (roomId?: string) => void;
  bumpCommsRealtime: () => void;
  setRealtimeStatus: (status: RealtimeConnectionState) => void;
  setOnlinePresence: (members: OnlinePresenceMember[]) => void;
  recordTypingIndicator: (ev: TypingIndicatorEvent) => void;
  pruneExpiredTyping: (nowMs?: number) => void;
  resetSocialRuntimeState: () => void;
  openDirectMessage: (peerUserId: string) => void;
  openCommsDrawer: (target: CommsDrawerTarget) => void;
  closeCommsDrawer: () => void;
  openDirectMessageInDrawer: (peerUserId: string, peerCmdrName?: string | null) => void;
  openSourcingDrawer: (target: SourcingDrawerTarget) => void;
  closeSourcingDrawer: () => void;
  openPlanningWithFocus: (focus?: PlanningFocusRequest) => void;
  consumePlanningFocus: () => PlanningFocusRequest | null;
  openHaulingWithFocus: (focus?: HaulingFocusRequest) => void;
  consumeHaulingFocus: () => HaulingFocusRequest | null;
  openGalaxyWithPreset: (preset: GalaxyMapPreset) => void;
  consumeGalaxyPreset: () => GalaxyMapPreset | null;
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

export const AUTO_FOLLOW_SYSTEM_PREF_KEY = "airelic.navigation.autoFollowSystem.v1";

let activeSwitchSeq = 0;
let transitionSafetyTimer: ReturnType<typeof setTimeout> | null = null;

function clearTransitionSafetyTimer(): void {
  if (transitionSafetyTimer !== null) {
    clearTimeout(transitionSafetyTimer);
    transitionSafetyTimer = null;
  }
}

function resolveManagedSystemName(
  snap: SystemSnapshot | null,
  systemAddress: number
): string | null {
  if (snap?.systemAddress === systemAddress) return snap.systemName;
  return (
    snap?.managedSystems?.find((m) => m.systemAddress === systemAddress)?.name ??
    null
  );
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

/** Plan 27: restores the locally saved Relic chat (if any) so it survives a reload. */
function restoredRelicEntries(): RelicChatEntry[] {
  const saved = loadPersistedChatEntries();
  if (!saved || saved.length === 0) return initialRelicEntries();
  return saved as RelicChatEntry[];
}

function initialRelicEntries(): RelicChatEntry[] {
  return [
    {
      id: "boot",
      role: "relic",
      text: "Nadir (NDR-11) Containment Core online. Local transcripts stay on this machine. All 10 sandbox tools are ready.",
      modeTag: "CONTAINMENT",
      ts: new Date().toISOString().slice(11, 19),
    },
  ];
}

let plannedNamesSeq = 0;

export const useAppStore = create<AppStoreState>((set, get) => ({
  snapshot: null,
  plannedNames: {},
  plannedNamesSystemAddress: null,
  catalog: null,
  journalStatus: null,
  authStatus: null,
  aiCoreStatus: null,
  liveTelemetry: null,
  showPilots: true,
  followingOwnShip: false,
  activeView: "dashboard",
  navHistory: createNavHistory("dashboard", null),
  activeLayer: "local",
  selectedBodyId: 1,
  compareBodyId: 3, // HIP 88323 B default pair comparison
  loading: true,
  error: null,
  systemTransition: IDLE_SYSTEM_TRANSITION,
  mapNav: createInitialMapNavState(),
  pendingGalaxyPreset: null,
  autoFollowInGameSystem: readBoolPref(AUTO_FOLLOW_SYSTEM_PREF_KEY, false),
  autoFollowStatus: null,
  lastEvaluatedInGameAddress: null,

  navCollapsed: readBoolPref("relic.ui.navCollapsed", false),
  inspectorOpen: readBoolPref("relic.ui.inspectorOpen", true),
  settingsOpen: false,
  settingsTab: "appearance",
  signInModalOpen: false,
  firstRunGuideDismissed: isFirstRunGuideDismissed(),
  ...(() => {
    let savedGlobal = 1;
    try {
      const raw = window.localStorage.getItem("relic.ui.scale");
      const n = raw ? Number(raw) : 1;
      if (Number.isFinite(n) && n >= 0.7 && n <= 2.05) {
        savedGlobal = clampUiZoom(n);
      }
    } catch {
      // ignore
    }
    const profiles =
      typeof window !== "undefined" ? loadDisplayProfiles() : {};
    const initialProfile = suggestedDisplayProfile(null, savedGlobal);
    return {
      uiScale: savedGlobal,
      globalUiScale: savedGlobal,
      currentDisplay: null as DisplayInfo | null,
      knownDisplays: [] as DisplayInfo[],
      displayProfiles: profiles,
      activeDisplayProfile: initialProfile,
      activeDisplayProfileSaved: false,
      activeDisplayProfileMatchedKey: null as string | null,
    };
  })(),
  activeCommsRoomId: "channel:colony-ops",
  activeCommsPeerId: null,
  commsUnreadCount: 0,
  commsUnreadByRoom: {},
  commsRealtimeNonce: 0,
  realtimeStatus: "disconnected",
  onlinePresenceByUserId: {},
  typingByRoom: {},
  commsDrawer: null,
  sourcingDrawer: null,
  pendingPlanningFocus: null,
  pendingHaulingFocus: null,
  relicChatEntries: restoredRelicEntries(),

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


  loadPlannedNames: async (systemAddress) => {
    const addr =
      systemAddress ?? get().snapshot?.systemAddress ?? PLANNED_NAMES_HIP;
    const seq = ++plannedNamesSeq;
    try {
      const rows = await listPlannedNames(addr);
      if (seq !== plannedNamesSeq) return;
      const active = get().snapshot?.systemAddress ?? PLANNED_NAMES_HIP;
      if (active !== addr) return;
      const map: Record<string, AssetPlannedName> = {};
      for (const r of rows) {
        if (r.systemAddress === addr) map[r.assetKey] = r;
      }
      set({ plannedNames: map, plannedNamesSystemAddress: addr });
    } catch {
      if (seq !== plannedNamesSeq) return;
      set({ plannedNames: {}, plannedNamesSystemAddress: addr });
    }
  },

  savePlannedName: async (input) => {
    const clean = sanitizePlannedName(input.plannedName);
    if (!clean) return;
    const addr = get().snapshot?.systemAddress ?? PLANNED_NAMES_HIP;
    const prev = get().plannedNames[input.assetKey];
    const entry: AssetPlannedName = {
      systemAddress: addr,
      assetKey: input.assetKey,
      marketId: input.marketId,
      bodyId: input.bodyId,
      assetKind: input.assetKind,
      originalName: input.originalName,
      plannedName: clean,
      excluded: input.excluded ?? prev?.excluded ?? false,
      appliedAt: input.appliedAt === undefined ? null : input.appliedAt,
      updatedAt: new Date().toISOString(),
    };
    try {
      const saved = await persistUpsertPlannedName(entry);
      if ((get().snapshot?.systemAddress ?? PLANNED_NAMES_HIP) !== addr) return;
      set((s) => ({ plannedNames: { ...s.plannedNames, [saved.assetKey]: saved } }));
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  clearPlannedName: async (assetKey) => {
    const addr = get().snapshot?.systemAddress ?? PLANNED_NAMES_HIP;
    try {
      await persistDeletePlannedName(addr, assetKey);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return;
    }
    set((s) => {
      const next = { ...s.plannedNames };
      delete next[assetKey];
      return { plannedNames: next };
    });
  },

  markPlannedNameApplied: async (assetKey, applied) => {
    const addr = get().snapshot?.systemAddress ?? PLANNED_NAMES_HIP;
    const row = get().plannedNames[assetKey];
    if (!row || row.systemAddress !== addr) return;
    if (applied === !!row.appliedAt) return;
    const next: AssetPlannedName = {
      ...row,
      appliedAt: applied ? new Date().toISOString() : null,
    };
    try {
      const saved = await persistUpsertPlannedName(next);
      if ((get().snapshot?.systemAddress ?? PLANNED_NAMES_HIP) !== addr) return;
      set((s) => ({ plannedNames: { ...s.plannedNames, [assetKey]: saved } }));
    } catch {
      // applied state is derived from names; persistence is best-effort
    }
  },

  loadSnapshot: async (layer) => {
    const seqBefore = activeSwitchSeq;
    set({ loading: true, error: null });
    try {
      const [snap, jStatus, catalog, authStatus, aiCoreStatus, liveTelemetry] =
        await Promise.all([
          getSystemSnapshot(layer),
          getJournalStatus(),
          getTrailblazersCatalog(),
          getAuthStatus(),
          IS_AI_CORE_BUILD ? getAiCoreStatus() : Promise.resolve(null),
          getLiveTelemetry(),
        ]);
      set((s) => {
        const staleSnapshot =
          seqBefore !== activeSwitchSeq ||
          (s.snapshot != null && snap.systemAddress !== s.snapshot.systemAddress);
        const nextSnap = staleSnapshot ? s.snapshot : snap;
        if (staleSnapshot) {
          return {
            snapshot: nextSnap,
            catalog,
            journalStatus: jStatus,
            authStatus,
            aiCoreStatus,
            liveTelemetry,
            activeView: redirectViewForAiState(
              s.activeView,
              resolveAiEnabled({ aiCoreStatus, snapshot: nextSnap })
            ),
            loading: false,
          };
        }
        const physical = snap.bodies.filter((b) => b.bodyType !== "Barycentre");
        const hasSelected =
          s.selectedBodyId != null &&
          physical.some((b) => b.bodyId === s.selectedBodyId);
        const nextSelected = hasSelected
          ? s.selectedBodyId
          : (physical[0]?.bodyId ?? null);
        const hasCompare = physical.some((b) => b.bodyId === s.compareBodyId);
        const nextCompare = hasCompare
          ? s.compareBodyId
          : (physical[1]?.bodyId ?? physical[0]?.bodyId ?? 1);
        return {
          snapshot: snap,
          catalog,
          journalStatus: jStatus,
          authStatus,
          aiCoreStatus,
          liveTelemetry,
          activeLayer: snap.activeLayer,
          selectedBodyId: nextSelected,
          compareBodyId: nextCompare,
          activeView: redirectViewForAiState(
            s.activeView,
            resolveAiEnabled({ aiCoreStatus, snapshot: snap })
          ),
          loading: false,
        };
      });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  switchManagedSystem: async (systemAddress, options) => {
    const preserveError = Boolean(options?.preserveError);
    const seq = ++activeSwitchSeq;
    const before = get().snapshot;
    const fromAddress = before?.systemAddress ?? null;
    // Plan 38: reselecting the already-active system shows no transition.
    if (fromAddress !== systemAddress) {
      get().beginSystemTransition(
        systemAddress,
        resolveManagedSystemName(before, systemAddress),
        fromAddress,
        seq
      );
    }
    if (preserveError) {
      set({ loading: true });
    } else {
      set({ loading: true, error: null, autoFollowStatus: null });
    }
    try {
      const snap = await setActiveSystem(systemAddress);
      if (seq !== activeSwitchSeq) return false;
      get().applyAdoptedSnapshot(snap);
      set({ loading: false, autoFollowStatus: null });
      const t = get().systemTransition;
      const importWarning = snap.importWarning?.trim();
      if (importWarning && t.seq === seq && t.toAddress === systemAddress) {
        // Plan 39 F2: the switch succeeded on cached bodies, but the Spansh
        // refresh failed. Show it in SystemSwitchOverlay with Retry / Dismiss.
        // beginSystemTransition is a no-op path when reselecting the active
        // system, so start a transition record if none is open for this seq.
        if (t.phase === "idle") {
          get().beginSystemTransition(systemAddress, snap.systemName, before?.systemAddress ?? null, seq);
        }
        get().markSystemTransitionPhase(seq, "error", importWarning);
      } else if (t.seq === seq && t.phase === "switching") {
        get().markSystemTransitionPhase(seq, "building-scene");
      }
      return true;
    } catch (err) {
      if (seq !== activeSwitchSeq) return false;
      const message = err instanceof Error ? err.message : String(err);
      if (preserveError) {
        set({ loading: false, autoFollowStatus: message });
      } else {
        set({ loading: false, error: message });
      }
      get().markSystemTransitionPhase(seq, "error", message);
      return false;
    }
  },

  setAutoFollowInGameSystem: (enabled) => {
    writeBoolPref(AUTO_FOLLOW_SYSTEM_PREF_KEY, enabled);
    if (!enabled) {
      set({
        autoFollowInGameSystem: false,
        autoFollowStatus: null,
        lastEvaluatedInGameAddress: null,
      });
      return;
    }
    set({
      autoFollowInGameSystem: true,
      autoFollowStatus: null,
      lastEvaluatedInGameAddress: null,
    });
    void get().maybeFollowInGameSystem();
  },

  clearAutoFollowStatus: () => set({ autoFollowStatus: null }),

  maybeFollowInGameSystem: async () => {
    const state = get();
    if (!state.autoFollowInGameSystem) return;
    const snap = state.snapshot;
    if (!snap) return;
    const inGameAddr = snap.pilot?.currentSystemAddress ?? null;
    if (inGameAddr === null) return;
    if (inGameAddr === state.lastEvaluatedInGameAddress) return;

    set({ lastEvaluatedInGameAddress: inGameAddr });

    if (inGameAddr === snap.systemAddress) {
      if (state.autoFollowStatus !== null) {
        set({ autoFollowStatus: null });
      }
      return;
    }

    const managed = (snap.managedSystems ?? []).find(
      (m) => m.systemAddress === inGameAddr
    );
    if (!managed) {
      const name = snap.pilot.currentSystem?.trim() || String(inGameAddr);
      set({ autoFollowStatus: `Current system ${name} is not managed` });
      return;
    }

    if (!managed.hydrated && snap.localOnlyMode) {
      set({ autoFollowStatus: "Not cached · Local-Only Mode" });
      return;
    }

    set({ autoFollowStatus: null });
    await get().switchManagedSystem(inGameAddr, { preserveError: true });
  },

  beginSystemTransition: (toAddress, toName, fromAddress, seq) => {
    const ownedSeq = seq ?? activeSwitchSeq;
    const state = get();
    const next = beginTransition(
      state.systemTransition,
      ownedSeq,
      fromAddress === undefined
        ? (state.snapshot?.systemAddress ?? null)
        : fromAddress,
      toAddress,
      toName ?? resolveManagedSystemName(state.snapshot, toAddress),
      Date.now()
    );
    if (next === state.systemTransition) return next.seq;
    set({ systemTransition: next });
    clearTransitionSafetyTimer();
    transitionSafetyTimer = setTimeout(() => {
      transitionSafetyTimer = null;
      const t = get().systemTransition;
      // Never wedge: if the scene never settled, quietly drop the overlay.
      if (t.seq === next.seq && t.phase !== "idle" && t.phase !== "error") {
        set({ systemTransition: endTransition(t, t.seq) });
      }
    }, TRANSITION_SAFETY_TIMEOUT_MS);
    return next.seq;
  },

  markSystemTransitionPhase: (seq, phase, error = null) => {
    const t = get().systemTransition;
    const next = markTransitionPhase(t, seq, phase, error);
    if (next === t) return;
    if (next.phase === "idle" || next.phase === "error") {
      clearTransitionSafetyTimer();
    }
    set({ systemTransition: next });
  },

  endSystemTransition: (seq) => {
    const t = get().systemTransition;
    const next = endTransition(t, seq);
    if (next === t) return;
    clearTransitionSafetyTimer();
    set({ systemTransition: next });
  },

  updateSystemImportProgress: (ev) => {
    const t = get().systemTransition;
    const next = applyImportProgress(t, ev.systemAddress, ev.phase, ev.message);
    if (next === t) return;
    set({ systemTransition: next });
    if (next.importing) {
      clearTransitionSafetyTimer();
      transitionSafetyTimer = setTimeout(() => {
        transitionSafetyTimer = null;
        const cur = get().systemTransition;
        if (cur.seq === next.seq && cur.phase !== "idle" && cur.phase !== "error") {
          set({ systemTransition: endTransition(cur, cur.seq) });
        }
      }, TRANSITION_IMPORT_SAFETY_TIMEOUT_MS);
    }
  },

  retrySystemSwitch: async () => {
    const t = get().systemTransition;
    if (t.toAddress == null) return false;
    const wasGalaxy = get().activeView === "galaxy";
    const ok = await get().switchManagedSystem(t.toAddress);
    if (ok && wasGalaxy) {
      const preferred = get().mapNav.preferredSystemMap;
      set((s) => ({
        activeView: preferred,
        mapNav: {
          ...s.mapNav,
          enteredFromGalaxy: true,
          drillBodyId: null,
        },
      }));
      if (preferred !== "map3d") {
        const curT = get().systemTransition;
        if (curT.phase !== "idle" && curT.phase !== "error") {
          get().endSystemTransition(curT.seq);
        }
      }
    }
    return ok;
  },

  dismissSystemTransition: () => {
    const t = get().systemTransition;
    if (t.phase === "idle") return;
    clearTransitionSafetyTimer();
    set({ systemTransition: { ...IDLE_SYSTEM_TRANSITION, seq: t.seq } });
  },

  enterSystemFromGalaxy: async (systemAddress, camera) => {
    const state = get();
    const snap = state.snapshot;
    if (camera !== undefined) {
      set((s) => ({ mapNav: { ...s.mapNav, lastGalaxyCamera: camera } }));
    }
    const targetSys = snap?.managedSystems?.find(
      (m) => m.systemAddress === systemAddress
    );
    const isAlreadyActive = snap?.systemAddress === systemAddress;
    // Plan 39 F1: "cached" means hydrated (backed by local bodies). managed_systems.body_count
    // is Spansh search metadata from the Plan 22 bulk import and is > 0 for unhydrated rows.
    const isHydrated = isAlreadyActive || Boolean(targetSys?.hydrated);

    if (snap?.localOnlyMode && !isHydrated) {
      // Plan 39 F8/F9: double-click, list double-click and Enter reach here too,
      // so give visible feedback instead of failing silently.
      useToastStore.getState().pushSimpleToast({
        severity: "warning",
        title: "Not cached · Local-Only Mode",
        detail: (targetSys?.name ?? "This system") + " has no bodies cached locally. Turn off Local-Only Mode to import it from Spansh.",
        dedupeKey: "galaxy-local-only-uncached:" + systemAddress,
      });
      return false;
    }

    const preferred = get().mapNav.preferredSystemMap;
    if (isAlreadyActive) {
      set((s) => ({
        activeView: preferred,
        mapNav: {
          ...s.mapNav,
          enteredFromGalaxy: true,
          drillBodyId: null,
        },
      }));
      return true;
    }

    const ok = await get().switchManagedSystem(systemAddress);
    if (!ok) {
      return false;
    }
    set((s) => ({
      activeView: preferred,
      mapNav: {
        ...s.mapNav,
        enteredFromGalaxy: true,
        drillBodyId: null,
      },
    }));
    if (preferred !== "map3d") {
      const curT = get().systemTransition;
      // Keep a cached-fallback import warning (F2) visible with Retry.
      if (curT.phase !== "idle" && curT.phase !== "error") {
        get().endSystemTransition(curT.seq);
      }
    }
    return true;
  },

  enterBodyFromSystem: (bodyId) => {
    set((s) => {
      const { nextView, nextMapNav } = computeEnterBody(
        bodyId,
        s.activeView,
        s.mapNav
      );
      if (nextMapNav.preferredSystemMap !== s.mapNav.preferredSystemMap) {
        savePreferredSystemMap(nextMapNav.preferredSystemMap);
      }
      return {
        selectedBodyId: bodyId,
        activeView: nextView,
        settingsOpen: false,
        mapNav: nextMapNav,
      };
    });
  },

  stepUpMapScale: () => {
    const s = get();
    const step = computeStepUpTarget(s.activeView, s.mapNav);
    if (!step) return false;
    // Plan 39 F3: Body -> System (3D Map) keeps the drilled body selected and
    // camera-focused. The 3D Map remounts and frames from focusRequest.
    // Read the body before computeStepUpTarget clears drillBodyId.
    const stepUpBodyId =
      s.activeView === "planetary" && step.nextView === "map3d"
        ? (s.selectedBodyId ?? s.mapNav.drillBodyId)
        : null;
    if (stepUpBodyId != null) {
      set({
        activeView: step.nextView,
        settingsOpen: false,
        mapNav: step.nextMapNav,
        selectedBodyId: stepUpBodyId,
        focusRequest: {
          preset: "selected_body",
          bodyId: stepUpBodyId,
          nonce: s.focusRequest.nonce + 1,
        },
      });
      return true;
    }
    set({
      activeView: step.nextView,
      settingsOpen: false,
      mapNav: step.nextMapNav,
    });
    return true;
  },

  setLastGalaxyCamera: (camera) =>
    set((s) => ({ mapNav: { ...s.mapNav, lastGalaxyCamera: camera } })),

  setPreferredSystemMap: (view) => {
    savePreferredSystemMap(view);
    set((s) => ({ mapNav: { ...s.mapNav, preferredSystemMap: view } }));
  },

  setZoomOutStepUpEnabled: (enabled) => {
    saveZoomOutStepUpPref(enabled);
    set((s) => ({ mapNav: { ...s.mapNav, zoomOutStepUpEnabled: enabled } }));
  },

  applyAdoptedSnapshot: (snap) => {
    const physical = snap.bodies.filter((b) => b.bodyType !== "Barycentre");
    const firstBodyId = physical[0]?.bodyId ?? null;
    const secondBodyId = physical[1]?.bodyId ?? firstBodyId ?? 1;
    const previousAddress = get().snapshot?.systemAddress ?? null;
    set((s) => ({
      snapshot: snap,
      activeLayer: snap.activeLayer,
      selectedBodyId: firstBodyId,
      compareBodyId: secondBodyId,
      followingOwnShip: false,
      focusRequest: {
        preset: "whole_system",
        nonce: s.focusRequest.nonce + 1,
      },
      error: null,
    }));
    // Plan 38: cover address changes from adoption/import paths and finish the
    // switching -> building-scene step for store-driven switches.
    const adopted = transitionForAddressChange(
      get().systemTransition,
      activeSwitchSeq,
      previousAddress,
      snap.systemAddress,
      snap.systemName,
      Date.now()
    );
    if (adopted) {
      const wasIdle = get().systemTransition.phase === "idle";
      set({ systemTransition: adopted });
      if (wasIdle) {
        clearTransitionSafetyTimer();
        transitionSafetyTimer = setTimeout(() => {
          transitionSafetyTimer = null;
          const t = get().systemTransition;
          if (
            t.seq === adopted.seq &&
            t.phase !== "idle" &&
            t.phase !== "error"
          ) {
            set({ systemTransition: endTransition(t, t.seq) });
          }
        }, TRANSITION_SAFETY_TIMEOUT_MS);
      }
    }
  },
  refreshJournalStatus: async () => {
    const seqBefore = activeSwitchSeq;
    try {
      const [snap, jStatus, authStatus, aiCoreStatus] = await Promise.all([
        getSystemSnapshot(get().activeLayer),
        getJournalStatus(),
        getAuthStatus(),
        IS_AI_CORE_BUILD ? getAiCoreStatus() : Promise.resolve(null),
      ]);
      let droppedSnapshot = seqBefore !== activeSwitchSeq;
      set((s) => {
        const keepCurrent =
          s.snapshot != null && snap.systemAddress !== s.snapshot.systemAddress;
        const staleSnapshot = droppedSnapshot || keepCurrent;
        droppedSnapshot = staleSnapshot;
        const nextSnap = staleSnapshot ? s.snapshot : snap;
        return {
          snapshot: nextSnap,
          journalStatus: jStatus,
          authStatus,
          aiCoreStatus,
          activeView: redirectViewForAiState(
            s.activeView,
            resolveAiEnabled({ aiCoreStatus, snapshot: nextSnap })
          ),
        };
      });
      if (!droppedSnapshot) {
        await get().maybeFollowInGameSystem();
      }
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  triggerJournalRescan: async (fullReset = false) => {
    const seqBefore = activeSwitchSeq;
    try {
      const jStatus = await importLocalJournals(fullReset);
      const snap = await getSystemSnapshot(get().activeLayer);
      set((s) => {
        const staleSnapshot =
          seqBefore !== activeSwitchSeq ||
          (s.snapshot != null && snap.systemAddress !== s.snapshot.systemAddress);
        return {
          snapshot: staleSnapshot ? s.snapshot : snap,
          journalStatus: jStatus,
          error: null,
        };
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  updateJournalPath: async (path) => {
    const seqBefore = activeSwitchSeq;
    try {
      const jStatus = await setJournalPath(path);
      const snap = await getSystemSnapshot(get().activeLayer);
      set((s) => {
        const staleSnapshot =
          seqBefore !== activeSwitchSeq ||
          (s.snapshot != null && snap.systemAddress !== s.snapshot.systemAddress);
        return {
          snapshot: staleSnapshot ? s.snapshot : snap,
          journalStatus: jStatus,
          error: null,
        };
      });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
    }
  },

  setActiveView: (view) => {
    if (view === "settings") {
      set({ settingsOpen: true });
      return;
    }
    set((s) => {
      // Plan 35 M35.1: the Nadir tab cannot be opened while Zero-AI Mode is active
      const target = redirectViewForAiState(
        view,
        resolveAiEnabled({ aiCoreStatus: s.aiCoreStatus, snapshot: s.snapshot })
      );
      let nextMapNav = s.mapNav;
      if (target === "map3d" || target === "orrery2d") {
        if (s.mapNav.preferredSystemMap !== target) {
          savePreferredSystemMap(target);
          nextMapNav = { ...s.mapNav, preferredSystemMap: target };
        }
      } else if (!isMapView(target)) {
        if (s.mapNav.enteredFromGalaxy || s.mapNav.drillBodyId !== null) {
          nextMapNav = {
            ...s.mapNav,
            enteredFromGalaxy: false,
            drillBodyId: null,
          };
        }
      }
      const nextSourcingDrawer =
        target !== s.activeView ? null : s.sourcingDrawer;
      const nextHistory = pushNavHistory(
        s.navHistory,
        {
          view: target,
          subTab: peekPersistedSubTab(target),
          commsRoomId: target === "comms" ? s.activeCommsRoomId : null,
        },
        loadNavHistoryPrefs().scope
      );
      if (target !== "comms") {
        return {
          activeView: target,
          navHistory: nextHistory,
          settingsOpen: false,
          mapNav: nextMapNav,
          sourcingDrawer: nextSourcingDrawer,
        };
      }
      const nextByRoom = { ...s.commsUnreadByRoom };
      if (s.activeCommsRoomId) {
        delete nextByRoom[s.activeCommsRoomId];
      }
      const total = Math.min(
        99,
        Object.values(nextByRoom).reduce((acc, n) => acc + n, 0)
      );
      return {
        activeView: target,
        navHistory: nextHistory,
        settingsOpen: false,
        sourcingDrawer: nextSourcingDrawer,
        mapNav: nextMapNav,
        commsUnreadByRoom: nextByRoom,
        commsUnreadCount: total,
      };
    });
  },

  recordSubTabHistory: (view, subTab) => {
    set((s) => {
      if (s.activeView !== view) return {};
      const nextHistory = pushNavHistory(
        s.navHistory,
        {
          view,
          subTab,
          commsRoomId: view === "comms" ? s.activeCommsRoomId : null,
        },
        loadNavHistoryPrefs().scope
      );
      if (nextHistory === s.navHistory) return {};
      return { navHistory: nextHistory };
    });
  },

  navigateBack: () => {
    const cur = get();
    if (cur.settingsOpen) {
      set({ settingsOpen: false });
      return true;
    }
    const aiEnabled = resolveAiEnabled({
      aiCoreStatus: cur.aiCoreStatus,
      snapshot: cur.snapshot,
    });
    const { nextState, target } = stepNavHistoryBack(
      cur.navHistory,
      (entry) => entry.view !== "relic" || aiEnabled
    );
    if (!target) return false;
    const restoredView = redirectViewForAiState(target.view, aiEnabled);
    if (target.subTab) {
      setPersistedSubTab(restoredView, target.subTab, { silent: true });
    }
    set((s) => ({
      activeView: restoredView,
      navHistory: nextState,
      settingsOpen: false,
      sourcingDrawer: restoredView !== s.activeView ? null : s.sourcingDrawer,
      ...(restoredView === "comms" && target.commsRoomId
        ? { activeCommsRoomId: target.commsRoomId }
        : {}),
    }));
    if (target.subTab) {
      const subTab = target.subTab;
      if (!applyPageSubTab(restoredView, subTab) && typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          applyPageSubTab(restoredView, subTab);
        });
      }
    }
    return true;
  },

  navigateForward: () => {
    const cur = get();
    if (cur.settingsOpen) return false;
    const aiEnabled = resolveAiEnabled({
      aiCoreStatus: cur.aiCoreStatus,
      snapshot: cur.snapshot,
    });
    const { nextState, target } = stepNavHistoryForward(
      cur.navHistory,
      (entry) => entry.view !== "relic" || aiEnabled
    );
    if (!target) return false;
    const restoredView = redirectViewForAiState(target.view, aiEnabled);
    if (target.subTab) {
      setPersistedSubTab(restoredView, target.subTab, { silent: true });
    }
    set((s) => ({
      activeView: restoredView,
      navHistory: nextState,
      settingsOpen: false,
      sourcingDrawer: restoredView !== s.activeView ? null : s.sourcingDrawer,
      ...(restoredView === "comms" && target.commsRoomId
        ? { activeCommsRoomId: target.commsRoomId }
        : {}),
    }));
    if (target.subTab) {
      const subTab = target.subTab;
      if (!applyPageSubTab(restoredView, subTab) && typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          applyPageSubTab(restoredView, subTab);
        });
      }
    }
    return true;
  },

  incrementCommsUnread: (roomId) =>
    set((s) => {
      const nextByRoom = { ...s.commsUnreadByRoom };
      const key = roomId || "__global__";
      nextByRoom[key] = Math.min(99, (nextByRoom[key] ?? 0) + 1);
      const total = Math.min(
        99,
        Object.values(nextByRoom).reduce((acc, n) => acc + n, 0)
      );
      return {
        commsUnreadCount: total,
        commsUnreadByRoom: nextByRoom,
      };
    }),
  clearCommsUnread: (roomId) =>
    set((s) => {
      if (!roomId) return { commsUnreadCount: 0, commsUnreadByRoom: {} };
      const nextByRoom = { ...s.commsUnreadByRoom };
      delete nextByRoom[roomId];
      const total = Math.min(
        99,
        Object.values(nextByRoom).reduce((acc, n) => acc + n, 0)
      );
      return {
        commsUnreadCount: total,
        commsUnreadByRoom: nextByRoom,
      };
    }),
  bumpCommsRealtime: () =>
    set((s) => ({ commsRealtimeNonce: s.commsRealtimeNonce + 1 })),
  setRealtimeStatus: (realtimeStatus) => set({ realtimeStatus }),
  setOnlinePresence: (members) => {
    const next: Record<string, OnlinePresenceMember> = {};
    for (const m of members) {
      next[m.userId] = m;
    }
    set({ onlinePresenceByUserId: next });
  },
  recordTypingIndicator: (ev) =>
    set((s) => {
      const existing = (s.typingByRoom[ev.roomId] ?? []).filter(
        (item) => item.userId !== ev.userId && ev.atMs - item.atMs < 4_500
      );
      return {
        typingByRoom: {
          ...s.typingByRoom,
          [ev.roomId]: [...existing, ev],
        },
      };
    }),
  pruneExpiredTyping: (nowMs = Date.now()) =>
    set((s) => {
      const keys = Object.keys(s.typingByRoom);
      if (keys.length === 0) return s;
      let changed = false;
      const next: Record<string, TypingIndicatorEvent[]> = {};
      for (const roomId of keys) {
        const alive = (s.typingByRoom[roomId] ?? []).filter(
          (item) => nowMs - item.atMs < 4_500
        );
        if (alive.length !== (s.typingByRoom[roomId] ?? []).length) {
          changed = true;
        }
        if (alive.length > 0) {
          next[roomId] = alive;
        }
      }
      return changed ? { typingByRoom: next } : s;
    }),
  resetSocialRuntimeState: () =>
    set({
      commsUnreadCount: 0,
      commsUnreadByRoom: {},
      realtimeStatus: "disconnected",
      onlinePresenceByUserId: {},
      typingByRoom: {},
    }),

  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  openSettingsTab: (tab) => set({ settingsOpen: true, settingsTab: tab }),
  toggleSettingsOpen: () => set((s) => ({ settingsOpen: !s.settingsOpen })),
  setSignInModalOpen: (open) => set({ signInModalOpen: open }),
  dismissFirstRunGuideCard: () => {
    dismissFirstRunGuide();
    set({ firstRunGuideDismissed: true });
  },
  reopenFirstRunGuideCard: () => {
    resetFirstRunGuideDismissed();
    set({ firstRunGuideDismissed: false });
  },

  setActiveLayer: async (layer) => {
    const seqBefore = activeSwitchSeq;
    set({ activeLayer: layer });
    try {
      await persistActiveLayer(layer);
      const st = get();
      if (
        layer === "global" &&
        st.authStatus?.ytec.approved &&
        !st.snapshot?.localOnlyMode
      ) {
        try {
          await ipcSyncGlobalState();
        } catch {
          // Fall back to cached SQLite global layer if offline
        }
      }
      const snap = await getSystemSnapshot(layer);
      set((s) => {
        const staleSnapshot =
          seqBefore !== activeSwitchSeq ||
          (s.snapshot != null && snap.systemAddress !== s.snapshot.systemAddress);
        return staleSnapshot
          ? { snapshot: s.snapshot }
          : { snapshot: snap, activeLayer: snap.activeLayer };
      });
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
      if (s.currentDisplay && s.activeDisplayProfile.navRail !== "auto") {
        const nextNav = next ? "collapsed" : "expanded";
        const nextProf: DisplayProfile = {
          ...s.activeDisplayProfile,
          navRail: nextNav,
        };
        const nextProfiles = saveDisplayProfile(s.currentDisplay.fingerprint, nextProf);
        return {
          navCollapsed: next,
          displayProfiles: nextProfiles,
          activeDisplayProfile: nextProf,
          activeDisplayProfileSaved: true,
        };
      }
      return { navCollapsed: next };
    }),
  toggleInspectorOpen: () =>
    set((s) => {
      const next = !s.inspectorOpen;
      writeBoolPref("relic.ui.inspectorOpen", next);
      return { inspectorOpen: next };
    }),
  setUiScale: (scale) =>
    set((s) => {
      const clamped = clampUiZoom(scale);
      if (s.currentDisplay) {
        const nextProf: DisplayProfile = {
          ...s.activeDisplayProfile,
          zoom: clamped,
        };
        const nextProfiles = saveDisplayProfile(s.currentDisplay.fingerprint, nextProf);
        if (s.currentDisplay.isPrimary) {
          try {
            window.localStorage.setItem("relic.ui.scale", String(clamped));
          } catch {
            // ignore
          }
        }
        return {
          uiScale: clamped,
          globalUiScale: s.currentDisplay.isPrimary ? clamped : s.globalUiScale,
          displayProfiles: nextProfiles,
          activeDisplayProfile: nextProf,
          activeDisplayProfileSaved: true,
        };
      }
      try {
        window.localStorage.setItem("relic.ui.scale", String(clamped));
      } catch {
        // ignore
      }
      return {
        uiScale: clamped,
        globalUiScale: clamped,
        activeDisplayProfile: { ...s.activeDisplayProfile, zoom: clamped },
      };
    }),
  stepUiScale: (delta) => {
    const cur = get().uiScale;
    get().setUiScale(stepUiZoom(cur, delta));
  },
  setCurrentDisplay: (display) =>
    set((s) => {
      const resolved = resolveDisplayProfile(
        display,
        s.displayProfiles,
        s.globalUiScale,
        s.knownDisplays
      );
      return {
        currentDisplay: display,
        activeDisplayProfile: resolved.profile,
        activeDisplayProfileSaved: resolved.isSaved,
        activeDisplayProfileMatchedKey: resolved.matchedKey,
        uiScale: resolved.profile.zoom,
      };
    }),
  setKnownDisplays: (displays) =>
    set((s) => {
      // Re-resolve so fallback matching sees the connected display list (Plan 30 F1 guard).
      if (!s.currentDisplay) return { knownDisplays: displays };
      const resolved = resolveDisplayProfile(
        s.currentDisplay,
        s.displayProfiles,
        s.globalUiScale,
        displays
      );
      return {
        knownDisplays: displays,
        activeDisplayProfile: resolved.profile,
        activeDisplayProfileSaved: resolved.isSaved,
        activeDisplayProfileMatchedKey: resolved.matchedKey,
        uiScale: resolved.profile.zoom,
      };
    }),
  updateCurrentDisplayProfile: (patch) =>
    set((s) => {
      const nextProf: DisplayProfile = {
        ...s.activeDisplayProfile,
        ...patch,
        zoom: clampUiZoom(patch.zoom ?? s.activeDisplayProfile.zoom),
      };
      if (s.currentDisplay) {
        const nextProfiles = saveDisplayProfile(s.currentDisplay.fingerprint, nextProf);
        if (s.currentDisplay.isPrimary && patch.zoom != null) {
          try {
            window.localStorage.setItem("relic.ui.scale", String(nextProf.zoom));
          } catch {
            // ignore
          }
        }
        return {
          displayProfiles: nextProfiles,
          activeDisplayProfile: nextProf,
          activeDisplayProfileSaved: true,
          uiScale: nextProf.zoom,
          globalUiScale:
            s.currentDisplay.isPrimary && patch.zoom != null
              ? nextProf.zoom
              : s.globalUiScale,
        };
      }
      return {
        activeDisplayProfile: nextProf,
        uiScale: nextProf.zoom,
      };
    }),
  resetCurrentDisplayProfile: () =>
    set((s) => {
      if (!s.currentDisplay) return s;
      // Delete the current fingerprint and every fallback key that resolves to this display (F3).
      const keys = displayProfileKeysForDisplay(
        s.currentDisplay,
        s.displayProfiles,
        s.knownDisplays
      );
      if (s.activeDisplayProfileMatchedKey) keys.push(s.activeDisplayProfileMatchedKey);
      const nextProfiles = resetDisplayProfileKeys(keys);
      const resolved = resolveDisplayProfile(
        s.currentDisplay,
        nextProfiles,
        s.globalUiScale,
        s.knownDisplays
      );
      return {
        displayProfiles: nextProfiles,
        activeDisplayProfile: resolved.profile,
        activeDisplayProfileSaved: resolved.isSaved,
        activeDisplayProfileMatchedKey: resolved.matchedKey,
        uiScale: resolved.profile.zoom,
      };
    }),
  resetDisplayProfileByKey: (fingerprint) =>
    set((s) => {
      // If the key names a connected display, also clear fallback keys applied to it (F3).
      const target =
        s.knownDisplays.find((d) => d.fingerprint === fingerprint) ??
        (s.currentDisplay?.fingerprint === fingerprint ? s.currentDisplay : null);
      const keys: string[] = [fingerprint];
      if (target) {
        keys.push(
          ...displayProfileKeysForDisplay(target, s.displayProfiles, s.knownDisplays)
        );
        if (
          s.currentDisplay?.fingerprint === target.fingerprint &&
          s.activeDisplayProfileMatchedKey
        ) {
          keys.push(s.activeDisplayProfileMatchedKey);
        }
      }
      const nextProfiles = resetDisplayProfileKeys(keys);
      const resolved = resolveDisplayProfile(
        s.currentDisplay,
        nextProfiles,
        s.globalUiScale,
        s.knownDisplays
      );
      return {
        displayProfiles: nextProfiles,
        activeDisplayProfile: resolved.profile,
        activeDisplayProfileSaved: resolved.isSaved,
        activeDisplayProfileMatchedKey: resolved.matchedKey,
        uiScale: resolved.profile.zoom,
      };
    }),
  resetAllDisplays: () =>
    set((s) => {
      const nextProfiles = resetAllDisplayProfiles();
      const resolved = resolveDisplayProfile(
        s.currentDisplay,
        nextProfiles,
        s.globalUiScale,
        s.knownDisplays
      );
      return {
        displayProfiles: nextProfiles,
        activeDisplayProfile: resolved.profile,
        activeDisplayProfileSaved: resolved.isSaved,
        activeDisplayProfileMatchedKey: resolved.matchedKey,
        uiScale: resolved.profile.zoom,
      };
    }),
  setAiCoreStatus: (aiCoreStatus) =>
    set((s) => ({
      aiCoreStatus,
      snapshot: s.snapshot
        ? { ...s.snapshot, aiCoreEnabled: aiCoreStatus.enabled }
        : s.snapshot,
      activeView: redirectViewForAiState(s.activeView, aiCoreStatus.enabled),
    })),
  appendRelicChatEntry: (entry) =>
    set((s) => {
      const relicChatEntries = [...s.relicChatEntries, entry];
      savePersistedChatEntries(relicChatEntries);
      return { relicChatEntries };
    }),
  setRelicChatEntryRating: (entryId, rating) =>
    set((s) => {
      const relicChatEntries = s.relicChatEntries.map((e) =>
        e.id === entryId ? { ...e, rating } : e
      );
      savePersistedChatEntries(relicChatEntries);
      return { relicChatEntries };
    }),
  clearRelicChatEntries: () => {
    clearPersistedChatEntries();
    set({ relicChatEntries: initialRelicEntries() });
  },
  setActiveCommsRoom: (roomId, peerId = null) =>
    set((s) => {
      const nextByRoom = { ...s.commsUnreadByRoom };
      const removed = nextByRoom[roomId] ?? 0;
      delete nextByRoom[roomId];
      return {
        activeCommsRoomId: roomId,
        activeCommsPeerId: peerId,
        commsUnreadCount: Math.max(0, s.commsUnreadCount - removed),
        commsUnreadByRoom: nextByRoom,
      };
    }),
  openDirectMessage: (peerUserId) =>
    set((s) => {
      const myId = s.snapshot?.activeProfile?.userId ?? "local:default";
      const pair = [myId, peerUserId].sort();
      const dmRoom = `dm:${pair[0]}__${pair[1]}`;
      const nextByRoom = { ...s.commsUnreadByRoom };
      const removed = nextByRoom[dmRoom] ?? 0;
      delete nextByRoom[dmRoom];
      return {
        activeView: "comms",
        activeCommsRoomId: dmRoom,
        activeCommsPeerId: peerUserId,
        commsUnreadCount: Math.max(0, s.commsUnreadCount - removed),
        commsUnreadByRoom: nextByRoom,
      };
    }),

  openCommsDrawer: (target) =>
    set((s) => {
      const nextByRoom = { ...s.commsUnreadByRoom };
      const removed = nextByRoom[target.roomId] ?? 0;
      delete nextByRoom[target.roomId];
      return {
        commsDrawer: target,
        commsUnreadCount: Math.max(0, s.commsUnreadCount - removed),
        commsUnreadByRoom: nextByRoom,
      };
    }),

  closeCommsDrawer: () => set({ commsDrawer: null }),

  openSourcingDrawer: (target) => set({ sourcingDrawer: target }),

  closeSourcingDrawer: () => set({ sourcingDrawer: null }),

  openPlanningWithFocus: (focus) =>
    set({
      activeView: "planning",
      pendingPlanningFocus: focus ?? null,
    }),

  consumePlanningFocus: () => {
    const cur = get().pendingPlanningFocus;
    if (cur) set({ pendingPlanningFocus: null });
    return cur;
  },

  openHaulingWithFocus: (focus) =>
    set({
      activeView: "hauling",
      pendingHaulingFocus: focus ?? null,
    }),

  consumeHaulingFocus: () => {
    const cur = get().pendingHaulingFocus;
    if (cur) set({ pendingHaulingFocus: null });
    return cur;
  },

  openDirectMessageInDrawer: (peerUserId, peerCmdrName) =>
    set((s) => {
      const myId = s.snapshot?.activeProfile?.userId ?? "local:default";
      const pair = [myId, peerUserId].sort();
      const dmRoom = `dm:${pair[0]}__${pair[1]}`;
      const nextByRoom = { ...s.commsUnreadByRoom };
      const removed = nextByRoom[dmRoom] ?? 0;
      delete nextByRoom[dmRoom];
      return {
        commsDrawer: {
          roomId: dmRoom,
          roomKind: "dm",
          peerId: peerUserId,
          title: peerCmdrName ? `E2EE DM · CMDR ${peerCmdrName}` : "Encrypted DM",
          subtitle: "End-to-end encrypted direct channel",
        },
        commsUnreadCount: Math.max(0, s.commsUnreadCount - removed),
        commsUnreadByRoom: nextByRoom,
      };
    }),
  openGalaxyWithPreset: (preset) =>
    set({
      pendingGalaxyPreset: preset,
      activeView: "galaxy",
    }),
  consumeGalaxyPreset: () => {
    const cur = get().pendingGalaxyPreset;
    if (cur) set({ pendingGalaxyPreset: null });
    return cur;
  },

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

// Plan 37: swap the planned-name map whenever a new snapshot lands (load, system
// switch, adoption, journal refresh). loadPlannedNames drops stale responses and
// ignores results for a system that is no longer active.
useAppStore.subscribe((state, prev) => {
  const addr = state.snapshot?.systemAddress;
  if (addr == null) return;
  if (state.snapshot !== prev.snapshot && addr !== state.plannedNamesSystemAddress) {
    void state.loadPlannedNames(addr);
  } else if (state.snapshot !== prev.snapshot && prev.snapshot?.systemAddress !== addr) {
    void state.loadPlannedNames(addr);
  }
});
