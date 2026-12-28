import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  AssocGraph,
  adapterActivationCheck,
  decideAdoption,
  freshBriefs,
  normalizeSpecType,
  personalizedPageRank,
  routePrompt,
  sleepPassAllowed,
  verifyBrief,
  DEFAULT_MOONSHOT_PREFS,
} from "../moonshotSynthesis";

const CALC = "[CALC]\n- Steel: 550 t net deficit\n- Titanium: 1,200 t net deficit\n[/CALC]";

describe("Plan 34 M34.1 adoption decision", () => {
  const base = Array.from({ length: 30 }, (_, i) => ({ latencyMs: 1000 + i, output: "answer " + i }));
  it("adopts only when median improves and outputs are identical", () => {
    const faster = base.map((r) => ({ ...r, latencyMs: r.latencyMs * 0.8 }));
    expect(decideAdoption(base, faster).adopt).toBe(true);
    const slower = base.map((r) => ({ ...r, latencyMs: r.latencyMs * 1.1 }));
    expect(decideAdoption(base, slower).adopt).toBe(false);
    const changed = faster.map((r, i) => (i === 3 ? { ...r, output: "different" } : r));
    expect(decideAdoption(base, changed).adopt).toBe(false);
    expect(decideAdoption(base.slice(0, 10), faster.slice(0, 10)).adopt).toBe(false);
  });
  it("never offers draft-mtp", () => {
    expect(normalizeSpecType("draft-mtp")).toBe("ngram-simple");
    expect(normalizeSpecType("ngram-map-k")).toBe("ngram-map-k");
  });
});

describe("Plan 34 M34.2 sleep gate and briefs", () => {
  const ok = {
    nadirEnabled: true,
    sleepEnabled: true,
    backgroundAllowed: true,
    sidecarRunning: true,
    commanderQueriesInFlight: 0,
    secondsSinceCommanderQuery: 600,
    sleepAlreadyRunning: false,
  };
  it("runs only when every gate holds", () => {
    expect(sleepPassAllowed(ok).ok).toBe(true);
    expect(sleepPassAllowed({ ...ok, nadirEnabled: false }).ok).toBe(false);
    expect(sleepPassAllowed({ ...ok, sleepEnabled: false }).ok).toBe(false);
    expect(sleepPassAllowed({ ...ok, backgroundAllowed: false }).ok).toBe(false);
    expect(sleepPassAllowed({ ...ok, sidecarRunning: false }).ok).toBe(false);
    expect(sleepPassAllowed({ ...ok, commanderQueriesInFlight: 1 }).ok).toBe(false);
    expect(sleepPassAllowed({ ...ok, secondsSinceCommanderQuery: 5 }).ok).toBe(false);
  });
  it("defaults are off for every background / speed option", () => {
    expect(DEFAULT_MOONSHOT_PREFS.sleepEnabled).toBe(false);
    expect(DEFAULT_MOONSHOT_PREFS.speculativeEnabled).toBe(false);
    expect(DEFAULT_MOONSHOT_PREFS.prefixCacheEnabled).toBe(false);
    expect(DEFAULT_MOONSHOT_PREFS.loraRoutingEnabled).toBe(false);
  });
  it("rejects briefs whose figures disagree with [CALC] or cannot be verified", () => {
    expect(verifyBrief("Steel: 550 t still needed.", CALC).ok).toBe(true);
    expect(verifyBrief("Steel: 750 t still needed.", CALC).ok).toBe(false);
    expect(verifyBrief("Titanium: 1,200 t.", CALC).ok).toBe(true);
    expect(verifyBrief("Steel needs 550 t.", null).ok).toBe(false);
    expect(verifyBrief("Ask about the next construction step.", null).ok).toBe(true);
  });
  it("injects only fresh briefs for the same state", () => {
    const now = new Date("2026-12-28T00:00:00Z");
    const briefs = [
      { stateHash: "a", verified: true, expiresAt: "2026-12-29T00:00:00Z" },
      { stateHash: "b", verified: true, expiresAt: "2026-12-29T00:00:00Z" },
      { stateHash: "a", verified: true, expiresAt: "2026-12-27T00:00:00Z" },
      { stateHash: "a", verified: false, expiresAt: "2026-12-29T00:00:00Z" },
    ];
    expect(freshBriefs(briefs, "a", now)).toHaveLength(1);
  });
});

