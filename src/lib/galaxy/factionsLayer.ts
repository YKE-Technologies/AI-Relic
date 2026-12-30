import type { GalacticNode } from "./types";

export interface FactionColorSpec {
  key: string;
  label: string;
  hex: string;
  hexInt: number;
  isPrimarySquadron: boolean;
}

export interface FactionLegendEntry extends FactionColorSpec {
  count: number;
}

const PINNED_FACTIONS: Readonly<Record<string, { hex: string; isPrimarySquadron: boolean }>> = {
  "yke technologies": { hex: "#3B9EFF", isPrimarySquadron: true },
  "xenological protection agency": { hex: "#4FB39A", isPrimarySquadron: true },
};

const FACTION_PALETTE: readonly string[] = [
  "#F5B841", // Amber Gold
  "#E879F9", // Nebula Orchid
  "#F04E5E", // Thermal Crimson
  "#38BDF8", // Sky Cyan
  "#A78BFA", // Violet
  "#34D399", // Emerald
  "#FB923C", // Solar Orange
  "#F472B6", // Rose
  "#2DD4BF", // Teal
  "#C084FC", // Lavender
];

const UNATTRIBUTED_HEX = "#64748B";
export const UNATTRIBUTED_FACTION_KEY = "__unattributed__";

function hexToInt(hex: string): number {
  return parseInt(hex.replace(/^#/, ""), 16);
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic, high-contrast faction color resolver (Plan 50 Idea 2).
 * Pins YKE Technologies & Xenological Protection Agency to their signature hues,
 * hashes other factions deterministically across a 10-color palette, and renders
 * unattributed systems in muted slate.
 */
export function resolveFactionColor(factionName: string | null | undefined): FactionColorSpec {
  const trimmed = (factionName ?? "").trim();
  if (!trimmed) {
    return {
      key: UNATTRIBUTED_FACTION_KEY,
      label: "Unattributed",
      hex: UNATTRIBUTED_HEX,
      hexInt: hexToInt(UNATTRIBUTED_HEX),
      isPrimarySquadron: false,
    };
  }
  const key = trimmed.toLowerCase();
  const pinned = PINNED_FACTIONS[key];
  if (pinned) {
    return {
      key,
      label: trimmed,
      hex: pinned.hex,
      hexInt: hexToInt(pinned.hex),
      isPrimarySquadron: pinned.isPrimarySquadron,
    };
  }
  const idx = stableHash(key) % FACTION_PALETTE.length;
  const hex = FACTION_PALETTE[idx];
  return {
    key,
    label: trimmed,
    hex,
    hexInt: hexToInt(hex),
    isPrimarySquadron: false,
  };
}

/** Aggregates real squadron nodes by faction for the collapsible Galactic Map legend. */
export function buildFactionLegend(
  nodes: readonly GalacticNode[]
): FactionLegendEntry[] {
  const byKey = new Map<string, FactionLegendEntry>();
  for (const node of nodes) {
    if (node.kind !== "squadron_system") continue;
    const spec = resolveFactionColor(node.overseenFaction);
    const existing = byKey.get(spec.key);
    if (existing) {
      existing.count += 1;
    } else {
      byKey.set(spec.key, { ...spec, count: 1 });
    }
  }
  return Array.from(byKey.values()).sort((a, b) => {
    if (a.isPrimarySquadron !== b.isPrimarySquadron) {
      return a.isPrimarySquadron ? -1 : 1;
    }
    if (a.key === UNATTRIBUTED_FACTION_KEY) return 1;
    if (b.key === UNATTRIBUTED_FACTION_KEY) return -1;
    return b.count - a.count || a.label.localeCompare(b.label);
  });
}
