import { describe, expect, it } from "vitest";
import {
  buildCalcBlock,
  detectCalcIntent,
  findCalcMismatches,
  parseCalcClaims,
  withCalcBlock,
  CALC_CHAR_BUDGET,
} from "../domainIntelligence";
import type { ActiveDepot } from "../../types";

function depot(name: string, resources: Array<[string, string, number, number]>, complete = false): ActiveDepot {
  return {
    marketId: Math.floor(Math.random() * 1e6),
    bodyId: null,
    planId: null,
    stationName: name,
    progress: 0.5,
    complete,
    failed: false,
    resources: resources.map(([symbol, n, required, provided]) => ({ symbol, name: n, required, provided, payment: 0 })),
    sourceCmdr: null,
    updatedAt: "2026-12-27T00:00:00Z",
  };
}

describe("Plan 33 domain intelligence — [CALC] grounding", () => {
  it("detects calculator-backed intent", () => {
    expect(detectCalcIntent("How many tons of Steel are still needed?")).toBe("depot");
    expect(detectCalcIntent("How many slots does the blueprint use?")).toBe("slot");
    expect(detectCalcIntent("Who are the Guardians?")).toBe("none");
  });

  it("computes net deficits with carrier staging, matching the app ledger", () => {
    const block = buildCalcBlock("What is the Steel deficit?", {
      systemName: "HIP 88323",
      depots: [depot("Site A", [["steel", "Steel", 1200, 450]])],
      carriers: [
        {
          marketId: 1,
          callsign: "ABC-123",
          name: null,
          carrierType: "fleet",
          ownerCmdr: null,
          currentSystem: "HIP 88323",
          parkedBodyId: null,
          tritium: null,
          totalCapacity: null,
          cargoUsed: null,
          freeSpace: null,
          cargo: [{ symbol: "steel", name: "Steel", qty: 200, forSale: 0, buyOrder: 0 }],
          source: "journal",
          updatedAt: "",
        },
      ],
      shipCargoCapacity: 720,
    });
    expect(block).not.toBeNull();
    expect(block!).toContain("[CALC]");
    expect(block!).toContain("- Steel: 550 t net");
    expect(block!).toContain("1 runs");
    expect(parseCalcClaims(block!)).toEqual([{ name: "Steel", value: 550 }]);
  });

  it("adds slot ledger counts for slot questions", () => {
    const plans = [
      { id: "a", layer: "local", bodyId: 1, slotKind: "orbital", slotIndex: 0, facilityKey: "x", customName: null, status: "built", priority: 0, notes: null, updatedBy: null, updatedAt: "" },
      { id: "b", layer: "local", bodyId: 1, slotKind: "surface", slotIndex: 1, facilityKey: "y", customName: null, status: "planned", priority: 0, notes: null, updatedBy: null, updatedAt: "" },
    ] as const;
    const block = buildCalcBlock("How many slots are planned?", { plans: [...plans] });
    expect(block).toContain("Slot ledger (HIP 88323): 2 slots · orbital 1 · surface 1 · built 1 · active 0 · planned 1");
  });

  it("leaves non-planning prompts untouched and respects the char budget", () => {
    const snap = { depots: [depot("Site A", [["steel", "Steel", 10, 0]])] };
    expect(withCalcBlock("ctx", "Tell me about Raxxla", snap)).toBe("ctx");
    const many = Array.from({ length: 30 }, (_, i) => ["s" + i, "Commodity Number " + i, 1000 + i, 0] as [string, string, number, number]);
    const block = buildCalcBlock("remaining tons?", { depots: [depot("Big", many)] });
    expect(block!.length).toBeLessThanOrEqual(CALC_CHAR_BUDGET);
    expect(block!.endsWith("[/CALC]")).toBe(true);
  });

  it("flags reply numbers that disagree with [CALC]", () => {
    const calc = "[CALC]\n- Steel: 550 t net\n[/CALC]";
    expect(findCalcMismatches("Steel still needs 750 t.", calc)).toEqual(["Steel: reply stated 750, verified 550"]);
    expect(findCalcMismatches("Steel still needs 550 t.", calc)).toEqual([]);
    expect(findCalcMismatches("Titanium needs 12 t.", calc)).toEqual([]);
  });
});