describe("Plan 34 M34.3 Personalized PageRank", () => {
  it("ranks multi-hop neighbours of the seed above unrelated episodes", () => {
    const g = new AssocGraph();
    g.edge("lore:a", "ep:1");
    g.edge("ep:1", "lore:b");
    g.edge("lore:b", "ep:2");
    g.edge("lore:z", "ep:9");
    const seed = new Map<number, number>([[g.index.get("lore:a")!, 1]]);
    const r = personalizedPageRank(g, seed);
    expect(r[g.index.get("ep:1")!]).toBeGreaterThan(r[g.index.get("ep:2")!]);
    expect(r[g.index.get("ep:2")!]).toBeGreaterThan(r[g.index.get("ep:9")!]);
    expect(r.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 6);
  });
});

describe("Plan 34 M34.4 router and adapter gate", () => {
  it("routes deterministically by intent and state", () => {
    const a = routePrompt("How much steel is the depot still short?");
    expect(a).toEqual(routePrompt("How much steel is the depot still short?"));
    expect(a.specialty).toBe("colony");
    expect(routePrompt("Who was the founder in the lore archive?").specialty).toBe("lore");
    expect(routePrompt("Which faction leads the BGS conflict?").specialty).toBe("bgs");
    const base = routePrompt("Hello");
    expect(base.specialty).toBe("base");
    expect(base.scales.every(([, v]) => v === 0)).toBe(true);
    expect(routePrompt("status", "in danger", "combat").specialty).toBe("flight");
  });
  it("refuses unapproved, missing, or mismatched adapters", () => {
    const good = { approved: true, declaredSha: "abc", actualSha: "ABC", adapterBaseSha: "base", pinnedBaseSha: "base" };
    expect(adapterActivationCheck(good).ok).toBe(true);
    expect(adapterActivationCheck({ ...good, approved: false }).ok).toBe(false);
    expect(adapterActivationCheck({ ...good, actualSha: "zzz" }).ok).toBe(false);
    expect(adapterActivationCheck({ ...good, actualSha: null }).ok).toBe(false);
    expect(adapterActivationCheck({ ...good, adapterBaseSha: "other" }).ok).toBe(false);
  });
});

describe("Plan 34 guardrails", () => {
  const root = resolve(__dirname, "../../../..");
  it("keeps Plan 28's 10-tool lockstep untouched", () => {
    const mod = readFileSync(resolve(root, "src-tauri/src/ai_core/mod.rs"), "utf8");
    expect(mod).toContain(
      "focus_body, set_map_epoch, query_depot_bottleneck, simulate_slot_plan, query_carrier_staging, get_flight_status, query_depot_manifest, match_hold_to_depots, lookup_body_or_station, search_lore."
    );
  });
  it("renders the Moonshot panel only inside <AiGate> with semantic tokens", () => {
    const settings = readFileSync(resolve(root, "src/components/settings/SettingsPage.tsx"), "utf8");
    const idx = settings.indexOf("<NadirMoonshotPanel");
    expect(idx).toBeGreaterThan(0);
    const before = settings.slice(0, idx);
    expect(before.lastIndexOf("<AiGate>")).toBeGreaterThan(before.lastIndexOf("</AiGate>"));
    const panel = readFileSync(resolve(root, "src/components/relic/NadirMoonshotPanel.tsx"), "utf8");
    expect(panel).toContain("relic-panel");
    expect(panel).toContain("bg-surface-panel");
    expect(panel).not.toMatch(/text-\[(?:[0-9]|10)px\]/);
  });
});
