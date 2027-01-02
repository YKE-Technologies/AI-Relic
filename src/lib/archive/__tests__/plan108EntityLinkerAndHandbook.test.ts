import { describe, expect, it } from "vitest";
import { linkLoreEntities } from "../entityLinker";
import {
  classifyCorporationSector,
  PILOTS_HANDBOOK_ENTRIES,
} from "../pilotsHandbook";

describe("Plan 108: Inline Entity Linker, Pilot's Handbook & Corp Sectors", () => {
  it("matches longest canonical entities with whole-word boundaries and deduplicates per paragraph", () => {
    const prose =
      "Brewer Corporation built starports in HIP 88323 for YKE Technologies, and Brewer Corporation later expanded.";
    const segs = linkLoreEntities(prose);
    const linked = segs.filter((s) => s.kind === "entity");
    expect(linked.map((s) => s.text)).toEqual([
      "Brewer Corporation",
      "HIP 88323",
      "YKE Technologies",
    ]);
    expect(segs.map((s) => s.text).join("")).toBe(prose);
  });

  it("classifies corporations into official industrial sectors and provides Pilot's Handbook entries", () => {
    expect(
      classifyCorporationSector({ name: "Faulcon DeLacy", kind: "Shipyard" })
    ).toBe("Shipbuilders");
    expect(
      classifyCorporationSector({ name: "Azimuth Biotech", kind: "Research" })
    ).toBe("Research & Biotech");
    expect(
      classifyCorporationSector({ name: "Bank of Zaonce", kind: "Financial" })
    ).toBe("Financial & Cartographic");
    expect(PILOTS_HANDBOOK_ENTRIES.length).toBeGreaterThanOrEqual(5);
  });
});
