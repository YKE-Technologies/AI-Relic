/**
 * Plan 80 (M80.2): Wing Mining Mission (WMM) Share-Readiness Evaluator.
 *
 * Grounded in `plans/research/elite-dangerous/bgs-credit-strategies-and-wing-mining-missions.md`:
 * - Buyable WMM expansion commodities: Gold, Silver, Bertrandite, Indite, Gallite,
 *   plus Rutile and Coltan (larger tonnage).
 * - Traps to avoid in WMM stacks: Bromellite (mined only), Indium (commonly
 *   confused with Indite), Osmium / Samarium (mined only), and Source-and-Return
 *   missions (24h expiry, immediate pirate spawns, poor net margin).
 * - Full stack = 20 wing missions; each shared wing mission pays full reward to
 *   all 4 wing members (projected 4-CMDR share = 4x single-stack value when all
 *   4 pilots bring comparable stacks).
 */

import type { MissionRecord } from "../types";

export const WMM_STACK_TARGET = 20;

const BUYABLE_WMM_COMMODITIES = new Set([
  "gold",
  "silver",
  "bertrandite",
  "indite",
  "gallite",
  "rutile",
  "coltan",
]);

const TRAP_MINED_OR_CONFUSED_COMMODITIES = new Set([
  "bromellite",
  "indium",
  "osmium",
  "samarium",
]);

export type WmmMissionClassification =
  | "wmm_buyable"
  | "wmm_trap_commodity"
  | "wmm_trap_source_return"
  | "wing_other"
  | "solo";

export interface WmmWarning {
  missionId: string;
  label: string;
  reason: string;
}

export interface WmmCommodityDemand {
  commodity: string;
  tons: number;
  missionCount: number;
}

export interface WmmShareReadiness {
  totalActiveWingMissions: number;
  validWmmCount: number;
  stackTarget: number;
  stackPct: number;
  shareableRewardCredits: number;
  projectedFourPilotShareCredits: number;
  totalCommodityTons: number;
  commodityBreakdown: WmmCommodityDemand[];
  originStations: string[];
  warnings: WmmWarning[];
  readyToShare: boolean;
}

function normalizeCommodityKey(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^\$/, "")
    .replace(/_name;$/i, "")
    .replace(/[\s_-]+/g, "")
    .toLowerCase();
}

