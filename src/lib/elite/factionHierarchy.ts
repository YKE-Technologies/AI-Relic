/**
 * Plan 94 M94.3 — Canonical Elite Dangerous Faction Hierarchy Lexicon.
 *
 * Enforces strict separation between:
 *  1. Major Faction (Superpower): Federation, Empire, Alliance, Independent
 *  2. Minor Faction: Local/regional BGS organizations (e.g. YKE Technologies, XPA)
 *  3. Squadron: Player organization ([YTEC]) aligned to a Minor Faction and Superpower
 */

export type MajorFaction = "Federation" | "Empire" | "Alliance" | "Independent";

export const MAJOR_FACTION_LABEL = "Major Faction (Superpower)";
export const MINOR_FACTION_LABEL = "Minor Faction";
export const SQUADRON_LABEL = "Squadron";

export const ALL_MAJOR_FACTIONS: readonly MajorFaction[] = [
  "Federation",
  "Empire",
  "Alliance",
  "Independent",
];

/** Normalizes raw Frontier allegiance strings (`"Federation"`, `"Imperial"`, `""`, `null`) into a canonical MajorFaction. */
export function normalizeMajorFaction(raw?: string | null): MajorFaction {
  const norm = (raw ?? "").trim().toLowerCase();
  if (norm === "federation" || norm === "federal") return "Federation";
  if (norm === "empire" || norm === "imperial") return "Empire";
  if (norm === "alliance" || norm === "allied") return "Alliance";
  return "Independent";
}

/** Formats a clear allegiance badge distinguishing Superpowers from unaligned Independent Minor Factions. */
export function formatMajorFactionBadge(raw?: string | null): string {
  const mf = normalizeMajorFaction(raw);
  return mf === "Independent" ? "Independent" : `${mf} (Superpower)`;
}

/** Short label for compact table cells where the column header already reads "Superpower". */
export function formatMajorFactionShort(raw?: string | null): MajorFaction {
  return normalizeMajorFaction(raw);
}
