import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JournalStatus, ManagedSystem, SystemSnapshot } from "../../lib/types";

const ipcMocks = vi.hoisted(() => ({
  setActiveSystem: vi.fn(),
  getSystemSnapshot: vi.fn(),
  getJournalStatus: vi.fn(),
  getTrailblazersCatalog: vi.fn(),
  getAuthStatus: vi.fn(),
  getAiCoreStatus: vi.fn(),
  getLiveTelemetry: vi.fn(),
  importLocalJournals: vi.fn(),
  setJournalPath: vi.fn(),
  persistActiveLayer: vi.fn(),
  listPlannedNames: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../lib/ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/ipc")>();
  return {
    ...actual,
    setActiveSystem: ipcMocks.setActiveSystem,
    getSystemSnapshot: ipcMocks.getSystemSnapshot,
    getJournalStatus: ipcMocks.getJournalStatus,
    getTrailblazersCatalog: ipcMocks.getTrailblazersCatalog,
    getAuthStatus: ipcMocks.getAuthStatus,
    getAiCoreStatus: ipcMocks.getAiCoreStatus,
    getLiveTelemetry: ipcMocks.getLiveTelemetry,
    importLocalJournals: ipcMocks.importLocalJournals,
    setJournalPath: ipcMocks.setJournalPath,
    persistActiveLayer: ipcMocks.persistActiveLayer,
    listPlannedNames: ipcMocks.listPlannedNames,
  };
});

import { useAppStore } from "../appStore";

const SYS_A = 560182888811;
const SYS_B = 628902365547;

const MANAGED_LIST: ManagedSystem[] = [
  {
    systemAddress: SYS_A,
    name: "HIP 88323",
    starPosLy: [-253.4, 138.1, 47.3],
    overseenFaction: "YKE Technologies",
    isHome: true,
    bodyCount: 38,
    regionId: "home",
    hydrated: true,
    adoptedAt: "2026-01-01T00:00:00Z",
  },
  {
    systemAddress: SYS_B,
    name: "HIP 88536",
    starPosLy: [-250.0, 140.0, 50.0],
    overseenFaction: "YKE Technologies",
    isHome: false,
    bodyCount: 14,
    regionId: "home",
    hydrated: true,
    adoptedAt: "2026-01-01T00:00:00Z",
  },
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeSnapshot(opts: {
  systemAddress: number;
  systemName: string;
  activeLayer?: "global" | "local";
  epochUtcS?: number;
  bodyIds?: number[];
}): SystemSnapshot {
  const bodies = (opts.bodyIds ?? [1]).map((bodyId) => ({
    bodyId,
    name: `${opts.systemName} ${bodyId}`,
    bodyType: "Planet",
  }));
  return {
    systemAddress: opts.systemAddress,
    systemName: opts.systemName,
    starPosLy: [-253.4, 138.1, 47.3],
    overseenFaction: "YKE Technologies",
    epochUtcS: opts.epochUtcS ?? 1700000000,
    activeLayer: opts.activeLayer ?? "global",
    localOnlyMode: false,
    aiEnabled: false,
    dbLocationLabel: "relic.db",
    importWarning: null,
    bodies,
    stations: [],
    depots: [],
    carriers: [],
    signals: [],
    constructionPlans: [],
    pilot: {
      cmdrName: "CMDR Tester",
      credits: 1000,
      shipType: "Mandalay",
      shipName: "Test Ship",
      currentSystem: opts.systemName,
      currentSystemAddress: opts.systemAddress,
      docked: false,
      dockedStation: null,
      cargoCount: 0,
      cargo: [],
      lastJournalEventAt: null,
    },
    managedSystems: MANAGED_LIST,
    colonyRegions: [],
    activeProfile: null,
    profiles: [],
    squadronFactions: [],
    livePresence: [],
  } as unknown as SystemSnapshot;
}

function makeJournalStatus(filesTracked: number, lastScanAt: string): JournalStatus {
  return {
    journalPathLabel: "Journals",
    filesTracked,
    watching: true,
    lastScanAt,
  } as unknown as JournalStatus;
}

describe("Plan 72: Journal refresh & snapshot reload selection race", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ipcMocks.getAuthStatus.mockResolvedValue(null);
    ipcMocks.getAiCoreStatus.mockResolvedValue(null);
    ipcMocks.getTrailblazersCatalog.mockResolvedValue([]);
    ipcMocks.getLiveTelemetry.mockResolvedValue(null);
    ipcMocks.persistActiveLayer.mockResolvedValue(undefined);
    useAppStore.setState({
      snapshot: makeSnapshot({ systemAddress: SYS_A, systemName: "HIP 88323", bodyIds: [1] }),
      activeLayer: "global",
      selectedBodyId: 1,
      compareBodyId: 1,
      journalStatus: makeJournalStatus(1, "2026-12-28T10:00:00Z"),
      autoFollowInGameSystem: false,
      autoFollowStatus: null,
      lastEvaluatedInGameAddress: null,
      error: null,
      loading: false,
    });
  });

  it("keeps system B when refresh starts first, user switches to B, and refresh resolves with A", async () => {
    const refreshSnapDef = deferred<SystemSnapshot>();
    const snapA = makeSnapshot({ systemAddress: SYS_A, systemName: "HIP 88323" });
    const snapB = makeSnapshot({ systemAddress: SYS_B, systemName: "HIP 88536", bodyIds: [10] });
    const updatedStatus = makeJournalStatus(7, "2026-12-28T12:00:00Z");

    ipcMocks.getSystemSnapshot.mockReturnValueOnce(refreshSnapDef.promise);
    ipcMocks.getJournalStatus.mockResolvedValueOnce(updatedStatus);
    ipcMocks.setActiveSystem.mockResolvedValueOnce(snapB);

    const refreshPromise = useAppStore.getState().refreshJournalStatus();
    await useAppStore.getState().switchManagedSystem(SYS_B);
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(SYS_B);

    refreshSnapDef.resolve(snapA);
    await refreshPromise;

    expect(useAppStore.getState().snapshot?.systemAddress).toBe(SYS_B);
    expect(useAppStore.getState().journalStatus).toEqual(updatedStatus);
  });

  it("keeps system B and still updates journalStatus when refresh starts mid-switch and resolves with A", async () => {
    const switchDef = deferred<SystemSnapshot>();
    const refreshSnapDef = deferred<SystemSnapshot>();
    const snapA = makeSnapshot({ systemAddress: SYS_A, systemName: "HIP 88323" });
    const snapB = makeSnapshot({ systemAddress: SYS_B, systemName: "HIP 88536", bodyIds: [10] });
    const updatedStatus = makeJournalStatus(12, "2026-12-28T12:05:00Z");

    ipcMocks.setActiveSystem.mockReturnValueOnce(switchDef.promise);
    ipcMocks.getSystemSnapshot.mockReturnValueOnce(refreshSnapDef.promise);
    ipcMocks.getJournalStatus.mockResolvedValueOnce(updatedStatus);

    // 1. Switch starts (bumps activeSwitchSeq, awaits setActiveSystem)
    const switchPromise = useAppStore.getState().switchManagedSystem(SYS_B);
    // 2. Refresh starts while switch is in flight (captures same activeSwitchSeq)
    const refreshPromise = useAppStore.getState().refreshJournalStatus();
    // 3. Switch completes and applies B
    switchDef.resolve(snapB);
    await switchPromise;
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(SYS_B);

    // 4. Refresh resolves with stale A
    refreshSnapDef.resolve(snapA);
    await refreshPromise;

    expect(useAppStore.getState().snapshot?.systemAddress).toBe(SYS_B);
    expect(useAppStore.getState().journalStatus).toEqual(updatedStatus);
  });

  it("keeps system B across mid-switch triggerJournalRescan resolving with A", async () => {
    const switchDef = deferred<SystemSnapshot>();
    const rescanSnapDef = deferred<SystemSnapshot>();
    const snapA = makeSnapshot({ systemAddress: SYS_A, systemName: "HIP 88323" });
    const snapB = makeSnapshot({ systemAddress: SYS_B, systemName: "HIP 88536", bodyIds: [10] });
    const rescanStatus = makeJournalStatus(20, "2026-12-28T12:10:00Z");

    ipcMocks.setActiveSystem.mockReturnValueOnce(switchDef.promise);
    ipcMocks.importLocalJournals.mockResolvedValueOnce(rescanStatus);
    ipcMocks.getSystemSnapshot.mockReturnValueOnce(rescanSnapDef.promise);

    const switchPromise = useAppStore.getState().switchManagedSystem(SYS_B);
    const rescanPromise = useAppStore.getState().triggerJournalRescan(false);

    switchDef.resolve(snapB);
    await switchPromise;
    rescanSnapDef.resolve(snapA);
    await rescanPromise;

    expect(useAppStore.getState().snapshot?.systemAddress).toBe(SYS_B);
    expect(useAppStore.getState().journalStatus).toEqual(rescanStatus);
  });

  it("keeps system B across mid-switch updateJournalPath resolving with A", async () => {
    const switchDef = deferred<SystemSnapshot>();
    const pathSnapDef = deferred<SystemSnapshot>();
    const snapA = makeSnapshot({ systemAddress: SYS_A, systemName: "HIP 88323" });
    const snapB = makeSnapshot({ systemAddress: SYS_B, systemName: "HIP 88536", bodyIds: [10] });
    const pathStatus = makeJournalStatus(5, "2026-12-28T12:15:00Z");

    ipcMocks.setActiveSystem.mockReturnValueOnce(switchDef.promise);
    ipcMocks.setJournalPath.mockResolvedValueOnce(pathStatus);
    ipcMocks.getSystemSnapshot.mockReturnValueOnce(pathSnapDef.promise);

    const switchPromise = useAppStore.getState().switchManagedSystem(SYS_B);
    const pathPromise = useAppStore.getState().updateJournalPath("C:\\Journals");

    switchDef.resolve(snapB);
    await switchPromise;
    pathSnapDef.resolve(snapA);
    await pathPromise;

    expect(useAppStore.getState().snapshot?.systemAddress).toBe(SYS_B);
    expect(useAppStore.getState().journalStatus).toEqual(pathStatus);
  });

  it("keeps system B and its selectedBodyId across mid-switch loadSnapshot resolving with A", async () => {
    const switchDef = deferred<SystemSnapshot>();
    const loadSnapDef = deferred<SystemSnapshot>();
    const snapA = makeSnapshot({ systemAddress: SYS_A, systemName: "HIP 88323", bodyIds: [1] });
    const snapB = makeSnapshot({ systemAddress: SYS_B, systemName: "HIP 88536", bodyIds: [42] });
    const loadStatus = makeJournalStatus(9, "2026-12-28T12:20:00Z");

    ipcMocks.setActiveSystem.mockReturnValueOnce(switchDef.promise);
    ipcMocks.getSystemSnapshot.mockReturnValueOnce(loadSnapDef.promise);
    ipcMocks.getJournalStatus.mockResolvedValueOnce(loadStatus);

    const switchPromise = useAppStore.getState().switchManagedSystem(SYS_B);
    const loadPromise = useAppStore.getState().loadSnapshot();

    switchDef.resolve(snapB);
    await switchPromise;
    expect(useAppStore.getState().selectedBodyId).toBe(42);

    loadSnapDef.resolve(snapA);
    await loadPromise;

    expect(useAppStore.getState().snapshot?.systemAddress).toBe(SYS_B);
    expect(useAppStore.getState().selectedBodyId).toBe(42);
    expect(useAppStore.getState().journalStatus).toEqual(loadStatus);
    expect(useAppStore.getState().loading).toBe(false);
  });

  it("keeps system B and current activeLayer across mid-switch setActiveLayer resolving with A", async () => {
    const switchDef = deferred<SystemSnapshot>();
    const layerSnapDef = deferred<SystemSnapshot>();
    const snapA = makeSnapshot({
      systemAddress: SYS_A,
      systemName: "HIP 88323",
      activeLayer: "local",
    });
    const snapB = makeSnapshot({
      systemAddress: SYS_B,
      systemName: "HIP 88536",
      activeLayer: "global",
      bodyIds: [10],
    });

    ipcMocks.setActiveSystem.mockReturnValueOnce(switchDef.promise);
    ipcMocks.getSystemSnapshot.mockReturnValueOnce(layerSnapDef.promise);

    const switchPromise = useAppStore.getState().switchManagedSystem(SYS_B);
    const layerPromise = useAppStore.getState().setActiveLayer("local");

    switchDef.resolve(snapB);
    await switchPromise;
    expect(useAppStore.getState().activeLayer).toBe("global");

    layerSnapDef.resolve(snapA);
    await layerPromise;

    expect(useAppStore.getState().snapshot?.systemAddress).toBe(SYS_B);
    expect(useAppStore.getState().activeLayer).toBe("global");
  });

  it("applies refreshed snapshot and journalStatus normally when the system did not change", async () => {
    const refreshedSnap = makeSnapshot({
      systemAddress: SYS_A,
      systemName: "HIP 88323",
      epochUtcS: 1700009999,
    });
    const updatedStatus = makeJournalStatus(33, "2026-12-28T12:30:00Z");

    ipcMocks.getSystemSnapshot.mockResolvedValueOnce(refreshedSnap);
    ipcMocks.getJournalStatus.mockResolvedValueOnce(updatedStatus);

    await useAppStore.getState().refreshJournalStatus();

    expect(useAppStore.getState().snapshot).toBe(refreshedSnap);
    expect(useAppStore.getState().journalStatus).toEqual(updatedStatus);
  });
});
