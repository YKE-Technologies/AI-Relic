import { describe, expect, it } from "vitest";
import {
  buildDefaultParTargets,
  evaluateCarrierBackfill,
  TRAILBLAZER_CATEGORIES,
} from "../carrierReserves";
import type { ActiveDepot, FleetCarrier } from "../../types";

function mockCarrier(
  marketId: number,
  callsign: string,
  cargo: Array<{ symbol: string; name: string; qty: number }>
): FleetCarrier {
  return {
    marketId,
    callsign,
    name: callsign,
    carrierType: "FleetCarrier",
    ownerCmdr: "CMDR Test",
    currentSystem: "HIP 88323",
    parkedBodyId: 23,
    tritium: 500,
    totalCapacity: 25_000,
    cargoUsed: cargo.reduce((a, c) => a + c.qty, 0),
    freeSpace: 25_000 - cargo.reduce((a, c) => a + c.qty, 0),
    cargo: cargo.map((c) => ({ ...c, forSale: 0, buyOrder: 0 })),
    source: "local_journal",
    updatedAt: "2026-12-20T00:00:00Z",
  };
}

describe("Carrier Category Roles & Trailblazers Backfill Reserve", () => {
  it("computes backfill deficits even with 0 active depots and flags off-role cargo", () => {
    const par = buildDefaultParTargets(25_000);
    const carriers = [
      mockCarrier(1001, "YTEC-1", [
        { symbol: "steel", name: "Steel", qty: 4000 },
        { symbol: "water", name: "Water", qty: 500 }, // Chemicals — off-role for Metals carrier
      ]),
    ];

    const summary = evaluateCarrierBackfill(
      carriers,
      [],
      { 1001: ["Metals"] },
      par
    );

    expect(TRAILBLAZER_CATEGORIES).toContain("Metals");
    expect(summary.carrierReports).toHaveLength(1);
    const rep = summary.carrierReports[0];
    expect(rep.offRoleTons).toBe(500);
    const steelRow = rep.rows.find((r) => r.symbol === "steel");
    expect(steelRow).toBeDefined();
    expect(steelRow!.parTons).toBe(6000);
    expect(steelRow!.stagedOnCarrier).toBe(4000);
    expect(steelRow!.backfillNeeded).toBe(2000);
    expect(summary.totalSystemBackfill).toBeGreaterThanOrEqual(2000);
  });

  it("computes immediate rotation pull against active construction depots", () => {
    const par = { steel: 6000 };
    const carriers = [
      mockCarrier(1001, "YTEC-1", [{ symbol: "steel", name: "Steel", qty: 4000 }]),
    ];
    const depots: ActiveDepot[] = [
      {
        marketId: 9001,
        bodyId: 23,
        planId: null,
        stationName: "Orbital Construction Site: Test",
        progress: 0.2,
        complete: false,
        failed: false,
        resources: [
          {
            symbol: "steel",
            name: "Steel",
            required: 5000,
            provided: 1500,
            payment: 4500,
          },
        ],
        sourceCmdr: "CMDR Test",
        updatedAt: "2026-12-20T00:00:00Z",
      },
    ];

    const summary = evaluateCarrierBackfill(
      carriers,
      depots,
      { 1001: ["Metals"] },
      par
    );
    expect(summary.immediateDepotPullTons).toBe(3500);
  });
});
