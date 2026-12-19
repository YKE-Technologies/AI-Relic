import { describe, expect, it } from "vitest";
import {
  buildBuyableIndex,
  commodityMatchKey,
  findBuyable,
  hasUsableMarket,
  UNDOCKED_MARKET,
  type DockedStationMarket,
} from "../dockedMarket";

describe("commodityMatchKey", () => {
  it("normalizes journal tokens, symbols, and display names to one key", () => {
    expect(commodityMatchKey("$steel_name;")).toBe("steel");
    expect(commodityMatchKey("Steel")).toBe("steel");
    expect(commodityMatchKey("steel")).toBe("steel");
    expect(commodityMatchKey("$CMMComposite_name;", "CMM Composite")).toBe("cmmcomposite");
    expect(commodityMatchKey("CMM Composite")).toBe("cmmcomposite");
    expect(commodityMatchKey("Liquid oxygen")).toBe(commodityMatchKey("liquidoxygen"));
    expect(commodityMatchKey("Fruit and Vegetables")).toBe("fruitandvegetables");
  });

  it("ignores underscores so surface_stabilisers matches surfacestabilisers", () => {
    expect(commodityMatchKey("surface_stabilisers")).toBe(
      commodityMatchKey("surfacestabilisers")
    );
  });
});

describe("docked market matching", () => {
  const items = [
    { symbol: "steel", name: "Steel", stock: 12450, buyPrice: 4200 },
    { symbol: "cmmcomposite", name: "CMM Composite", stock: 900, buyPrice: 3100 },
    { symbol: "platinum", name: "Platinum", stock: 0, buyPrice: 0 },
  ];

  it("indexes only commodities with stock > 0", () => {
    const idx = buildBuyableIndex(items);
    expect(idx.size).toBe(2);
    expect(idx.has("platinum")).toBe(false);
  });

  it("finds needed depot commodities regardless of token format", () => {
    const idx = buildBuyableIndex(items);
    expect(findBuyable(idx, "steel", "Steel")?.stock).toBe(12450);
    expect(findBuyable(idx, "$steel_name;")?.buyPrice).toBe(4200);
    expect(findBuyable(idx, "cmmcomposite", "CMM Composite")?.stock).toBe(900);
    expect(findBuyable(idx, "CMM Composite")).toBeDefined();
    expect(findBuyable(idx, "titanium", "Titanium")).toBeUndefined();
    expect(findBuyable(idx, "platinum", "Platinum")).toBeUndefined();
  });

  it("only treats docked live or cached markets as usable", () => {
    const base: DockedStationMarket = { ...UNDOCKED_MARKET, docked: true };
    expect(hasUsableMarket(null)).toBe(false);
    expect(hasUsableMarket(UNDOCKED_MARKET)).toBe(false);
    expect(hasUsableMarket({ ...base, source: "unavailable" })).toBe(false);
    expect(hasUsableMarket({ ...base, source: "live" })).toBe(true);
    expect(hasUsableMarket({ ...base, source: "cached" })).toBe(true);
    expect(hasUsableMarket({ ...base, docked: false, source: "live" })).toBe(false);
  });
});
