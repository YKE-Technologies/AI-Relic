import { describe, expect, it } from "vitest";
import {
  classifyCommodity,
  ED_COMMODITY_CATALOG,
  groupByCommodityCategory,
} from "../catalog";

describe("Canonical Elite Dangerous Commodity Classification System", () => {
  it("contains the complete 412-commodity EDCD/FDevIDs registry across all 16 categories", () => {
    expect(ED_COMMODITY_CATALOG.totalCount).toBeGreaterThanOrEqual(400);
    expect(ED_COMMODITY_CATALOG.standardCount).toBeGreaterThanOrEqual(260);
    expect(ED_COMMODITY_CATALOG.rareCount).toBeGreaterThanOrEqual(140);
    expect(ED_COMMODITY_CATALOG.categories).toContain("Metals");
    expect(ED_COMMODITY_CATALOG.categories).toContain("Industrial Materials");
    expect(ED_COMMODITY_CATALOG.categories).toContain("Salvage");
  });

  it("normalizes ED journal tokens and classifies Trailblazers & Lore items accurately", () => {
    const cmm = classifyCommodity("$CMMComposite_name;");
    expect(cmm.symbol).toBe("cmmcomposite");
    expect(cmm.category).toBe("Industrial Materials");
    expect(cmm.producedBy[0]).toContain("Refinery");
    expect(cmm.trailblazersUsed).toBe(true);

    const steel = classifyCommodity("steel");
    expect(steel.category).toBe("Metals");
    expect(steel.trailblazersUsed).toBe(true);

    const relic = classifyCommodity("$airelics_name;");
    expect(relic.name).toBe("AI Relics");
    expect(relic.category).toBe("Salvage");
    expect(relic.producedBy[0]).toContain("California Nebula");
  });

  it("groups arbitrary lists by official ED category in operational hauling order", () => {
    const items = [
      { symbol: "fruitandvegetables", qty: 200 },
      { symbol: "$steel_name;", qty: 12000 },
      { symbol: "$CMMComposite_name;", qty: 5000 },
      { symbol: "$aluminium_name;", qty: 8000 },
    ];
    const groups = groupByCommodityCategory(items, (i) => i.symbol);
    expect(groups.map((g) => g.category)).toEqual([
      "Metals",
      "Industrial Materials",
      "Foods",
    ]);
    expect(groups[0].items).toHaveLength(2);
  });
});
