/**
 * Plan 33 M33.2b — calculator-grounded answers for Nadir.
 *
 * When the commander asks a planning / deficit / staging / slot question, the same
 * deterministic ledger the app uses (aggregateActiveDepots, construction plans) is computed
 * first and appended to the system context as a compact [CALC] block. The Rust runtime
 * splits it out, injects it as its own section, and checks Nadir's numbers against it.
 */

import { aggregateActiveDepots } from "../trailblazers/planner";
import type { ActiveDepot, FleetCarrier } from "../types";
import type { ConstructionPlanItem } from "../trailblazers/planner";

export const CALC_OPEN = "[CALC]";
export const CALC_CLOSE = "[/CALC]";
/** ~300 tokens at ~3 chars/token. */
export const CALC_CHAR_BUDGET = 900;

export interface CalcSnapshotInput {
  systemName?: string | null;
  depots?: readonly ActiveDepot[] | null;
  carriers?: readonly FleetCarrier[] | null;
  plans?: readonly ConstructionPlanItem[] | null;
  shipCargoCapacity?: number | null;
  shipCargoBySymbol?: ReadonlyMap<string, number> | null;
}

const PLANNING_RE =
  /\b(deficit|shortage|short|remaining|need(?:ed|s)?|require[sd]?|tons?|runs?|trips?|haul\w*|depot|staging|staged|carrier|slots?|tier|blueprint|plan(?:ned|ning)?|bottleneck|manifest)\b/i;

const SLOT_RE = /\b(slots?|tier|blueprint|two-light accord|accord)\b/i;
const DEPOT_RE = /\b(deficit|shortage|short|remaining|need(?:ed|s)?|require[sd]?|tons?|runs?|trips?|haul\w*|depot|staging|staged|carrier|bottleneck|manifest)\b/i;

export type CalcIntent = "none" | "depot" | "slot" | "both";

export function detectCalcIntent(prompt: string): CalcIntent {
  const p = prompt ?? "";
  if (!PLANNING_RE.test(p)) return "none";
  const slot = SLOT_RE.test(p);
  const depot = DEPOT_RE.test(p);
  if (slot && depot) return "both";
  if (slot) return "slot";
  return "depot";
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** Builds the [CALC] block, or null when the prompt is not calculator-backed or nothing is known. */
export function buildCalcBlock(prompt: string, input: CalcSnapshotInput): string | null {
  const intent = detectCalcIntent(prompt);
  if (intent === "none") return null;
  const lines: string[] = [];
  const sys = input.systemName?.trim() || "HIP 88323";
  const shipCap = input.shipCargoCapacity && input.shipCargoCapacity > 0 ? input.shipCargoCapacity : 720;

  if (intent === "depot" || intent === "both") {
    const depots = input.depots ?? [];
    const active = depots.filter((d) => !d.complete && !d.failed);
    const agg = aggregateActiveDepots(depots, input.carriers ?? [], input.shipCargoBySymbol ?? new Map());
    if (agg.length > 0) {
      const totalNet = agg.reduce((s, r) => s + r.netDeficit, 0);
      lines.push(
        "Depot ledger (" + sys + "): " + active.length + " active depots · total net deficit " + fmt(totalNet) + " t · hold " + shipCap + " t"
      );
      for (const r of agg.slice(0, 8)) {
        lines.push(
          "- " + r.name + ": " + fmt(r.netDeficit) + " t net (remaining " + fmt(r.rawRemaining) +
            " t, staged " + fmt(r.stagedOnCarriers) + " t, in hold " + fmt(r.inShipCargo) +
            " t, " + Math.ceil(r.netDeficit / shipCap) + " runs)"
        );
      }
    } else if (depots.length > 0) {
      lines.push("Depot ledger (" + sys + "): no active depots require materials.");
    }
  }

  if (intent === "slot" || intent === "both") {
    const plans = input.plans ?? [];
    if (plans.length > 0) {
      const orbital = plans.filter((p) => p.slotKind === "orbital").length;
      const surface = plans.filter((p) => p.slotKind === "surface").length;
      const built = plans.filter((p) => p.status === "built").length;
      const planned = plans.filter((p) => p.status === "planned").length;
      const activeCount = plans.filter((p) => p.status === "active").length;
      lines.push(
        "Slot ledger (" + sys + "): " + plans.length + " slots · orbital " + orbital + " · surface " + surface +
          " · built " + built + " · active " + activeCount + " · planned " + planned
      );
    }
  }

  if (lines.length === 0) return null;
  let block = CALC_OPEN + "\n" + lines.join("\n") + "\n" + CALC_CLOSE;
  if (block.length > CALC_CHAR_BUDGET) {
    block = block.slice(0, CALC_CHAR_BUDGET - CALC_CLOSE.length - 16) + "\n[...trimmed]\n" + CALC_CLOSE;
  }
  return block;
}

/** Appends the [CALC] block to a system context when one applies. */
export function withCalcBlock(systemContext: string, prompt: string, input: CalcSnapshotInput): string {
  const block = buildCalcBlock(prompt, input);
  return block ? systemContext + "\n\n" + block : systemContext;
}

/** Frontend mirror of the Rust post-answer check, used for UI badges and tests. */
export interface CalcClaim {
  name: string;
  value: number;
}

export function parseCalcClaims(block: string): CalcClaim[] {
  const out: CalcClaim[] = [];
  for (const raw of block.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("- ")) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const name = line.slice(2, idx).trim();
    const m = line.slice(idx + 1).trim().match(/^(\d{1,3}(?:,\d{3})+|\d+)/);
    if (!name || !m) continue;
    out.push({ name, value: Number(m[1].replace(/,/g, "")) });
  }
  return out;
}

export function findCalcMismatches(reply: string, calcBlock: string): string[] {
  const issues: string[] = [];
  const low = reply.toLowerCase();
  for (const claim of parseCalcClaims(calcBlock)) {
    const pos = low.indexOf(claim.name.toLowerCase());
    if (pos < 0) continue;
    const from = pos + claim.name.length;
    const rest = reply.slice(from, from + 120);
    const stop = rest.search(/[.\n;]/);
    const sentence = stop >= 0 ? rest.slice(0, stop) : rest;
    const nums = [...sentence.matchAll(/(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+)(?![\w])/g)].map((m) =>
      Number(m[1].replace(/,/g, ""))
    );
    if (nums.length > 0 && !nums.includes(claim.value)) {
      issues.push(claim.name + ": reply stated " + nums[0] + ", verified " + claim.value);
    }
  }
  return issues;
}
