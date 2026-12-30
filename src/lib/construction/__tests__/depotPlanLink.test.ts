import { describe, expect, it } from "vitest";
import { resolveObservedAssetPlanLink } from "../depotPlanLink";
import type {
  ConstructionPlanItem,
  ObservedBodyAsset,
} from "../../trailblazers/planner";
import type { ActiveDepot } from "../../types";

function makePlan(overrides: Partial<ConstructionPlanItem> = {}): ConstructionPlanItem {
  return {
    id: "plan-1",
    layer: "global",
    bodyId: 1,
    slotKind: "orbital",
    slotIndex: 0,
    facilityKey: "outpost_commercial",
    customName: "Chaviano Relay",
    status: "active",
    priority: 0,
    notes: "",
    updatedBy: null,
    updatedAt: "2026-12-28T00:00:00Z",
    ...overrides,
  };
}

function makeDepot(overrides: Partial<ActiveDepot> = {}): ActiveDepot {
  return {
    marketId: 1001,
    bodyId: 1,
    planId: null,
    stationName: "Orbital Construction Site: Chaviano Relay",
    progress: 0.5,
    complete: false,
    failed: false,
    resources: [],
    sourceCmdr: "CMDR Test",
    updatedAt: "2026-12-28T00:00:00Z",
    ...overrides,
  };
}

function makeAsset(overrides: Partial<ObservedBodyAsset> = {}): ObservedBodyAsset {
  return {
    key: "depot:1001",
    kind: "depot",
    bodyId: 1,
    marketId: 1001,
    name: "Orbital Construction Site: Chaviano Relay",
    cleanName: "Chaviano Relay",
    slotKind: "orbital",
    stationType: "Construction Depot",
    primaryEconomy: null,
    state: "active",
    source: "local_journal",
    suggestedFacilityKey: "outpost_commercial",
    progress: 0.5,
    ...overrides,
  };
}

describe("Plan 75 depot-to-plan link badge resolution (M75.5 / D8)", () => {
  it("shows IN PLAN when depot.planId points to an existing plan", () => {
    const plan = makePlan({ id: "p-live", customName: "Renamed Hub" });
    const depot = makeDepot({ marketId: 1001, planId: "p-live" });
    const planById = new Map([[plan.id, plan]]);
    const res = resolveObservedAssetPlanLink(
      makeAsset(),
      [plan],
      [depot],
      planById,
      new Set(["renamed hub"])
    );
    expect(res.badge).toEqual({ kind: "in_plan", plan });
  });

  it("shows SUGGESTED LINK (not IN PLAN) for an unlinked depot with a name match", () => {
    const plan = makePlan({ id: "p-match", customName: "Chaviano Relay" });
    const depot = makeDepot({ marketId: 1001, planId: null });
    const planById = new Map([[plan.id, plan]]);
    const res = resolveObservedAssetPlanLink(
      makeAsset(),
      [plan],
      [depot],
      planById,
      new Set(["chaviano relay"])
    );
    expect(res.badge).toEqual({ kind: "suggested_link", plan });
    expect(res.suggestedPlanId).toBe("p-match");
    expect(res.linkablePlans.map((p) => p.id)).toEqual(["p-match"]);
  });

  it("returns none when depot.planId points to a deleted plan", () => {
    const depot = makeDepot({ marketId: 1001, planId: "deleted-plan-id" });
    const res = resolveObservedAssetPlanLink(
      makeAsset(),
      [],
      [depot],
      new Map(),
      new Set()
    );
    expect(res.badge).toEqual({ kind: "none" });
  });

  it("keeps name-match IN PLAN for non-depot observed assets", () => {
    const stationAsset = makeAsset({
      key: "station:9001",
      kind: "station",
      marketId: 9001,
      cleanName: "Chaviano Relay",
    });
    const res = resolveObservedAssetPlanLink(
      stationAsset,
      [],
      [],
      new Map(),
      new Set(["chaviano relay"])
    );
    expect(res.badge).toEqual({ kind: "in_plan", plan: null });
  });
});
