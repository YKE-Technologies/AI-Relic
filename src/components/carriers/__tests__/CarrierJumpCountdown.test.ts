import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CarrierJumpCountdown,
  DEPARTURE_PASSED_LABEL,
  formatJumpCountdown,
  formatJumpDestination,
  formatJumpTimeUtc,
} from "../CarrierJumpCountdown";
import type { CarrierJumpScheduleEntry } from "../../../lib/types";

const BASE_ENTRY: CarrierJumpScheduleEntry = {
  carrierId: 3715220224,
  carrierType: "SquadronCarrier",
  destinationSystem: "HIP 88323",
  destinationSystemAddress: 560182888811,
  destinationBody: "HIP 88323 BC 2",
  destinationBodyId: 54,
  requestedAt: "2026-12-21T16:32:09Z",
  departureTime: "2026-12-21T16:48:10Z",
  status: "scheduled",
  completedAt: null,
};

describe("Plan 59: Carrier jump countdown formatting & UI", () => {
  it("formats minutes and seconds countdown cleanly", () => {
    const nowMs = Date.parse("2026-12-21T16:32:28Z");
    const res = formatJumpCountdown(BASE_ENTRY.departureTime, nowMs);
    expect(res.state).toBe("countdown");
    expect(res.label).toBe("T-15:42");
  });

  it("formats hour-plus countdowns with HH:MM:SS", () => {
    const nowMs = Date.parse("2026-12-21T15:43:01Z");
    const res = formatJumpCountdown(BASE_ENTRY.departureTime, nowMs);
    expect(res.state).toBe("countdown");
    expect(res.label).toBe("T-01:05:09");
  });

  it("returns passed state at and after DepartureTime", () => {
    const atDep = Date.parse("2026-12-21T16:48:10Z");
    expect(formatJumpCountdown(BASE_ENTRY.departureTime, atDep)).toEqual({
      state: "passed",
      label: DEPARTURE_PASSED_LABEL,
    });

    const afterDep = Date.parse("2026-12-21T16:49:00Z");
    expect(formatJumpCountdown(BASE_ENTRY.departureTime, afterDep)).toEqual({
      state: "passed",
      label: DEPARTURE_PASSED_LABEL,
    });
  });

  it("renders destination, UTC/local departure time, and live countdown for scheduled jump", () => {
    const nowMs = Date.parse("2026-12-21T16:32:28Z");
    const html = renderToStaticMarkup(
      createElement(CarrierJumpCountdown, { entry: BASE_ENTRY, nowMs }),
    );
    expect(html).toContain(formatJumpDestination(BASE_ENTRY));
    expect(html).toContain("HIP 88323");
    expect(html).toContain("HIP 88323 BC 2");
    expect(html).toContain(formatJumpTimeUtc(BASE_ENTRY.departureTime));
    expect(html).toContain("Local");
    expect(html).toContain("T-15:42");
  });

  it("renders awaiting CarrierLocation notice when DepartureTime has passed without completion", () => {
    const nowMs = Date.parse("2026-12-21T16:49:10Z");
    const html = renderToStaticMarkup(
      createElement(CarrierJumpCountdown, { entry: BASE_ENTRY, nowMs }),
    );
    expect(html).toContain("Departure time passed · awaiting CarrierLocation");
  });

  it("renders compact completed notice for completed rows and nothing for undefined/cancelled", () => {
    const completedHtml = renderToStaticMarkup(
      createElement(CarrierJumpCountdown, {
        entry: {
          ...BASE_ENTRY,
          status: "completed",
          completedAt: "2026-12-21T16:48:10Z",
        },
        nowMs: Date.parse("2026-12-21T17:00:00Z"),
      }),
    );
    expect(completedHtml).toContain("Last jump completed");
    expect(completedHtml).toContain("2026-12-21 16:48:10 UTC");

    expect(
      renderToStaticMarkup(
        createElement(CarrierJumpCountdown, {
          entry: undefined,
          nowMs: Date.now(),
        }),
      ),
    ).toBe("");

    expect(
      renderToStaticMarkup(
        createElement(CarrierJumpCountdown, {
          entry: { ...BASE_ENTRY, status: "cancelled" },
          nowMs: Date.now(),
        }),
      ),
    ).toBe("");
  });
});
