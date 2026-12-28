import { describe, expect, it } from "vitest";
import type { SystemSnapshot } from "../../types";
import { diffSnapshotsForEvents } from "../events";

function makeBaseSnapshot(): SystemSnapshot {
  return {
    systemAddress: 560182888811,
    systemName: "HIP 88323",
    starPosLy: [0, 0, 0],
    physicalBodyCount: 1,
    dbLocationLabel: "test",
    activeLayer: "local",
    localOnlyMode: true,
    aiCoreEnabled: false,
    publicAssetsSyncedAt: null,
    bodies: [
      {
        bodyId: 1,
        name: "HIP 88323 A",
        bodyType: "Star",
        subType: "G",
        parentId: 0,
        parentType: "Null",
        distanceToArrivalLs: 0,
        radiusM: 6.9e8,
        mass: 1,
        massUnit: "SM",
        surfaceTempK: 5700,
        gravityG: null,
        landable: false,
        atmosphereType: null,
        volcanismType: null,
        semiMajorAxisM: null,
        eccentricity: 0,
        inclinationRad: 0,
        periapsisRad: 0,
        ascendingNodeRad: 0,
        meanAnomalyRad: 0,
        orbitalPeriodS: null,
        rotationPeriodS: null,
        axialTiltRad: null,
        orbitalSlots: 2,
        surfaceSlots: 0,
        epochUtc: 1766188800,
        source: "baseline",
        rings: [],
        materials: [],
      },
    ],
    stations: [],
    signals: [],
    surfacePois: [],
    depots: [],
    carriers: [],
    plans: [],
    claims: [],
    systemBgs: {
      dayKey: "2026-12-20",
      controllingFaction: "YKE Technologies",
      allegiance: "Independent",
      government: "Corporate",
      economy: "Refinery",
      secondEconomy: null,
      security: "High",
      population: 100000,
      factions: [
        {
          name: "YKE Technologies",
          influence: 0.65,
          factionState: "None",
          government: "Corporate",
          allegiance: "Independent",
          happiness: "Happy",
          isControlling: true,
          squadronFaction: true,
          activeStates: [],
          pendingStates: [],
          recoveringStates: [],
        },
      ],
      conflicts: [],
      recordedAt: "2026-12-20T00:00:00Z",
    },
    bgsHistory: [],
    pilot: {
      cmdrName: "CMDR Test",
      shipType: "Type-9",
      shipName: null,
      shipIdent: null,
      currentSystem: "HIP 88323",
      currentSystemAddress: 560182888811,
      currentBodyId: 1,
      currentBodyName: "HIP 88323 A",
      docked: false,
      dockedStation: null,
      dockedMarketId: null,
      cargoCount: 0,
      cargo: [],
      updatedAt: null,
    },
    activeProfile: {
      userId: "local:test",
      cmdrName: "CMDR Test",
      handle: "test",
      role: "architect",
      timezone: "UTC",
      shipCargoCapacity: 720,
      homeCarrierMarketId: null,
      avatarDataUrl: null,
      authProvider: "local",
      encryptionPubkey: null,
      updatedAt: "2026-12-20T00:00:00Z",
    } as SystemSnapshot["activeProfile"],
    roster: [],
  };
}

describe("diffSnapshotsForEvents", () => {
  it("emits zero events on initial boot (prev === null)", () => {
    const snap = makeBaseSnapshot();
    expect(diffSnapshotsForEvents(null, snap)).toHaveLength(0);
  });

  it("detects new construction depots and completions", () => {
    const prev = makeBaseSnapshot();
    const withDepot: SystemSnapshot = {
      ...prev,
      depots: [
        {
          marketId: 1001,
          bodyId: 1,
          planId: null,
          stationName: "Orbital Construction Site: YTEC Relay",
          progress: 0.1,
          complete: false,
          failed: false,
          resources: [],
          sourceCmdr: null,
          updatedAt: "2026-12-20T01:00:00Z",
        },
      ],
    };
    const e1 = diffSnapshotsForEvents(prev, withDepot);
    expect(e1.some((e) => e.type === "construction_started")).toBe(true);

    const completed: SystemSnapshot = {
      ...withDepot,
      depots: [{ ...withDepot.depots[0], progress: 1, complete: true }],
    };
    const e2 = diffSnapshotsForEvents(withDepot, completed);
    expect(e2.some((e) => e.type === "construction_completed")).toBe(true);
  });

  it("detects new wars, BGS state shifts, and carrier jumps", () => {
    const prev = makeBaseSnapshot();
    prev.carriers = [
      {
        marketId: 5001,
        callsign: "YTEC-01",
        name: "ALTAEAYUSH",
        carrierType: "FleetCarrier",
        ownerCmdr: "CMDR Test",
        currentSystem: "Sol",
        parkedBodyId: null,
        tritium: 500,
        totalCapacity: 25000,
        cargoUsed: 1000,
        freeSpace: 24000,
        cargo: [],
        source: "journal",
        updatedAt: "2026-12-20T00:00:00Z",
      },
    ];

    const next = makeBaseSnapshot();
    next.carriers = [
      { ...prev.carriers[0], currentSystem: "HIP 88323", parkedBodyId: 1 },
    ];
    next.systemBgs = {
      ...prev.systemBgs!,
      factions: [
        {
          ...prev.systemBgs!.factions[0],
          activeStates: ["Boom"],
        },
      ],
      conflicts: [
        {
          warType: "War",
          status: "active",
          faction1: { name: "YKE Technologies", stake: "Port A", wonDays: 0 },
          faction2: { name: "Rival Corp", stake: "Port B", wonDays: 0 },
        },
      ],
    };

    const evs = diffSnapshotsForEvents(prev, next);
    expect(evs.some((e) => e.type === "conflict_detected")).toBe(true);
    expect(evs.some((e) => e.type === "bgs_state_changed")).toBe(true);
    expect(evs.some((e) => e.type === "carrier_moved")).toBe(true);
  });

  it("emits zero events when switching between different managed systems", () => {
    const prev = makeBaseSnapshot();
    const next = makeBaseSnapshot();
    next.systemAddress = 628902365547;
    next.systemName = "HIP 88536";
    next.depots = [
      {
        marketId: 99001,
        bodyId: 19,
        planId: null,
        buildType: "outpost",
        stationName: "XPA Outpost Site",
        progress: 0.1,
        complete: false,
        failed: false,
        resources: [],
        sourceCmdr: "CMDR Test",
        updatedAt: "2026-12-27T12:00:00Z",
      },
    ];
    expect(diffSnapshotsForEvents(prev, next)).toEqual([]);
  });
});
