import rawCatalog from "../../../data/corporations_catalog.json";
import type { GalnetArticle } from "../ipc";

export interface CorporationExecutive {
  name: string;
  title: string;
  status: "active" | "former" | "deceased" | "missing" | "imprisoned" | string;
  notes?: string;
}

export interface CorporationRecord {
  id: string;
  name: string;
  kind:
    | "megacorp"
    | "shipbuilder"
    | "defense"
    | "research"
    | "logistics"
    | "finance"
    | "squadron_corp"
    | string;
  majorFactionAlignment: "Federation" | "Empire" | "Alliance" | "Independent" | string;
  hqSystem: string;
  hqStation?: string | null;
  incorporationYear: number | null;
  parentCorpId?: string | null;
  subsidiaryIds: string[];
  executives: CorporationExecutive[];
  assetsAndIncome: {
    estimatedScale: "galactic_megacorp" | "sector_major" | "regional" | "independent_operator" | string;
    revenueSummary: string;
    keyAssets: string[];
  };
  militaryCapabilities: {
    rating: "none" | "security_detail" | "private_fleet" | "naval_contractor" | "superpower_arm" | string;
    summary: string;
    notableForces: string[];
  };
  governanceProfile: {
    ethicsTag: "transparent" | "mixed" | "opaque" | "compromised" | string;
    accountabilityNotes: string;
  };
  linkedGalnetKeywords: string[];
  linkedSystemNames: string[];
}

export const CORPORATIONS_CATALOG: readonly CorporationRecord[] =
  rawCatalog as CorporationRecord[];

export function matchCorporationGalnetArticles(
  corp: CorporationRecord,
  articles: readonly GalnetArticle[],
  maxResults = 30
): GalnetArticle[] {
  const keywords = corp.linkedGalnetKeywords
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length >= 3);
  if (keywords.length === 0 || articles.length === 0) return [];
  const matched: GalnetArticle[] = [];
  for (const a of articles) {
    const hay = `${a.title}\n${a.body}`.toLowerCase();
    if (keywords.some((kw) => hay.includes(kw))) {
      matched.push(a);
      if (matched.length >= maxResults) break;
    }
  }
  return matched;
}
