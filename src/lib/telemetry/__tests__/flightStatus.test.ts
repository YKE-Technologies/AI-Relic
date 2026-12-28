import { describe, expect, it } from "vitest";
import type {
  ActiveDepot,
  CargoItem,
  PilotKinematicAnchor,
  PilotState,
} from "../../types";
import {
  computeDepotMatchTons,
  deriveFlightStatus,
} from "../flightStatus";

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
    updatedAt: "",
    ...overrides,
  };
}

function cargo(symbol: string, count: number): CargoItem {
  return { symbol, name: symbol, count, stolen: 0 };
}

function depot(
  resources: Array<[string, number, number]>,
  flags: Partial<Pick<ActiveDepot, "complete" | "failed">> = {}
): ActiveDepot {
  return {
    marketId: Math.floor(Math.random() * 1e9),
    bodyId: null,
    planId: null,
    stationName: "Depot",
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
    ...flags,
  };
}

/** Reference implementation copied from ActiveShipCargoBar's summary.matchesDepot. */
function activeShipCargoBarMatchesDepot(
  hold: CargoItem[],
  depots: ActiveDepot[]
): number {
  const need = new Map<string, number>();
  for (const d of depots) {
    if (d.complete || d.failed) continue;
    for (const r of d.resources) {
      const rem = Math.max(0, r.required - r.provided);
      if (rem > 0) need.set(r.symbol, (need.get(r.symbol) ?? 0) + rem);
    }
  }
  const bySym = new Map<string, number>();
  for (const item of hold) bySym.set(item.symbol, (bySym.get(item.symbol) ?? 0) + item.count);
  let matches = 0;
  for (const [sym, count] of bySym) {
    if (count <= 0) continue;
    matches += Math.min(count, need.get(sym) ?? 0);
  }
  return matches;
}

const profile = { shipCargoCapacity: 720 };

