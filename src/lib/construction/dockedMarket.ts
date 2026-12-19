import {
  classifyCommodity,
  normalizeCommodityKey,
} from "../commodities/catalog";

export interface MarketCommodity {
  symbol: string;
  name: string;
  stock: number;
  buyPrice: number;
}

export type DockedMarketSource = "live" | "cached" | "unavailable" | "undocked";

export interface DockedStationMarket {
  docked: boolean;
  stationName: string | null;
  systemName: string | null;
  marketId: number | null;
  stationType: string | null;
  source: DockedMarketSource;
  marketTimestamp: string | null;
  marketFileStation: string | null;
  items: MarketCommodity[];
}

export const UNDOCKED_MARKET: DockedStationMarket = {
  docked: false,
  stationName: null,
  systemName: null,
  marketId: null,
  stationType: null,
  source: "undocked",
  marketTimestamp: null,
  marketFileStation: null,
  items: [],
};

/**
 * Canonical match key for any commodity token used across ED data sources:
 *   "$Steel_name;" / "Steel" / "steel"            -> "steel"
 *   "CMM Composite" / "$cmmcomposite_name;"      -> "cmmcomposite"
 *   "Liquid oxygen" / "liquidoxygen"             -> "liquidoxygen"
 *   "surface_stabilisers" / "surfacestabilisers" -> "surfacestabilisers"
 * Resolves through the EDCD catalog when possible so display names and symbols agree.
 */
export function commodityMatchKey(raw: string, fallbackName?: string): string {
  const meta = classifyCommodity(raw, fallbackName);
  const base = meta.id !== 0 ? meta.symbol : normalizeCommodityKey(raw);
  return base.replace(/_/g, "");
}

/** Index of buyable commodities (stock > 0) keyed by canonical commodity key. */
export function buildBuyableIndex(
  items: readonly MarketCommodity[]
): Map<string, MarketCommodity> {
  const idx = new Map<string, MarketCommodity>();
  for (const item of items) {
    if (item.stock <= 0) continue;
    const key = commodityMatchKey(item.symbol, item.name);
    const prev = idx.get(key);
    if (!prev || item.stock > prev.stock) idx.set(key, item);
  }
  return idx;
}

/** Looks up a needed commodity (by symbol and/or display name) in the docked market index. */
export function findBuyable(
  index: ReadonlyMap<string, MarketCommodity>,
  symbol: string,
  name?: string
): MarketCommodity | undefined {
  const direct = index.get(commodityMatchKey(symbol, name));
  if (direct) return direct;
  if (name) return index.get(commodityMatchKey(name));
  return undefined;
}

/** Market data is only usable for highlighting when docked and live or cached. */
export function hasUsableMarket(market: DockedStationMarket | null): boolean {
  return (
    !!market &&
    market.docked &&
    (market.source === "live" || market.source === "cached")
  );
}
