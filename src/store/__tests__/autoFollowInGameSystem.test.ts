import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ManagedSystem, SystemSnapshot } from "../../lib/types";

const ipcMocks = vi.hoisted(() => ({
  setActiveSystem: vi.fn(),
  getSystemSnapshot: vi.fn(),
  getJournalStatus: vi.fn(),
  getAuthStatus: vi.fn(),
  getAiCoreStatus: vi.fn(),
  listPlannedNames: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../lib/ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/ipc")>();
  return {
    ...actual,
    setActiveSystem: ipcMocks.setActiveSystem,
    getSystemSnapshot: ipcMocks.getSystemSnapshot,
    getJournalStatus: ipcMocks.getJournalStatus,
    getAuthStatus: ipcMocks.getAuthStatus,
    getAiCoreStatus: ipcMocks.getAiCoreStatus,
    listPlannedNames: ipcMocks.listPlannedNames,
  };
});

import { AUTO_FOLLOW_SYSTEM_PREF_KEY, useAppStore } from "../appStore";

const HIP_ADDR = 560182888811;
const DEST_ADDR = 628902365547;
const UNHYDRATED_ADDR = 999000111222;
const UNMANAGED_ADDR = 11662581441969;

const MANAGED_LIST: ManagedSystem[] = [
  {
    systemAddress: HIP_ADDR,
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
    systemAddress: DEST_ADDR,
    name: "HIP 88536",
    starPosLy: [-250.0, 140.0, 50.0],
    overseenFaction: "YKE Technologies",
    isHome: false,
    bodyCount: 14,
    regionId: "home",
    hydrated: true,
    adoptedAt: "2026-01-01T00:00:00Z",
  },
  {
    systemAddress: UNHYDRATED_ADDR,
    name: "HIP 99001",
    starPosLy: [-240.0, 150.0, 60.0],
    overseenFaction: "YKE Technologies",
    isHome: false,
    bodyCount: 0,
    regionId: "home",
    hydrated: false,
    adoptedAt: "2026-01-01T00:00:00Z",
  },
];

function makeSnapshot(opts: {
  activeAddress?: number;
  activeName?: string;
  inGameAddress?: number | null;
  inGameName?: string | null;
  localOnlyMode?: boolean;
}): SystemSnapshot {
  return {
    systemAddress: opts.activeAddress ?? HIP_ADDR,
    systemName: opts.activeName ?? "HIP 88323",
    starPosLy: [-253.4, 138.1, 47.3],
    overseenFaction: "YKE Technologies",
    epochUtcS: 1700000000,
    layer: "local",
    localOnlyMode: opts.localOnlyMode ?? false,
    aiEnabled: false,
    dbLocationLabel: "relic.db",
    importWarning: null,
    bodies: [],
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
      currentSystem: opts.inGameName ?? null,
      currentSystemAddress: opts.inGameAddress ?? null,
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

function primeRefreshMocks(snap: SystemSnapshot) {
  ipcMocks.getSystemSnapshot.mockResolvedValue(snap);
  ipcMocks.getJournalStatus.mockResolvedValue({
    journalPathLabel: "Journals",
    filesTracked: 1,
    watching: true,
    lastScanAt: null,
  });
  ipcMocks.getAuthStatus.mockResolvedValue(null);
  ipcMocks.getAiCoreStatus.mockResolvedValue(null);
}

describe("Plan 62: Auto-Follow In-Game System Selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.setState({
      snapshot: makeSnapshot({ activeAddress: HIP_ADDR, activeName: "HIP 88323", inGameAddress: HIP_ADDR, inGameName: "HIP 88323" }),
      autoFollowInGameSystem: false,
      autoFollowStatus: null,
      lastEvaluatedInGameAddress: null,
      error: null,
      loading: false,
    });
  });

  it("defaults to OFF and uses the expected localStorage preference key", () => {
    expect(AUTO_FOLLOW_SYSTEM_PREF_KEY).toBe("airelic.navigation.autoFollowSystem.v1");
    expect(useAppStore.getState().autoFollowInGameSystem).toBe(false);
  });

  it("never switches when the preference is OFF", async () => {
    const jumped = makeSnapshot({
      activeAddress: HIP_ADDR,
      activeName: "HIP 88323",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    primeRefreshMocks(jumped);

    await useAppStore.getState().refreshJournalStatus();

    expect(ipcMocks.setActiveSystem).not.toHaveBeenCalled();
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(HIP_ADDR);
  });

  it("switches to a managed hydrated system on address change when ON", async () => {
    useAppStore.setState({ autoFollowInGameSystem: true });
    const jumped = makeSnapshot({
      activeAddress: HIP_ADDR,
      activeName: "HIP 88323",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    const switched = makeSnapshot({
      activeAddress: DEST_ADDR,
      activeName: "HIP 88536",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    primeRefreshMocks(jumped);
    ipcMocks.setActiveSystem.mockResolvedValue(switched);

    await useAppStore.getState().refreshJournalStatus();

    expect(ipcMocks.setActiveSystem).toHaveBeenCalledTimes(1);
    expect(ipcMocks.setActiveSystem).toHaveBeenCalledWith(DEST_ADDR);
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(DEST_ADDR);
    expect(useAppStore.getState().autoFollowStatus).toBeNull();
  });

  it("respects manual reselection until the in-game address changes again", async () => {
    useAppStore.setState({ autoFollowInGameSystem: true });
    const jumped = makeSnapshot({
      activeAddress: HIP_ADDR,
      activeName: "HIP 88323",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    const switched = makeSnapshot({
      activeAddress: DEST_ADDR,
      activeName: "HIP 88536",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    primeRefreshMocks(jumped);
    ipcMocks.setActiveSystem.mockResolvedValueOnce(switched);
    await useAppStore.getState().refreshJournalStatus();
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(DEST_ADDR);

    // User manually switches back to HIP 88323 while still in HIP 88536 in-game
    const manualBack = makeSnapshot({
      activeAddress: HIP_ADDR,
      activeName: "HIP 88323",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    ipcMocks.setActiveSystem.mockResolvedValueOnce(manualBack);
    await useAppStore.getState().switchManagedSystem(HIP_ADDR);
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(HIP_ADDR);

    // Subsequent journal refresh with the SAME in-game address must NOT override manual choice
    primeRefreshMocks(manualBack);
    await useAppStore.getState().refreshJournalStatus();
    expect(ipcMocks.setActiveSystem).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(HIP_ADDR);

    // Jumping to a NEW managed system triggers follow again
    const jumpedAgain = makeSnapshot({
      activeAddress: HIP_ADDR,
      activeName: "HIP 88323",
      inGameAddress: UNHYDRATED_ADDR,
      inGameName: "HIP 99001",
      localOnlyMode: false,
    });
    const switchedNew = makeSnapshot({
      activeAddress: UNHYDRATED_ADDR,
      activeName: "HIP 99001",
      inGameAddress: UNHYDRATED_ADDR,
      inGameName: "HIP 99001",
    });
    primeRefreshMocks(jumpedAgain);
    ipcMocks.setActiveSystem.mockResolvedValueOnce(switchedNew);
    await useAppStore.getState().refreshJournalStatus();
    expect(ipcMocks.setActiveSystem).toHaveBeenCalledTimes(3);
    expect(ipcMocks.setActiveSystem).toHaveBeenLastCalledWith(UNHYDRATED_ADDR);
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(UNHYDRATED_ADDR);
  });

  it("does not switch or auto-adopt unmanaged systems and records a non-blocking status", async () => {
    useAppStore.setState({ autoFollowInGameSystem: true });
    const unmanaged = makeSnapshot({
      activeAddress: HIP_ADDR,
      activeName: "HIP 88323",
      inGameAddress: UNMANAGED_ADDR,
      inGameName: "Col 285 Sector SC-W b17-5",
    });
    primeRefreshMocks(unmanaged);

    await useAppStore.getState().refreshJournalStatus();

    expect(ipcMocks.setActiveSystem).not.toHaveBeenCalled();
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(HIP_ADDR);
    expect(useAppStore.getState().autoFollowStatus).toBe("Current system Col 285 Sector SC-W b17-5 is not managed");
    expect(useAppStore.getState().error).toBeNull();
  });

  it("does not switch to an unhydrated managed system in Local-Only Mode", async () => {
    useAppStore.setState({ autoFollowInGameSystem: true });
    const localOnlyUnhydrated = makeSnapshot({
      activeAddress: HIP_ADDR,
      activeName: "HIP 88323",
      inGameAddress: UNHYDRATED_ADDR,
      inGameName: "HIP 99001",
      localOnlyMode: true,
    });
    primeRefreshMocks(localOnlyUnhydrated);

    await useAppStore.getState().refreshJournalStatus();

    expect(ipcMocks.setActiveSystem).not.toHaveBeenCalled();
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(HIP_ADDR);
    expect(useAppStore.getState().autoFollowStatus).toBe("Not cached · Local-Only Mode");
    expect(useAppStore.getState().error).toBeNull();
  });

  it("preserves user error state when an auto-follow switch fails", async () => {
    useAppStore.setState({ autoFollowInGameSystem: true, error: "Existing user error" });
    const jumped = makeSnapshot({
      activeAddress: HIP_ADDR,
      activeName: "HIP 88323",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    primeRefreshMocks(jumped);
    ipcMocks.setActiveSystem.mockRejectedValueOnce(new Error("Spansh timeout"));

    await useAppStore.getState().refreshJournalStatus();

    expect(useAppStore.getState().error).toBe("Existing user error");
    expect(useAppStore.getState().autoFollowStatus).toBe("Spansh timeout");
  });

  it("evaluates the current in-game system once when turning the toggle ON", async () => {
    useAppStore.setState({
      snapshot: makeSnapshot({
        activeAddress: HIP_ADDR,
        activeName: "HIP 88323",
        inGameAddress: DEST_ADDR,
        inGameName: "HIP 88536",
      }),
      autoFollowInGameSystem: false,
    });
    const switched = makeSnapshot({
      activeAddress: DEST_ADDR,
      activeName: "HIP 88536",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    ipcMocks.setActiveSystem.mockResolvedValueOnce(switched);

    useAppStore.getState().setAutoFollowInGameSystem(true);
    await vi.waitFor(() => {
      expect(ipcMocks.setActiveSystem).toHaveBeenCalledWith(DEST_ADDR);
    });
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(DEST_ADDR);
  });

  it("ignores stale activeSwitchSeq results when a newer manual switch supersedes a follow switch", async () => {
    useAppStore.setState({ autoFollowInGameSystem: true });
    const jumped = makeSnapshot({
      activeAddress: HIP_ADDR,
      activeName: "HIP 88323",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    useAppStore.setState({ snapshot: jumped });

    let resolveFirst!: (snap: SystemSnapshot) => void;
    const firstPromise = new Promise<SystemSnapshot>((resolve) => {
      resolveFirst = resolve;
    });
    const secondSnap = makeSnapshot({
      activeAddress: UNHYDRATED_ADDR,
      activeName: "HIP 99001",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });
    const staleFirstSnap = makeSnapshot({
      activeAddress: DEST_ADDR,
      activeName: "HIP 88536",
      inGameAddress: DEST_ADDR,
      inGameName: "HIP 88536",
    });

    ipcMocks.setActiveSystem
      .mockReturnValueOnce(firstPromise)
      .mockResolvedValueOnce(secondSnap);

    const followCall = useAppStore.getState().maybeFollowInGameSystem();
    // Newer manual switch fires while follow switch is still pending
    const manualOk = await useAppStore.getState().switchManagedSystem(UNHYDRATED_ADDR);
    expect(manualOk).toBe(true);
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(UNHYDRATED_ADDR);

    // Stale follow switch resolves afterwards and must be ignored
    resolveFirst(staleFirstSnap);
    await followCall;
    expect(useAppStore.getState().snapshot?.systemAddress).toBe(UNHYDRATED_ADDR);
  });
});
