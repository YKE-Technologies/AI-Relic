import { describe, expect, it } from "vitest";
import {
  computeCorporateBalanceSheet,
  validateJournalEntryBalance,
} from "../corporateBalanceSheet";

describe("Plan 107 — Zaonce-Scale Corporate Economy & Double-Entry NAV", () => {
  it("enforces strict double-entry balance and rejects one-sided or imbalanced entries", () => {
    const valid = validateJournalEntryBalance([
      { accountCode: "1000", accountType: "asset", debitCr: 25_000_000, creditCr: 0 },
      { accountCode: "4000", accountType: "revenue", debitCr: 0, creditCr: 25_000_000 },
    ]);
    expect(valid.balanced).toBe(true);
    expect(valid.imbalanceCr).toBe(0);

    const imbalanced = validateJournalEntryBalance([
      { accountCode: "1000", accountType: "asset", debitCr: 25_000_000, creditCr: 0 },
      { accountCode: "4000", accountType: "revenue", debitCr: 0, creditCr: 20_000_000 },
    ]);
    expect(imbalanced.balanced).toBe(false);
    expect(imbalanced.imbalanceCr).toBe(5_000_000);

    const twoSided = validateJournalEntryBalance([
      { accountCode: "1000", accountType: "asset", debitCr: 100, creditCr: 100 },
      { accountCode: "4000", accountType: "revenue", debitCr: 0, creditCr: 0 },
    ]);
    expect(twoSided.balanced).toBe(false);
  });

  it("computes Net Asset Value (NAV) and bounded sovereignty share index accurately", () => {
    const sheet = computeCorporateBalanceSheet({
      liquidCreditsCr: 2_000_000_000,
      carrierTreasuryCr: 3_000_000_000,
      cargoMarkedToMarketCr: 500_000_000,
      fleetHullValueCr: 5_000_000_000,
      weeklyCarrierUpkeepCr: 25_000_000,
      upkeepReserveWeeks: 4,
      outstandingShares: 10_000,
      controlledSystemsCount: 100,
    });
    expect(sheet.totalAssetsCr).toBe(10_500_000_000);
    expect(sheet.totalLiabilitiesCr).toBe(100_000_000);
    expect(sheet.netAssetValueCr).toBe(10_400_000_000);
    expect(sheet.navPerShareCr).toBe(1_040_000);
    expect(sheet.sovereigntyMultiplier).toBe(1.2);
    expect(sheet.indicativeSharePriceCr).toBe(1_248_000);
  });
});
