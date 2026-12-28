import { describe, expect, it } from "vitest";
import baselineJson from "../../../../data/hip_88323_baseline.json";
import catalogJson from "../../../../data/trailblazers_catalog.json";
import type { SystemBody } from "../../types";
import {
  evaluateConstructionPlan,
  predictBodyEconomy,
  type ConstructionPlanItem,
  type TrailblazersCatalog,
} from "../planner";
import {
  buildMasterPlanStageBatch,
  deriveEraCompletion,
  eraStatusStorageKey,
  loadEraOverrides,
  planCompletionLabel,
  resolveEraCompletion,
  saveEraOverride,
  SUNGATE_PLAN_ID,
  TWO_LIGHT_ACCORD_PLAN,
  type MasterPlanEraId,
} from "../masterPlan";

const bodies = baselineJson.bodies as unknown as SystemBody[];
const catalog = catalogJson as unknown as TrailblazersCatalog;

describe("HIP 88323 Two-Light Accord Master Plan", () => {
  it("passes evaluateConstructionPlan with zero warnings at every cumulative era", () => {
    for (const maxEra of [0, 1, 2, 3, 4] as MasterPlanEraId[]) {
      const subset = TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era <= maxEra);
      const batch = buildMasterPlanStageBatch(subset, [], "local", "Test");
      const ledger = evaluateConstructionPlan(batch, catalog, bodies);

      expect(ledger.warnings, `Era <= ${maxEra} warnings`).toEqual([]);
      expect(ledger.t2Balance, `Era <= ${maxEra} T2 balance`).toBeGreaterThanOrEqual(0);
      expect(ledger.t3Balance, `Era <= ${maxEra} T3 balance`).toBeGreaterThanOrEqual(0);
    }
  });

  it("reaches verified Era I Shipyard Tech (38+) and full Era IV endgame metrics", () => {
    const era1Batch = buildMasterPlanStageBatch(
      TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era <= 1),
      [],
      "local",
      "Test"
    );
    const era1Ledger = evaluateConstructionPlan(era1Batch, catalog, bodies);
    expect(era1Ledger.stats.techLevel).toBeGreaterThanOrEqual(35);
    expect(era1Ledger.additionalTieredPorts).toBe(2);

    const fullBatch = buildMasterPlanStageBatch(
      TWO_LIGHT_ACCORD_PLAN,
      [],
      "local",
      "Test"
    );
    const fullLedger = evaluateConstructionPlan(fullBatch, catalog, bodies);
    expect(fullBatch.length).toBe(77);
    expect(fullLedger.additionalTieredPorts).toBe(5);
    expect(fullLedger.t2Balance).toBeGreaterThanOrEqual(1);
    expect(fullLedger.t3Balance).toBeGreaterThanOrEqual(18);
    expect(fullLedger.stats.techLevel).toBeGreaterThanOrEqual(75);
    expect(fullLedger.stats.security).toBeGreaterThanOrEqual(25);
    expect(fullLedger.stats.population).toBeGreaterThanOrEqual(120);
    expect(fullLedger.stats.developmentLevel).toBeGreaterThanOrEqual(110);
  });

  it("keeps every body in HIP 88323 free of Refinery/Industrial cannibalization warnings", () => {
    const fullBatch = buildMasterPlanStageBatch(
      TWO_LIGHT_ACCORD_PLAN,
      [],
      "local",
      "Test"
    );
    const bodyById = new Map(bodies.map((b) => [b.bodyId, b]));

    for (const body of bodies) {
      if (body.bodyType === "Barycentre") continue;
      const pred = predictBodyEconomy(body, fullBatch, catalog);
      expect(
        pred.cannibalizationWarnings,
        `${body.name} cannibalization warnings`
      ).toEqual([]);
    }

    const expectedTopTwo: Array<[number, string]> = [
      [7, "Refinery"],      // A 2 a (Evangelisti Reach)
      [6, "High Tech"],     // A 2 (YTEC Flagship Ocellus)
      [13, "Refinery"],     // A 6 a (Pascali Refinery)
      [14, "Agriculture"],  // A 7 (Accord Ring Orbis)
      [21, "Industrial"],   // B 1 (Magma Smelter Outpost)
      [37, "High Tech"],    // C 2 (Crimson Foundry Coriolis)
      [40, "Refinery"],     // C 4 a (0.08g Polar Forge)
      [43, "Extraction"],   // C 6 (Magma Extraction Port)
      [46, "Industrial"],   // BC 1 (Serendibite Ring Outpost)
      [52, "Agriculture"],  // BC 1 e (Verdant Surface Port)
      [54, "Extraction"],   // BC 2 (Tilted Anvil Asteroid Base)
      [59, "Industrial"],   // BC 2 b (Cryo-Industrial Port)
      [60, "Industrial"],   // BC 2 c (Twin-Geyser Industrial Port)
    ];

    for (const [bodyId, expectedEcon] of expectedTopTwo) {
      const body = bodyById.get(bodyId);
      expect(body).toBeDefined();
      const pred = predictBodyEconomy(body!, fullBatch, catalog);
      const match = pred.shares.find((s) => s.economy === expectedEcon);
      expect(
        match?.protectedTopTwo,
        `${body!.name} should protect ${expectedEcon} in Top-2`
      ).toBe(true);
    }
  });

  it("deduplicates already-imported built stations when staging", () => {
    const existing: ConstructionPlanItem[] = [
      {
        id: "plan-imported-evangelisti",
        layer: "global",
        bodyId: 7,
        slotKind: "orbital",
        slotIndex: 0,
        facilityKey: "starport_coriolis",
        customName: "Evangelisti Reach",
        status: "built",
        priority: 0,
        notes: "Imported from local_journal",
        updatedBy: "Dylan Duval",
        updatedAt: "2026-12-24T10:40:19Z",
      },
      {
        id: "plan-imported-shore",
        layer: "global",
        bodyId: 7,
        slotKind: "surface",
        slotIndex: 0,
        facilityKey: "planetary_port_outpost",
        customName: "Shore Refinery",
        status: "built",
        priority: 1,
        notes: "Imported from local_journal",
        updatedBy: "Dylan Duval",
        updatedAt: "2026-12-24T10:40:28Z",
      },
    ];

    const batch = buildMasterPlanStageBatch(
      TWO_LIGHT_ACCORD_PLAN,
      existing,
      "global",
      "Dylan Duval"
    );
    expect(batch.length).toBe(75);
    expect(batch.some((p) => p.customName === "Evangelisti Reach")).toBe(false);
    expect(batch.some((p) => p.customName === "Shore Refinery")).toBe(false);

    // Second surface slot on A 2 a gets slotIndex 1 (not colliding with Shore Refinery's 0)
    const a2aHub = batch.find((p) => p.id === "accord-e0-03-a2a-hub");
    expect(a2aHub?.slotIndex).toBe(1);
  });
});

