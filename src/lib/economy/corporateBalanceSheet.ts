/**
 * Plan 107 M107.2 — Zaonce-Scale Corporate Double-Entry & Net Asset Value (NAV) Engine.
 *
 * Enforces strict double-entry accounting invariants (`SUM(debits) === SUM(credits)`)
 * and computes live Net Asset Value (NAV) and internal YTEC Share Valuation grounded
 * in real commander/carrier/fleet telemetry.
 */

export type CorpAccountType = "asset" | "liability" | "equity" | "revenue" | "expense";

export interface CorpJournalLine {
  accountCode: string;
  accountType: CorpAccountType;
  debitCr: number;
  creditCr: number;
}

export interface DoubleEntryValidation {
  balanced: boolean;
  totalDebitsCr: number;
  totalCreditsCr: number;
  imbalanceCr: number;
  errors: string[];
}

export interface CorporateBalanceSheetInput {
  liquidCreditsCr: number;
  carrierTreasuryCr: number;
  cargoMarkedToMarketCr: number;
  fleetHullValueCr: number;
  weeklyCarrierUpkeepCr: number;
  upkeepReserveWeeks?: number;
  outstandingShares?: number;
  controlledSystemsCount?: number;
}

export interface CorporateBalanceSheet {
  totalAssetsCr: number;
  totalLiabilitiesCr: number;
  netAssetValueCr: number;
  outstandingShares: number;
  navPerShareCr: number;
  sovereigntyMultiplier: number;
  indicativeSharePriceCr: number;
  breakdown: {
    liquidCreditsCr: number;
    carrierTreasuryCr: number;
    cargoMarkedToMarketCr: number;
    fleetHullValueCr: number;
    upkeepReserveCr: number;
  };
}

/**
 * Validates that a double-entry corporate journal entry has at least 2 one-sided lines
 * and balances to the exact credit (`SUM(debits) === SUM(credits)`).
 */
export function validateJournalEntryBalance(
  lines: readonly CorpJournalLine[]
): DoubleEntryValidation {
  const errors: string[] = [];
  if (lines.length < 2) {
    errors.push("A double-entry journal requires at least 2 lines.");
  }

  let totalDebitsCr = 0;
  let totalCreditsCr = 0;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.debitCr < 0 || l.creditCr < 0) {
      errors.push(`Line ${i + 1} (${l.accountCode}) has a negative amount.`);
    }
    if ((l.debitCr > 0 && l.creditCr > 0) || (l.debitCr === 0 && l.creditCr === 0)) {
      errors.push(`Line ${i + 1} (${l.accountCode}) must be strictly one-sided (debit XOR credit).`);
    }
    totalDebitsCr += Math.max(0, Math.round(l.debitCr));
    totalCreditsCr += Math.max(0, Math.round(l.creditCr));
  }

  const imbalanceCr = totalDebitsCr - totalCreditsCr;
  if (imbalanceCr !== 0) {
    errors.push(`Entry is out of balance by ${imbalanceCr.toLocaleString()} Cr.`);
  }

  return {
    balanced: errors.length === 0 && imbalanceCr === 0,
    totalDebitsCr,
    totalCreditsCr,
    imbalanceCr,
    errors,
  };
}

/**
 * Computes YKE Technologies' Net Asset Value (NAV) balance sheet and internal YTEC share index.
 */
export function computeCorporateBalanceSheet(
  input: CorporateBalanceSheetInput
): CorporateBalanceSheet {
  const liquidCreditsCr = Math.max(0, Math.round(input.liquidCreditsCr));
  const carrierTreasuryCr = Math.max(0, Math.round(input.carrierTreasuryCr));
  const cargoMarkedToMarketCr = Math.max(0, Math.round(input.cargoMarkedToMarketCr));
  const fleetHullValueCr = Math.max(0, Math.round(input.fleetHullValueCr));
  const reserveWeeks = Math.max(1, input.upkeepReserveWeeks ?? 4);
  const upkeepReserveCr = Math.max(0, Math.round(input.weeklyCarrierUpkeepCr * reserveWeeks));

  const totalAssetsCr =
    liquidCreditsCr + carrierTreasuryCr + cargoMarkedToMarketCr + fleetHullValueCr;
  const totalLiabilitiesCr = upkeepReserveCr;
  const netAssetValueCr = Math.max(0, totalAssetsCr - totalLiabilitiesCr);

  const outstandingShares = Math.max(1, Math.round(input.outstandingShares ?? 10_000));
  const navPerShareCr = Math.round(netAssetValueCr / outstandingShares);

  // Modest bounded territory valuation premium (1.00x base + 0.002x per controlled system, capped at 1.35x)
  const systems = Math.max(0, input.controlledSystemsCount ?? 0);
  const sovereigntyMultiplier = Math.min(1.35, Number((1 + systems * 0.002).toFixed(3)));
  const indicativeSharePriceCr = Math.round(navPerShareCr * sovereigntyMultiplier);

  return {
    totalAssetsCr,
    totalLiabilitiesCr,
    netAssetValueCr,
    outstandingShares,
    navPerShareCr,
    sovereigntyMultiplier,
    indicativeSharePriceCr,
    breakdown: {
      liquidCreditsCr,
      carrierTreasuryCr,
      cargoMarkedToMarketCr,
      fleetHullValueCr,
      upkeepReserveCr,
    },
  };
}