describe("deriveFlightStatus", () => {
  it("shows DOCKED with the station from the journal", () => {
    const v = deriveFlightStatus(
      pilot({ docked: true, dockedStation: "Trailblazer Echo", currentBodyName: "HIP 88323 1" }),
      anchor({ mode: "docked", originStationName: "Trailblazer Echo" }),
      profile,
      []
    );
    expect(v.docked).toBe(true);
    expect(v.stateKind).toBe("docked");
    expect(v.modeLabel).toBe("DOCKED · Trailblazer Echo");
    expect(v.dockedStation).toBe("Trailblazer Echo");
  });

  it("shows SC → destination while in supercruise transit", () => {
    const v = deriveFlightStatus(
      pilot(),
      anchor({ mode: "supercruise_transit", destName: "HIP 88323 Trailblazer Echo", scoActive: true }),
      profile,
      []
    );
    expect(v.stateKind).toBe("supercruise");
    expect(v.modeLabel).toBe("SC → Trailblazer Echo");
    expect(v.destination).toBe("Trailblazer Echo");
    expect(v.scoActive).toBe(true);
  });

  it("shows GLIDE / ORBITAL with the body near a surface", () => {
    const latLonAlt = {
      bodyId: 3,
      bodyName: "HIP 88323 2 a",
      latitudeDeg: 1,
      longitudeDeg: 2,
      altitudeM: 1000,
      headingDeg: null,
      planetRadiusM: null,
    };
    const glide = deriveFlightStatus(pilot(), anchor({ mode: "glide", latLonAlt }), profile, []);
    expect(glide.stateKind).toBe("glide");
    expect(glide.modeLabel).toBe("GLIDE · 2 a");
    const orbital = deriveFlightStatus(
      pilot(),
      anchor({ mode: "surface_or_orbital", latLonAlt }),
      profile,
      []
    );
    expect(orbital.stateKind).toBe("orbital");
    expect(orbital.modeLabel).toBe("ORBITAL · 2 a");
  });

  it("falls back to journal pilot fields when telemetry is missing", () => {
    const v = deriveFlightStatus(
      pilot({ currentBodyName: "HIP 88323 4", cargoCount: 100 }),
      null,
      profile,
      []
    );
    expect(v.liveTelemetryUsed).toBe(false);
    expect(v.system).toBe("HIP 88323");
    expect(v.body).toBe("4");
    expect(v.modeLabel).toBe("IN SYSTEM · 4");
    expect(v.confidence).toBeNull();
  });

  it("treats an offline anchor as missing telemetry", () => {
    const v = deriveFlightStatus(pilot(), anchor({ mode: "offline" }), profile, []);
    expect(v.liveTelemetryUsed).toBe(false);
    expect(v.modeLabel).toBe("IN SYSTEM");
  });

  it("reports OFFLINE with no pilot and no telemetry", () => {
    const v = deriveFlightStatus(null, null, null, null);
    expect(v.stateKind).toBe("offline");
    expect(v.modeLabel).toBe("OFFLINE");
    expect(v.cmdrName).toBeNull();
    expect(v.cargoTons).toBe(0);
    expect(v.depotMatchTons).toBe(0);
  });

  it("still reports the system when the pilot is outside HIP 88323", () => {
    const v = deriveFlightStatus(
      pilot({ currentSystem: "Sol", currentSystemAddress: 10477373803 }),
      anchor({ inHip88323: false, systemAddress: 10477373803, mode: "supercruise_transit", destName: "Sol Earth" }),
      profile,
      []
    );
    expect(v.system).toBe("Sol");
    expect(v.modeLabel).toBe("SC → Earth");
  });

  it("honors telemetry privacy mode", () => {
    const a = anchor({ mode: "supercruise_transit", destName: "HIP 88323 1" });
    const off = deriveFlightStatus(pilot(), a, profile, [], { privacyMode: "off" });
    expect(off.liveTelemetryUsed).toBe(false);
    expect(off.destination).toBeNull();
    const dockedOnly = deriveFlightStatus(pilot(), a, profile, [], { privacyMode: "docked_only" });
    expect(dockedOnly.liveTelemetryUsed).toBe(false);
  });

  it("marks estimated / sector-only confidence", () => {
    const v = deriveFlightStatus(pilot(), anchor({ confidence: "estimated" }), profile, []);
    expect(v.estimated).toBe(true);
    const exact = deriveFlightStatus(pilot(), anchor({ confidence: "exact" }), profile, []);
    expect(exact.estimated).toBe(false);
  });

  it("computes hold fill against profile capacity", () => {
    const v = deriveFlightStatus(pilot({ cargoCount: 360 }), null, profile, []);
    expect(v.cargoTons).toBe(360);
    expect(v.cargoCapacity).toBe(720);
    expect(v.fillPct).toBe(50);
    const noProfile = deriveFlightStatus(pilot({ cargoCount: 10 }), null, null, []);
    expect(noProfile.cargoCapacity).toBe(720);
  });

  it("matches hold cargo against open depot deficits", () => {
    const hold = [cargo("steel", 200), cargo("titanium", 50), cargo("gold", 10)];
    const depots = [
      depot([["steel", 500, 380], ["titanium", 20, 0]]),
      depot([["steel", 100, 0]]),
    ];
    const v = deriveFlightStatus(pilot({ cargo: hold, cargoCount: 260 }), null, profile, depots);
    // steel: min(200, 120 + 100) = 200; titanium: min(50, 20) = 20; gold: 0
    expect(v.depotMatchTons).toBe(220);
  });

  it("reports zero depot match for an empty hold", () => {
    const v = deriveFlightStatus(pilot(), null, profile, [depot([["steel", 500, 0]])]);
    expect(v.depotMatchTons).toBe(0);
    expect(v.fillPct).toBe(0);
  });

  it("equals ActiveShipCargoBar's matchesDepot, ignoring complete/failed depots", () => {
    const hold = [cargo("steel", 64), cargo("steel", 30), cargo("cmmcomposite", 300), cargo("water", 5)];
    const depots = [
      depot([["steel", 200, 150], ["cmmcomposite", 1000, 900]]),
      depot([["steel", 999, 0]], { complete: true }),
      depot([["cmmcomposite", 999, 0]], { failed: true }),
      depot([["water", 3, 3], ["steel", 40, 10]]),
    ];
    expect(computeDepotMatchTons(hold, depots)).toBe(
      activeShipCargoBarMatchesDepot(hold, depots)
    );
  });
});