function displayCommodityName(raw: string | null | undefined): string {
  if (!raw) return "Unknown";
  const cleaned = raw
    .trim()
    .replace(/^\$/, "")
    .replace(/_name;$/i, "")
    .replace(/_/g, " ");
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function isMiningMissionName(mission: MissionRecord): boolean {
  const combined = `${mission.name ?? ""} ${mission.localisedName ?? ""}`.toLowerCase();
  return (
    combined.includes("mining") ||
    combined.includes("mine ") ||
    combined.includes("blast out") ||
    combined.includes("mission_mining")
  );
}

function isSourceAndReturnTrap(mission: MissionRecord): boolean {
  const combined = `${mission.name ?? ""} ${mission.localisedName ?? ""}`.toLowerCase();
  if (
    combined.includes("mission_collect") ||
    combined.includes("bring us") ||
    combined.includes("we need") ||
    combined.includes("industry needs") ||
    combined.includes("source and return")
  ) {
    return true;
  }
  return false;
}

export function classifyWmmMission(
  mission: MissionRecord
): WmmMissionClassification {
  if (!mission.wing) return "solo";
  const commKey = normalizeCommodityKey(mission.commodity);

  if (isSourceAndReturnTrap(mission) && commKey) {
    return "wmm_trap_source_return";
  }

  if (commKey && TRAP_MINED_OR_CONFUSED_COMMODITIES.has(commKey)) {
    return "wmm_trap_commodity";
  }

  if (commKey && BUYABLE_WMM_COMMODITIES.has(commKey)) {
    if (isMiningMissionName(mission) || (mission.commodityCount ?? 0) > 0) {
      return "wmm_buyable";
    }
  }

  return "wing_other";
}

export function evaluateWmmReadiness(
  activeMissions: readonly MissionRecord[]
): WmmShareReadiness {
  const activeWing = activeMissions.filter(
    (m) => m.wing && m.status === "active"
  );

  let validWmmCount = 0;
  let shareableRewardCredits = 0;
  let totalCommodityTons = 0;
  const byCommodity = new Map<string, WmmCommodityDemand>();
  const stationSet = new Set<string>();
  const warnings: WmmWarning[] = [];

  for (const m of activeWing) {
    const cls = classifyWmmMission(m);
    const label = m.localisedName || m.name || `Mission ${m.missionId}`;
    const commDisplay = displayCommodityName(m.commodity);

    if (cls === "wmm_buyable") {
      validWmmCount += 1;
      const reward = Math.max(0, m.reward ?? 0);
      shareableRewardCredits += reward;
      const tons = Math.max(0, m.commodityCount ?? 0);
      totalCommodityTons += tons;

      const existing = byCommodity.get(commDisplay) ?? {
        commodity: commDisplay,
        tons: 0,
        missionCount: 0,
      };
      existing.tons += tons;
      existing.missionCount += 1;
      byCommodity.set(commDisplay, existing);

      const station = [m.originSystem, m.destinationStation]
        .filter((s) => Boolean(s && s.trim()))
        .join(" · ");
      if (station) stationSet.add(station);
    } else if (cls === "wmm_trap_commodity") {
      warnings.push({
        missionId: m.missionId,
        label,
        reason: `${commDisplay} is non-buyable or outside the standard WMM supply pool (avoid in WMM stacks).`,
      });
    } else if (cls === "wmm_trap_source_return") {
      warnings.push({
        missionId: m.missionId,
        label,
        reason:
          "Source-and-Return mission (24h expiry and immediate pirate spawns; avoid in WMM stacks).",
      });
    }
  }

  const originStations = Array.from(stationSet);
  if (originStations.length > 1) {
    warnings.push({
      missionId: "multi-station",
      label: `${originStations.length} sharing stations`,
      reason:
        "Missions span multiple stations; you must dock at each origin station to share them.",
    });
  }

  const commodityBreakdown = Array.from(byCommodity.values()).sort(
    (a, b) => b.tons - a.tons
  );
  const stackPct = Math.min(
    100,
    Math.round((validWmmCount / WMM_STACK_TARGET) * 100)
  );

  return {
    totalActiveWingMissions: activeWing.length,
    validWmmCount,
    stackTarget: WMM_STACK_TARGET,
    stackPct,
    shareableRewardCredits,
    projectedFourPilotShareCredits: shareableRewardCredits * 4,
    totalCommodityTons,
    commodityBreakdown,
    originStations,
    warnings,
    readyToShare: validWmmCount >= 10,
  };
}

export function formatCreditsCompact(cr: number): string {
  const abs = Math.abs(cr);
  if (abs >= 1_000_000_000) return `${(cr / 1_000_000_000).toFixed(2)}B Cr`;
  if (abs >= 1_000_000) return `${(cr / 1_000_000).toFixed(1)}M Cr`;
  if (abs >= 1_000) return `${(cr / 1_000).toFixed(0)}k Cr`;
  return `${Math.round(cr)} Cr`;
}

export function formatWmmShareCardText(
  readiness: WmmShareReadiness,
  cmdrName: string | null | undefined,
  systemName: string | null | undefined
): string {
  const pilot = cmdrName?.trim() || "YTEC Pilot";
  const topGoods = readiness.commodityBreakdown
    .slice(0, 4)
    .map((c) => `${c.tons.toLocaleString()}t ${c.commodity}`)
    .join(", ");
  const loc =
    readiness.originStations[0] || systemName?.trim() || "Expansion Station";
  return [
    `[WMM SHARE] CMDR ${pilot}: ${readiness.validWmmCount}/${readiness.stackTarget} Wing Mining Missions ready (${formatCreditsCompact(readiness.shareableRewardCredits)} stack · ~${formatCreditsCompact(readiness.projectedFourPilotShareCredits)} in 4-CMDR share)`,
    topGoods ? `Cargo pool: ${topGoods} (${readiness.totalCommodityTons.toLocaleString()}t total)` : null,
    `Station: ${loc}`,
    `[JUMP:missions]`,
  ]
    .filter(Boolean)
    .join("\n");
}
