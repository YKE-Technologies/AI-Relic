import { useEffect, useMemo, useState } from "react";
import { Building2, Scale, TrendingUp } from "lucide-react";
import { computeCorporateBalanceSheet } from "../../lib/economy/corporateBalanceSheet";
import { getFinanceSnapshot, type FinanceSnapshot } from "../../lib/ipc";
import { formatCreditsCompact } from "../../lib/missions/wmmReadiness";
import { useAppStore } from "../../store/appStore";

/**
 * Plan 107 M107.3 — Zaonce-Scale YKE Technologies Corporate Balance Sheet & NAV Terminal.
 */
export function CorporateTreasuryPanel() {
  const snapshot = useAppStore((s) => s.snapshot);
  const [fin, setFin] = useState<FinanceSnapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getFinanceSnapshot()
      .then((res) => {
        if (!cancelled) setFin(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const carriersCount = snapshot?.carriers.length ?? 0;

  const sheet = useMemo(() => {
    const liquidCreditsCr = (fin?.pilotCredits ?? 0) + (fin?.squadronBank.bankCredits ?? 0);
    const carriers = snapshot?.carriers ?? [];
    const carrierTreasuryCr = fin?.carrierBalance ?? 0;
    const cargoTons = carriers.reduce(
      (sum, c) =>
        sum +
        Math.max(
          0,
          c.cargoUsed ?? c.cargo.reduce((s, item) => s + Math.max(0, item.qty), 0)
        ),
      0
    );
    const cargoMarkedToMarketCr = cargoTons * 12_500;
    const fleetHullValueCr = carriers.length * 5_000_000_000;
    const weeklyCarrierUpkeepCr =
      fin?.squadronBank.weeklyUpkeep ?? carriers.length * 25_000_000;

    return computeCorporateBalanceSheet({
      liquidCreditsCr,
      carrierTreasuryCr,
      cargoMarkedToMarketCr,
      fleetHullValueCr,
      weeklyCarrierUpkeepCr,
      upkeepReserveWeeks: 4,
      outstandingShares: 10_000,
      controlledSystemsCount: Math.max(1, carriers.length),
    });
  }, [fin, snapshot]);

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <Scale className="w-4 h-4 text-accent-hi" />
          <span>YKE Technologies · Corporate Balance Sheet &amp; NAV Terminal</span>
        </div>
        <span className="px-2 py-0.5 border border-accent/50 bg-accent/12 text-micro uppercase text-accent-hi">
          Double-Entry NAV · {carriersCount} Carriers
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-caption">
        <div className="border border-hairline bg-surface-canvas px-3 py-2">
          <div className="text-micro uppercase text-ink-tertiary">Total Assets</div>
          <div className="text-sm font-semibold text-ink mt-0.5">
            {formatCreditsCompact(sheet.totalAssetsCr)}
          </div>
        </div>
        <div className="border border-hairline bg-surface-canvas px-3 py-2">
          <div className="text-micro uppercase text-ink-tertiary">4-Wk Upkeep Reserve</div>
          <div className="text-sm font-semibold text-status-warning mt-0.5">
            -{formatCreditsCompact(sheet.totalLiabilitiesCr)}
          </div>
        </div>
        <div className="border border-hairline bg-surface-canvas px-3 py-2">
          <div className="text-micro uppercase text-ink-tertiary">Net Asset Value (NAV)</div>
          <div className="text-sm font-semibold text-status-complete mt-0.5">
            {formatCreditsCompact(sheet.netAssetValueCr)}
          </div>
        </div>
        <div className="border border-hairline bg-surface-canvas px-3 py-2">
          <div className="text-micro uppercase text-ink-tertiary flex items-center gap-1">
            <TrendingUp className="w-3 h-3 text-accent-hi" />
            <span>YTEC Share Index ({sheet.sovereigntyMultiplier}x)</span>
          </div>
          <div className="text-sm font-semibold text-accent-hi mt-0.5">
            {formatCreditsCompact(sheet.indicativeSharePriceCr)} / sh
          </div>
        </div>
      </div>

      <div className="border border-hairline bg-surface-canvas divide-y divide-hairline text-caption">
        <div className="px-3 py-1.5 flex items-center justify-between">
          <span className="text-ink-secondary">1000 · Liquid Pilot &amp; Squadron Credits</span>
          <span className="text-ink">{formatCreditsCompact(sheet.breakdown.liquidCreditsCr)}</span>
        </div>
        <div className="px-3 py-1.5 flex items-center justify-between">
          <span className="text-ink-secondary">1000 · Fleet Carrier Treasury</span>
          <span className="text-ink">{formatCreditsCompact(sheet.breakdown.carrierTreasuryCr)}</span>
        </div>
        <div className="px-3 py-1.5 flex items-center justify-between">
          <span className="text-ink-secondary">1100 · Marked-to-Market Cargo Stock</span>
          <span className="text-ink">{formatCreditsCompact(sheet.breakdown.cargoMarkedToMarketCr)}</span>
        </div>
        <div className="px-3 py-1.5 flex items-center justify-between">
          <span className="text-ink-secondary">1200 · Capital Fleet Hull Assets</span>
          <span className="text-ink">{formatCreditsCompact(sheet.breakdown.fleetHullValueCr)}</span>
        </div>
        <div className="px-3 py-1.5 flex items-center justify-between">
          <span className="text-ink-secondary flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-ink-tertiary" />
            <span>3000 · Equity ({sheet.outstandingShares.toLocaleString()} Shares @ NAV)</span>
          </span>
          <span className="text-status-complete font-semibold">
            {formatCreditsCompact(sheet.navPerShareCr)} / sh
          </span>
        </div>
      </div>
    </section>
  );
}
