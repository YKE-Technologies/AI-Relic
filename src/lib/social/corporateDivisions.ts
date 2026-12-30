/**
 * Plan 87 M87.2 — Canonical YKE Technologies Corporate Divisions &
 * 4-Tier Squadron Initiative Milestone Math.
 *
 * Grounded in the YTEC "Peace is Paramount" charter and oversaw minor factions
 * (YKE Technologies + Xenological Protection Agency).
 */

export type CorporateDivisionId =
  | "trailblazers"
  | "astrometry"
  | "xenological"
  | "treasury"
  | "directorate";

export interface CorporateDivisionSpec {
  id: CorporateDivisionId;
  name: string;
  shortLabel: string;
  charterFocus: string;
  defaultSponsor: string;
  badgeClass: string;
}

export const CORPORATE_DIVISIONS: readonly CorporateDivisionSpec[] = [
  {
    id: "trailblazers",
    name: "Trailblazers Logistics",
    shortLabel: "TRAILBLAZERS",
    charterFocus: "Colony depot fulfillment, orbital construction & carrier staging",
    defaultSponsor: "YKE Technologies",
    badgeClass: "border-accent/55 bg-accent/14 text-accent-hi",
  },
  {
    id: "astrometry",
    name: "Astrometry & Survey",
    shortLabel: "ASTROMETRY",
    charterFocus: "Deep-space reconnaissance, planetary mapping & living atlas cartography",
    defaultSponsor: "YKE Technologies",
    badgeClass: "border-status-complete/55 bg-status-complete/14 text-status-complete",
  },
  {
    id: "xenological",
    name: "Xenological Protection (XPA)",
    shortLabel: "XPA STEWARDSHIP",
    charterFocus: "Non-hostile xeno-research, HIP 88536 stewardship & sanctuary patrols",
    defaultSponsor: "Xenological Protection Agency",
    badgeClass: "border-status-active/55 bg-status-active/14 text-status-active",
  },
  {
    id: "treasury",
    name: "Treasury & Exchange",
    shortLabel: "TREASURY",
    charterFocus: "FinTech trade desk, commodity liquidity & squadron bank stewardship",
    defaultSponsor: "YKE Technologies",
    badgeClass: "border-line-strong bg-surface-elevated text-ink",
  },
  {
    id: "directorate",
    name: "Executive Directorate",
    shortLabel: "DIRECTORATE",
    charterFocus: "Peace is Paramount charter diplomacy, BGS governance & squadron operations",
    defaultSponsor: "YKE Technologies",
    badgeClass: "border-accent/65 bg-accent/18 text-accent-hi",
  },
];

export function resolveDivisionSpec(raw: string | null | undefined): CorporateDivisionSpec {
  const norm = (raw ?? "").trim().toLowerCase();
  return (
    CORPORATE_DIVISIONS.find((d) => d.id === norm) ?? CORPORATE_DIVISIONS[0]
  );
}

/** Infers a commander's primary YTEC division from their squadron title or role. */
export function inferDivisionForProfile(
  squadronTitle: string | null | undefined,
  role: string | null | undefined
): CorporateDivisionSpec {
  const text = `${squadronTitle ?? ""} ${role ?? ""}`.toLowerCase();
  if (text.includes("xpa") || text.includes("xeno")) {
    return resolveDivisionSpec("xenological");
  }
  if (text.includes("astro") || text.includes("survey") || text.includes("explor") || text.includes("cartog")) {
    return resolveDivisionSpec("astrometry");
  }
  if (
    text.includes("treasur") ||
    text.includes("trade") ||
    text.includes("exchange") ||
    text.includes("financ") ||
    text.includes("econ")
  ) {
    return resolveDivisionSpec("treasury");
  }
  if (text.includes("director") || text.includes("architect") || text.includes("exec") || text.includes("admin")) {
    return resolveDivisionSpec("directorate");
  }
  return resolveDivisionSpec("trailblazers");
}

export interface InitiativeTierProgress {
  pct: number;
  tier: 0 | 1 | 2 | 3 | 4;
  tierLabel: string;
  remaining: number;
  complete: boolean;
}

/**
 * Computes 4-tier Squadron Initiative milestone progress (analogous to Community Goal
 * tiers, tuned to YTEC internal mandates).
 */
export function computeInitiativeTier(
  totalProgress: number,
  targetAmount: number
): InitiativeTierProgress {
  const safeTarget = Math.max(1, Number.isFinite(targetAmount) ? targetAmount : 1);
  const safeTotal = Math.max(0, Number.isFinite(totalProgress) ? totalProgress : 0);
  const pct = Math.min(100, Math.round((safeTotal / safeTarget) * 1000) / 10);
  const remaining = Math.max(0, safeTarget - safeTotal);

  let tier: 0 | 1 | 2 | 3 | 4 = 0;
  let tierLabel = "Tier 0 · Mobilizing";
  if (pct >= 100) {
    tier = 4;
    tierLabel = "Tier IV · Mandate Fulfilled";
  } else if (pct >= 75) {
    tier = 3;
    tierLabel = "Tier III · Final Stretch";
  } else if (pct >= 50) {
    tier = 2;
    tierLabel = "Tier II · Halfway Secured";
  } else if (pct >= 25) {
    tier = 1;
    tierLabel = "Tier I · Beachhead Online";
  }

  return {
    pct,
    tier,
    tierLabel,
    remaining,
    complete: pct >= 100,
  };
}
