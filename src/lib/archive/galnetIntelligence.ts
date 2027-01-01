import type { GalnetArticle } from "../ipc";
import type { CorporationRecord } from "./corporationsCatalog";

const PF_ALERT_PREFIX_RE =
  /^\s*\*?\s*pilots?['’]?s?['’]?\s+federation\s+alert\s*\*?\s*[:\-—–]?\s*/i;
const PF_ALERT_LINE_RE =
  /^\s*\*?\s*pilots?['’]?s?['’]?\s+federation\s+alert\s*\*?\s*[:\-—–]?\s*(?:\r?\n|$)/i;
const PF_ALERT_BODY_RE = /\*?\s*pilots?['’]?s?['’]?\s+federation\s+alert\s*\*?/i;

export interface ParsedGalnetAlert {
  isPfAlert: boolean;
  cleanTitle: string;
  cleanBody: string;
}

/**
 * Plan 93 M93.2: Classifies `*Pilots’ Federation ALERT*` / `*Pilot's Federation ALERT*`
 * dispatches across both title and leading body line, stripping raw markdown prefixes.
 */
export function parseGalnetAlert(title: string, body = ""): ParsedGalnetAlert {
  const rawTitle = (title ?? "").trim();
  const rawBody = body ?? "";
  const titleMatch = PF_ALERT_PREFIX_RE.test(rawTitle);
  const bodyHead = rawBody.slice(0, 180);
  const bodyMatch = PF_ALERT_BODY_RE.test(bodyHead);
  const isPfAlert = titleMatch || bodyMatch;
  let cleanTitle = rawTitle;
  if (titleMatch) {
    cleanTitle = rawTitle.replace(PF_ALERT_PREFIX_RE, "").trim();
    if (!cleanTitle) {
      cleanTitle = "Pilots' Federation Alert";
    }
  }
  const cleanBody = PF_ALERT_LINE_RE.test(rawBody)
    ? rawBody.replace(PF_ALERT_LINE_RE, "").trimStart()
    : rawBody;
  return { isPfAlert, cleanTitle, cleanBody };
}

export type GalnetEntityKind =
  | "superpower"
  | "corporation"
  | "person"
  | "system";

export interface GalnetEntityNode {
  id: string;
  label: string;
  kind: GalnetEntityKind;
  articleCount: number;
  articleUids: string[];
}

export interface GalnetEntityEdge {
  source: string;
  target: string;
  weight: number;
  relation: "co_mention" | "alignment" | "subsidiary";
}

export interface GalnetEntityGraphData {
  nodes: GalnetEntityNode[];
  edges: GalnetEntityEdge[];
}

const SUPERPOWER_SEEDS: ReadonlyArray<{ id: string; label: string; keywords: string[] }> = [
  { id: "sp:federation", label: "Federation", keywords: ["federation", "federal navy", "federal congress"] },
  { id: "sp:empire", label: "Empire", keywords: ["empire", "imperial navy", "imperial senate", "achenar"] },
  { id: "sp:alliance", label: "Alliance", keywords: ["alliance", "alliance assembly", "alioth"] },
  { id: "sp:independent", label: "Independent", keywords: ["pilots federation", "independent"] },
];

const KEY_FIGURE_SEEDS: ReadonlyArray<{ id: string; label: string; keywords: string[] }> = [
  { id: "per:aisling", label: "Aisling Duval", keywords: ["aisling duval"] },
  { id: "per:arissa", label: "Arissa Lavigny-Duval", keywords: ["lavigny-duval"] },
  { id: "per:winters", label: "Felicia Winters", keywords: ["felicia winters"] },
  { id: "per:archer", label: "Jerome Archer", keywords: ["jerome archer"] },
  { id: "per:mahon", label: "Edmund Mahon", keywords: ["edmund mahon"] },
  { id: "per:kaine", label: "Nakato Kaine", keywords: ["nakato kaine"] },
  { id: "per:lyrui", label: "Li Yong-Rui", keywords: ["li yong-rui"] },
  { id: "per:salvation", label: "Salvation / Wycherley", keywords: ["salvation", "wycherley"] },
  { id: "per:tesreau", label: "Alba Tesreau", keywords: ["alba tesreau"] },
  { id: "per:seojinae", label: "Seo Jin-ae", keywords: ["seo jin-ae"] },
  { id: "per:torval", label: "Zemina Torval", keywords: ["zemina torval"] },
  { id: "per:rackham", label: "Zachary Rackham", keywords: ["zachary rackham"] },
];

