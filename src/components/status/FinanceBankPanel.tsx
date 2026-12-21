import { useCallback, useEffect, useState } from "react";
import { Coins, Landmark, RefreshCw, Save, Ship } from "lucide-react";
import {
  getFinanceSnapshot,
  saveSquadronBankState,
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

export function FinanceBankPanel() {
  const [data, setData] = useState<FinanceSnapshot | null>(null);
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
    try {
      const snap = await getFinanceSnapshot();
      setData(snap);
      setBankCredits(String(snap.squadronBank.bankCredits || 0));
      setWeeklyUpkeep(String(snap.squadronBank.weeklyUpkeep || 10_000_000));
      setActivePerks(snap.squadronBank.activePerks || "");
      setShipStash(snap.squadronBank.shipStash || "");
      setNotes(snap.squadronBank.notes || "");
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
        <div className="relic-kpi border-t-2 border-t-[#3B9EFF] px-4 py-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-display text-[#9AA3B8]">
            <span>Personal Credits (Private)</span>
            <Coins className="w-3.5 h-3.5 text-[#6CC6FF]" />
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-[#EDF2FA]">
            {formatCr(data?.pilotCredits)}
          </div>
          <div className="text-[10.5px] text-[#656E85]">
            Live from ED journal LoadGame &amp; transfers
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-[#4FB39A] px-4 py-3.5 space-y-1">
          <div className="text-[11px] font-display text-[#9AA3B8]">
            Net Trade Cashflow
          </div>
          <div
            className={`text-xl font-mono-tabular font-semibold ${
              (data?.netTradeProfit ?? 0) >= 0
                ? "text-[#4FB39A]"
                : "text-[#F04E5E]"
            }`}
          >
            {formatCr(data?.netTradeProfit ?? 0)}
          </div>
          <div className="text-[10.5px] text-[#656E85]">
            {data?.tradeCount ?? 0} market transactions logged
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-[#D99B38] px-4 py-3.5 space-y-1">
          <div className="text-[11px] font-display text-[#9AA3B8]">
            Missions &amp; Vouchers
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-[#F5C97B]">
            {formatCr((data?.missionIncome ?? 0) + (data?.voucherIncome ?? 0))}
          </div>
          <div className="text-[10.5px] text-[#656E85]">
            Missions {formatCr(data?.missionIncome ?? 0)} · Bounties{" "}
            {formatCr(data?.voucherIncome ?? 0)}
          </div>
        </div>

        <div className="relic-kpi border-t-2 border-t-[#3A445B] px-4 py-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-display text-[#9AA3B8]">
            <span>Carrier Bank Balance</span>
            <Ship className="w-3.5 h-3.5 text-[#6CC6FF]" />
          </div>
          <div className="text-xl font-mono-tabular font-semibold text-[#6CC6FF]">
            {formatCr(data?.carrierBalance)}
          </div>
          <div className="text-[10.5px] text-[#656E85]">
            {carrierWeeks != null
              ? `~${carrierWeeks} weeks upkeep runway`
              : "Syncs from CarrierStats journal"}
          </div>
        </div>
      </section>

      {/* Two-Pane: Manual Vanguards Squadron Bank & Perks + Recent Cashflow Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section className="relic-panel p-4 space-y-3 font-mono-tabular">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
              <Landmark className="w-4 h-4 text-[#D99B38]" />
              <span>Vanguards Squadron Bank &amp; Perks (Manual)</span>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveBank()}
              className="px-2.5 py-1 border border-[#3B9EFF]/60 bg-[#3B9EFF]/15 text-[#6CC6FF] hover:bg-[#3B9EFF]/25 text-[10px] uppercase inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <Save className="w-3 h-3" />
              <span>Save</span>
            </button>
          </div>
          <p className="text-[11px] font-sans text-[#8B93A7]">
            Frontier journals do not expose Squadron Bank credit totals, active Vanguards Perks, or Shared Ship Stash yet. Track them cleanly here alongside live Carrier telemetry.
          </p>

          <div className="grid grid-cols-2 gap-2.5 text-[11px]">
            <label className="space-y-1">
              <span className="text-[10px] uppercase text-[#8B93A7]">
                Squadron Bank (cr)
              </span>
              <input
                type="number"
                min={0}
                value={bankCredits}
                onChange={(e) => setBankCredits(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-[#EDF2FA]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] uppercase text-[#8B93A7]">
                Weekly Carrier Upkeep (cr)
              </span>
              <input
                type="number"
                min={0}
                value={weeklyUpkeep}
                onChange={(e) => setWeeklyUpkeep(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-[#EDF2FA]"
              />
            </label>
          </div>

          <label className="block space-y-1 text-[11px]">
            <span className="text-[10px] uppercase text-[#8B93A7]">
              Active Squadron Perks (24h Cooldown)
            </span>
            <input
              type="text"
              value={activePerks}
              onChange={(e) => setActivePerks(e.target.value)}
              placeholder="e.g., Synthesis Efficiency, Mining Yield Boost..."
              className="w-full px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-[#EDF2FA] placeholder:text-[#5A6275]"
            />
          </label>

          <label className="block space-y-1 text-[11px]">
            <span className="text-[10px] uppercase text-[#8B93A7]">
              Shared Ship Stash (Unengineered Vessels)
            </span>
            <input
              type="text"
              value={shipStash}
              onChange={(e) => setShipStash(e.target.value)}
              placeholder="e.g., Type-9 Hauler, Python Mk II, Cobra V..."
              className="w-full px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-[#EDF2FA] placeholder:text-[#5A6275]"
            />
          </label>

          <label className="block space-y-1 text-[11px]">
            <span className="text-[10px] uppercase text-[#8B93A7]">
              Treasury Notes
            </span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Upkeep targets, contribution policy, or bank notes..."
              className="w-full px-2.5 py-1.5 bg-[#090A0D] border border-[#242936] text-[#EDF2FA] placeholder:text-[#5A6275] font-sans text-xs"
            />
          </label>

          {savedMsg && (
            <div className="text-[10px] text-[#4FB39A]">{savedMsg}</div>
          )}
        </section>

        {/* Recent Cashflow Events */}
        <section className="relic-panel p-4 space-y-3 font-mono-tabular">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs uppercase tracking-[0.14em] text-[#EDF2FA]">
              Recent Personal Cashflow
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              className="px-2 py-0.5 border border-[#242936] bg-[#090A0D] text-[10px] text-[#8B93A7] hover:text-[#EDF2FA] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>

          {!data || data.recentEvents.length === 0 ? (
            <div className="p-4 bg-[#090A0D] border border-[#242936] text-xs font-sans text-[#8B93A7]">
              No financial events cached yet. Run a Full Re-Import in Settings -&gt; Journals &amp; Status or trade/complete missions in Elite Dangerous.
            </div>
          ) : (
            <div className="divide-y divide-[#242936]/70 border border-[#242936] bg-[#090A0D] max-h-[340px] overflow-y-auto">
              {data.recentEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="text-[#E6E8EE] truncate">
                      {ev.detail ?? ev.eventKind}
                    </div>
                    <div className="text-[9px] text-[#5A6275]">
                      {ev.timestamp.slice(0, 16).replace("T", " ")} UTC
                    </div>
                  </div>
                  <span
                    className={`font-semibold shrink-0 ${
                      ev.creditsDelta >= 0 ? "text-[#4FB39A]" : "text-[#F04E5E]"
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
