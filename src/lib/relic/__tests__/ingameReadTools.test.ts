import { describe, expect, it } from "vitest";
import baseline from "../../../../data/hip_88323_baseline.json";
import type {
  ActiveDepot,
  PilotKinematicAnchor,
  PilotState,
  StationInfo,
  SystemBody,
} from "../../types";
import {
  executeRelicTool,
  formatLoreSearchOutcome,
  loreSearchQuery,
  RELIC_TOOL_WHITELIST,
  shouldRequestToolFeedback,
  type RelicToolSnapshot,
} from "../tools";
import { routeOfflineRelicCommand } from "../conversationMemory";

const bodies = baseline.bodies.map((b) => ({
  ...b,
  source: "baseline",
  composition: b.composition ?? [],
  materials: b.materials ?? [],
  surfaceSignals: b.surfaceSignals ?? [],
})) as SystemBody[];

const shoreBodyId = bodies[1]?.bodyId ?? 1;

const depots: ActiveDepot[] = [
  {
    marketId: 1,
    bodyId: shoreBodyId,
    planId: null,
    stationName: "Shore Refinery",
    progress: 0.4,
    complete: false,
    failed: false,
    resources: [
      { symbol: "steel", name: "Steel", required: 1000, provided: 400, payment: 0 },
      { symbol: "titanium", name: "Titanium", required: 500, provided: 100, payment: 0 },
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
    resources: [
      { symbol: "steel", name: "Steel", required: 300, provided: 0, payment: 0 },
      { symbol: "aluminium", name: "Aluminium", required: 300, provided: 0, payment: 0 },
    ],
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

const stations: StationInfo[] = [
  {
    marketId: 1,
    bodyId: shoreBodyId,
    name: "SHORE REFINERY",
    stationType: "Crater Outpost",
    controllingFaction: "YKE Technologies",
    primaryEconomy: "Refinery",
    services: ["Dock", "Market"],
    distanceToArrivalLs: 812.5,
    landingPads: { large: 1, medium: 2, small: 3 },
    state: null,
  },
  {
    marketId: 50,
    bodyId: null,
    name: "Quiet Hub",
    stationType: "Orbis Starport",
    controllingFaction: null,
    primaryEconomy: "High Tech",
    distanceToArrivalLs: 40,
    landingPads: { large: 8, medium: 8, small: 4 },
    state: null,
  },
];

function pilot(overrides: Partial<PilotState> = {}): PilotState {
  return {
    cmdrName: "Dylan D",
    shipType: "Type-9 Heavy",
    shipName: "Relic Hauler",
    shipIdent: "YKE-01",
    currentSystem: "HIP 88323",
    currentSystemAddress: 560182888811,
    currentBodyId: null,
    currentBodyName: "HIP 88323 A 2",
    docked: false,
    dockedStation: null,
    dockedMarketId: null,
    cargoCount: 300,
    cargo: [
      { symbol: "steel", name: "Steel", count: 200, stolen: 0 },
      { symbol: "titanium", name: "Titanium", count: 100, stolen: 0 },
    ],
    updatedAt: "2026-12-27T00:00:00Z",
    ...overrides,
  };
}

function anchor(overrides: Partial<PilotKinematicAnchor> = {}): PilotKinematicAnchor {
  return {
    userId: "self",
    cmdrName: "Dylan D",
    handle: null,
    shipType: "Type-9 Heavy",
    isSelf: true,
    systemAddress: 560182888811,
    inHip88323: true,
    mode: "supercruise_transit",
    confidence: "high",
    originBodyId: null,
    originStationName: null,
    destBodyId: null,
    destName: "Shore Refinery",
    departedAtUtc: 0,
    scoActive: false,
    fuelBurnRateTps: 0,
    latLonAlt: null,
    paceFactor: 1,
    privacyMode: "full",
    updatedAt: "2026-12-27T00:00:00Z",
    ...overrides,
  };
}

const snapshot: RelicToolSnapshot = {
  systemName: "HIP 88323",
  bodies,
  stations,
  depots,
  shipCargoCapacity: 720,
  shipCargoBySymbol: new Map(),
  pilot: pilot(),
  selfAnchor: anchor(),
  privacyMode: "full",
};

describe("Plan 28 — Nadir in-game read tools", () => {
  it("registers the five read-only tools and routes them through the feedback loop", () => {
    for (const t of [
      "get_flight_status",
      "query_depot_manifest",
      "match_hold_to_depots",
      "lookup_body_or_station",
      "search_lore",
    ]) {
      expect(RELIC_TOOL_WHITELIST).toContain(t);
      expect(shouldRequestToolFeedback(t)).toBe(true);
    }
    expect(RELIC_TOOL_WHITELIST).toHaveLength(10);
    expect(executeRelicTool(snapshot, "write_planning_note").ok).toBe(false);
  });

  it("M28.1 get_flight_status reports ship, mode, destination Shore Refinery and hold", () => {
    const out = executeRelicTool(snapshot, "get_flight_status");
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Ship: Type-9 Heavy");
    expect(out.text).toContain("System: HIP 88323");
    expect(out.text).toContain("SC → Shore Refinery");
    expect(out.text).toContain("Destination: Shore Refinery");
    expect(out.text).toContain("Docked: no");
    expect(out.text).toContain("Steel 200 t");
    expect(out.text).toContain("Destination depot Shore Refinery still needs");
    expect(out.text).toContain("Steel 600 t (hold 200 t)");
    expect(out.action).toBeUndefined();
  });

  it("M28.1 get_flight_status reports docked state and handles missing telemetry", () => {
    const docked = executeRelicTool(
      {
        ...snapshot,
        selfAnchor: null,
        pilot: pilot({ docked: true, dockedStation: "SHORE REFINERY", dockedMarketId: 1 }),
      },
      "get_flight_status"
    );
    expect(docked.text).toContain("Docked: yes at SHORE REFINERY");
    expect(docked.text).toContain("Docked at depot Shore Refinery still needs");

    const none = executeRelicTool({ ...snapshot, pilot: null, selfAnchor: null }, "get_flight_status");
    expect(none.ok).toBe(false);
    expect(none.text).toContain("No flight telemetry");
  });

  it("M28.1 get_flight_status honors telemetry privacy (no live destination when off)", () => {
    const out = executeRelicTool({ ...snapshot, privacyMode: "off" }, "get_flight_status");
    expect(out.ok).toBe(true);
    expect(out.text).not.toContain("Destination: Shore Refinery");
    expect(out.text).toContain("Live telemetry: not in use");
  });

  it("M28.1 query_depot_manifest lists one depot's remaining resources with runs (case-insensitive)", () => {
    const out = executeRelicTool(snapshot, "query_depot_manifest", { depotName: "SHORE REFINERY" });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Manifest: Shore Refinery");
    expect(out.text).toContain("Steel: 600 t remaining of 1,000 t (1 runs @ 720t) · hold has 200 t");
    expect(out.text).toContain("Titanium: 400 t remaining");
    expect(out.text).toContain("Water: 150 t remaining");
    expect(out.text).not.toContain("Aluminium");
    expect(out.text).not.toContain("Orbital Depot Alpha");
    expect(out.text).toContain("Current hold covers 300 t of this manifest.");
  });

  it("M28.1 query_depot_manifest falls back to the destination depot and suggests on unknown names", () => {
    const dest = executeRelicTool(snapshot, "query_depot_manifest");
    expect(dest.ok).toBe(true);
    expect(dest.text).toContain("Manifest: Shore Refinery (current destination)");

    const missing = executeRelicTool(snapshot, "query_depot_manifest", { depotName: "Nowhere" });
    expect(missing.ok).toBe(false);
    expect(missing.text).toContain("Active depots: Shore Refinery, Orbital Depot Alpha.");

    const done = executeRelicTool(snapshot, "query_depot_manifest", { depotName: "Finished Dock" });
    expect(done.text).toContain("Finished Dock is complete");

    const stationOnly = executeRelicTool(snapshot, "query_depot_manifest", { depotName: "Quiet Hub" });
    expect(stationOnly.ok).toBe(false);
    expect(stationOnly.text).toContain("Quiet Hub is a known HIP 88323 station but has no active construction depot.");

    const other = executeRelicTool(snapshot, "query_depot_manifest", { depotName: "Shore Refinery", system: "HIP 88536" });
    expect(other.ok).toBe(false);
  });

  it("M28.2 match_hold_to_depots maps Steel/Titanium to depots that still need them", () => {
    const out = executeRelicTool(snapshot, "match_hold_to_depots");
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Steel (200 t in hold): Shore Refinery needs 600 t; Orbital Depot Alpha needs 300 t");
    expect(out.text).toContain("Titanium (100 t in hold): Shore Refinery needs 400 t");
    expect(out.text).toContain("2 of 2 hold commodities still needed");
    expect(out.text).not.toContain("Finished Dock");
  });

  it("M28.2 match_hold_to_depots notes commodities no depot needs and empty holds", () => {
    const gold = executeRelicTool(
      {
        ...snapshot,
        pilot: pilot({ cargo: [{ symbol: "gold", name: "Gold", count: 12, stolen: 0 }], cargoCount: 12 }),
      },
      "match_hold_to_depots"
    );
    expect(gold.text).toContain("Gold (12 t in hold): no active HIP 88323 depot still needs it.");

    const empty = executeRelicTool(
      { ...snapshot, pilot: pilot({ cargo: [], cargoCount: 0 }) },
      "match_hold_to_depots"
    );
    expect(empty.ok).toBe(true);
    expect(empty.text).toContain("cargo hold is empty");
  });

  it("M28.2 lookup_body_or_station returns station and body facts", () => {
    const st = executeRelicTool(snapshot, "lookup_body_or_station", { name: "shore refinery" });
    expect(st.ok).toBe(true);
    expect(st.text).toContain("Station: SHORE REFINERY · Crater Outpost");
    expect(st.text).toContain("pads L/M/S: 1/2/3");
    expect(st.text).toContain("economy: Refinery");
    expect(st.text).toContain("Construction depot: 40% built · active");

    const short = bodies[2].name.replace(/^HIP 88323\s*/i, "");
    const body = executeRelicTool(snapshot, "lookup_body_or_station", { name: short });
    expect(body.ok).toBe(true);
    expect(body.text).toContain("Body: " + bodies[2].name);
  });

  it("M28.2 lookup_body_or_station returns suggestions for unknown names", () => {
    const out = executeRelicTool(snapshot, "lookup_body_or_station", { name: "Atlantis" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain('No HIP 88323 body or station matches "Atlantis"');
    expect(out.text).toContain("Quiet Hub");
    expect(executeRelicTool(snapshot, "lookup_body_or_station").ok).toBe(false);
  });

  it("M28.3 search_lore extracts the query and formats vault results", () => {
    expect(loreSearchQuery({ query: " Aisling Duval " })).toBe("Aisling Duval");
    expect(loreSearchQuery(null)).toBe("");
    expect(formatLoreSearchOutcome("Nadir", "[ENTITIES]\nNadir").text).toBe("[ENTITIES]\nNadir");
    expect(formatLoreSearchOutcome("zzz", null).text).toContain('No lore vault records matched "zzz"');
    expect(formatLoreSearchOutcome("", null).ok).toBe(false);
    const refused = formatLoreSearchOutcome("Nadir", null, "Nadir is disabled; lore search is unavailable in Zero-AI Mode.");
    expect(refused.ok).toBe(false);
    expect(refused.text).toContain("Zero-AI Mode");
    // The pure executor never touches the vault itself.
    expect(executeRelicTool(snapshot, "search_lore", { query: "Nadir" }).ok).toBe(false);
  });

  it("adds deterministic offline prefixes without hijacking questions", () => {
    expect(routeOfflineRelicCommand("flight status")).toEqual({ tool: "get_flight_status", args: {} });
    expect(routeOfflineRelicCommand("/cargo match")).toEqual({ tool: "match_hold_to_depots", args: {} });
    expect(routeOfflineRelicCommand("manifest shore refinery")).toEqual({
      tool: "query_depot_manifest",
      args: { depotName: "shore refinery" },
    });
    expect(routeOfflineRelicCommand("manifest")).toEqual({ tool: "query_depot_manifest", args: {} });
    expect(routeOfflineRelicCommand("lookup Quiet Hub")).toEqual({
      tool: "lookup_body_or_station",
      args: { name: "Quiet Hub" },
    });
    expect(routeOfflineRelicCommand("lore Aisling Duval")).toEqual({
      tool: "search_lore",
      args: { query: "Aisling Duval" },
    });
    expect(routeOfflineRelicCommand("lore")).toBeNull();
    expect(routeOfflineRelicCommand("what is my flight status?")).toBeNull();
    expect(routeOfflineRelicCommand("plan")).toEqual({ tool: "simulate_slot_plan", args: {} });
  });
});
