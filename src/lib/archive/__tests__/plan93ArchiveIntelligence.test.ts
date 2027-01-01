import { describe, expect, it } from "vitest";
import {
  CORPORATIONS_CATALOG,
  matchCorporationGalnetArticles,
} from "../corporationsCatalog";
import {
  buildGalnetEntityGraph,
  parseGalnetAlert,
} from "../galnetIntelligence";
import type { GalnetArticle } from "../../ipc";

const SAMPLE_ARTICLES: GalnetArticle[] = [
  {
    uid: "g-1",
    title: "*Pilot's Federation ALERT* Thargoid Incursion in HIP 22460",
    galnetDate: "09 AUG 3308",
    body: "Azimuth Biotech and Salvation activated the Proteus Wave in HIP 22460 while Alba Tesreau warned Aegis.",
    fetchedAt: "2026-12-30T00:00:00Z",
  },
  {
    uid: "g-2",
    title: "Sirius Corporation Expands Alliance Pact",
    galnetDate: "14 NOV 3308",
    body: "Li Yong-Rui confirmed Sirius Corporation and Brewer Corporation logistics cooperation with Edmund Mahon in Alioth.",
    fetchedAt: "2026-12-30T00:00:00Z",
  },
  {
    uid: "g-3",
    title: "Routine Trade Bulletin",
    galnetDate: "20 DEC 3311",
    body: "Pilot's Federation ALERT: Emergency evacuation underway near Sol and Mars High.",
    fetchedAt: "2026-12-30T00:00:00Z",
  },
];

describe("Plan 93 Archive Intelligence (GalNet PF Alerts, Entity Graph & Corporations)", () => {
  it("classifies Pilot's Federation ALERT dispatches and strips raw asterisks", () => {
    const a1 = parseGalnetAlert(SAMPLE_ARTICLES[0].title, SAMPLE_ARTICLES[0].body);
    expect(a1.isPfAlert).toBe(true);
    expect(a1.cleanTitle).toBe("Thargoid Incursion in HIP 22460");

    const a2 = parseGalnetAlert(SAMPLE_ARTICLES[1].title, SAMPLE_ARTICLES[1].body);
    expect(a2.isPfAlert).toBe(false);
    expect(a2.cleanTitle).toBe("Sirius Corporation Expands Alliance Pact");

    const a3 = parseGalnetAlert(SAMPLE_ARTICLES[2].title, SAMPLE_ARTICLES[2].body);
    expect(a3.isPfAlert).toBe(true);

    // Real Frontier GalNet format: plural curly apostrophe on line 1 of body
    const a4 = parseGalnetAlert(
      "Reorte System Remains Allied",
      "*Pilots’ Federation ALERT*\r\nThe Reorte Pro-Alliance League confirmed victory."
    );
    expect(a4.isPfAlert).toBe(true);
    expect(a4.cleanTitle).toBe("Reorte System Remains Allied");
    expect(a4.cleanBody).toBe("The Reorte Pro-Alliance League confirmed victory.");
  });

  it("matches GalNet paper trails for canonical corporations including YTEC", () => {
    expect(CORPORATIONS_CATALOG.length).toBeGreaterThanOrEqual(12);
    expect(CORPORATIONS_CATALOG.some((c) => c.id === "yke-technologies")).toBe(true);

    const azimuth = CORPORATIONS_CATALOG.find((c) => c.id === "azimuth-biotech")!;
    const hits = matchCorporationGalnetArticles(azimuth, SAMPLE_ARTICLES);
    expect(hits.map((h) => h.uid)).toEqual(["g-1"]);
  });

  it("builds a deterministic GalNet Entity & Corporate Relationship Graph", () => {
    const graph = buildGalnetEntityGraph(SAMPLE_ARTICLES, CORPORATIONS_CATALOG);
    const ids = new Set(graph.nodes.map((n) => n.id));
    expect(ids.has("corp:azimuth-biotech")).toBe(true);
    expect(ids.has("corp:sirius-corporation")).toBe(true);
    expect(ids.has("sys:hip22460")).toBe(true);
    expect(
      graph.edges.some(
        (e) =>
          (e.source === "corp:azimuth-biotech" && e.target === "sys:hip22460") ||
          (e.target === "corp:azimuth-biotech" && e.source === "sys:hip22460")
      )
    ).toBe(true);
  });
});
