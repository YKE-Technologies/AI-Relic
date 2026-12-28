import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CostOfMistakesBlock } from "../FinanceBankPanel";
import type { CostOfMistakesSnapshot } from "../../../lib/types";

describe("Plan 61: CostOfMistakesBlock rendering", () => {
  it("renders headline mistakes total, separate assessed fines, and separate service cost lines", () => {
    const snapshot: CostOfMistakesSnapshot = {
      mistakesTotal: 2_911_898,
      finesPaidTotal: 8_899,
      finesPaidCount: 5,
      bountiesPaidTotal: 0,
      bountiesPaidCount: 0,
      rebuyTotal: 2_902_999,
      rebuyCount: 1,
      finesAssessedTotal: 7_000,
      finesAssessedCount: 3,
      serviceTotal: 84_402,
      refuelTotal: 6_008,
      refuelCount: 1,
      repairTotal: 9_651,
      repairCount: 2,
      ammoTotal: 25,
      ammoCount: 1,
      dronesTotal: 6_464,
      dronesCount: 1,
      srvRestockTotal: 62_254,
      srvRestockCount: 1,
      categories: [],
      recentEvents: [
        {
          id: 1,
          timestamp: "2026-12-18T16:48:35Z",
          category: "fine_paid",
          amount: 1071,
          faction: "Purple Fortune Partners",
          detail: "Global payoff",
        },
      ],
      backfillDone: true,
    };

    const html = renderToStaticMarkup(
      createElement(CostOfMistakesBlock, { data: snapshot, error: null })
    );

    expect(html).toContain("Cost of Mistakes");
    // Headline total = 2,911,898 -> 2.91 M cr
    expect(html).toContain("2.91 M cr");
    // Fines paid & Rebuy
    expect(html).toContain("Fines Paid");
    expect(html).toContain("8,899 cr");
    expect(html).toContain("Ship Rebuys");
    expect(html).toContain("2.90 M cr");
    // Fines assessed shown separately for comparison
    expect(html).toContain("Fines Assessed");
    expect(html).toContain("7,000 cr");
    expect(html).toContain("not added to paid totals");
    // Separate service spending labelled as service costs, not mistakes
    expect(html).toContain("Service Costs (Not Mistakes)");
    expect(html).toContain("84,402 cr");
    expect(html).toContain("Refuel");
    expect(html).toContain("6,008 cr");
    expect(html).toContain("Repair");
    expect(html).toContain("9,651 cr");
    expect(html).toContain("Ammo");
    expect(html).toContain("25 cr");
    expect(html).toContain("Drones");
    expect(html).toContain("6,464 cr");
    expect(html).toContain("SRV Restock");
    expect(html).toContain("62,254 cr");
  });

  it("renders an inline alert on load error instead of an empty block", () => {
    const html = renderToStaticMarkup(
      createElement(CostOfMistakesBlock, {
        data: null,
        error: "DB lock poisoned",
      })
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain("Failed to load Cost of Mistakes ledger");
    expect(html).toContain("DB lock poisoned");
  });
});
