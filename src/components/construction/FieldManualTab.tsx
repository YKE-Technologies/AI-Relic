import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Compass,
  Layers,
  Scale,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import type {
  PlanLedgerSummary,
  TrailblazersCatalog,
} from "../../lib/trailblazers/planner";
import { useCollapsibleSet } from "../../lib/useCollapsible";

interface FieldManualTabProps {
  catalog: TrailblazersCatalog | null;
  ledger: PlanLedgerSummary | null;
}

const CARD_IDS = ["escalation", "links", "traits", "cannibalization", "bgs", "sources"] as const;

const ESCALATION_STEPS = [
  { label: "Primary Claim Port", t2: "0", t3: "0", note: "Exempt from escalation (+16-33% haul)" },
  { label: "1st Additional Port", t2: "3", t3: "6", note: "Base cost (grace period)" },
  { label: "2nd Additional Port", t2: "3", t3: "6", note: "Base cost (last grace slot)" },
  { label: "3rd Additional Port", t2: "5", t3: "12", note: "Escalation starts (+2 T2 / +6 T3)" },
  { label: "4th Additional Port", t2: "7", t3: "18", note: "Shared T2 + T3 counter" },
  { label: "5th Additional Port", t2: "9", t3: "24", note: "Linear +2 T2 / +6 T3 per port" },
];

const BODY_OVERRIDES = [
  { body: "Rocky Body", econ: "Refinery", tip: "Best clean anchor for CMM Composites & metals" },
  { body: "High Metal Content / Metal-Rich", econ: "Extraction", tip: "Strong raw mining & ore output" },
  { body: "Icy Body", econ: "Industrial", tip: "Machinery & components (consumes Refinery goods)" },
  { body: "Rocky Ice World", econ: "Refinery + Industrial", tip: "Dual base split (monitor metal draw)" },
  { body: "Water / Earth-Like World", econ: "Agriculture + Tourism", tip: "Food, bio goods & passenger traffic" },
  { body: "Gas Giant", econ: "Industrial / High Tech", tip: "Stronger Extraction if ringed" },
];

const TRAIT_MODIFIERS = [
  { trait: "Planetary Rings / Belt", economy: "Extraction", mod: "+0.4" },
  { trait: "Volcanism", economy: "Extraction", mod: "+0.4" },
  { trait: "Pristine Reserves", economy: "Extraction", mod: "+0.4" },
  { trait: "Geological Signals", economy: "Extraction / Industrial", mod: "+0.4" },
  { trait: "Biological Signals", economy: "Agriculture", mod: "+0.4" },
  { trait: "Tidally Locked", economy: "Agriculture", mod: "-0.4" },
];

