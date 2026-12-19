import { describe, expect, it } from "vitest";
import type { NetDepotCommodity } from "../../trailblazers/planner";
import { nextSort, sortCategorizedGroups, sortCommodityRows } from "../tableSort";
import type { CategorizedGroup } from "../catalog";

const row = (name: string, netDeficit: number, required = 1000): NetDepotCommodity => ({
  symbol: name.toLowerCase(),
  name,
  required,
  provided: required - netDeficit,
  rawRemaining: netDeficit,
  stagedOnCarriers: 0,
  inShipCargo: 0,
  netDeficit,
  payment: 0,
});

describe("nextSort", () => {
  it("cycles numeric columns desc -> asc -> off", () => {
    const a = nextSort(null, "net");
    expect(a).toEqual({ key: "net", dir: "desc" });
    const b = nextSort(a, "net");
    expect(b).toEqual({ key: "net", dir: "asc" });
    expect(nextSort(b, "net")).toBeNull();
  });

  it("starts name ascending and resets when switching columns", () => {
    expect(nextSort(null, "name")).toEqual({ key: "name", dir: "asc" });
    expect(nextSort({ key: "net", dir: "asc" }, "name")).toEqual({ key: "name", dir: "asc" });
  });
});

describe("sortCommodityRows", () => {
  it("puts outstanding deficits on top and finished rows (0 t) at the bottom, A-Z on ties", () => {
    const rows = [row("Steel", 0), row("Aluminium", 500), row("CMM Composite", 0), row("Titanium", 1200)];
    const sorted = sortCommodityRows(rows, { key: "net", dir: "desc" }).map((r) => r.name);
    expect(sorted).toEqual(["Titanium", "Aluminium", "CMM Composite", "Steel"]);
  });

  it("preserves input order when sort is off", () => {
    const rows = [row("B", 1), row("A", 2)];
    expect(sortCommodityRows(rows, null).map((r) => r.name)).toEqual(["B", "A"]);
  });
});

describe("sortCategorizedGroups", () => {
  const group = (category: string, items: NetDepotCommodity[]): CategorizedGroup<NetDepotCommodity> => ({
    category,
    accent: "#fff",
    items: items.map((item) => ({ item, meta: {} as never })),
  });

  it("orders groups by total deficit and rows within each group", () => {
    const groups = [
      group("Metals", [row("Steel", 0), row("Aluminium", 0)]),
      group("Technology", [row("Computer Components", 10), row("Robotics", 300)]),
    ];
    const sorted = sortCategorizedGroups(groups, { key: "net", dir: "desc" });
    expect(sorted.map((g) => g.category)).toEqual(["Technology", "Metals"]);
    expect(sorted[0].items.map((x) => x.item.name)).toEqual(["Robotics", "Computer Components"]);
  });
});
