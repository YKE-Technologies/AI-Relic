/**
 * HIP 88323 Trailblazer building slot survey (CMDR survey notes, Dec 2026).
 *
 * Per-body slot capacities are stored on `system_bodies.orbital_slots` /
 * `surface_slots` (seeded from `data/hip_88323_baseline.json`). This module keeps the
 * survey-only details that the capacity columns cannot hold: how many slots were
 * reported as filled / in use, plus the raw note text for each body.
 *
 * `null` capacity = not recorded in the survey (B 1 / B 2 planetary, BC 2 c orbital).
 */

import type { SystemBody } from "../types";

export type SlotGroup = "A" | "B" | "BC" | "C";

export interface TrailblazerSlotSurveyEntry {
  bodyId: number;
  /** Survey label exactly as written by the CMDR (e.g. "A2A", "BC 1 B"). */
  label: string;
  group: SlotGroup;
  /** Orbital building slots; null = not recorded. */
  orbital: number | null;
  /** Planetary (surface) building slots; null = not recorded. */
  planetary: number | null;
  /** Orbital slots reported filled / in use. */
  orbitalInUse: number;
  /** Planetary slots reported filled / in use. */
  planetaryInUse: number;
  /** Original survey wording. */
  note: string;
}

export const TRAILBLAZER_SLOT_SURVEY: readonly TrailblazerSlotSurveyEntry[] = [
  { bodyId: 1, label: "A Star", group: "A", orbital: 3, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "3 Building Slots (Orbital)" },
  { bodyId: 5, label: "A1", group: "A", orbital: 2, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "0 Planetary, 2 Orbital Slots" },
  { bodyId: 6, label: "A2", group: "A", orbital: 1, planetary: 4, orbitalInUse: 0, planetaryInUse: 0, note: "4 Planetary, 1 Orbital Slot" },
  { bodyId: 7, label: "A2A", group: "A", orbital: 1, planetary: 2, orbitalInUse: 0, planetaryInUse: 2, note: "2 Planetary (Filled) + 1 Orbital" },
  { bodyId: 8, label: "A3", group: "A", orbital: 1, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "1 Orbital" },
  { bodyId: 10, label: "A4", group: "A", orbital: 1, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "1 Orbital" },
  { bodyId: 11, label: "A5", group: "A", orbital: 2, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "2 Orbital" },
  { bodyId: 12, label: "A6", group: "A", orbital: 1, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "1 Orbital" },
  { bodyId: 13, label: "A6A", group: "A", orbital: 1, planetary: 2, orbitalInUse: 0, planetaryInUse: 2, note: "2 Planetary (Filled) + 1 Orbital" },
  { bodyId: 14, label: "A7", group: "A", orbital: 1, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "1 Orbital" },
  { bodyId: 15, label: "A8", group: "A", orbital: 1, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "1 Orbital" },

  { bodyId: 3, label: "B Star", group: "B", orbital: 3, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "3 Orbital" },
  { bodyId: 21, label: "B1", group: "B", orbital: 2, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "2 Orbitals" },
  { bodyId: 22, label: "B2", group: "B", orbital: 2, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "2 Orbitals" },
  { bodyId: 23, label: "B3", group: "B", orbital: 2, planetary: 3, orbitalInUse: 2, planetaryInUse: 0, note: "3 Planetary + 2 Orbitals (Filled)" },

  { bodyId: 46, label: "BC 1", group: "BC", orbital: 1, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "1 Orbital Slot" },
  { bodyId: 48, label: "BC 1 A", group: "BC", orbital: 0, planetary: 1, orbitalInUse: 0, planetaryInUse: 0, note: "1 Planetary; 0 Orbital" },
  { bodyId: 49, label: "BC 1 B", group: "BC", orbital: 2, planetary: 3, orbitalInUse: 0, planetaryInUse: 0, note: "3p + 2o" },
  { bodyId: 50, label: "BC 1 C", group: "BC", orbital: 2, planetary: 3, orbitalInUse: 0, planetaryInUse: 0, note: "3p + 2o" },
  { bodyId: 51, label: "BC 1 D", group: "BC", orbital: 1, planetary: 3, orbitalInUse: 0, planetaryInUse: 0, note: "3p + 1o" },
  { bodyId: 52, label: "BC 1 E", group: "BC", orbital: 2, planetary: 4, orbitalInUse: 0, planetaryInUse: 0, note: "4p + 2o" },
  { bodyId: 53, label: "BC 1 F", group: "BC", orbital: 1, planetary: 3, orbitalInUse: 0, planetaryInUse: 0, note: "3p + 1o" },
  { bodyId: 54, label: "BC 2", group: "BC", orbital: 1, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "1o" },
  { bodyId: 57, label: "BC 2 A", group: "BC", orbital: 2, planetary: 1, orbitalInUse: 0, planetaryInUse: 0, note: "1p + 2o" },
  { bodyId: 59, label: "BC 2 B", group: "BC", orbital: 1, planetary: 3, orbitalInUse: 0, planetaryInUse: 0, note: "3p + 1o" },
  { bodyId: 60, label: "BC 2 C", group: "BC", orbital: 0, planetary: 3, orbitalInUse: 0, planetaryInUse: 0, note: "3p" },
  { bodyId: 61, label: "BC 2 D", group: "BC", orbital: 1, planetary: 2, orbitalInUse: 0, planetaryInUse: 0, note: "2p + 1o" },
  { bodyId: 62, label: "BC 2 E", group: "BC", orbital: 1, planetary: 2, orbitalInUse: 0, planetaryInUse: 0, note: "2p + 1o" },

  { bodyId: 4, label: "C Star", group: "C", orbital: 2, planetary: 0, orbitalInUse: 1, planetaryInUse: 0, note: "2o (1o in use)" },
  { bodyId: 36, label: "C 1", group: "C", orbital: 2, planetary: 0, orbitalInUse: 0, planetaryInUse: 0, note: "0p + 2o" },
  { bodyId: 37, label: "C 2", group: "C", orbital: 3, planetary: 2, orbitalInUse: 0, planetaryInUse: 0, note: "2p + 3o" },
  { bodyId: 38, label: "C 3", group: "C", orbital: 1, planetary: 2, orbitalInUse: 1, planetaryInUse: 1, note: "2p (one in use) + 1o (in use)" },
  { bodyId: 39, label: "C 4", group: "C", orbital: 2, planetary: 3, orbitalInUse: 0, planetaryInUse: 0, note: "3p + 2o" },
  { bodyId: 40, label: "C 4 A", group: "C", orbital: 2, planetary: 2, orbitalInUse: 1, planetaryInUse: 0, note: "2p + 2o (1 in use)" },
  { bodyId: 42, label: "C 5", group: "C", orbital: 1, planetary: 3, orbitalInUse: 0, planetaryInUse: 0, note: "3p + 1o" },
  { bodyId: 43, label: "C 6", group: "C", orbital: 1, planetary: 3, orbitalInUse: 0, planetaryInUse: 0, note: "3p + 1o" },
  { bodyId: 44, label: "C 7", group: "C", orbital: 1, planetary: 2, orbitalInUse: 0, planetaryInUse: 0, note: "2p + 1o" },
  { bodyId: 45, label: "C 8", group: "C", orbital: 2, planetary: 2, orbitalInUse: 0, planetaryInUse: 0, note: "2p + 2o" },
];

