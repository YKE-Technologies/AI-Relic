import { describe, expect, it } from "vitest";
import {
  groupAssetLedger,
  type AssetLedgerRowLike,
} from "../assetLedgerGrouping";

const SAMPLE_ROWS: AssetLedgerRowLike[] = [
  {
    key: "1",
    name: "Evangelisti Reach",
    bodyId: 10,
    slotKind: "orbital",
    origin: "planned",
    state: "built",
    facilityKey: "coriolis",
    facilityName: "Coriolis Starport",
    stats: { developmentLevel: 3, techLevel: 2, wealth: 3, standardOfLiving: 2, security: 2, population: 4 },
  },
  {
    key: "2",
    name: "Shore Refinery",
    bodyId: 10,
    slotKind: "surface",
    origin: "planned",
    state: "built",
    facilityKey: "refinery",
    facilityName: "Planetary Outpost",
    stats: { developmentLevel: 1, techLevel: 1, wealth: 2, standardOfLiving: 1, security: 1, population: 2 },
  },
  {
    key: "3",
    name: "YTEC High Tech Hub",
    bodyId: 8,
    slotKind: "surface",
    origin: "planned",
    state: "active",
    facilityKey: "hightech",
    facilityName: "High Tech Hub",
    stats: { developmentLevel: 3, techLevel: 5, wealth: 2, standardOfLiving: 2, security: 0, population: 1 },
  },
];

describe("Plan 112: System Asset Ledger Grouping & Rollups", () => {
  const resolveBody = (id: number | null) =>
    id === 10 ? "A 2 a" : id === 8 ? "A 2" : "Unlinked";

  it("groups assets by orbital body with summed 6-stat rollups and orbital/surface counts", () => {
    const groups = groupAssetLedger(SAMPLE_ROWS, resolveBody, "body", "all", "");
    expect(groups.length).toBe(2);
    expect(groups[0].label).toBe("A 2 a");
    expect(groups[0].orbitalCount).toBe(1);
    expect(groups[0].surfaceCount).toBe(1);
    expect(groups[0].totals.developmentLevel).toBe(4);
    expect(groups[0].totals.population).toBe(6);
  });

  it("filters by status and search query cleanly", () => {
    const activeOnly = groupAssetLedger(SAMPLE_ROWS, resolveBody, "body", "active", "");
    expect(activeOnly.length).toBe(1);
    expect(activeOnly[0].rows[0].name).toBe("YTEC High Tech Hub");

    const searched = groupAssetLedger(SAMPLE_ROWS, resolveBody, "flat", "all", "refinery");
    expect(searched.length).toBe(1);
    expect(searched[0].rows.map((r) => r.name)).toEqual(["Shore Refinery"]);
  });
});
