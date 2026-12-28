import { describe, expect, it } from "vitest";
import type {
  ActiveDepot,
  CargoItem,
  PilotKinematicAnchor,
  PilotState,
  StationInfo,
} from "../../types";
import {
  FLIGHT_CONTEXT_CHAR_BUDGET,
  formatFlightContextForNadir,
  matchDestinationDepot,
  withActiveSystemMarker,
} from "../liveFlightContext";

const NOW = Date.parse("2026-12-27T20:00:00Z");
const FRESH = new Date(NOW - 5_000).toISOString();

function pilot(overrides: Partial<PilotState> = {}): PilotState {
  return {
    cmdrName: "Dylan",
    shipType: "Type-9 Heavy",
    shipName: null,
    shipIdent: null,
    currentSystem: "HIP 88323",
    currentSystemAddress: 560182888811,
    currentBodyId: null,
    currentBodyName: null,
    docked: false,
    dockedStation: null,
    dockedMarketId: null,
    cargoCount: 0,
    cargo: [],
    updatedAt: null,
    ...overrides,
  };
}

function anchor(overrides: Partial<PilotKinematicAnchor> = {}): PilotKinematicAnchor {
  return {
    userId: "local:default",
    cmdrName: "Dylan",
    handle: null,
    shipType: "Type-9 Heavy",
    isSelf: true,
    systemAddress: 560182888811,
    inHip88323: true,
    mode: "normal_space",
    confidence: "exact",
    originBodyId: null,
    originStationName: null,
    destBodyId: null,
    destName: null,
    departedAtUtc: 0,
    scoActive: false,
    fuelBurnRateTps: 0,
    latLonAlt: null,
    paceFactor: 1,
    privacyMode: "live_telemetry",
    updatedAt: FRESH,
    ...overrides,
  };
}

function cargo(symbol: string, count: number, name = symbol): CargoItem {
  return { symbol, name, count, stolen: 0 };
}

let nextMarket = 1000;
function depot(
  stationName: string,
  resources: Array<[string, number, number]>,
  extra: Partial<ActiveDepot> = {}
): ActiveDepot {
  return {
    marketId: nextMarket++,
    bodyId: null,
    planId: null,
    stationName,
    progress: 0,
    complete: false,
    failed: false,
    resources: resources.map(([symbol, required, provided]) => ({
      symbol,
      name: symbol,
      required,
      provided,
      payment: 0,
    })),
    sourceCmdr: null,
    updatedAt: "",
    ...extra,
  };
}

function station(name: string, marketId: number, bodyId: number | null = null): StationInfo {
  return {
    marketId,
    bodyId,
    name,
    stationType: "Outpost",
    controllingFaction: null,
    primaryEconomy: null,
    distanceToArrivalLs: null,
    landingPads: null,
    state: null,
  };
}

const profile = { shipCargoCapacity: 720 };

