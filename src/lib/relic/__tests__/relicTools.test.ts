
import { describe, expect, it } from "vitest";
import baseline from "../../../../data/hip_88323_baseline.json";
import catalogData from "../../../../data/trailblazers_catalog.json";
import type { ActiveDepot, FleetCarrier, SystemBody } from "../../types";
import type { ConstructionPlanItem, TrailblazersCatalog } from "../../trailblazers/planner";
import {
  composeToolFallbackReply,
  executeRelicTool,
  isUiActionTool,
  resolveGroundedReply,
  shouldRequestToolFeedback,
  type RelicToolSnapshot,
} from "../tools";

const bodies = baseline.bodies.map((b) => ({
  ...b,
  source: "baseline",
  composition: b.composition ?? [],
  materials: b.materials ?? [],
  surfaceSignals: b.surfaceSignals ?? [],
})) as SystemBody[];
const catalog = catalogData as TrailblazersCatalog;

const depots: ActiveDepot[] = [
  {
    marketId: 1,
    bodyId: bodies[1]?.bodyId ?? null,
    planId: null,
    stationName: "Shore Refinery",
    progress: 0.4,
    complete: false,
    failed: false,
    resources: [
      { symbol: "steel", name: "Steel", required: 1000, provided: 400, payment: 0 },
      { symbol: "titanium", name: "Titanium", required: 500, provided: 500, payment: 0 },
      { symbol: "water", name: "Water", required: 200, provided: 50, payment: 0 },
    ],
    sourceCmdr: null,
    updatedAt: "2026-12-27T00:00:00Z",
  },
  {
    marketId: 2,
    bodyId: null,
    planId: null,
    stationName: "Orbital Depot Alpha",
    progress: 0.1,
    complete: false,
    failed: false,
    resources: [{ symbol: "aluminium", name: "Aluminium", required: 300, provided: 0, payment: 0 }],
    sourceCmdr: null,
    updatedAt: "2026-12-27T00:00:00Z",
  },
  {
    marketId: 3,
    bodyId: null,
    planId: null,
    stationName: "Finished Dock",
    progress: 1,
    complete: true,
    failed: false,
    resources: [],
    sourceCmdr: null,
    updatedAt: "2026-12-27T00:00:00Z",
  },
];

const carriers: FleetCarrier[] = [
  {
    marketId: 10,
    callsign: "K7X-22B",
    name: "YKE Hauler",
    carrierType: "FleetCarrier",
    ownerCmdr: null,
    currentSystem: "HIP 88323",
    parkedBodyId: bodies[1]?.bodyId ?? null,
    tritium: 400,
    totalCapacity: 25000,
    cargoUsed: 1200,
    freeSpace: 23800,
    cargo: [
      { symbol: "tritium", name: "Tritium", qty: 400, forSale: 0, buyOrder: 0 },
      { symbol: "steel", name: "Steel", qty: 800, forSale: 100, buyOrder: 0 },
    ],
    source: "test",
    updatedAt: "2026-12-27T00:00:00Z",
  },
  {
    marketId: 11,
    callsign: "Z1Z-99Z",
    name: null,
    carrierType: "FleetCarrier",
    ownerCmdr: null,
    currentSystem: "Sol",
    parkedBodyId: null,
    tritium: null,
    totalCapacity: null,
    cargoUsed: null,
    freeSpace: null,
    cargo: [{ symbol: "tritium", name: "Tritium", qty: 9999, forSale: 0, buyOrder: 0 }],
    source: "test",
    updatedAt: "2026-12-27T00:00:00Z",
  },
];

const facilityA = catalog.facilities[0];
const facilityB = catalog.facilities.find((f) => f.key !== facilityA.key && f.name !== facilityA.name) ?? facilityA;
const bodyA = bodies[1];
const bodyB = bodies[2] ?? bodies[0];

const plans: ConstructionPlanItem[] = [
  {
    id: "p1",
    layer: "local",
    bodyId: bodyA.bodyId,
    slotKind: "orbital",
    slotIndex: 0,
    facilityKey: facilityA.key,
    customName: null,
    status: "planned",
    priority: 0,
    notes: null,
    updatedBy: null,
    updatedAt: "2026-12-27T00:00:00Z",
  },
  {
    id: "p2",
    layer: "local",
    bodyId: bodyB.bodyId,
    slotKind: "surface",
    slotIndex: 1,
    facilityKey: facilityB.key,
    customName: null,
    status: "planned",
    priority: 0,
    notes: null,
    updatedBy: null,
    updatedAt: "2026-12-27T00:00:00Z",
  },
];

const snapshot: RelicToolSnapshot = {
  systemName: "HIP 88323",
  bodies,
  depots,
  carriers,
  plans,
  catalog,
  shipCargoCapacity: 720,
  shipCargoBySymbol: new Map(),
};

