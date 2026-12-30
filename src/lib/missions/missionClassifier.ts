/**
 * Plan 81 (M81.1): Pure Frontier Mission Classifier, Expiry Urgency,
 * Multi-Trip Cargo Progress & Pirate Massacre Stack Analyzer.
 *
 * Grounded in:
 * - `plans/research/elite-dangerous/mission-board-categories.md`
 * - `plans/research/elite-dangerous/bgs-credit-strategies-and-wing-mining-missions.md`
 *
 * Strictly read-only pure functions with zero React/Tauri dependencies.
 */

import { formatCommodityDisplayName } from "../commodities/catalog";
import type { MissionRecord } from "../types";

export const MISSION_SLOT_CAP = 20;

export type MissionBoardCategory =
  | "Combat"
  | "Transportation"
  | "Freelance"
  | "Infiltration"
  | "Support"
  | "Thargoid"
  | "Passengers"
  | "Other";

export type MissionShape =
  | "Delivery"
  | "Source & Return"
  | "Mining"
  | "Courier"
  | "Donation"
  | "Massacre"
  | "Assassination"
  | "Sightseeing"
  | "VIP Transport"
  | "Bulk Transport"
  | "Evacuation"
  | "On-Foot"
  | "Contract";

export interface MissionClassification {
  category: MissionBoardCategory;
  shape: MissionShape;
  bgsStateTag: string | null;
  cleanCommodity: string | null;
}

export type ExpiryUrgency = "ok" | "soon" | "urgent" | "expired" | "none";

export interface ExpiryCountdown {
  label: string;
  urgency: ExpiryUrgency;
  msRemaining: number | null;
}

export interface MissionCargoProgress {
  totalTons: number;
  collectedTons: number;
  deliveredTons: number;
  remainingTons: number;
  inHoldTons: number;
  pctComplete: number;
  tripsRemaining: number | null;
}

export interface MassacreStackGroup {
  key: string;
  targetFaction: string;
  destinationSystem: string;
  missionCount: number;
  uniqueIssuers: number;
  parallelMultiplier: number;
  hasSequentialOverlap: boolean;
  sequentialIssuerNames: string[];
  totalRewardCredits: number;
  wingCount: number;
}

const BGS_STATE_SUFFIXES: ReadonlyArray<readonly [string, string]> = [
  ["civilwar", "Civil War"],
  ["civilunrest", "Civil Unrest"],
  ["civilliberty", "Civil Liberty"],
  ["infrastructurefailure", "Infrastructure Failure"],
  ["publicholiday", "Public Holiday"],
  ["pirateattack", "Pirate Attack"],
  ["terroristattack", "Terrorist Attack"],
  ["expansion", "Expansion"],
  ["election", "Election"],
  ["investment", "Investment"],
  ["outbreak", "Outbreak"],
  ["lockdown", "Lockdown"],
  ["drought", "Drought"],
  ["famine", "Famine"],
  ["blight", "Blight"],
  ["retreat", "Retreat"],
  ["boom", "Boom"],
  ["bust", "Bust"],
  ["war", "War"],
];

export function extractBgsStateTag(rawName: string | null | undefined): string | null {
  if (!rawName) return null;
  const cleaned = rawName.trim().replace(/_name$/i, "");
  const parts = cleaned.split("_").map((p) => p.toLowerCase());
  for (let i = parts.length - 1; i >= 1; i--) {
    const token = parts[i];
    for (const [key, label] of BGS_STATE_SUFFIXES) {
      if (token === key) return label;
    }
    if (i >= 2) {
      const joined = `${parts[i - 1]}${parts[i]}`;
      for (const [key, label] of BGS_STATE_SUFFIXES) {
        if (joined === key) return label;
      }
    }
  }
  return null;
}

export function cleanMissionCommodityName(
  raw: string | null | undefined
): string | null {
  if (!raw || !raw.trim()) return null;
  const stripped = raw
    .trim()
    .replace(/^\$/, "")
    .replace(/_name;$/i, "")
    .replace(/;$/, "");
  const formatted = formatCommodityDisplayName(stripped);
  return formatted || stripped;
}

export function classifyPassengerShape(mission: MissionRecord): MissionShape {
  const n = `${mission.name ?? ""} ${mission.localisedName ?? ""}`.toLowerCase();
  if (n.includes("evacuat") || n.includes("rescue") || n.includes("refugee")) {
    return "Evacuation";
  }
  if (
    n.includes("sightseeing") ||
    n.includes("tourist") ||
    n.includes("visitor") ||
    n.includes("adventure") ||
    n.includes("famous explorer")
  ) {
    return "Sightseeing";
  }
  if (n.includes("vip") || n.includes("rebel") || n.includes("criminal") || n.includes("celebrity")) {
    return "VIP Transport";
  }
  return "Bulk Transport";
}

