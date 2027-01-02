import { useEffect, useState } from "react";
import { Coins, Gift, Package } from "lucide-react";
import {
  getFactionDonationLedger,
  type FactionDonationLedger,
} from "../../lib/ipc/journalSuites";
import { formatCreditsCompact } from "../../lib/missions/wmmReadiness";
import type { MissionLedgerWindow } from "../../lib/types";
import { useAppStore } from "../../store/appStore";

export interface FactionDonationsPanelProps {
  window: MissionLedgerWindow;
}

/**
 * Plan 97 M97.3 — Support & Donation Missions grouped by Minor Faction.
 * Respects the active Local / Global YTEC toggle cleanly.
 */
export function FactionDonationsPanel({ window }: FactionDonationsPanelProps) {
  const activeLayer = useAppStore((s) => s.activeLayer);
  const includeGlobal = activeLayer === "global";

  const [ledger, setLedger] = useState<FactionDonationLedger | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void getFactionDonationLedger(window, includeGlobal)
      .then((res) => {
        if (!cancelled) setLedger(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [window, includeGlobal]);

  const maxCredits = Math.max(
    1,
    ...(ledger?.factions.map((f) => f.totalCreditsDonated) ?? [1])
  );

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <Gift className="w-4 h-4 text-accent-hi" />
          <span>Support &amp; Donation Missions by Faction</span>
        </div>
        <span className="px-2 py-0.5 border border-hairline bg-surface-canvas text-micro uppercase text-ink-secondary">
          {includeGlobal ? "Global YTEC Collective" : "Local Commander"} · {window}
        </span>
      </div>

      {loading ? (
        <div className="text-caption text-ink-tertiary">Loading faction donation ledger...</div>
      ) : !ledger || ledger.factions.length === 0 ? (
        <div className="text-caption text-ink-tertiary">
          No completed credit or commodity donation missions recorded in this window.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-caption">
            <div className="border border-hairline bg-surface-canvas px-3 py-2">
              <div className="text-micro uppercase text-ink-tertiary">Credits Donated</div>
              <div className="text-sm font-semibold text-status-active flex items-center gap-1 mt-0.5">
                <Coins className="w-3.5 h-3.5" />
                <span>{formatCreditsCompact(ledger.totalCreditsDonated)}</span>
              </div>
            </div>
            <div className="border border-hairline bg-surface-canvas px-3 py-2">
              <div className="text-micro uppercase text-ink-tertiary">Credit Contracts</div>
              <div className="text-sm font-semibold text-ink mt-0.5">
                {ledger.totalCreditMissions.toLocaleString()}
              </div>
            </div>
            <div className="border border-hairline bg-surface-canvas px-3 py-2">
              <div className="text-micro uppercase text-ink-tertiary">Cargo Donated</div>
              <div className="text-sm font-semibold text-accent-hi flex items-center gap-1 mt-0.5">
                <Package className="w-3.5 h-3.5" />
                <span>{ledger.totalCommodityTons.toLocaleString()} t</span>
              </div>
            </div>
            <div className="border border-hairline bg-surface-canvas px-3 py-2">
              <div className="text-micro uppercase text-ink-tertiary">Top Faction</div>
              <div className="text-xs font-semibold text-ink truncate mt-1">
                {ledger.factions[0]?.faction ?? "--"}
              </div>
            </div>
          </div>

          <div className="border border-hairline divide-y divide-hairline bg-surface-canvas">
            {ledger.factions.map((f) => {
              const barPct = Math.round((f.totalCreditsDonated / maxCredits) * 100);
              return (
                <div key={f.faction} className="px-3 py-2 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
                    <span className="text-ink font-semibold">{f.faction}</span>
                    <div className="flex flex-wrap items-center gap-3 text-micro">
                      <span className="text-status-active">
                        {formatCreditsCompact(f.totalCreditsDonated)} ({f.creditDonationCount})
                      </span>
                      {f.totalCommodityTons > 0 && (
                        <span className="text-accent-hi">
                          {f.totalCommodityTons.toLocaleString()} t ({f.commodityDonationCount})
                        </span>
                      )}
                      {f.lastDonatedAt && (
                        <span className="text-ink-tertiary">{f.lastDonatedAt.slice(0, 10)}</span>
                      )}
                    </div>
                  </div>
                  <div className="h-1 bg-surface-inset overflow-hidden">
                    <div
                      className="h-full bg-status-active/80"
                      style={{ width: `${Math.max(2, barPct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
