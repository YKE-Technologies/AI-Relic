import { describe, expect, it } from "vitest";
import { estimateDepotTrips, formatDepotTripsBadge } from "../tripEstimator";

describe("Construction depot trip / landing estimator", () => {
  it("computes ceiling trips from remaining tons and active ship capacity", () => {
    expect(estimateDepotTrips(0, 0, 720)).toEqual({
      rawTrips: 0,
      netTrips: 0,
      capacity: 720,
    });
    expect(estimateDepotTrips(720, 720, 720)).toEqual({
      rawTrips: 1,
      netTrips: 1,
      capacity: 720,
    });
    expect(estimateDepotTrips(721, 721, 720)).toEqual({
      rawTrips: 2,
      netTrips: 2,
      capacity: 720,
    });
  });

  it("formats carrier-covered and partial net deficit trip badges clearly", () => {
    expect(
      formatDepotTripsBadge(estimateDepotTrips(3600, 1440, 720))
    ).toBe("~2 net / 5 landings @ 720t");
    expect(
      formatDepotTripsBadge(estimateDepotTrips(1440, 0, 720))
    ).toBe("~2 landings (carrier-covered) @ 720t");
    expect(
      formatDepotTripsBadge(estimateDepotTrips(720, 720, 720))
    ).toBe("~1 landing @ 720t");
  });
});
