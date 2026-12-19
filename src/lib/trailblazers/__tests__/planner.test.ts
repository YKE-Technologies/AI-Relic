import { describe, expect, it } from "vitest";
import baseline from "../../../../data/hip_88323_baseline.json";
import catalogData from "../../../../data/trailblazers_catalog.json";
import type {
  ActiveDepot,
  FleetCarrier,
  StationInfo,
  SurfacePoi,
  SystemBody,
  SystemSignal,
} from "../../types";
import {
  aggregateActiveDepots,
  buildObservedAssetsIndex,
  computeNetDepotDeficits,
  computeNextPortCosts,
  evaluateConstructionPlan,
  inferDepotBuildType,
  predictBodyEconomy,
  type ConstructionPlanItem,
  type TrailblazersCatalog,
} from "../planner";

const bodies = baseline.bodies.map((b) => ({
  ...b,
  source: "baseline",
  composition: b.composition ?? [],
  materials: b.materials ?? [],
  surfaceSignals: b.surfaceSignals ?? [],
})) as SystemBody[];
const catalog = catalogData as TrailblazersCatalog;

describe("Trailblazers v2 Construction Planner, Market Links & Hauling Math", () => {
  it("implements exact Trailblazers port escalation (3 -> 3 -> 5 -> 7 and 6 -> 6 -> 12 -> 18)", () => {
    expect(computeNextPortCosts(0)).toEqual({ t2: 3, t3: 6, escalationStep: 0 });
    expect(computeNextPortCosts(1)).toEqual({ t2: 3, t3: 6, escalationStep: 0 });
    expect(computeNextPortCosts(2)).toEqual({ t2: 5, t3: 12, escalationStep: 1 });
    expect(computeNextPortCosts(3)).toEqual({ t2: 7, t3: 18, escalationStep: 2 });
    expect(computeNextPortCosts(4)).toEqual({ t2: 9, t3: 24, escalationStep: 3 });

    const baseItem = (
      id: string,
      bodyId: number,
      slotKind: "orbital" | "surface",
      facilityKey: string,
      priority: number,
      status: "built" | "active" | "planned" = "planned"
    ): ConstructionPlanItem => ({
      id,
      layer: "local",
      bodyId,
      slotKind,
      slotIndex: 0,
      facilityKey,
      customName: null,
      status,
      priority,
      notes: null,
      updatedBy: null,
      updatedAt: "2026-12-13T00:00:00Z",
    });

    // Primary port (Outpost, 0 pts, +1 T2) + 2 T1 settlements (+2 T2 -> 3 T2 total)
    // + 1st additional Coriolis (3 T2, +1 T3) + 2nd additional Coriolis (still 3 T2 grace!)
    // + 3rd additional Coriolis (escalates to 5 T2!)
    const plans: ConstructionPlanItem[] = [
      baseItem("p1", 23, "orbital", "outpost_industrial", 0, "built"),
      baseItem("p2", 21, "surface", "surface_settlement_extraction_s", 1, "built"),
      baseItem("p3", 22, "surface", "settlement_mining_small", 2, "planned"),
      baseItem("p4", 5, "orbital", "starport_coriolis", 3, "planned"),
      baseItem("p5", 6, "orbital", "starport_coriolis", 4, "planned"),
      baseItem("p6", 7, "orbital", "starport_coriolis", 5, "planned"),
    ];

    const summary = evaluateConstructionPlan(plans, catalog, bodies);
    expect(summary.itemCosts["p1"].isPrimary).toBe(true);
    expect(summary.itemCosts["p4"].t2).toBe(3);
    expect(summary.itemCosts["p5"].t2).toBe(3);
    expect(summary.itemCosts["p6"].t2).toBe(5);
    expect(summary.t2Earned).toBe(3);
    expect(summary.t2Spent).toBe(11);
    expect(summary.t2Balance).toBe(-8);
    expect(summary.nextTier2PortCost).toBe(7);
    expect(summary.nextTier3PortCost).toBe(18);
    expect(summary.warnings.some((w) => w.includes("Tier 2"))).toBe(true);
  });

  it("flags non-landable surface builds and unringed Asteroid Base prerequisites", () => {
    // HIP 88323 A 7 (bodyId 14) is a non-landable Water World without rings
    const invalid: ConstructionPlanItem[] = [
      {
        id: "bad1",
        layer: "local",
        bodyId: 14,
        slotKind: "surface",
        slotIndex: 0,
        facilityKey: "hub_refinery",
        customName: null,
        status: "planned",
        priority: 0,
        notes: null,
        updatedBy: null,
        updatedAt: "2026-12-13T00:00:00Z",
      },
      {
        id: "bad2",
        layer: "local",
        bodyId: 14,
        slotKind: "orbital",
        slotIndex: 0,
        facilityKey: "starport_asteroid",
        customName: null,
        status: "planned",
        priority: 1,
        notes: null,
        updatedBy: null,
        updatedAt: "2026-12-13T00:00:00Z",
      },
    ];
    const summary = evaluateConstructionPlan(invalid, catalog, bodies);
    expect(summary.warnings.some((w) => w.includes("not landable"))).toBe(true);
    expect(summary.warnings.some((w) => w.includes("ringed body"))).toBe(true);
  });

  it("predicts Strong/Weak Market Links and warns on Refinery cannibalization", () => {
    const rockyMoon = bodies.find((b) => b.bodyId === 7)!; // HIP 88323 A 2 a (Rocky body)
    const plans: ConstructionPlanItem[] = [
      {
        id: "port1",
        layer: "local",
        bodyId: rockyMoon.bodyId,
        slotKind: "orbital",
        slotIndex: 0,
        facilityKey: "starport_coriolis",
        customName: "Refinery Anchor",
        status: "planned",
        priority: 0,
        notes: null,
        updatedBy: null,
        updatedAt: "2026-12-13T00:00:00Z",
      },
      {
        id: "hub1",
        layer: "local",
        bodyId: rockyMoon.bodyId,
        slotKind: "surface",
        slotIndex: 0,
        facilityKey: "hub_refinery",
        customName: null,
        status: "planned",
        priority: 1,
        notes: null,
        updatedBy: null,
        updatedAt: "2026-12-13T00:00:00Z",
      },
      // Remote Industrial facility on another body adds 0.05 Weak Link bleed
      {
        id: "remote1",
        layer: "local",
        bodyId: 23,
        slotKind: "surface",
        slotIndex: 0,
        facilityKey: "hub_industrial",
        customName: null,
        status: "planned",
        priority: 2,
        notes: null,
        updatedBy: null,
        updatedAt: "2026-12-13T00:00:00Z",
      },
    ];

    const pred = predictBodyEconomy(rockyMoon, plans, catalog);
    expect(pred.shares[0].economy).toBe("Refinery");
    expect(pred.shares[0].protectedTopTwo).toBe(true);
    expect(pred.strongLinkCount).toBe(1);
    expect(pred.weakLinkCount).toBe(1);
    const indShare = pred.shares.find((s) => s.economy === "Industrial");
    expect(indShare?.weakContribution).toBeCloseTo(0.05, 5);
  });

  it("subtracts staged YTEC Fleet Carrier holds and aggregates multiple active depots", () => {
    const depotA: ActiveDepot = {
      marketId: 3963589890,
      bodyId: 40,
      planId: null,
      stationName: "Orbital Construction Site: Lee's Inheritance",
      progress: 0.25,
      complete: false,
      failed: false,
      resources: [
        { symbol: "steel", name: "Steel", required: 10000, provided: 2000, payment: 4000 },
        { symbol: "titanium", name: "Titanium", required: 4000, provided: 1000, payment: 5000 },
      ],
      sourceCmdr: "Dylan Duval",
      updatedAt: "2026-12-13T22:39:45Z",
    };

    const depotB: ActiveDepot = {
      marketId: 3963599618,
      bodyId: 23,
      planId: null,
      stationName: "Orbital Construction Site: Friend Enterprise",
      progress: 0.0,
      complete: false,
      failed: false,
      resources: [
        { symbol: "steel", name: "Steel", required: 5000, provided: 0, payment: 4000 },
      ],
      sourceCmdr: "Dylan Duval",
      updatedAt: "2026-12-13T23:07:11Z",
    };

    const carriers: FleetCarrier[] = [
      {
        marketId: 3715220224,
        callsign: "YTEC",
        name: "ALTAEAYUSH",
        carrierType: "SquadronCarrier",
        ownerCmdr: "Dylan Duval",
        currentSystem: "HIP 88323",
        parkedBodyId: 49,
        tritium: 372,
        totalCapacity: 60000,
        cargoUsed: 5500,
        freeSpace: 47000,
        cargo: [
          { symbol: "steel", name: "Steel", qty: 3500, forSale: 3500, buyOrder: 0 },
          { symbol: "titanium", name: "Titanium", qty: 4000, forSale: 4000, buyOrder: 0 },
        ],
        source: "capi",
        updatedAt: "2026-12-13T12:00:00Z",
      },
    ];

    const shipCargo = new Map<string, number>([["steel", 720]]);
    const single = computeNetDepotDeficits(depotA, carriers, shipCargo);
    const steelSingle = single.find((r) => r.symbol === "steel")!;
    const tiSingle = single.find((r) => r.symbol === "titanium")!;

    expect(steelSingle.rawRemaining).toBe(8000);
    expect(steelSingle.stagedOnCarriers).toBe(3500);
    expect(steelSingle.netDeficit).toBe(4500);
    expect(steelSingle.inShipCargo).toBe(720);
    expect(tiSingle.netDeficit).toBe(0);

    const combined = aggregateActiveDepots([depotA, depotB], carriers, shipCargo);
    const steelCombined = combined.find((r) => r.symbol === "steel")!;
    expect(steelCombined.rawRemaining).toBe(13000);
    expect(steelCombined.netDeficit).toBe(9500);
    expect(steelCombined.depotCount).toBe(2);
  });

  it("distinguishes Comms, Security, and Military Installations from live HIP 88323 manifests", () => {
    const lees: ActiveDepot = {
      marketId: 3963589890,
      bodyId: 40,
      planId: null,
      stationName: "Orbital Construction Site: Lee's Inheritance",
      progress: 0,
      complete: false,
      failed: false,
      resources: [
        { symbol: "steel", name: "Steel", required: 2542, provided: 0, payment: 0 },
        { symbol: "titanium", name: "Titanium", required: 1525, provided: 0, payment: 0 },
        { symbol: "aluminium", name: "Aluminium", required: 1322, provided: 0, payment: 0 },
        { symbol: "microcontrollers", name: "Micro Controllers", required: 13, provided: 0, payment: 0 },
        { symbol: "semiconductors", name: "Semiconductors", required: 34, provided: 0, payment: 0 },
        { symbol: "superconductors", name: "Superconductors", required: 60, provided: 0, payment: 0 },
      ],
      sourceCmdr: "Dylan Duval",
      updatedAt: "2026-12-13T22:39:45Z",
    };

    const friend: ActiveDepot = {
      marketId: 3963599618,
      bodyId: 23,
      planId: null,
      stationName: "Orbital Construction Site: Friend Enterprise",
      progress: 0,
      complete: false,
      failed: false,
      resources: [
        { symbol: "steel", name: "Steel", required: 3080, provided: 0, payment: 0 },
        { symbol: "titanium", name: "Titanium", required: 2341, provided: 0, payment: 0 },
        { symbol: "nonlethalweapons", name: "Non-Lethal Weapons", required: 13, provided: 0, payment: 0 },
      ],
      sourceCmdr: "Dylan Duval",
      updatedAt: "2026-12-13T23:07:11Z",
    };

    const north: ActiveDepot = {
      marketId: 3954568706,
      bodyId: 38,
      planId: null,
      stationName: "Orbital Construction Site: North Terminal",
      progress: 0,
      complete: false,
      failed: false,
      resources: [
        { symbol: "steel", name: "Steel", required: 2966, provided: 0, payment: 0 },
        { symbol: "battleweapons", name: "Battle Weapons", required: 30, provided: 0, payment: 0 },
        { symbol: "reactivearmour", name: "Reactive Armour", required: 30, provided: 0, payment: 0 },
        { symbol: "combatstabilisers", name: "Combat Stabilisers", required: 48, provided: 0, payment: 0 },
      ],
      sourceCmdr: "Dylan Duval",
      updatedAt: "2026-12-13T23:20:00Z",
    };

    expect(inferDepotBuildType(lees, catalog).buildType).toBe("Comms Installation");
    expect(inferDepotBuildType(friend, catalog).buildType).toBe("Security Station");
    expect(inferDepotBuildType(north, catalog).buildType).toBe("Military Installation");

    const confirmed = inferDepotBuildType(
      { ...lees, buildType: "installation_relay" },
      catalog
    );
    expect(confirmed.confirmed).toBe(true);
    expect(confirmed.buildType).toBe("Relay Installation");
  });

  it("unifies journal depots, Spansh/Ardent stations, FSS installations, and DSS Human hints without duplicates", () => {
    const testBodies = bodies.map((b) =>
      b.bodyId === 7
        ? { ...b, surfaceSignals: [{ name: "Human", count: 2 }] }
        : b
    );
    const stations: StationInfo[] = [
      {
        marketId: 4249691395,
        bodyId: 7,
        name: "Shore Refinery",
        stationType: "Planetary Outpost",
        controllingFaction: "YKE Technologies",
        primaryEconomy: "Refinery",
        distanceToArrivalLs: 282.9,
        landingPads: { large: 4, medium: 4, small: 4 },
        state: null,
        latitudeDeg: 7.82,
        longitudeDeg: 38.22,
        source: "spansh",
        updatedAt: "2026-07-04T03:21:59Z",
      },
      {
        marketId: 4249678851,
        bodyId: null,
        name: "Kuleshov Mines",
        stationType: "Outpost",
        controllingFaction: "YKE Technologies",
        primaryEconomy: "Extraction",
        distanceToArrivalLs: 26163.77,
        landingPads: { large: 0, medium: 1, small: 3 },
        state: null,
        source: "baseline",
      },
      {
        marketId: 3715220224,
        bodyId: 49,
        name: "YTEC",
        stationType: "SquadronCarrier",
        controllingFaction: null,
        primaryEconomy: null,
        distanceToArrivalLs: null,
        landingPads: null,
        state: null,
        source: "local_journal",
      },
    ];
    const depots: ActiveDepot[] = [
      {
        marketId: 3963599618,
        bodyId: 23,
        planId: null,
        stationName: "Orbital Construction Site: Friend Enterprise",
        progress: 0.07,
        complete: false,
        failed: false,
        resources: [],
        sourceCmdr: "Dylan Duval",
        updatedAt: "2026-12-14T00:00:00Z",
      },
    ];
    const signals: SystemSignal[] = [
      {
        signalKey: "Outpost::Kuleshov Mines",
        bodyId: null,
        signalName: "Kuleshov Mines",
        signalType: "Outpost",
        isStation: false,
        updatedAt: "2026-12-14T00:00:00Z",
      },
      {
        signalKey: "Installation::Hertz Hub",
        bodyId: null,
        signalName: "Hertz Hub",
        signalType: "Installation",
        isStation: false,
        updatedAt: "2026-12-14T00:00:00Z",
      },
    ];
    const pois: SurfacePoi[] = [
      {
        poiKey: "7::shore refinery",
        bodyId: 7,
        poiName: "Shore Refinery",
        category: "settlement",
        latitudeDeg: 7.82,
        longitudeDeg: 38.22,
        firstSeenAt: "2026-12-14T00:00:00Z",
        lastSeenAt: "2026-12-14T00:00:00Z",
        sightingsCount: 1,
        distinctDays: 1,
      },
    ];

    const idx = buildObservedAssetsIndex(
      testBodies,
      stations,
      depots,
      signals,
      pois,
      catalog
    );

    // Body 7 has Shore Refinery once (POI deduplicated against Spansh station) + Human count 2
    expect(idx.byBody.get(7)?.length).toBe(1);
    expect(idx.byBody.get(7)?.[0].slotKind).toBe("surface");
    expect(idx.byBody.get(7)?.[0].suggestedFacilityKey).toBe("planetary_port_outpost");
    expect(idx.humanSignalsByBody.get(7)).toBe(2);

    // Body 23 has active Friend Enterprise depot
    expect(idx.byBody.get(23)?.[0].cleanName).toBe("Friend Enterprise");
    expect(idx.byBody.get(23)?.[0].state).toBe("active");

    // Carrier filtered out; Kuleshov Mines not duplicated by FSS signal; Hertz Hub unlinked
    expect(idx.byBody.get(49)).toBeUndefined();
    expect(idx.unlinked.map((a) => a.cleanName)).toEqual(["Kuleshov Mines", "Hertz Hub"]);
  });
});