export function classifyMission(mission: MissionRecord): MissionClassification {
  const rawName = (mission.name ?? "").trim();
  const lower = rawName.toLowerCase();
  const loc = (mission.localisedName ?? "").toLowerCase();
  const bgsStateTag = extractBgsStateTag(rawName);
  const cleanCommodity = cleanMissionCommodityName(mission.commodity);

  if (mission.passengerMission === true || lower.startsWith("mission_passenger")) {
    return {
      category: "Passengers",
      shape: classifyPassengerShape(mission),
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (lower.includes("thargoid") || loc.includes("thargoid")) {
    return {
      category: "Thargoid",
      shape: "Contract",
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (lower.startsWith("mission_massacre") || loc.includes("massacre")) {
    return {
      category: "Combat",
      shape: "Massacre",
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (
    lower.startsWith("mission_assassinate") ||
    lower.startsWith("mission_piracy") ||
    lower.startsWith("mission_specops")
  ) {
    return {
      category: "Combat",
      shape: lower.startsWith("mission_assassinate") ? "Assassination" : "Contract",
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (lower.startsWith("mission_delivery")) {
    return {
      category: "Transportation",
      shape: "Delivery",
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (lower.startsWith("mission_collect") || loc.includes("source and return")) {
    return {
      category: "Transportation",
      shape: "Source & Return",
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (lower.startsWith("mission_mining")) {
    return {
      category: "Transportation",
      shape: "Mining",
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (lower.startsWith("mission_courier")) {
    return {
      category: "Transportation",
      shape: "Courier",
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (
    lower.startsWith("mission_altruism") ||
    lower.startsWith("mission_rescue") ||
    lower.startsWith("mission_salvage") ||
    Boolean(mission.donated && mission.donated > 0) ||
    Boolean(mission.donation)
  ) {
    return {
      category: "Support",
      shape: lower.startsWith("mission_altruism") || mission.donation ? "Donation" : "Contract",
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (
    lower.startsWith("mission_onfoot") ||
    lower.startsWith("mission_hack") ||
    lower.startsWith("mission_disable") ||
    lower.startsWith("mission_heist") ||
    lower.startsWith("mission_smuggle")
  ) {
    return {
      category: "Infiltration",
      shape: lower.startsWith("mission_onfoot") ? "On-Foot" : "Contract",
      bgsStateTag,
      cleanCommodity,
    };
  }

  if (lower.startsWith("mission_scan") || lower.startsWith("mission_sightseeing")) {
    return {
      category: "Freelance",
      shape: "Contract",
      bgsStateTag,
      cleanCommodity,
    };
  }

  return {
    category: "Other",
    shape: "Contract",
    bgsStateTag,
    cleanCommodity,
  };
}

export function formatExpiryCountdown(
  expiryIso: string | null | undefined,
  nowMs: number = Date.now()
): ExpiryCountdown {
  if (!expiryIso) {
    return { label: "No expiry", urgency: "none", msRemaining: null };
  }
  const expMs = Date.parse(expiryIso);
  if (!Number.isFinite(expMs)) {
    return { label: expiryIso, urgency: "none", msRemaining: null };
  }
  const diff = expMs - nowMs;
  if (diff <= 0) {
    return { label: "Expired", urgency: "expired", msRemaining: 0 };
  }
  const totalMin = Math.floor(diff / 60_000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;

  let label: string;
  if (days > 0) {
    label = `${days}d ${hours}h left`;
  } else if (hours > 0) {
    label = `${hours}h ${mins}m left`;
  } else {
    label = `${Math.max(1, mins)}m left`;
  }

  const urgency: ExpiryUrgency =
    diff <= 45 * 60_000
      ? "urgent"
      : diff <= 3 * 3600_000
        ? "soon"
        : "ok";

  return { label, urgency, msRemaining: diff };
}

/**
 * Elite Dangerous mission boards refresh every 10 minutes on UTC `:00, :10, :20, :30, :40, :50`.
 */
export function formatNextBoardFlipUtc(nowMs: number = Date.now()): string {
  const secInTenMin = Math.floor((nowMs / 1000) % 600);
  const remSec = 600 - secInTenMin;
  const m = Math.floor(remSec / 60);
  const s = remSec % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

export function computeMissionCargoProgress(
  mission: MissionRecord,
  shipCargoMap: ReadonlyMap<string, number>,
  shipCargoCapacity: number | null | undefined
): MissionCargoProgress | null {
  const totalTons = Math.max(
    0,
    mission.cargoTotal ?? mission.commodityCount ?? 0
  );
  if (totalTons <= 0) return null;

  const collectedTons = Math.max(0, mission.cargoCollected ?? 0);
  const deliveredTons = Math.max(0, mission.cargoDelivered ?? 0);
  const remainingTons = Math.max(0, totalTons - deliveredTons);

  const symKey = (mission.commodity ?? "")
    .trim()
    .replace(/^\$/, "")
    .replace(/_name;$/i, "")
    .replace(/;$/, "")
    .toLowerCase();
  const inHoldTons = symKey ? Math.max(0, shipCargoMap.get(symKey) ?? 0) : 0;

  const pctComplete = Math.min(
    100,
    Math.round((deliveredTons / totalTons) * 100)
  );
  const cap = shipCargoCapacity && shipCargoCapacity > 0 ? shipCargoCapacity : null;
  const tripsRemaining =
    cap && remainingTons > 0 ? Math.ceil(remainingTons / cap) : remainingTons === 0 ? 0 : null;

  return {
    totalTons,
    collectedTons,
    deliveredTons,
    remainingTons,
    inHoldTons,
    pctComplete,
    tripsRemaining,
  };
}

/**
 * Evaluates active Pirate Massacre mission stacking efficiency per
 * (targetFaction, destinationSystem): kills count in parallel across DIFFERENT
 * issuer factions, but run sequentially when two missions come from the SAME issuer.
 */
export function evaluateMassacreStacks(
  activeMissions: readonly MissionRecord[]
): MassacreStackGroup[] {
  const buckets = new Map<string, MissionRecord[]>();
  for (const m of activeMissions) {
    if (m.status !== "active") continue;
    const cls = classifyMission(m);
    if (cls.shape !== "Massacre") continue;
    const target = (m.targetFaction ?? "Unknown Pirates").trim();
    const dest = (m.destinationSystem ?? "Unknown System").trim();
    const key = `${target.toLowerCase()}@@${dest.toLowerCase()}`;
    const list = buckets.get(key) ?? [];
    list.push(m);
    buckets.set(key, list);
  }

  const out: MassacreStackGroup[] = [];
  for (const [key, list] of buckets.entries()) {
    if (list.length < 2) continue;
    const issuerCounts = new Map<string, number>();
    let totalRewardCredits = 0;
    let wingCount = 0;
    for (const m of list) {
      const issuer = (m.faction ?? "Unknown Faction").trim();
      issuerCounts.set(issuer, (issuerCounts.get(issuer) ?? 0) + 1);
      totalRewardCredits += Math.max(0, m.reward ?? 0);
      if (m.wing) wingCount += 1;
    }
    const sequentialIssuerNames = Array.from(issuerCounts.entries())
      .filter(([, cnt]) => cnt > 1)
      .map(([name]) => name);

    out.push({
      key,
      targetFaction: (list[0].targetFaction ?? "Unknown Pirates").trim(),
      destinationSystem: (list[0].destinationSystem ?? "Unknown System").trim(),
      missionCount: list.length,
      uniqueIssuers: issuerCounts.size,
      parallelMultiplier: issuerCounts.size,
      hasSequentialOverlap: sequentialIssuerNames.length > 0,
      sequentialIssuerNames,
      totalRewardCredits,
      wingCount,
    });
  }

  return out.sort((a, b) => b.parallelMultiplier - a.parallelMultiplier);
}

export interface MissionCommodityNeed {
  symbol: string;
  name: string;
  totalRemainingTons: number;
  inHoldTons: number;
  netNeededTons: number;
  missionCount: number;
  totalRewardCredits: number;
  primaryTurnInSystem: string | null;
}

export interface MissionSourcingBasket {
  items: MissionCommodityNeed[];
  deficitsForDrawer: Array<{
    name: string;
    deficit: number;
    rewardCredits: number;
    missionCount: number;
  }>;
  primaryTurnInSystem: string | null;
  totalNetTons: number;
  totalRewardCredits: number;
  coveredByHoldCount: number;
}

/**
 * Aggregates net remaining tonnage across all active Source & Return / Wing /
 * Mining commodity contracts (excluding Delivery missions where the depot
 * supplies the cargo), subtracts cargo already in the ship's hold once per
 * commodity, and picks the primary turn-in system for LY-anchored sourcing.
 */
export function buildActiveMissionSourcingBasket(
  activeMissions: readonly MissionRecord[],
  shipCargoMap: ReadonlyMap<string, number>
): MissionSourcingBasket {
  type Acc = {
    symbol: string;
    name: string;
    totalRemainingTons: number;
    missionCount: number;
    totalRewardCredits: number;
    turnInCounts: Map<string, number>;
  };

  const bySymbol = new Map<string, Acc>();
  const globalTurnInCounts = new Map<string, number>();

  for (const m of activeMissions) {
    if (m.status !== "active") continue;
    const cls = classifyMission(m);
    if (!cls.cleanCommodity) continue;
    // Delivery contracts hand you depot cargo; you do not purchase it on the market.
    if (cls.shape === "Delivery") continue;

    const totalTons = Math.max(0, m.cargoTotal ?? m.commodityCount ?? 0);
    const deliveredTons = Math.max(0, m.cargoDelivered ?? 0);
    const remainingTons = Math.max(0, totalTons - deliveredTons);
    if (remainingTons <= 0) continue;

    const symKey = (m.commodity ?? cls.cleanCommodity)
      .trim()
      .replace(/^\$/, "")
      .replace(/_name;$/i, "")
      .replace(/;$/, "")
      .toLowerCase();

    const turnIn = (m.destinationSystem || m.originSystem || "").trim();
    const existing = bySymbol.get(symKey);
    if (existing) {
      existing.totalRemainingTons += remainingTons;
      existing.missionCount += 1;
      existing.totalRewardCredits += Math.max(0, m.reward ?? 0);
      if (turnIn) {
        existing.turnInCounts.set(turnIn, (existing.turnInCounts.get(turnIn) ?? 0) + 1);
      }
    } else {
      const turnInCounts = new Map<string, number>();
      if (turnIn) turnInCounts.set(turnIn, 1);
      bySymbol.set(symKey, {
        symbol: symKey,
        name: cls.cleanCommodity,
        totalRemainingTons: remainingTons,
        missionCount: 1,
        totalRewardCredits: Math.max(0, m.reward ?? 0),
        turnInCounts,
      });
    }
  }

  const items: MissionCommodityNeed[] = [];
  let coveredByHoldCount = 0;

  for (const acc of bySymbol.values()) {
    const inHoldTons = Math.max(0, shipCargoMap.get(acc.symbol) ?? 0);
    const netNeededTons = Math.max(0, acc.totalRemainingTons - inHoldTons);
    if (netNeededTons === 0) {
      coveredByHoldCount += 1;
    }

    let primaryTurnInSystem: string | null = null;
    let bestCount = 0;
    for (const [sys, cnt] of acc.turnInCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        primaryTurnInSystem = sys;
      }
      if (netNeededTons > 0) {
        globalTurnInCounts.set(sys, (globalTurnInCounts.get(sys) ?? 0) + cnt);
      }
    }

    items.push({
      symbol: acc.symbol,
      name: acc.name,
      totalRemainingTons: acc.totalRemainingTons,
      inHoldTons,
      netNeededTons,
      missionCount: acc.missionCount,
      totalRewardCredits: acc.totalRewardCredits,
      primaryTurnInSystem,
    });
  }

  items.sort(
    (a, b) =>
      b.netNeededTons - a.netNeededTons ||
      b.totalRemainingTons - a.totalRemainingTons ||
      a.name.localeCompare(b.name)
  );

  let primaryTurnInSystem: string | null = null;
  let bestGlobal = 0;
  for (const [sys, cnt] of globalTurnInCounts.entries()) {
    if (cnt > bestGlobal) {
      bestGlobal = cnt;
      primaryTurnInSystem = sys;
    }
  }

  const deficitsForDrawer = items
    .filter((it) => it.netNeededTons > 0)
    .map((it) => ({
      name: it.name,
      deficit: it.netNeededTons,
      rewardCredits: it.totalRewardCredits,
      missionCount: it.missionCount,
    }));

  const totalNetTons = items.reduce((s, it) => s + it.netNeededTons, 0);
  const totalRewardCredits = items
    .filter((it) => it.netNeededTons > 0)
    .reduce((s, it) => s + it.totalRewardCredits, 0);

  return {
    items,
    deficitsForDrawer,
    primaryTurnInSystem,
    totalNetTons,
    totalRewardCredits,
    coveredByHoldCount,
  };
}