export function FieldManualTab({ catalog, ledger }: FieldManualTabProps) {
  const cards = useCollapsibleSet("manual.cards");
  const allMin = cards.allCollapsed(CARD_IDS);
  // Highlight which escalation row applies to HIP 88323's next major port
  const nextEscalationRowIdx = ledger
    ? Math.min(ESCALATION_STEPS.length - 1, ledger.additionalTieredPorts + 1)
    : -1;

  return (
    <div className="space-y-3">
      {/* Compact Reference Banner */}
      <div className="bg-[#101218] border border-[#242936] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono-tabular">
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <BookOpen className="w-3.5 h-3.5 text-[#3B9EFF]" />
          <span className="uppercase tracking-[0.14em] text-[#EDF2FA] font-semibold">
            Trailblazers Architect &amp; BGS Field Manual
          </span>
          <span className="px-1.5 py-0.5 text-[9px] border border-[#242936] bg-[#090A0D] text-[#8B93A7]">
            CATALOG v{catalog?.schemaVersion ?? 2}
          </span>
          {ledger && (
            <span className="px-1.5 py-0.5 text-[9px] border border-[#3B9EFF]/40 bg-[#3B9EFF]/10 text-[#6CC6FF]">
              NEXT PORT: {ledger.nextTier2PortCost} T2 / {ledger.nextTier3PortCost} T3
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => (allMin ? cards.expandAll() : cards.collapseAll(CARD_IDS))}
          className="px-2 py-0.5 text-[10px] uppercase border border-[#242936] bg-[#090A0D] text-[#6CC6FF] hover:border-[#3B9EFF] cursor-pointer"
        >
          {allMin ? "Expand All" : "Minimize All"}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        {/* Card 1: Port Escalation & Point Rules */}
        <section className="bg-[#101218] border border-[#242936] border-l-2 border-l-[#3B9EFF] p-3.5 space-y-2.5">
          <button
            type="button"
            onClick={() => cards.toggle("escalation")}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA] min-w-0">
              {cards.isCollapsed("escalation") ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
              )}
              <Layers className="w-3.5 h-3.5 text-[#3B9EFF] shrink-0" />
              <span className="truncate">1. Points &amp; Port Escalation</span>
            </div>
            {ledger && (
              <span className="px-1.5 py-0.5 text-[9px] font-mono-tabular border border-[#3B9EFF]/40 bg-[#3B9EFF]/10 text-[#6CC6FF] whitespace-nowrap shrink-0">
                NEXT: {ledger.nextTier2PortCost} T2 / {ledger.nextTier3PortCost} T3
              </span>
            )}
          </button>

          {!cards.isCollapsed("escalation") && (
            <div className="border-t border-[#242936] pt-2.5 space-y-2.5">
              <p className="text-xs text-[#C5CCD9] leading-relaxed">
                Tier 1 facilities cost 0 points and award Tier 2 points. Tier 2
                facilities spend Tier 2 points and award Tier 3 points. Both T2
                and T3 major ports share one escalation counter, so place your
                desired T3 starport or planetary port within your first two
                post-claim ports.
              </p>

              <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                <thead className="text-[10px] text-[#8B93A7] uppercase border-b border-[#242936]">
                  <tr>
                    <th className="py-1 pr-2">Sequence</th>
                    <th className="py-1 px-2 text-right w-16">T2 Port</th>
                    <th className="py-1 px-2 text-right w-16">T3 Port</th>
                    <th className="py-1 pl-2">Rule</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242936]/50">
                  {ESCALATION_STEPS.map((row, idx) => {
                    const isNext = idx === nextEscalationRowIdx;
                    return (
                      <tr
                        key={row.label}
                        className={isNext ? "bg-[#3B9EFF]/12" : undefined}
                      >
                        <td className="py-1 pr-2 text-[#E6E8EE] whitespace-nowrap">
                          {row.label}
                          {isNext && (
                            <span className="ml-1.5 px-1 text-[9px] border border-[#3B9EFF]/50 bg-[#3B9EFF]/15 text-[#6CC6FF]">
                              NEXT
                            </span>
                          )}
                        </td>
                        <td className="py-1 px-2 text-right text-[#4FB39A] font-semibold">
                          {row.t2}
                        </td>
                        <td className="py-1 px-2 text-right text-[#6CC6FF] font-semibold">
                          {row.t3}
                        </td>
                        <td className="py-1 pl-2 text-[#8B93A7]">{row.note}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Card 2: Strong vs Weak Market Links */}
        <section className="bg-[#101218] border border-[#242936] border-l-2 border-l-[#6CC6FF] p-3.5 space-y-2.5">
          <button
            type="button"
            onClick={() => cards.toggle("links")}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA] min-w-0">
              {cards.isCollapsed("links") ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
              )}
              <Compass className="w-3.5 h-3.5 text-[#3B9EFF] shrink-0" />
              <span className="truncate">2. Market Links (Strong vs. Weak)</span>
            </div>
            <span className="text-[10px] font-mono-tabular text-[#8B93A7] whitespace-nowrap shrink-0">
              1.0 / 0.4 / 0.05
            </span>
          </button>

          {!cards.isCollapsed("links") && (
            <div className="border-t border-[#242936] pt-3 space-y-2.5 text-xs text-[#C5CCD9] leading-relaxed">
              <div className="p-2.5 bg-[#090A0D] border border-[#242936]">
                <div className="font-mono-tabular text-[11px] text-[#6CC6FF] mb-1">
                  PLANETARY BASE OVERRIDE (1.0)
                </div>
                Any port with a generic Colony base economy adopts the economy
                of the planet or moon it sits on or orbits.
              </div>
              <div className="p-2.5 bg-[#090A0D] border border-[#242936]">
                <div className="font-mono-tabular text-[11px] text-[#4FB39A] mb-1">
                  STRONG LINKS (0.4+ SAME BODY)
                </div>
                Supporting installations, hubs, and settlements on the same body
                feed Strong Links into that body's Main Surface Port first, which
                then passes influence up to the Main Orbital Port.
              </div>
              <div className="p-2.5 bg-[#090A0D] border border-[#242936]">
                <div className="font-mono-tabular text-[11px] text-[#D99B38] mb-1">
                  WEAK LINKS (0.05 CROSS-BODY BLEED)
                </div>
                Every supporting facility in HIP 88323 projects a flat 0.05 Weak
                Link onto ports on all other bodies, with no planetary trait
                modifiers.
              </div>
            </div>
          )}
        </section>

        {/* Card 3: Planetary Overrides & Trait Modifiers */}
        <section className="bg-[#101218] border border-[#242936] border-l-2 border-l-[#D99B38] p-3.5 space-y-2.5">
          <button
            type="button"
            onClick={() => cards.toggle("traits")}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA] min-w-0">
              {cards.isCollapsed("traits") ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
              )}
              <BookOpen className="w-3.5 h-3.5 text-[#3B9EFF] shrink-0" />
              <span className="truncate">3. Body Overrides &amp; Trait Modifiers</span>
            </div>
            <span className="text-[10px] font-mono-tabular text-[#8B93A7] whitespace-nowrap shrink-0">
              ±0.4 STRONG LINK
            </span>
          </button>

          {!cards.isCollapsed("traits") && (
            <div className="border-t border-[#242936] pt-3 space-y-3">
              <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                <thead className="text-[10px] text-[#8B93A7] uppercase border-b border-[#242936]">
                  <tr>
                    <th className="py-1 pr-2">Body Class</th>
                    <th className="py-1 px-2">Base Override</th>
                    <th className="py-1 pl-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242936]/50">
                  {BODY_OVERRIDES.map((r) => (
                    <tr key={r.body}>
                      <td className="py-1.5 pr-2 text-[#E6E8EE]">{r.body}</td>
                      <td className="py-1.5 px-2 text-[#6CC6FF]">{r.econ}</td>
                      <td className="py-1.5 pl-2 text-[#8B93A7]">{r.tip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 font-mono-tabular text-[10px]">
                {TRAIT_MODIFIERS.map((m) => (
                  <div
                    key={m.trait}
                    className="p-2 bg-[#090A0D] border border-[#242936]"
                  >
                    <div className="text-[#E6E8EE]">{m.trait}</div>
                    <div
                      className={
                        m.mod.startsWith("-") ? "text-[#F04E5E]" : "text-[#4FB39A]"
                      }
                    >
                      {m.mod} {m.economy}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Card 4: Cannibalization & Station Service Unlocks */}
        <section className="bg-[#101218] border border-[#242936] border-l-2 border-l-[#D93848] p-3.5 space-y-2.5">
          <button
            type="button"
            onClick={() => cards.toggle("cannibalization")}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
              {cards.isCollapsed("cannibalization") ? (
                <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
              )}
              <AlertTriangle className="w-3.5 h-3.5 text-[#F04E5E]" />
              <span>4. Cannibalization & Service Unlocks</span>
            </div>
            <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
              TOP-2 SHIELD
            </span>
          </button>

          {!cards.isCollapsed("cannibalization") && (
            <div className="border-t border-[#242936] pt-3 space-y-3">
              <div className="p-3 bg-[#D93848]/10 border border-[#D93848]/45 text-xs text-[#FFD4D8] space-y-1.5">
                <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] text-[#4FB39A]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>TOP-TWO PROTECTION RULE</span>
                </div>
                <p className="leading-relaxed">
                  A port's top two dominant economies are shielded from eating
                  each other. Below rank two, Industrial and Military consume
                  Refinery metals and CMM Composites, and High Tech consumes
                  Industrial machinery. Anchor Refinery Hubs on pure Rocky
                  bodies to keep local construction metals stocked.
                </p>
              </div>

              <div className="space-y-1.5 font-mono-tabular text-[11px]">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[#8B93A7] pt-1">
                  <Wrench className="w-3 h-3" />
                  <span>Key Service Unlocks</span>
                </div>
                <div className="p-2 bg-[#090A0D] border border-[#242936] text-[#E6E8EE]">
                  <span className="text-[#6CC6FF]">Universal Cartographics:</span>{" "}
                  Strong link to Satellite, Communication Station, or Exploration Hub.
                </div>
                <div className="p-2 bg-[#090A0D] border border-[#242936] text-[#E6E8EE]">
                  <span className="text-[#6CC6FF]">Vista Genomics:</span> Strong
                  link to Relay Station, Medical/Research Installation, or Scientific Hub.
                </div>
                <div className="p-2 bg-[#090A0D] border border-[#242936] text-[#E6E8EE]">
                  <span className="text-[#6CC6FF]">Full Shipyard Stock:</span> Large
                  pad port (Coriolis / Orbis / Ocellus / Large Planetary) + Tech Level 35+.
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Card 5: BGS vs Trailblazers Mechanics & Feedback Loops */}
      <section className="bg-[#101218] border border-[#242936] border-l-2 border-l-[#4FB39A] p-3.5 space-y-2.5">
        <button
          type="button"
          onClick={() => cards.toggle("bgs")}
          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA] min-w-0">
            {cards.isCollapsed("bgs") ? (
              <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7] shrink-0" />
            )}
            <Scale className="w-3.5 h-3.5 text-[#4FB39A] shrink-0" />
            <span className="truncate">
              5. BGS vs. Trailblazers Colonisation (Differences &amp; Feedback Loops)
            </span>
          </div>
          <span className="text-[10px] font-mono-tabular text-[#4FB39A] whitespace-nowrap shrink-0">
            docs/BGS_AND_TRAILBLAZERS.md
          </span>
        </button>

        {!cards.isCollapsed("bgs") && (
          <div className="border-t border-[#242936] pt-3 space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs text-[#C5CCD9] leading-relaxed">
              <div className="p-3 bg-[#090A0D] border border-[#242936] space-y-1.5">
                <div className="font-mono-tabular text-[11px] text-[#6CC6FF] uppercase">
                  Trailblazers = Permanent System Architecture
                </div>
                <p>
                  Defines which economies exist (Base Override 1.0 + Strong 0.4 + Weak 0.05),
                  which services unlock, Population ceiling, and baseline sliders
                  (Development, Wealth, Standard of Living, Security, Tech Level).
                  BGS ticks cannot rewrite your economy links or remove facilities.
                </p>
              </div>
              <div className="p-3 bg-[#090A0D] border border-[#242936] space-y-1.5">
                <div className="font-mono-tabular text-[11px] text-[#4FB39A] uppercase">
                  BGS = Dynamic Daily Simulation
                </div>
                <p>
                  Governs Minor Faction Influence (%), port ownership, Conflicts, and live
                  states (Boom, Investment, Bust, Lockdown, Civil Liberty). Positive states
                  like Boom/Investment multiply market output on your Trailblazers ports;
                  Lockdown freezes markets until bounties clear it.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 font-mono-tabular text-[10px]">
              <div className="p-2.5 bg-[#090A0D] border border-[#242936] space-y-1">
                <div className="text-[#EDF2FA] font-semibold">POPULATION = BGS INERTIA</div>
                <div className="text-[#8B93A7] font-sans text-[11px] leading-relaxed">
                  Fresh colonies sit in a micro-population bucket where Influence swings fast.
                  Growing Population adds BGS resistance so random pass-through traffic cannot
                  easily flip HIP 88323.
                </div>
              </div>
              <div className="p-2.5 bg-[#090A0D] border border-[#242936] space-y-1">
                <div className="text-[#D99B38] font-semibold">SECURITY &amp; DEVELOPMENT</div>
                <div className="text-[#8B93A7] font-sans text-[11px] leading-relaxed">
                  Push Development Level (10-20+) to lift throttled new-colony stock, and
                  balance industrial builds with Security assets so Security stays positive
                  against Lockdown / Anarchy pressure.
                </div>
              </div>
              <div className="p-2.5 bg-[#090A0D] border border-[#242936] space-y-1">
                <div className="text-[#6CC6FF] font-semibold">MULTI-BUCKET BGS PUSHES</div>
                <div className="text-[#8B93A7] font-sans text-[11px] leading-relaxed">
                  Combine Trade Profit, INF+ Missions, HIP 88323 RES Bounties, and Exploration/
                  Exobiology sales (e.g., BC 1 b/c/d) across buckets to beat per-bucket
                  diminishing returns.
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Community Schema Attribution */}
      <section className="bg-[#101218] border border-[#242936] border-l-2 border-l-[#5A6275] p-3.5 space-y-2">
        <button
          type="button"
          onClick={() => cards.toggle("sources")}
          className="w-full flex items-center justify-between text-left cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-[0.14em] text-[#EDF2FA]">
            {cards.isCollapsed("sources") ? (
              <ChevronRight className="w-3.5 h-3.5 text-[#8B93A7]" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-[#8B93A7]" />
            )}
            <span>
              Community Research & Schema Sources (Catalog v{catalog?.schemaVersion ?? 2})
            </span>
          </span>
          <span className="text-[10px] font-mono-tabular text-[#8B93A7]">
            LOCAL COPY: docs/TRAILBLAZERS_MANUAL.md
          </span>
        </button>

        {!cards.isCollapsed("sources") && (
          <div className="border-t border-[#242936] pt-3 grid grid-cols-1 md:grid-cols-3 gap-3 font-mono-tabular text-[11px]">
            {(catalog?.sources ?? []).map((src) => (
              <div
                key={src.name}
                className="p-3 bg-[#090A0D] border border-[#242936] space-y-1"
              >
                <div className="text-[#6CC6FF] font-semibold">{src.name}</div>
                <div className="text-[#8B93A7] text-[10px] leading-relaxed">
                  {src.scope}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
