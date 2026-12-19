import { useMemo, useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Compass,
  Flag,
  RefreshCw,
  Shield,
  Swords,
  Users,
} from "lucide-react";
import {
  analyzeFactions,
  classifyPopulationInertia,
  formatPopulation,
} from "../../lib/status/factionsEconomy";
import { useCollapsibleSet } from "../../lib/useCollapsible";
import { useAppStore } from "../../store/appStore";
import { MinorFactionsPanel } from "./MinorFactionsPanel";

const BGS_BUCKETS = [
  {
    name: "Trade Profit",
    effect: "INF + Economy (Boom / Investment)",
    note: "High-margin sells at YTEC-controlled markets; capped per tick per commander.",
  },
  {
    name: "Bounty Vouchers",
    effect: "INF + Security (Counters Lockdown)",
    note: "Critical while HIP 88323 sits at Low Security; redeem at YTEC ports.",
  },
  {
    name: "Missions (INF+++++)",
    effect: "Direct INF & State Steering",
    note: "Best surgical lever for widening lead or holding Expansion cleanly.",
  },
  {
    name: "Cartographics",
    effect: "INF (Independent Bucket)",
    note: "Sell exploration pages in small batches at YTEC-owned Universal Cartographics.",
  },
  {
    name: "Conflict / Elections",
    effect: "Asset Ownership (Best of 7 Days)",
    note: "Triggered when two factions equalize Influence; fight CZs or run non-combat missions.",
  },
];