describe("Plan 26 [FLIGHT] context formatter", () => {
  it("formats a docked ship with station and hold", () => {
    const out = formatFlightContextForNadir({
      pilot: pilot({
        shipName: "Long Haul",
        docked: true,
        dockedStation: "Shore Refinery",
        currentBodyName: "HIP 88323 A 2 A",
        cargoCount: 120,
        cargo: [cargo("steel", 120, "Steel")],
      }),
      selfAnchor: anchor({ mode: "docked", originStationName: "Shore Refinery" }),
      profile,
      depots: [],
      systemName: "HIP 88323",
      nowMs: NOW,
    });
    const first = out.split("\n")[0];
    expect(first).toContain("[FLIGHT] Ship=Long Haul (Type-9 Heavy)");
    expect(first).toContain("System=HIP 88323");
    expect(first).toContain("Body=A 2 A");
    expect(first).toContain("Docked=Shore Refinery");
    expect(first).toContain("Mode=DOCKED");
    expect(first).toContain("Hold=120/720 t");
    expect(out).toContain("Hold contents: Steel 120 t");
    expect(out).not.toContain("last known");
  });

  it("formats supercruise with the locked destination", () => {
    const out = formatFlightContextForNadir({
      pilot: pilot({ currentBodyName: "HIP 88323 A 2", cargoCount: 64, cargo: [cargo("steel", 64, "Steel")] }),
      selfAnchor: anchor({
        mode: "supercruise_transit",
        destName: "SHORE REFINERY",
        fuelBurnRateTps: 0.0123,
      }),
      profile,
      depots: [],
      systemName: "HIP 88323",
      nowMs: NOW,
    });
    const first = out.split("\n")[0];
    expect(first).toContain("Docked=no");
    expect(first).toContain("Mode=SC → SHORE REFINERY");
    expect(first).toContain("Destination=SHORE REFINERY");
    expect(first).toContain("Hold=64/720 t");
    expect(first).toContain("FuelBurn=0.012 t/s");
  });

  it("reports unavailable telemetry when nothing is known", () => {
    const out = formatFlightContextForNadir({
      pilot: null,
      selfAnchor: null,
      profile: null,
      depots: null,
      nowMs: NOW,
    });
    expect(out).toBe("[FLIGHT] Telemetry=unavailable (no live ship state)");

    const empty = formatFlightContextForNadir({
      pilot: pilot({ shipType: null, currentSystem: null }),
      selfAnchor: anchor({ mode: "offline" }),
      profile,
      depots: [],
      nowMs: NOW,
    });
    expect(empty).toContain("Telemetry=unavailable");
  });

  it("falls back to journal-only pilot state when the live anchor is offline", () => {
    const out = formatFlightContextForNadir({
      pilot: pilot({ currentBodyName: "HIP 88323 1" }),
      selfAnchor: anchor({ mode: "offline", destName: "SHORE REFINERY" }),
      profile,
      depots: [],
      systemName: "HIP 88323",
      nowMs: NOW,
    });
    expect(out).toContain("Mode=IN SYSTEM · 1");
    expect(out).toContain("Destination=none");
  });

  it("marks stale anchors as last known with their age", () => {
    const out = formatFlightContextForNadir({
      pilot: pilot(),
      selfAnchor: anchor({
        mode: "supercruise_transit",
        destName: "SHORE REFINERY",
        updatedAt: new Date(NOW - 15 * 60_000).toISOString(),
      }),
      profile,
      depots: [],
      nowMs: NOW,
    });
    expect(out).toContain("Mode=last known SC → SHORE REFINERY (15m old)");
  });

  it("honors telemetry privacy by ignoring the live anchor", () => {
    const out = formatFlightContextForNadir({
      pilot: pilot(),
      selfAnchor: anchor({ mode: "supercruise_transit", destName: "SHORE REFINERY" }),
      profile,
      depots: [],
      privacyMode: "off",
      nowMs: NOW,
    });
    expect(out).not.toContain("SHORE REFINERY");
  });

  it("lists at most six hold commodities, largest first", () => {
    const items = ["a", "b", "c", "d", "e", "f", "g", "h"].map((s, i) => cargo(s, (i + 1) * 10));
    const out = formatFlightContextForNadir({
      pilot: pilot({ cargo: items, cargoCount: 360 }),
      selfAnchor: null,
      profile,
      depots: [],
      nowMs: NOW,
    });
    const line = out.split("\n").find((l) => l.startsWith("Hold contents:")) ?? "";
    expect(line).toBe("Hold contents: h 80 t, g 70 t, f 60 t, e 50 t, d 40 t, c 30 t, +2 more");
  });

  it("stays within the character budget", () => {
    const longName = "Very Long Construction Station Name ".repeat(6);
    const resources: Array<[string, number, number]> = Array.from({ length: 30 }, (_, i) => [
      `commodity_with_a_long_symbol_${i}`,
      100000 + i,
      0,
    ]);
    const out = formatFlightContextForNadir({
      pilot: pilot({
        shipName: "X".repeat(80),
        cargo: resources.map(([s], i) => cargo(s, 1000 + i)),
        cargoCount: 30435,
      }),
      selfAnchor: anchor({ mode: "supercruise_transit", destName: longName }),
      profile,
      depots: [depot(longName, resources)],
      nowMs: NOW,
    });
    expect(out.length).toBeLessThanOrEqual(FLIGHT_CONTEXT_CHAR_BUDGET);
    expect(FLIGHT_CONTEXT_CHAR_BUDGET).toBeLessThanOrEqual(1000);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("Plan 26 destination depot overlap", () => {
  it('resolves destination "Shore Refinery" to its depot and shows hold overlap', () => {
    const shore = depot("SHORE REFINERY", [
      ["steel", 500, 380],
      ["titanium", 40, 0],
      ["water", 10, 10],
    ]);
    const other = depot("Other Site", [["steel", 900, 0]]);
    const out = formatFlightContextForNadir({
      pilot: pilot({ cargo: [cargo("steel", 64, "Steel"), cargo("gold", 5, "Gold")], cargoCount: 69 }),
      selfAnchor: anchor({ mode: "supercruise_transit", destName: "Shore Refinery" }),
      profile,
      depots: [other, shore],
      systemName: "HIP 88323",
      nowMs: NOW,
    });
    const line = out.split("\n").find((l) => l.startsWith("Destination depot")) ?? "";
    expect(line).toContain("Destination depot SHORE REFINERY still needs:");
    expect(line).toContain("steel 120 t (hold 64)");
    expect(line).toContain("titanium 40 t (hold 0)");
    expect(line).not.toContain("water");
    expect(line).toContain("hold covers 64 t of this depot");
    expect(line).not.toContain("Other Site");
  });

  it("falls back to snapshot.stations by name when the depot name differs", () => {
    const d = depot("Construction Site Alpha", [["steel", 100, 20]], { bodyId: 7 });
    const stations = [station("SHORE REFINERY", d.marketId, 7)];
    const m = matchDestinationDepot(
      {
        destination: "Shore Refinery",
        destBodyId: null,
        docked: false,
        dockedStation: null,
        dockedMarketId: null,
        cargo: [cargo("steel", 30)],
        systemName: "HIP 88323",
      },
      [d],
      stations
    );
    expect(m?.depot?.marketId).toBe(d.marketId);
    expect(m?.overlapTons).toBe(30);
  });

  it("falls back to the destination body ID and counts sibling sites", () => {
    const a = depot("Site A", [["steel", 100, 0]], { bodyId: 12 });
    const b = depot("Site B", [["steel", 50, 0]], { bodyId: 12 });
    const m = matchDestinationDepot(
      {
        destination: "A 2 A",
        destBodyId: 12,
        docked: false,
        dockedStation: null,
        dockedMarketId: null,
        cargo: [],
      },
      [a, b],
      []
    );
    expect(m?.label).toBe("Site A");
    expect(m?.otherSitesOnBody).toBe(1);
  });

  it("reports a known station with no active construction depot", () => {
    const out = formatFlightContextForNadir({
      pilot: pilot(),
      selfAnchor: anchor({ mode: "supercruise_transit", destName: "Jameson Hub" }),
      profile,
      depots: [depot("Done Site", [["steel", 10, 0]], { complete: true })],
      stations: [station("Jameson Hub", 55)],
      nowMs: NOW,
    });
    expect(out).toContain("Destination Jameson Hub: known station, no active construction depot");
  });

  it("matches the docked station by market ID", () => {
    const d = depot("Renamed In Game", [["titanium", 80, 30]]);
    const out = formatFlightContextForNadir({
      pilot: pilot({
        docked: true,
        dockedStation: "Old Name",
        dockedMarketId: d.marketId,
        cargo: [cargo("titanium", 20, "Titanium")],
        cargoCount: 20,
      }),
      selfAnchor: null,
      profile,
      depots: [d],
      nowMs: NOW,
    });
    expect(out).toContain("Docked at depot Renamed In Game still needs: titanium 50 t (hold 20)");
  });
});

describe("Plan 26 active system marker", () => {
  it("prefixes the context with the active system name", () => {
    expect(withActiveSystemMarker("Colonia", "[UI CONTEXT] x")).toBe(
      "[ACTIVE_SYSTEM] Colonia\n[UI CONTEXT] x"
    );
    expect(withActiveSystemMarker(null, "y")).toBe("[ACTIVE_SYSTEM] HIP 88323\ny");
    expect(withActiveSystemMarker("A\nB", "y")).toBe("[ACTIVE_SYSTEM] A B\ny");
  });
});
