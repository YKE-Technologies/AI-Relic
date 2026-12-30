import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Coins, Landmark, RefreshCw, Save, Ship, Wrench } from "lucide-react";
import {
  getCostOfMistakes,
  getFinanceSnapshot,
  saveSquadronBankState,
  type CostOfMistakesSnapshot,
  type FinanceSnapshot,
  type SquadronBankState,
} from "../../lib/ipc";

function formatCr(n: number | null | undefined): string {
  if (n == null) return "--";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)} B cr`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)} M cr`;
  return `${sign}${abs.toLocaleString()} cr`;
}

const COST_CATEGORY_LABELS: Record<string, string> = {
  fine_paid: "Fine Paid",
  bounty_paid: "Bounty Paid",
  fine_assessed: "Fine Assessed",
  rebuy: "Ship Rebuy",
  refuel: "Refuel",
  repair: "Repair",
  ammo: "Ammo",
  drones: "Drones",
  srv_restock: "SRV Restock",
};

export interface CostOfMistakesBlockProps {
  data: CostOfMistakesSnapshot | null;
  error: string | null;
  loading?: boolean;
}

export function CostOfMistakesBlock({
  data,
  error,
  loading = false,
}: CostOfMistakesBlockProps) {
  if (error) {
    return (
      <section className="relic-panel relic-hud-frame p-4 space-y-2 font-mono-tabular">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <AlertTriangle className="w-4 h-4 text-status-warning" />
          <span>Cost of Mistakes</span>
        </div>
        <div
          role="alert"
          className="p-3 border border-status-warning/50 bg-status-warning/10 text-xs font-sans text-status-warning"
        >
          Failed to load Cost of Mistakes ledger: {error}
        </div>
      </section>
    );
  }

  const mistakesTotal = data?.mistakesTotal ?? 0;
  const finesPaidTotal = data?.finesPaidTotal ?? 0;
  const finesPaidCount = data?.finesPaidCount ?? 0;
  const bountiesPaidTotal = data?.bountiesPaidTotal ?? 0;
  const bountiesPaidCount = data?.bountiesPaidCount ?? 0;
  const rebuyTotal = data?.rebuyTotal ?? 0;
  const rebuyCount = data?.rebuyCount ?? 0;
  const finesAssessedTotal = data?.finesAssessedTotal ?? 0;
  const finesAssessedCount = data?.finesAssessedCount ?? 0;

  const serviceTotal = data?.serviceTotal ?? 0;
  const serviceRows = [
    { key: "refuel", label: "Refuel", total: data?.refuelTotal ?? 0, count: data?.refuelCount ?? 0 },
    { key: "repair", label: "Repair", total: data?.repairTotal ?? 0, count: data?.repairCount ?? 0 },
    { key: "ammo", label: "Ammo", total: data?.ammoTotal ?? 0, count: data?.ammoCount ?? 0 },
    { key: "drones", label: "Drones", total: data?.dronesTotal ?? 0, count: data?.dronesCount ?? 0 },
    { key: "srv_restock", label: "SRV Restock", total: data?.srvRestockTotal ?? 0, count: data?.srvRestockCount ?? 0 },
  ];

  const recentEvents = data?.recentEvents ?? [];

  return (
    <section className="relic-panel relic-hud-frame p-4 space-y-4 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
          <AlertTriangle className="w-4 h-4 text-status-warning" />
          <span>Cost of Mistakes</span>
        </div>
        <div className="text-right">
          <div className="text-micro uppercase tracking-[0.12em] text-ink-secondary">
            Paid Mistakes Total (Fines + Bounties + Rebuys)
          </div>
          <div className="text-xl font-semibold text-status-warning">
            {loading && !data ? "--" : formatCr(mistakesTotal)}
          </div>
        </div>
      </div>

      {/* Paid Mistakes Breakdown + Fines Assessed Comparison */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="p-3 bg-surface-canvas border border-hairline space-y-1">
          <div className="text-micro uppercase text-ink-secondary">Fines Paid</div>
          <div className="text-sm font-semibold text-ink">
            {formatCr(finesPaidTotal)}
          </div>
          <div className="text-micro text-ink-tertiary">
            {finesPaidCount} payoff{finesPaidCount === 1 ? "" : "s"}
          </div>
        </div>

        <div className="p-3 bg-surface-canvas border border-hairline space-y-1">
          <div className="text-micro uppercase text-ink-secondary">Bounties Paid</div>
          <div className="text-sm font-semibold text-ink">
            {formatCr(bountiesPaidTotal)}
          </div>
          <div className="text-micro text-ink-tertiary">
            {bountiesPaidCount} payoff{bountiesPaidCount === 1 ? "" : "s"}
          </div>
        </div>

        <div className="p-3 bg-surface-canvas border border-hairline space-y-1">
          <div className="text-micro uppercase text-ink-secondary">Ship Rebuys</div>
          <div className="text-sm font-semibold text-status-warning">
            {formatCr(rebuyTotal)}
          </div>
          <div className="text-micro text-ink-tertiary">
            {rebuyCount} rebuy{rebuyCount === 1 ? "" : "s"}
          </div>
        </div>

        <div className="p-3 bg-surface-canvas border border-status-active/40 space-y-1">
          <div className="text-micro uppercase text-status-active">Fines Assessed</div>
          <div className="text-sm font-semibold text-status-active">
            {formatCr(finesAssessedTotal)}
          </div>
          <div className="text-micro text-ink-secondary font-sans">
            {finesAssessedCount} crime{finesAssessedCount === 1 ? "" : "s"} · comparison only (not added to paid totals)
          </div>
        </div>
      </div>

      {/* Separate Service Costs (Not Mistakes) */}
      <div className="space-y-2 pt-2 border-t border-hairline">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-caption uppercase tracking-[0.12em] text-ink-secondary">
            <Wrench className="w-3.5 h-3.5 text-accent-hi" />
            <span>Service Costs (Not Mistakes)</span>
          </div>
          <div className="text-xs font-semibold text-accent-hi">
            {formatCr(serviceTotal)}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {serviceRows.map((row) => (
            <div
              key={row.key}
              className="px-2.5 py-2 bg-surface-canvas border border-hairline space-y-0.5"
            >
              <div className="text-micro uppercase text-ink-secondary">{row.label}</div>
              <div className="text-xs font-semibold text-ink">
                {formatCr(row.total)}
              </div>
              <div className="text-micro text-ink-tertiary">{row.count} events</div>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Cost Events */}
      {recentEvents.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-hairline">
          <div className="text-micro uppercase tracking-[0.12em] text-ink-secondary">
            Recent Cost &amp; Crime Entries
          </div>
          <div className="divide-y divide-hairline/70 border border-hairline bg-surface-canvas max-h-[220px] overflow-y-auto">
            {recentEvents.slice(0, 20).map((ev) => (
              <div
                key={ev.id}
                className="px-3 py-1.5 flex items-center justify-between gap-2 text-caption"
              >
                <div className="min-w-0">
                  <div className="text-ink truncate">
                    <span className="text-ink-secondary">
                      {COST_CATEGORY_LABELS[ev.category] ?? ev.category}
                    </span>
                    {ev.faction ? ` · ${ev.faction}` : ""}
                    {ev.detail ? ` · ${ev.detail}` : ""}
                  </div>
                  <div className="text-micro text-ink-tertiary">
                    {ev.timestamp.slice(0, 16).replace("T", " ")} UTC
                  </div>
                </div>
                <span
                  className={`font-semibold shrink-0 ${
                    ev.category === "fine_assessed"
                      ? "text-status-active"
                      : ev.category === "rebuy" ||
                          ev.category === "fine_paid" ||
                          ev.category === "bounty_paid"
                        ? "text-status-warning"
                        : "text-accent-hi"
                  }`}
                >
                  {formatCr(ev.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function FinanceBankPanel() {
  const [data, setData] = useState<FinanceSnapshot | null>(null);
  const [costData, setCostData] = useState<CostOfMistakesSnapshot | null>(null);
  const [costError, setCostError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const [bankCredits, setBankCredits] = useState("0");
  const [weeklyUpkeep, setWeeklyUpkeep] = useState("10000000");
  const [activePerks, setActivePerks] = useState("");
  const [shipStash, setShipStash] = useState("");
  const [notes, setNotes] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setCostError(null);
    try {
      const [finResult, costResult] = await Promise.allSettled([
        getFinanceSnapshot(),
        getCostOfMistakes(),
      ]);
      if (finResult.status === "fulfilled") {
        const snap = finResult.value;
        setData(snap);
        setBankCredits(String(snap.squadronBank.bankCredits || 0));
        setWeeklyUpkeep(String(snap.squadronBank.weeklyUpkeep || 10_000_000));
        setActivePerks(snap.squadronBank.activePerks || "");
        setShipStash(snap.squadronBank.shipStash || "");
        setNotes(snap.squadronBank.notes || "");
      }
      if (costResult.status === "fulfilled") {
        setCostData(costResult.value);
      } else {
        setCostData(null);
        setCostError(
          costResult.reason instanceof Error
            ? costResult.reason.message
            : String(costResult.reason)
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveBank = async () => {
    setSaving(true);
    setSavedMsg(null);
    try {
      const next: SquadronBankState = {
        bankCredits: Math.max(0, Math.round(Number(bankCredits) || 0)),
        weeklyUpkeep: Math.max(0, Math.round(Number(weeklyUpkeep) || 0)),
        activePerks: activePerks.trim(),
        shipStash: shipStash.trim(),
        notes: notes.trim(),
        updatedAt: null,
      };
      const saved = await saveSquadronBankState(next);
      setData((prev) => (prev ? { ...prev, squadronBank: saved } : prev));
      setSavedMsg("Squadron Bank & Perks saved.");
    } finally {
      setSaving(false);
    }
  };

  const upkeepNum = Math.max(0, Number(weeklyUpkeep) || 0);
  const carrierWeeks =
    data?.carrierBalance != null && upkeepNum > 0
      ? Math.floor(data.carrierBalance / upkeepNum)
      : null;

  return (
    <div className="space-y-4">
      {/* 4-Card Personal & Carrier Finance KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="relic-kpi border-t-2 border-t-accent px-4 py-3.5 space-y-1">
          <div className="flex items-center justify-between text-caption font-display text-ink-secondary">
            <span>Personal Credits (Private)</span>
            <Coins className="w-3.5 h-3.5 text-accent-hi" />
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-ink">
            {formatCr(data?.pilotCredits)}
          </div>
          <div className="text-micro text-ink-tertiary">
            Live from ED journal LoadGame &amp; transfers
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-status-complete px-4 py-3.5 space-y-1">
          <div className="text-caption font-display text-ink-secondary">
            Net Trade Cashflow
          </div>
          <div
            className={`text-xl font-mono-tabular font-semibold ${
              (data?.netTradeProfit ?? 0) >= 0
                ? "text-status-complete"
                : "text-status-warning"
            }`}
          >
            {formatCr(data?.netTradeProfit ?? 0)}
          </div>
          <div className="text-micro text-ink-tertiary">
            {data?.tradeCount ?? 0} trades{(data?.netTradeProfit ?? 0) < 0 ? " · incl. colony depot buys" : " logged"}
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-status-active px-4 py-3.5 space-y-1">
          <div className="text-caption font-display text-ink-secondary">
            Missions &amp; Vouchers
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-status-active">
            {formatCr((data?.missionIncome ?? 0) + (data?.voucherIncome ?? 0))}
          </div>
          <div className="text-micro text-ink-tertiary">
            Missions {formatCr(data?.missionIncome ?? 0)} · Bounties{" "}
            {formatCr(data?.voucherIncome ?? 0)}
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-line-strong px-4 py-3.5 space-y-1">
          <div className="flex items-center justify-between text-caption font-display text-ink-secondary">
            <span>Carrier Bank Balance</span>
            <Ship className="w-3.5 h-3.5 text-accent-hi" />
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-accent-hi">
            {formatCr(data?.carrierBalance)}
          </div>
          <div className="text-micro text-ink-tertiary">
            {carrierWeeks != null
              ? `~${carrierWeeks} weeks upkeep runway`
              : "Syncs from CarrierStats journal"}
          </div>
        </div>
      </section>

      {/* Plan 61: Crime, Fines & Cost of Mistakes Breakdown */}
      <CostOfMistakesBlock data={costData} error={costError} loading={loading} />

      {/* Two-Pane: Manual Vanguards Squadron Bank & Perks + Recent Cashflow Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink">
              <Landmark className="w-4 h-4 text-status-active" />
              <span>Vanguards Squadron Bank &amp; Perks (Manual)</span>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveBank()}
              className="px-2.5 py-1 border border-accent/60 bg-accent/15 text-accent-hi hover:bg-accent/25 text-micro uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <Save className="w-3 h-3" />
              <span>Save</span>
            </button>
          </div>
          <p className="text-caption font-sans text-ink-secondary">
            Frontier journals do not expose Squadron Bank credit totals, active Vanguards Perks, or Shared Ship Stash yet. Track them cleanly here alongside live Carrier telemetry.
          </p>

          <div className="grid grid-cols-2 gap-2.5 text-caption">
            <label className="space-y-1">
              <span className="text-micro uppercase text-ink-secondary">
                Squadron Bank (cr)
              </span>
              <input
                type="number"
                min={0}
                value={bankCredits}
                onChange={(e) => setBankCredits(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink"
              />
            </label>
            <label className="space-y-1">
              <span className="text-micro uppercase text-ink-secondary">
                Weekly Carrier Upkeep (cr)
              </span>
              <input
                type="number"
                min={0}
                value={weeklyUpkeep}
                onChange={(e) => setWeeklyUpkeep(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink"
              />
            </label>
          </div>

          <label className="block space-y-1 text-caption">
            <span className="text-micro uppercase text-ink-secondary">
              Active Squadron Perks (24h Cooldown)
            </span>
            <input
              type="text"
              value={activePerks}
              onChange={(e) => setActivePerks(e.target.value)}
              placeholder="e.g., Synthesis Efficiency, Mining Yield Boost..."
              className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink placeholder:text-ink-tertiary"
            />
          </label>

          <label className="block space-y-1 text-caption">
            <span className="text-micro uppercase text-ink-secondary">
              Shared Ship Stash (Unengineered Vessels)
            </span>
            <input
              type="text"
              value={shipStash}
              onChange={(e) => setShipStash(e.target.value)}
              placeholder="e.g., Type-9 Hauler, Python Mk II, Cobra V..."
              className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink placeholder:text-ink-tertiary"
            />
          </label>

          <label className="block space-y-1 text-caption">
            <span className="text-micro uppercase text-ink-secondary">
              Treasury Notes
            </span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Upkeep targets, contribution policy, or bank notes..."
              className="w-full px-2.5 py-1.5 bg-surface-canvas border border-hairline text-ink placeholder:text-ink-tertiary font-sans text-xs"
            />
          </label>

          {savedMsg && (
            <div className="text-micro text-status-complete">{savedMsg}</div>
          )}
        </section>

        {/* Recent Cashflow Events */}
        <section className="relic-panel relic-hud-frame p-4 space-y-3 font-mono-tabular">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs uppercase tracking-[0.14em] text-ink">
              Recent Personal Cashflow
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              className="px-2 py-0.5 border border-hairline bg-surface-canvas text-micro text-ink-secondary hover:text-ink inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>

          {!data || data.recentEvents.length === 0 ? (
            <div className="p-4 bg-surface-canvas border border-hairline text-xs font-sans text-ink-secondary">
              No financial events cached yet. Run a Full Re-Import in Settings -&gt; Journals &amp; Status or trade/complete missions in Elite Dangerous.
            </div>
          ) : (
            <div className="divide-y divide-hairline/70 border border-hairline bg-surface-canvas max-h-[340px] overflow-y-auto">
              {data.recentEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-caption"
                >
                  <div className="min-w-0">
                    <div className="text-ink truncate">
                      {ev.detail ?? ev.eventKind}
                    </div>
                    <div className="text-micro text-ink-tertiary">
                      {ev.timestamp.slice(0, 16).replace("T", " ")} UTC
                    </div>
                  </div>
                  <span
                    className={`font-semibold shrink-0 ${
                      ev.creditsDelta >= 0 ? "text-status-complete" : "text-status-warning"
                    }`}
                  >
                    {ev.creditsDelta >= 0 ? "+" : ""}
                    {formatCr(ev.creditsDelta)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
