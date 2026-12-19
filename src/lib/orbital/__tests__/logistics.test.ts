import { describe, expect, it } from "vitest";
import baseline from "../../../../data/hip_88323_baseline.json";
import catalog from "../../../../data/trailblazers_catalog.json";
import type { ActiveDepot, FleetCarrier, SystemBody } from "../../types";
import {
  computeSystemEconomyMatrix,
  type ConstructionPlanItem,
  type TrailblazersCatalog,
} from "../../trailblazers/planner";
import { buildCarrierLoadoutPlan, computeTransitWindowCurve } from "../logistics";

const bodies = baseline.bodies as unknown as SystemBody[];
const typedCatalog = catalog as unknown as TrailblazersCatalog;

describe("Phase 9: 4D Transit Window Predictor & Carrier Loadout Optimizer", () => {
  it("computes exact f64 LS transit curves between HIP 88323 Star A and BC 1", () => {
    const startEpoch = 1_765_000_000;
    const analysis = computeTransitWindowCurve(bodies, 1, 46, startEpoch, 30, 60);
    expect(analysis).not.toBeNull();
    expect(analysis!.points.length).toBe(61);
    expect(analysis!.minLs).toBeGreaterThan(20_000);
    expect(analysis!.maxLs).toBeLessThan(35_000);
    expect(analysis!.minLs).toBeLessThanOrEqual(analysis!.currentLs);
    expect(analysis!.maxLs).toBeGreaterThanOrEqual(analysis!.currentLs);
  });

  it("packs net depot deficits into a 25,000 t economy-grouped carrier manifest", () => {
    const depots: ActiveDepot[] = [
      {
        marketId: 1001,
        bodyId: 23,
        planId: null,
        stationName: "Orbital Construction Site: Test",
        progress: 0.25,
        complete: false,
        failed: false,
        sourceCmdr: "CMDR Dylan D",
        updatedAt: "2026-12-13T00:00:00Z",
        resources: [
          { symbol: "steel", name: "Steel", required: 20000, provided: 2000, payment: 4000 },
          { symbol: "cmmcomposite", name: "CMM Composite", required: 12000, provided: 0, payment: 6000 },
          { symbol: "computercomponents", name: "Computer Components", required: 3000, provided: 500, payment: 1200 },
        ],
      },
    ];
    const carriers: FleetCarrier[] = [
      {
        marketId: 3715220224,
        callsign: "YTEC",
        name: "ALTAEAYUSH",
        carrierType: "SquadronCarrier",
        ownerCmdr: "CMDR Dylan D",
        currentSystem: "HIP 88323",
        parkedBodyId: 49,
        tritium: 400,
        totalCapacity: 25000,
        cargoUsed: 3000,
        freeSpace: 22000,
        source: "capi",
        updatedAt: "2026-12-13T00:00:00Z",
        cargo: [{ symbol: "steel", name: "Steel", qty: 3000, forSale: 3000, buyOrder: 0 }],
      },
    ];

    // Net deficits: Steel = 15,000, CMM = 12,000, Computer Components = 2,500 => Total 29,500 t
    const plan = buildCarrierLoadoutPlan(depots, carriers, 750, 25_000);
    expect(plan.totalNetDeficitTons).toBe(29_500);
    expect(plan.totalPackedTons).toBe(25_000);
    expect(plan.overflowTons).toBe(4_500);
    expect(plan.totalHaulerTrips).toBe(Math.ceil(25_000 / 750));
    expect(plan.groups.length).toBeGreaterThan(0);
    expect(plan.groups[0].economy).toBe("Refinery");
  });

  it("summarizes system-wide Strong and Weak economy links across planned bodies", () => {
    const plans: ConstructionPlanItem[] = [
      {
        id: "p1",
        layer: "local",
        bodyId: 23, // B 3
        slotKind: "orbital",
        slotIndex: 0,
        facilityKey: "starport_coriolis",
        customName: "Foundry",
        status: "planned",
        priority: 0,
        notes: null,
        updatedBy: "CMDR Dylan D",
        updatedAt: "2026-12-13T00:00:00Z",
      },
      {
        id: "p2",
        layer: "local",
        bodyId: 23,
        slotKind: "surface",
        slotIndex: 0,
        facilityKey: "hub_refinery",
        customName: null,
        status: "planned",
        priority: 1,
        notes: null,
        updatedBy: "CMDR Dylan D",
        updatedAt: "2026-12-13T00:00:00Z",
      },
      {
        id: "p3",
        layer: "local",
        bodyId: 49, // BC 1 c (landable moon)
        slotKind: "surface",
        slotIndex: 0,
        facilityKey: "settlement_mining_small",
        customName: null,
        status: "planned",
        priority: 2,
        notes: null,
        updatedBy: "CMDR Dylan D",
        updatedAt: "2026-12-13T00:00:00Z",
      },
    ];

    const matrix = computeSystemEconomyMatrix(bodies, plans, typedCatalog);
    expect(matrix.length).toBe(2);
    const b3 = matrix.find((r) => r.bodyId === 23)!;
    expect(b3.strongLinkCount).toBeGreaterThanOrEqual(1);
    expect(b3.weakLinkCount).toBeGreaterThanOrEqual(1);
    expect(b3.topEconomies.length).toBeGreaterThan(0);
  });
});