export const SLOT_GROUP_LABELS: Record<SlotGroup, string> = {
  A: "Star A",
  B: "Star B",
  BC: "Cluster BC",
  C: "Star C",
};

const SURVEY_BY_BODY = new Map<number, TrailblazerSlotSurveyEntry>(
  TRAILBLAZER_SLOT_SURVEY.map((e) => [e.bodyId, e])
);

export function getSlotSurvey(bodyId: number): TrailblazerSlotSurveyEntry | undefined {
  return SURVEY_BY_BODY.get(bodyId);
}

/**
 * Merges live SQLite `system_bodies` slot capacities (including explicit `0`)
 * onto the HIP 88323 slot survey so user edits immediately update the table and totals.
 */
export function resolveSlotSurvey(
  bodies: readonly SystemBody[]
): TrailblazerSlotSurveyEntry[] {
  const byId = new Map<number, SystemBody>(bodies.map((b) => [b.bodyId, b]));
  return TRAILBLAZER_SLOT_SURVEY.map((entry) => {
    const body = byId.get(entry.bodyId);
    if (!body) return entry;
    const orbital =
      body.orbitalSlots !== null && body.orbitalSlots !== undefined
        ? body.orbitalSlots
        : entry.orbital;
    const planetary =
      body.surfaceSlots !== null && body.surfaceSlots !== undefined
        ? body.surfaceSlots
        : !body.landable
          ? 0
          : entry.planetary;
    return { ...entry, orbital, planetary };
  });
}

export interface SlotTally {
  bodies: number;
  orbital: number;
  planetary: number;
  orbitalInUse: number;
  planetaryInUse: number;
  /** Bodies whose orbital or planetary count was not recorded. */
  unrecorded: number;
}

export function tallySlots(entries: readonly TrailblazerSlotSurveyEntry[]): SlotTally {
  const t: SlotTally = {
    bodies: entries.length,
    orbital: 0,
    planetary: 0,
    orbitalInUse: 0,
    planetaryInUse: 0,
    unrecorded: 0,
  };
  for (const e of entries) {
    t.orbital += e.orbital ?? 0;
    t.planetary += e.planetary ?? 0;
    t.orbitalInUse += e.orbitalInUse;
    t.planetaryInUse += e.planetaryInUse;
    if (e.orbital == null || e.planetary == null) t.unrecorded += 1;
  }
  return t;
}
