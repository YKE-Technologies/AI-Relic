import type { CategorizedGroup } from "./catalog";
import type { NetDepotCommodity } from "../trailblazers/planner";

/** Sortable columns shared by the Combined Rollup and per-depot hauling tables. */
export type CommoditySortKey =
  | "name"
  | "sites"
  | "delivered"
  | "remaining"
  | "ship"
  | "carriers"
  | "net"
  | "claimed";

export type SortDirection = "asc" | "desc";

export interface CommoditySort {
  key: CommoditySortKey;
  dir: SortDirection;
}

/** Text columns start ascending (A→Z); numeric columns start descending (largest need first). */
export function defaultDirection(key: CommoditySortKey): SortDirection {
  return key === "name" ? "asc" : "desc";
}

/**
 * Header click cycle: first direction → reversed → off (catalog order).
 * Clicking a different column always starts at that column's first direction.
 */
export function nextSort(
  current: CommoditySort | null,
  key: CommoditySortKey
): CommoditySort | null {
  const first = defaultDirection(key);
  if (!current || current.key !== key) return { key, dir: first };
  if (current.dir === first) return { key, dir: first === "asc" ? "desc" : "asc" };
  return null;
}

/** Extra per-row values that are not on the commodity record itself (e.g. claimed tons). */
export type ExtraValue = (row: NetDepotCommodity) => number;

export function sortValue(
  row: NetDepotCommodity,
  key: Exclude<CommoditySortKey, "name">,
  claimed?: ExtraValue
): number {
  switch (key) {
    case "sites":
      return row.depotCount ?? 1;
    case "delivered":
      return row.required > 0 ? row.provided / row.required : 1;
    case "remaining":
      return row.rawRemaining;
    case "ship":
      return row.inShipCargo;
    case "carriers":
      return row.stagedOnCarriers;
    case "net":
      return row.netDeficit;
    case "claimed":
      return claimed ? claimed(row) : 0;
  }
}

function compareRows(
  a: NetDepotCommodity,
  b: NetDepotCommodity,
  sort: CommoditySort,
  claimed?: ExtraValue
): number {
  const sign = sort.dir === "asc" ? 1 : -1;
  if (sort.key === "name") return sign * a.name.localeCompare(b.name);
  const diff = sortValue(a, sort.key, claimed) - sortValue(b, sort.key, claimed);
  // Ties fall back to A→Z so equal rows (e.g. many 0 t deficits) stay predictable.
  return sign * diff || a.name.localeCompare(b.name);
}

/** Returns a sorted copy; `null` sort preserves the incoming (catalog) order. */
export function sortCommodityRows<T extends NetDepotCommodity>(
  rows: readonly T[],
  sort: CommoditySort | null,
  claimed?: ExtraValue
): T[] {
  return sortCommodityEntries(rows, (r) => r, sort, claimed);
}

/** Same as `sortCommodityRows` for wrapper objects such as `{ item, meta }` entries. */
export function sortCommodityEntries<E>(
  entries: readonly E[],
  getRow: (entry: E) => NetDepotCommodity,
  sort: CommoditySort | null,
  claimed?: ExtraValue
): E[] {
  if (!sort) return [...entries];
  return [...entries].sort((a, b) => compareRows(getRow(a), getRow(b), sort, claimed));
}

function groupAggregate(
  items: readonly NetDepotCommodity[],
  key: Exclude<CommoditySortKey, "name">,
  claimed?: ExtraValue
): number {
  if (key === "delivered") {
    const req = items.reduce((acc, r) => acc + r.required, 0);
    const prov = items.reduce((acc, r) => acc + r.provided, 0);
    return req > 0 ? prov / req : 1;
  }
  return items.reduce((acc, r) => acc + sortValue(r, key, claimed), 0);
}

/**
 * Sorts rows inside each ED category, and for numeric columns also orders the
 * categories themselves by their column total so fully covered groups sink.
 * Name sort keeps the canonical category order and only sorts within groups.
 */
export function sortCategorizedGroups<T extends NetDepotCommodity>(
  groups: readonly CategorizedGroup<T>[],
  sort: CommoditySort | null,
  claimed?: ExtraValue
): CategorizedGroup<T>[] {
  if (!sort) return [...groups];
  const withSortedItems = groups.map((g) => ({
    ...g,
    items: sortCommodityEntries(g.items, (x) => x.item, sort, claimed),
  }));
  if (sort.key === "name") return withSortedItems;
  const key = sort.key;
  const sign = sort.dir === "asc" ? 1 : -1;
  // Array.prototype.sort is stable, so equal totals keep canonical category order.
  return withSortedItems
    .map((g) => ({ g, v: groupAggregate(g.items.map((x) => x.item), key, claimed) }))
    .sort((a, b) => sign * (a.v - b.v))
    .map(({ g }) => g);
}