export function FactionsPage() {
  const snapshot = useAppStore((s) => s.snapshot);
  const triggerJournalRescan = useAppStore((s) => s.triggerJournalRescan);
  const sec = useCollapsibleSet("factions_page_sections");
  const [scanning, setScanning] = useState(false);

  const bgs = snapshot?.systemBgs ?? null;
  const history = snapshot?.bgsHistory ?? [];
  const inertia = bgs ? classifyPopulationInertia(bgs.population) : null;
  const { factions } = useMemo(
    () => analyzeFactions(bgs, history),
    [bgs, history]
  );

  const leadInfo = useMemo(() => {
    if (factions.length === 0) return null;
    const top = factions[0];
    const runner = factions[1];
    const margin = runner
      ? Number((top.influencePct - runner.influencePct).toFixed(1))
      : top.influencePct;
    return {
      top,
      runner,
      margin,
      safe: margin > 6.0,
    };
  }, [factions]);

  const isLowSec =
    bgs?.security.toLowerCase().includes("low") ||
    bgs?.security.toLowerCase().includes("anarchy");
  const isHighSec = bgs?.security.toLowerCase().includes("high");

  const securityTone = bgs
    ? isHighSec
      ? "text-[#4FB39A] border-[#4FB39A]/45 bg-[#4FB39A]/12"
      : isLowSec
        ? "text-[#F04E5E] border-[#D93848]/45 bg-[#D93848]/12"
        : "text-[#F5C97B] border-[#D99B38]/45 bg-[#D99B38]/12"
    : "text-[#8B93A7] border-[#242936] bg-[#090A0D]";

  const conflictCount = bgs?.conflicts.length ?? 0;

  const handleRefresh = async () => {
    setScanning(true);
    try {
      await triggerJournalRescan();
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#090A0D] px-4 py-3">
      <div className="max-w-[1480px] mx-auto w-full space-y-3">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242936] pb-2.5">
          <div>
            <h1 className="text-sm font-mono-tabular uppercase tracking-[0.18em] text-[#EDF2FA] flex items-center gap-2">
              <Flag className="w-4 h-4 text-[#3B9EFF]" />
              <span>HIP 88323 // System Factions</span>
            </h1>
            <p className="text-xs text-[#8B93A7] mt-0.5">
              Daily Background Simulation (BGS) political control, influence
              thresholds, active/pending states, and conflict tracking.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {bgs && (
              <span className="text-[10px] font-mono-tabular text-[#8B93A7] px-2 py-1 bg-[#101218] border border-[#242936]">
                TICK: {bgs.dayKey}
              </span>
            )}
            <button
              type="button"
              onClick={handleRefresh}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-mono-tabular uppercase tracking-wider bg-[#101218] border border-[#242936] text-[#E6E8EE] hover:border-[#3B9EFF] hover:text-[#6CC6FF] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? "animate-spin" : ""}`} />
              <span>{scanning ? "Scanning..." : "Scan Journals"}</span>
            </button>
          </div>
        </div>

        {/* 4-Card Political Command Strip */}
        {bgs ? (
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 font-mono-tabular">
            <div className="bg-[#101218] border border-[#3B9EFF]/40 px-3.5 py-3 space-y-1">
              <div className="text-[9px] uppercase tracking-[0.16em] text-[#6CC6FF] flex items-center justify-between">
                <span>Controlling Faction</span>
                {leadInfo && (
                  <span className="text-[#EDF2FA] font-semibold">
                    {leadInfo.top.influencePct.toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="text-sm font-semibold text-[#EDF2FA] truncate">
                {bgs.controllingFaction ?? "Unassigned"}
              </div>
              {leadInfo && (
                <div className="text-[10px] flex items-center gap-1.5">
                  <span
                    className={
                      leadInfo.safe ? "text-[#4FB39A]" : "text-[#F04E5E] font-semibold"
                    }
                  >
                    +{leadInfo.margin.toFixed(1)}% lead
                  </span>
                  {leadInfo.runner && (
                    <span className="text-[#5A6275] truncate">
                      over {leadInfo.runner.name}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="bg-[#101218] border border-[#242936] px-3.5 py-3 space-y-1">
              <div className="text-[9px] uppercase tracking-[0.16em] text-[#8B93A7] flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3 h-3 text-[#3B9EFF]" />
                  <span>Population &amp; Inertia</span>
                </span>
                {inertia && (
                  <span className="px-1 py-0.2 text-[8px] border border-[#3B9EFF]/40 bg-[#3B9EFF]/10 text-[#6CC6FF] uppercase">
                    {inertia.inertia}
                  </span>
                )}
              </div>
              <div className="text-sm font-semibold text-[#EDF2FA]">
                {formatPopulation(bgs.population)}{" "}
                <span className="text-[10px] font-normal text-[#5A6275]">
                  ({bgs.population.toLocaleString()})
                </span>
              </div>
              <div className="text-[10px] text-[#8B93A7] truncate">
                {inertia?.label ?? "No BGS bucket"}
              </div>
            </div>

            <div className="bg-[#101218] border border-[#242936] px-3.5 py-3 space-y-1">
              <div className="text-[9px] uppercase tracking-[0.16em] text-[#8B93A7] flex items-center gap-1">
                <Shield className="w-3 h-3 text-[#8B93A7]" />
                <span>Security Posture</span>
              </div>
              <div className="pt-0.5">
                <span className={`inline-block px-2 py-0.5 text-[11px] font-semibold border ${securityTone}`}>
                  {bgs.security}
                </span>
              </div>
              <div className="text-[10px] text-[#8B93A7] truncate">
                {isLowSec
                  ? "Thin Lockdown buffer · prioritize bounties"
                  : isHighSec
                    ? "Strong patrol buffer against Unrest"
                    : "Standard security response"}
              </div>
            </div>

            <div className="bg-[#101218] border border-[#242936] px-3.5 py-3 space-y-1">
              <div className="text-[9px] uppercase tracking-[0.16em] text-[#8B93A7] flex items-center justify-between">
                <span>Governance &amp; Conflicts</span>
                <Swords
                  className={`w-3 h-3 ${
                    conflictCount > 0 ? "text-[#F04E5E]" : "text-[#5A6275]"
                  }`}
                />
              </div>
              <div className="text-sm font-semibold text-[#EDF2FA] truncate">
                {bgs.government}{" "}
                <span className="text-[11px] font-normal text-[#8B93A7]">
                  · {bgs.allegiance}
                </span>
              </div>
              <div
                className={`text-[10px] ${
                  conflictCount > 0 ? "text-[#F04E5E] font-semibold" : "text-[#4FB39A]"
                }`}
              >
                {conflictCount > 0
                  ? `${conflictCount} Active / Pending Conflict${conflictCount > 1 ? "s" : ""}`
                  : "0 Active Conflicts · Stable"}
              </div>
            </div>
          </section>
        ) : (
          <div className="bg-[#101218] border border-[#242936] p-4 text-xs text-[#8B93A7]">
            No HIP 88323 `Location` or `FSDJump` event has been ingested yet. Launch
            into HIP 88323 (or click Scan Journals) to populate live minor faction
            influence and BGS states.
          </div>
        )}

        {/* Primary Faction Roster, Control Bar, Alerts, Conflicts & History Chart */}
        <MinorFactionsPanel
          bgs={bgs}
          history={history}
          collapsed={sec.isCollapsed("factions")}
          onToggleCollapse={() => sec.toggle("factions")}
        />

        {/* Collapsible Daily Tick Buckets Tactical Strip */}
        <section className="bg-[#101218] border border-[#242936]">
          <button
            type="button"
            onClick={() => sec.toggle("buckets")}
            className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#161922]/60 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-[11px] font-mono-tabular uppercase tracking-[0.15em] text-[#EDF2FA]">
              {sec.isCollapsed("buckets") ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
              )}
              <Compass className="w-3.5 h-3.5 text-[#4FB39A]" />
              <span>Daily BGS Tick Buckets &amp; Inertia Guidance</span>
            </div>
            <span className="text-[10px] font-mono-tabular text-[#8B93A7] flex items-center gap-1.5">
              <Activity className="w-3 h-3 text-[#3B9EFF]" />
              <span>Spread actions across buckets to bypass diminishing returns</span>
            </span>
          </button>

          {!sec.isCollapsed("buckets") && (
            <div className="p-3.5 border-t border-[#242936] space-y-2.5">
              {inertia && (
                <div className="bg-[#090A0D] border border-[#242936] px-3 py-2 text-[11px] text-[#8B93A7]">
                  <span className="text-[#6CC6FF] font-mono-tabular uppercase mr-1.5">
                    [{inertia.label}]
                  </span>
                  {inertia.summary}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-2 font-mono-tabular">
                {BGS_BUCKETS.map((b) => (
                  <div
                    key={b.name}
                    className="bg-[#090A0D] border border-[#242936] p-2.5 space-y-1"
                  >
                    <div className="text-[11px] font-semibold text-[#EDF2FA]">
                      {b.name}
                    </div>
                    <div className="text-[9px] text-[#6CC6FF] uppercase">
                      {b.effect}
                    </div>
                    <div className="text-[10px] text-[#8B93A7] leading-snug font-sans">
                      {b.note}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