describe("Plan 25 — Nadir whitelisted tool executor", () => {
  it("lists only the named depot's remaining commodities for depotName", () => {
    const out = executeRelicTool(snapshot, "query_depot_bottleneck", { depotName: "shore refinery" });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Shore Refinery");
    expect(out.text).toContain("Steel: 600 t remaining");
    expect(out.text).toContain("Water: 150 t remaining");
    expect(out.text).not.toContain("Titanium");
    expect(out.text).not.toContain("Aluminium");
    expect(out.text).not.toContain("Orbital Depot Alpha");
  });

  it("returns a clear not-found message with suggestions for unknown depots", () => {
    const out = executeRelicTool(snapshot, "query_depot_bottleneck", { depotName: "Nowhere Depot" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain('No active HIP 88323 construction depot matches "Nowhere Depot"');
    expect(out.text).toContain("Shore Refinery");
  });

  it("reports completed depots and keeps the system-wide summary without args", () => {
    const done = executeRelicTool(snapshot, "query_depot_bottleneck", { depotName: "Finished Dock" });
    expect(done.text).toContain("Finished Dock is complete");
    const all = executeRelicTool(snapshot, "query_depot_bottleneck");
    expect(all.ok).toBe(true);
    expect(all.text).toContain("Top Bottlenecks:");
    expect(all.text).toContain("Aluminium");
  });

  it("does not silently answer for a different requested system", () => {
    const out = executeRelicTool(snapshot, "query_depot_bottleneck", { system: "HIP 88536" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("HIP 88536");
    const same = executeRelicTool(snapshot, "query_carrier_staging", { system: "hip 88323" });
    expect(same.ok).toBe(true);
  });

  it("filters carrier manifests by commodity and ignores carriers outside the active system", () => {
    const out = executeRelicTool(snapshot, "query_carrier_staging", { commodity: "tritium" });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("K7X-22B");
    expect(out.text).toContain("400 t");
    expect(out.text).not.toContain("Z1Z-99Z");
    expect(out.text).not.toContain("Steel");

    const missing = executeRelicTool(snapshot, "query_carrier_staging", { commodity: "Gold" });
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain('No staged HIP 88323 carrier manifest lists "Gold"');
    expect(missing.text).toContain("Tritium");
  });

  it("scopes the slot plan by bodyName and reports unknown bodies with suggestions", () => {
    const shortA = bodyA.name.replace(/^HIP 88323\s*/i, "");
    const out = executeRelicTool(snapshot, "simulate_slot_plan", { bodyName: shortA });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Matching Slots: 1");
    expect(out.text).toContain(facilityA.name);

    const missing = executeRelicTool(snapshot, "simulate_slot_plan", { bodyName: "ZZ 99" });
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain('Could not match HIP 88323 body "ZZ 99"');

    const unknownFac = executeRelicTool(snapshot, "simulate_slot_plan", { facilityType: "warp core" });
    expect(unknownFac.ok).toBe(false);
    expect(unknownFac.text).toContain('Unknown facility type "warp core"');

    const ledger = executeRelicTool(snapshot, "simulate_slot_plan");
    expect(ledger.text).toContain("Planned/Built Slots: 2");
  });

  it("returns UI action descriptors for focus_body and set_map_epoch", () => {
    const shortA = bodyA.name.replace(/^HIP 88323\s*/i, "");
    const focus = executeRelicTool(snapshot, "focus_body", { bodyName: shortA });
    expect(focus.ok).toBe(true);
    expect(focus.action).toEqual({ kind: "focus_body", bodyId: bodyA.bodyId });

    expect(executeRelicTool(snapshot, "set_map_epoch", { offsetHours: 24 }).action).toEqual({
      kind: "epoch_shift",
      seconds: 86400,
    });
    expect(executeRelicTool(snapshot, "set_map_epoch", { offset: "now" }).action).toEqual({ kind: "epoch_now" });
    expect(executeRelicTool(snapshot, "set_map_epoch", { offset: "soon" }).ok).toBe(false);
  });

  it("refuses non-whitelisted tools and tolerates non-object args", () => {
    const blocked = executeRelicTool(snapshot, "run_shell", { cmd: "dir" });
    expect(blocked.ok).toBe(false);
    expect(blocked.text).toContain("Blocked unsupported tool");
    const weird = executeRelicTool(snapshot, "query_carrier_staging", "Tritium" as unknown as Record<string, unknown>);
    expect(weird.text).toContain("Staged HIP 88323 Carriers (1)");
  });

  it("skips the feedback round only for simple UI actions", () => {
    expect(isUiActionTool("focus_body")).toBe(true);
    expect(shouldRequestToolFeedback("focus_body")).toBe(false);
    expect(shouldRequestToolFeedback("set_map_epoch")).toBe(false);
    expect(shouldRequestToolFeedback("query_depot_bottleneck")).toBe(true);
    expect(shouldRequestToolFeedback("simulate_slot_plan")).toBe(true);
    expect(shouldRequestToolFeedback("query_carrier_staging")).toBe(true);
    expect(shouldRequestToolFeedback("run_shell")).toBe(false);
  });

  it("prefers grounded second-pass prose and falls back to prose plus tool output", () => {
    expect(resolveGroundedReply("Checking.", "Steel: 600 t", "Shore Refinery still needs 600 t of Steel.")).toBe(
      "Shore Refinery still needs 600 t of Steel."
    );
    expect(resolveGroundedReply("Checking.", "Steel: 600 t", "  ")).toBe("Checking.\n\nSteel: 600 t");
    expect(composeToolFallbackReply("", "Camera locked.")).toBe("Camera locked.");
  });
});