const SYSTEM_SEEDS: ReadonlyArray<{ id: string; label: string; keywords: string[] }> = [
  { id: "sys:sol", label: "Sol", keywords: [" sol ", "sol system", "mars high", "abraham lincoln"] },
  { id: "sys:achenar", label: "Achenar", keywords: ["achenar"] },
  { id: "sys:alioth", label: "Alioth", keywords: ["alioth"] },
  { id: "sys:colonia", label: "Colonia", keywords: ["colonia"] },
  { id: "sys:hip22460", label: "HIP 22460", keywords: ["hip 22460"] },
  { id: "sys:sirius", label: "Sirius", keywords: ["sirius system", "patterson enterprise"] },
  { id: "sys:shinrarta", label: "Shinrarta Dezhra", keywords: ["shinrarta dezhra", "jameson memorial"] },
];

/**
 * Plan 93 M93.3: Builds a deterministic co-occurrence & corporate-structure entity graph
 * from cached GalNet dispatches and the canonical Corporations catalog.
 */
export function buildGalnetEntityGraph(
  articles: readonly GalnetArticle[],
  corporations: readonly CorporationRecord[]
): GalnetEntityGraphData {
  const defs: Array<{
    id: string;
    label: string;
    kind: GalnetEntityKind;
    keywords: string[];
  }> = [
    ...SUPERPOWER_SEEDS.map((s) => ({ ...s, kind: "superpower" as const })),
    ...corporations.map((c) => ({
      id: `corp:${c.id}`,
      label: c.name,
      kind: "corporation" as const,
      keywords: [c.name.toLowerCase(), ...c.linkedGalnetKeywords.map((k) => k.toLowerCase())],
    })),
    ...KEY_FIGURE_SEEDS.map((p) => ({ ...p, kind: "person" as const })),
    ...SYSTEM_SEEDS.map((s) => ({ ...s, kind: "system" as const })),
  ];

  const nodeMap = new Map<string, GalnetEntityNode>();
  for (const d of defs) {
    nodeMap.set(d.id, {
      id: d.id,
      label: d.label,
      kind: d.kind,
      articleCount: 0,
      articleUids: [],
    });
  }

  const edgeMap = new Map<string, GalnetEntityEdge>();
  const bumpEdge = (
    a: string,
    b: string,
    relation: GalnetEntityEdge["relation"],
    delta = 1
  ) => {
    if (a === b) return;
    const [s, t] = a < b ? [a, b] : [b, a];
    const key = `${s}|${t}|${relation}`;
    const prev = edgeMap.get(key);
    if (prev) {
      prev.weight += delta;
    } else {
      edgeMap.set(key, { source: s, target: t, weight: delta, relation });
    }
  };

  // Structural alignment & subsidiary edges from the Corporations catalog
  for (const c of corporations) {
    const cid = `corp:${c.id}`;
    const spId = `sp:${c.majorFactionAlignment.toLowerCase()}`;
    if (nodeMap.has(spId)) {
      bumpEdge(cid, spId, "alignment", 2);
    }
    if (c.parentCorpId && nodeMap.has(`corp:${c.parentCorpId}`)) {
      bumpEdge(cid, `corp:${c.parentCorpId}`, "subsidiary", 3);
    }
  }

  // Co-occurrence extraction across GalNet articles
  for (const art of articles) {
    const hay = ` ${art.title} ${art.body} `.toLowerCase();
    const matchedIds: string[] = [];
    for (const d of defs) {
      if (d.keywords.some((kw) => kw.length >= 3 && hay.includes(kw))) {
        matchedIds.push(d.id);
        const node = nodeMap.get(d.id)!;
        node.articleCount += 1;
        if (node.articleUids.length < 40) {
          node.articleUids.push(art.uid);
        }
      }
    }
    for (let i = 0; i < matchedIds.length; i++) {
      for (let j = i + 1; j < matchedIds.length; j++) {
        bumpEdge(matchedIds[i], matchedIds[j], "co_mention", 1);
      }
    }
  }

  // Keep nodes that either have GalNet mentions or structural corporate links
  const activeEdges = Array.from(edgeMap.values()).filter(
    (e) => e.relation !== "co_mention" || e.weight >= 1
  );
  const connectedIds = new Set<string>();
  for (const e of activeEdges) {
    connectedIds.add(e.source);
    connectedIds.add(e.target);
  }
  const nodes = Array.from(nodeMap.values())
    .filter((n) => n.articleCount > 0 || connectedIds.has(n.id))
    .sort((a, b) => b.articleCount - a.articleCount || a.label.localeCompare(b.label));

  const validIds = new Set(nodes.map((n) => n.id));
  const edges = activeEdges
    .filter((e) => validIds.has(e.source) && validIds.has(e.target))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 140);

  return { nodes, edges };
}
