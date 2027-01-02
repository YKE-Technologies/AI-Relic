/**
 * Plan 108 M108.1 — Obsidian-Style Inline Entity Linker for Lore Archive.
 * Matches canonical Elite Dangerous corporations, factions, individuals, and systems
 * using longest-match-first whole-word matching with per-paragraph deduplication.
 */

import { CORPORATIONS_CATALOG } from "./corporationsCatalog";
import type { NavSection } from "../types";

export interface LoreEntityTarget {
  name: string;
  kind: "corporation" | "superpower" | "system" | "organization" | "species";
  navView: NavSection;
  summary: string;
}

export interface LinkedTextSegment {
  kind: "text" | "entity";
  text: string;
  entity?: LoreEntityTarget;
}

const STATIC_ENTITIES: LoreEntityTarget[] = [
  { name: "YKE Technologies", kind: "corporation", navView: "corporations", summary: "Squadron corporation & HIP 88323 primary steward" },
  { name: "Pilots' Federation", kind: "organization", navView: "codex", summary: "Galactic pilot licensing & regulatory authority" },
  { name: "Universal Cartographics", kind: "organization", navView: "corporations", summary: "Galactic astronomical survey & data exchange" },
  { name: "Bank of Zaonce", kind: "organization", navView: "corporations", summary: "Galactic reserve banking & credit authority" },
  { name: "Azimuth Biotech", kind: "corporation", navView: "corporations", summary: "Xenological research megacorporation (formerly Azimuth Biochemicals)" },
  { name: "Sirius Corporation", kind: "corporation", navView: "corporations", summary: "Energy, FSD drives & hyperdrive megacorporation" },
  { name: "Brewer Corporation", kind: "corporation", navView: "corporations", summary: "Starport, Fleet Carrier & Trailblazers infrastructure builder" },
  { name: "Faulcon DeLacy", kind: "corporation", navView: "corporations", summary: "Major multi-role starship manufacturer" },
  { name: "Gutamaya", kind: "corporation", navView: "corporations", summary: "Imperial luxury & naval starship manufacturer" },
  { name: "Lakon Spaceways", kind: "corporation", navView: "corporations", summary: "Industrial freighter & explorer shipbuilder" },
  { name: "Core Dynamics", kind: "corporation", navView: "corporations", summary: "Federal naval & combat starship manufacturer" },
  { name: "Zorgon Peterson", kind: "corporation", navView: "corporations", summary: "High-performance combat & exploration shipbuilder" },
  { name: "Saud Kruger", kind: "corporation", navView: "corporations", summary: "Luxury passenger liner shipbuilder" },
  { name: "Aegis", kind: "organization", navView: "timeline", summary: "Tri-superpower anti-xeno research initiative" },
  { name: "INRA", kind: "organization", navView: "timeline", summary: "Intergalactic Naval Reserve Arm (historical anti-Thargoid coalition)" },
  { name: "Thargoids", kind: "species", navView: "codex", summary: "Ammonia-based insectoid extraterrestrial civilization" },
  { name: "Thargoid", kind: "species", navView: "codex", summary: "Ammonia-based insectoid extraterrestrial civilization" },
  { name: "Guardians", kind: "species", navView: "codex", summary: "Ancient extinct humanoid civilization" },
  { name: "Federation", kind: "superpower", navView: "codex", summary: "Major Faction (Superpower) headquartered in Sol" },
  { name: "Empire", kind: "superpower", navView: "codex", summary: "Major Faction (Superpower) headquartered in Achenar" },
  { name: "Alliance", kind: "superpower", navView: "codex", summary: "Major Faction (Superpower) headquartered in Alioth" },
  { name: "HIP 88323", kind: "system", navView: "map3d", summary: "YKE Technologies Primary Home & Two-Light Accord colony" },
  { name: "Shinrarta Dezhra", kind: "system", navView: "wiki", summary: "Pilots' Federation Founders World" },
  { name: "Colonia", kind: "system", navView: "wiki", summary: "Deep-space human enclave ~22,000 LY from Sol" },
  { name: "Achenar", kind: "system", navView: "wiki", summary: "Imperial capital star system" },
  { name: "Alioth", kind: "system", navView: "wiki", summary: "Alliance capital star system" },
];

let cachedEntities: LoreEntityTarget[] | null = null;
let cachedRegex: RegExp | null = null;
let cachedMap: Map<string, LoreEntityTarget> | null = null;

function ensureEntityIndex() {
  if (cachedEntities && cachedRegex && cachedMap) return;

  const byLower = new Map<string, LoreEntityTarget>();
  for (const corp of CORPORATIONS_CATALOG) {
    byLower.set(corp.name.toLowerCase(), {
      name: corp.name,
      kind: "corporation",
      navView: "corporations",
      summary: `${corp.kind} · HQ ${corp.hqSystem}`,
    });
  }
  for (const ent of STATIC_ENTITIES) {
    if (!byLower.has(ent.name.toLowerCase())) {
      byLower.set(ent.name.toLowerCase(), ent);
    }
  }

  // Sort longest names first for deterministic longest-match precedence
  const ordered = Array.from(byLower.values()).sort(
    (a, b) => b.name.length - a.name.length
  );
  const escaped = ordered.map((e) =>
    e.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  );
  cachedEntities = ordered;
  cachedMap = byLower;
  cachedRegex = new RegExp(`(?<![A-Za-z0-9])(${escaped.join("|")})(?![A-Za-z0-9])`, "gi");
}

/**
 * Splits a paragraph into plain text and clickable Lore entity segments.
 * Caps each distinct entity to 1 link per paragraph so reading prose stays calm and scannable.
 */
export function linkLoreEntities(
  text: string,
  maxLinksPerParagraph = 6
): LinkedTextSegment[] {
  if (!text || text.length < 3) return [{ kind: "text", text }];
  ensureEntityIndex();
  const re = cachedRegex!;
  const map = cachedMap!;
  re.lastIndex = 0;

  const segments: LinkedTextSegment[] = [];
  const seenInPara = new Set<string>();
  let cursor = 0;
  let linkCount = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    if (linkCount >= maxLinksPerParagraph) break;
    const matched = match[1];
    const key = matched.toLowerCase();
    if (seenInPara.has(key)) continue;
    const target = map.get(key);
    if (!target) continue;

    if (match.index > cursor) {
      segments.push({ kind: "text", text: text.slice(cursor, match.index) });
    }
    segments.push({ kind: "entity", text: matched, entity: target });
    seenInPara.add(key);
    linkCount += 1;
    cursor = match.index + matched.length;
  }

  if (cursor < text.length) {
    segments.push({ kind: "text", text: text.slice(cursor) });
  }
  return segments.length > 0 ? segments : [{ kind: "text", text }];
}
