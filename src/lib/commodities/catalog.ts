import rawCatalog from "../../../data/ed_commodities.json";

export interface EdCommodityMeta {
  id: number;
  symbol: string;
  fdevSymbol: string;
  name: string;
  category: string;
  rare: boolean;
  rareMarketId?: number;
  producedBy: string[];
  trailblazersUsed: boolean;
}

export interface EdCommodityCatalog {
  schemaVersion: number;
  source: string;
  totalCount: number;
  standardCount: number;
  rareCount: number;
  categories: string[];
  commodities: EdCommodityMeta[];
}

export const ED_COMMODITY_CATALOG = rawCatalog as EdCommodityCatalog;

/** Preferred operational ordering for Trailblazers hauling (heavy metals & industrial first). */
export const CATEGORY_PRIORITY_ORDER: readonly string[] = [
  "Metals",
  "Industrial Materials",
  "Chemicals",
  "Technology",
  "Machinery",
  "Medicines",
  "Foods",
  "Consumer Items",
  "Textiles",
  "Legal Drugs",
  "Minerals",
  "Weapons",
  "Waste",
  "Salvage",
  "Slavery",
  "NonMarketable",
  "Other",
];

const CATEGORY_ACCENTS: Record<string, string> = {
  Metals: "#6CC6FF",
  "Industrial Materials": "#D99B38",
  Chemicals: "#4FB39A",
  Technology: "#3B9EFF",
  Machinery: "#8FA8FF",
  Medicines: "#5FD4B2",
  Foods: "#93C47D",
  "Consumer Items": "#B4A7D6",
  Textiles: "#C9A97E",
  "Legal Drugs": "#E09F5A",
  Minerals: "#7CC6D6",
  Weapons: "#F04E5E",
  Waste: "#8B93A7",
  Salvage: "#D93848",
  Slavery: "#C25975",
  NonMarketable: "#6B7280",
  Other: "#8B93A7",
};

const bySymbol = new Map<string, EdCommodityMeta>();
const byLowerName = new Map<string, EdCommodityMeta>();

for (const item of ED_COMMODITY_CATALOG.commodities) {
  bySymbol.set(item.symbol, item);
  byLowerName.set(item.name.toLowerCase(), item);
}

/** Normalizes any ED journal/cAPI commodity token (`$CMMComposite_name;`, `steel`, etc.). */
export function normalizeCommodityKey(raw: string): string {
  let s = raw.trim().toLowerCase();
  if (s.startsWith("$")) s = s.slice(1);
  if (s.endsWith(";")) s = s.slice(0, -1);
  if (s.endsWith("_name")) s = s.slice(0, -5);
  return s.replace(/[^a-z0-9_]/g, "");
}

/** Resolves official ED category, display name, and producing economies for any commodity token. */
export function classifyCommodity(
  symbolOrToken: string,
  fallbackName?: string
): EdCommodityMeta {
  const norm = normalizeCommodityKey(symbolOrToken);
  const direct = bySymbol.get(norm);
  if (direct) return direct;

  // Try matching without underscores (e.g. surface_stabilisers vs surfacestabilisers)
  const stripped = norm.replace(/_/g, "");
  const noUnderscore = bySymbol.get(stripped);
  if (noUnderscore) return noUnderscore;

  if (fallbackName) {
    const byName = byLowerName.get(fallbackName.trim().toLowerCase());
    if (byName) return byName;
  }

  return {
    id: 0,
    symbol: norm || "unknown",
    fdevSymbol: symbolOrToken,
    name: formatFallbackCommodityName(fallbackName || symbolOrToken),
    category: "Other",
    rare: false,
    producedBy: ["Market"],
    trailblazersUsed: false,
  };
}

function formatFallbackCommodityName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^\$/, "")
    .replace(/;$/, "")
    .replace(/_name$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
  if (!cleaned) return raw;
  // Preserve already mixed-case strings (e.g. "CMM Composite"); title-case all-lowercase tokens.
  if (cleaned === cleaned.toLowerCase()) {
    return cleaned.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
  }
  return cleaned;
}

/** Returns the canonical capitalized ED display name for any commodity symbol or raw journal name. */
export function formatCommodityDisplayName(
  symbolOrToken: string,
  fallbackName?: string
): string {
  const meta = classifyCommodity(symbolOrToken, fallbackName);
  if (meta.id > 0) return meta.name;
  return formatFallbackCommodityName(fallbackName || symbolOrToken);
}

export function getCategoryAccent(category: string): string {
  return CATEGORY_ACCENTS[category] ?? "#8B93A7";
}

export interface CategorizedGroup<T> {
  category: string;
  accent: string;
  items: Array<{ item: T; meta: EdCommodityMeta }>;
}

/** Groups any commodity list by official ED category in operational hauling order. */
export function groupByCommodityCategory<T>(
  items: readonly T[],
  getSymbol: (item: T) => string,
  getFallbackName?: (item: T) => string
): CategorizedGroup<T>[] {
  const buckets = new Map<string, Array<{ item: T; meta: EdCommodityMeta }>>();
  for (const item of items) {
    const meta = classifyCommodity(
      getSymbol(item),
      getFallbackName ? getFallbackName(item) : undefined
    );
    const list = buckets.get(meta.category) ?? [];
    list.push({ item, meta });
    buckets.set(meta.category, list);
  }

  const orderRank = (cat: string) => {
    const idx = CATEGORY_PRIORITY_ORDER.indexOf(cat);
    return idx === -1 ? 999 : idx;
  };

  return [...buckets.entries()]
    .sort(([a], [b]) => orderRank(a) - orderRank(b) || a.localeCompare(b))
    .map(([category, groupItems]) => ({
      category,
      accent: getCategoryAccent(category),
      items: groupItems,
    }));
}