describe("Plan 66: Colony Plan, Stage & Era Completion Tracking", () => {
  function createMemoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> & {
    dump: () => Record<string, string>;
  } {
    const map = new Map<string, string>();
    return {
      getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
      dump: () => Object.fromEntries(map.entries()),
    };
  }

  it("maps stored plan statuses to friendly completion labels and defaults unknown/missing to Planned", () => {
    expect(planCompletionLabel("planned")).toBe("Planned");
    expect(planCompletionLabel("active")).toBe("In Progress");
    expect(planCompletionLabel("built")).toBe("Done (Built)");
    expect(planCompletionLabel(undefined)).toBe("Planned");
    expect(planCompletionLabel(null)).toBe("Planned");
    expect(planCompletionLabel("")).toBe("Planned");
    expect(planCompletionLabel("legacy_unknown")).toBe("Planned");
  });

  it("derives era completion rollup accurately across Done, In Progress, Planned, and partial matches", () => {
    // Unstaged era -> Planned
    const emptyEra1 = deriveEraCompletion(1, []);
    expect(emptyEra1.state).toBe("planned");
    expect(emptyEra1.built).toBe(0);
    expect(emptyEra1.loaded).toBe(0);
    expect(emptyEra1.total).toBe(6);

    // All Era 0 entries staged as built -> Done
    const era0Entries = TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era === 0);
    const era0Batch = buildMasterPlanStageBatch(era0Entries, [], "local", "Test");
    const doneEra0 = deriveEraCompletion(0, era0Batch);
    expect(doneEra0.state).toBe("done");
    expect(doneEra0.built).toBe(era0Entries.length);
    expect(doneEra0.total).toBe(era0Entries.length);

    // Unmatched entries count as not built -> In Progress instead of Done
    const partialEra0 = deriveEraCompletion(0, era0Batch.slice(0, -1));
    expect(partialEra0.state).toBe("in_progress");
    expect(partialEra0.built).toBe(era0Entries.length - 1);
    expect(partialEra0.total).toBe(era0Entries.length);

    // All planned -> Planned
    const era2Entries = TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era === 2);
    const era2Batch = buildMasterPlanStageBatch(era2Entries, [], "local", "Test");
    const plannedEra2 = deriveEraCompletion(2, era2Batch);
    expect(plannedEra2.state).toBe("planned");
    expect(plannedEra2.built).toBe(0);
    expect(plannedEra2.loaded).toBe(era2Entries.length);

    // Mixed active and planned -> In Progress
    const era2WithActive = era2Batch.map((p, idx) =>
      idx === 0 ? { ...p, status: "active" as const } : p
    );
    const inProgressEra2 = deriveEraCompletion(2, era2WithActive);
    expect(inProgressEra2.state).toBe("in_progress");
    expect(inProgressEra2.built).toBe(0);
    expect(inProgressEra2.active).toBe(1);

    // Mixed built and active -> In Progress
    const era2Mixed = era2Batch.map((p, idx) =>
      idx === 0
        ? { ...p, status: "built" as const }
        : idx === 1
          ? { ...p, status: "active" as const }
          : p
    );
    const mixedEra2 = deriveEraCompletion(2, era2Mixed);
    expect(mixedEra2.state).toBe("in_progress");
    expect(mixedEra2.built).toBe(1);
    expect(mixedEra2.active).toBe(1);
  });

  it("treats plans loaded without a meaningful status as Planned for backward compatibility", () => {
    const era1Entries = TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era === 1);
    const legacyPlans = buildMasterPlanStageBatch(era1Entries, [], "local", "Test").map(
      (p) => ({ ...p, status: "" as unknown as ConstructionPlanItem["status"] })
    );
    const rollup = deriveEraCompletion(1, legacyPlans);
    expect(rollup.state).toBe("planned");
    expect(rollup.built).toBe(0);
    expect(rollup.active).toBe(0);
    expect(rollup.loaded).toBe(era1Entries.length);
  });

  it("applies manual override precedence, falls back to Auto on malformed values, and scopes keys by system and layer", () => {
    const storage = createMemoryStorage();
    const hipAddr = 560182888811;
    const otherAddr = 999999999999;

    expect(eraStatusStorageKey(hipAddr, "local")).toBe(
      "airelic.planning.eraStatus.v1:560182888811:local"
    );
    expect(eraStatusStorageKey(hipAddr, "global")).toBe(
      "airelic.planning.eraStatus.v1:560182888811:global"
    );

    // Save overrides scoped by systemAddress and layer
    saveEraOverride(hipAddr, "local", 1, "done", storage);
    saveEraOverride(hipAddr, "global", 1, "in_progress", storage);
    saveEraOverride(otherAddr, "local", 1, "planned", storage);

    expect(loadEraOverrides(hipAddr, "local", storage)).toEqual({ 1: "done" });
    expect(loadEraOverrides(hipAddr, "global", storage)).toEqual({ 1: "in_progress" });
    expect(loadEraOverrides(otherAddr, "local", storage)).toEqual({ 1: "planned" });

    // Override wins over derived rollup; Auto falls back to derived
    const derivedPlanned = deriveEraCompletion(1, []);
    const resolvedDone = resolveEraCompletion(derivedPlanned, "done");
    expect(resolvedDone.state).toBe("done");
    expect(resolvedDone.isOverridden).toBe(true);
    expect(resolvedDone.derivedState).toBe("planned");

    const resolvedAuto = resolveEraCompletion(derivedPlanned, "auto");
    expect(resolvedAuto.state).toBe("planned");
    expect(resolvedAuto.isOverridden).toBe(false);

    const resolvedUnknown = resolveEraCompletion(derivedPlanned, "bogus");
    expect(resolvedUnknown.state).toBe("planned");
    expect(resolvedUnknown.isOverridden).toBe(false);

    // Clearing via "auto" removes the key cleanly
    saveEraOverride(hipAddr, "local", 1, "auto", storage);
    expect(loadEraOverrides(hipAddr, "local", storage)).toEqual({});
    expect(storage.getItem(eraStatusStorageKey(hipAddr, "local"))).toBeNull();

    // Malformed / invalid stored JSON falls back safely to {}
    storage.setItem(eraStatusStorageKey(hipAddr, "local"), "{not-valid-json");
    expect(loadEraOverrides(hipAddr, "local", storage)).toEqual({});

    storage.setItem(eraStatusStorageKey(hipAddr, "local"), JSON.stringify(["done"]));
    expect(loadEraOverrides(hipAddr, "local", storage)).toEqual({});

    storage.setItem(
      eraStatusStorageKey(hipAddr, "local"),
      JSON.stringify({ "1": "done", "2": "invalid", "9": "done", foo: "done" })
    );
    expect(loadEraOverrides(hipAddr, "local", storage)).toEqual({ 1: "done" });
  });

  it("marks Sun-Gate (accord-e1-02-a1-gate) as built in TWO_LIGHT_ACCORD_PLAN and stages it as built", () => {
    const sunGate = TWO_LIGHT_ACCORD_PLAN.find((e) => e.id === SUNGATE_PLAN_ID);
    expect(sunGate).toBeDefined();
    expect(sunGate?.customName).toBe("A 1 Sun-Gate Trade Outpost");
    expect(sunGate?.status).toBe("built");

    const era1Batch = buildMasterPlanStageBatch(
      TWO_LIGHT_ACCORD_PLAN.filter((e) => e.era === 1),
      [],
      "local",
      "Test"
    );
    const stagedSunGate = era1Batch.find((p) => p.id === SUNGATE_PLAN_ID);
    expect(stagedSunGate).toBeDefined();
    expect(stagedSunGate?.status).toBe("built");

    // Because Sun-Gate is built in Era I, staging Era I rolls up to In Progress (1/6 built)
    const era1Rollup = deriveEraCompletion(1, era1Batch);
    expect(era1Rollup.state).toBe("in_progress");
    expect(era1Rollup.built).toBe(1);
    expect(era1Rollup.total).toBe(6);
  });
});
