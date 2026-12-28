import { describe, expect, it } from "vitest";
import {
  DEFAULT_ARX_PER_RENAME,
  HIP_88323_ADDRESS,
  arxBudgetShortfall,
  buildRenameSites,
  computeRenameCost,
  legacyArxImport,
  localPlannedNamesKey,
  normalizeArxRate,
  normalizeName,
  parseArxState,
  plannedNameStatus,
  plannedNameSubtag,
  resolvePlannedNames,
  sanitizePlannedName,
  scopedArxStorageKey,
  stableAssetKey,
  type AssetPlannedName,
  type SavedArxState,
} from "../plannedNames";
import type {
  ConstructionPlanItem,
  ObservedAssetsIndex,
  ObservedBodyAsset,
} from "../../trailblazers/planner";

function asset(partial: Partial<ObservedBodyAsset> & { key: string; cleanName: string }): ObservedBodyAsset {
  return {
    bodyId: 1,
    name: partial.cleanName,
    kind: "station",
    slotKind: "orbital",
    state: "built",
    stationType: "Station",
    primaryEconomy: null,
    source: "local_journal",
    suggestedFacilityKey: "x",
    ...partial,
  };
}

function index(byBody: Record<number, ObservedBodyAsset[]>, unlinked: ObservedBodyAsset[] = []): ObservedAssetsIndex {
  return {
    byBody: new Map(Object.entries(byBody).map(([k, v]) => [Number(k), v])),
    unlinked,
    humanSignalsByBody: new Map(),
  };
}

function planned(partial: Partial<AssetPlannedName> & { assetKey: string; plannedName: string }): AssetPlannedName {
  return {
    systemAddress: HIP_88323_ADDRESS,
    marketId: null,
    bodyId: 1,
    assetKind: "station",
    originalName: "Old Name",
    excluded: false,
    appliedAt: null,
    updatedAt: "2026-12-27T00:00:00Z",
    ...partial,
  };
}

const empty: SavedArxState = { unlockedKeys: [], excludedKeys: [], extraSites: 0 };
const fac = (k: string) => k;

const sites = buildRenameSites(
  index({
    1: [
      asset({ key: "depot:123", marketId: 123, cleanName: "Orbital Construction Site: Shore Refinery", state: "active", kind: "depot" }),
      asset({ key: "station:456", marketId: 456, cleanName: "YTEC Hub" }),
      asset({ key: "poi:abc", cleanName: "Hansen Settlement", kind: "settlement", slotKind: "surface" }),
    ],
  }),
  [],
  fac
);

describe("stable keys and normalization", () => {
  it("maps depot and station keys with the same market id to one market key", () => {
    expect(stableAssetKey({ key: "depot:123" })).toBe("market:123");
    expect(stableAssetKey({ key: "station:123" })).toBe("market:123");
    expect(stableAssetKey({ key: "poi:abc" })).toBe("poi:abc");
    expect(stableAssetKey({ key: "plan:p1" })).toBe("plan:p1");
  });

  it("normalizes whitespace, case and construction prefixes", () => {
    expect(normalizeName("  ytec   hub ")).toBe(normalizeName("YTEC Hub"));
    expect(normalizeName("Orbital Construction Site: X")).toBe("x");
    expect(normalizeName("Planetary Construction Site:  x")).toBe("x");
  });

  it("classifies planned name status", () => {
    expect(plannedNameStatus("YTEC Hub", null)).toBe("none");
    expect(plannedNameStatus("YTEC Hub", "")).toBe("none");
    expect(plannedNameStatus("YTEC Hub", "ytec   hub")).toBe("applied");
    expect(plannedNameStatus("Shore Refinery", "YTEC Refinery Prime")).toBe("pending");
  });

  it("validates planned names", () => {
    expect(sanitizePlannedName("   ")).toBeNull();
    expect(sanitizePlannedName("  YTEC   Prime ")).toBe("YTEC Prime");
    expect(sanitizePlannedName("x".repeat(65))).toBeNull();
  });
});

describe("subtag helper", () => {
  it("renders nothing without a planned name", () => {
    expect(plannedNameSubtag("Shore Refinery", null)).toBeNull();
    expect(plannedNameSubtag("Shore Refinery", planned({ assetKey: "market:1", plannedName: "  " }))).toBeNull();
  });
  it("shows Planned / Applied / re-link states without replacing the real name", () => {
    expect(plannedNameSubtag("Shore Refinery", planned({ assetKey: "market:123", plannedName: "YTEC Refinery Prime" }))).toEqual({
      kind: "pending",
      text: "Planned: YTEC Refinery Prime",
    });
    expect(plannedNameSubtag("YTEC Refinery Prime", planned({ assetKey: "market:123", plannedName: "YTEC Refinery Prime" }))?.kind).toBe("applied");
    expect(plannedNameSubtag("Shore Refinery", planned({ assetKey: "poi:gone", plannedName: "New" }), true)?.text).toBe("Planned: New · re-link");
  });
});

describe("per-system storage scoping and legacy migration", () => {
  it("scopes storage keys by system address", () => {
    expect(scopedArxStorageKey(HIP_88323_ADDRESS)).toBe("airelic.planning.arxRenames.v2:560182888811");
    expect(scopedArxStorageKey(12345)).not.toBe(scopedArxStorageKey(HIP_88323_ADDRESS));
    expect(localPlannedNamesKey(1)).not.toBe(localPlannedNamesKey(2));
  });

  it("imports legacy unscoped calculator state into HIP 88323 once", () => {
    const legacy = JSON.stringify({ unlockedKeys: ["depot:1"], excludedKeys: ["station:2"], extraSites: 3 });
    expect(legacyArxImport(legacy, null)).toEqual({ unlockedKeys: ["depot:1"], excludedKeys: ["station:2"], extraSites: 3 });
    // Already migrated / HIP already has scoped state: do not re-import.
    expect(legacyArxImport(legacy, JSON.stringify(empty))).toBeNull();
    expect(legacyArxImport(null, null)).toBeNull();
  });

  it("parses corrupt state safely", () => {
    expect(parseArxState("{bad")).toEqual(empty);
    expect(parseArxState(JSON.stringify({ extraSites: -4 }))).toEqual(empty);
  });
});

describe("ARX calculation", () => {
  it("charges 5,000 ARX per renameable asset in the all-assets scope", () => {
    const res = resolvePlannedNames(sites, []);
    const cost = computeRenameCost(sites, res, empty, DEFAULT_ARX_PER_RENAME, "system");
    expect(sites).toHaveLength(3);
    expect(cost.totalSites).toBe(3);
    expect(cost.totalArx).toBe(15_000);
  });

  it("pending scope counts only assets with a differing planned name", () => {
    const res = resolvePlannedNames(sites, [
      planned({ assetKey: "market:123", plannedName: "YTEC Refinery Prime" }),
    ]);
    const pending = computeRenameCost(sites, res, empty, DEFAULT_ARX_PER_RENAME, "pending");
    expect(pending.totalSites).toBe(1);
    expect(pending.totalArx).toBe(5_000);
  });

  it("excludes applied (already matching) names and cleared entries from pending cost", () => {
    const res = resolvePlannedNames(sites, [
      planned({ assetKey: "market:456", plannedName: "ytec hub" }), // applied
      planned({ assetKey: "market:123", plannedName: "" }), // cleared
    ]);
    const pending = computeRenameCost(sites, res, empty, DEFAULT_ARX_PER_RENAME, "pending");
    expect(pending.totalArx).toBe(0);
    const all = computeRenameCost(sites, res, empty, DEFAULT_ARX_PER_RENAME, "system");
    expect(all.appliedCount).toBe(1);
    expect(all.totalArx).toBe(10_000);
  });

  it("honors legacy unlocked/excluded toggles stored under depot:/station: keys", () => {
    const res = resolvePlannedNames(sites, []);
    const cost = computeRenameCost(
      sites,
      res,
      { unlockedKeys: ["depot:123"], excludedKeys: ["poi:abc"], extraSites: 2 },
      DEFAULT_ARX_PER_RENAME,
      "system"
    );
    // 3 sites - 1 unlocked - 1 excluded + 2 future = 3
    expect(cost.totalSites).toBe(3);
    expect(cost.totalArx).toBe(15_000);
  });

  it("applies a rate override", () => {
    const res = resolvePlannedNames(sites, []);
    expect(computeRenameCost(sites, res, empty, 4_000, "system").totalArx).toBe(12_000);
    expect(normalizeArxRate(0)).toBe(5_000);
    expect(normalizeArxRate(null)).toBe(5_000);
  });

  it("planned (pre-named) plan entries are costed like built assets", () => {
    const plan: ConstructionPlanItem = {
      id: "p1",
      layer: "local",
      bodyId: 2,
      slotKind: "surface",
      slotIndex: 0,
      facilityKey: "refinery",
      customName: "Future Port",
      status: "built",
      priority: 0,
      notes: null,
      updatedBy: null,
      updatedAt: "",
    };
    const s = buildRenameSites(index({}), [plan], fac);
    const res = resolvePlannedNames(s, [planned({ assetKey: "plan:p1", bodyId: 2, plannedName: "YTEC Future Port" })]);
    expect(computeRenameCost(s, res, empty, DEFAULT_ARX_PER_RENAME, "pending").totalArx).toBe(5_000);
  });
});

describe("orphan re-link and plan carry-over", () => {
  it("re-links an orphaned settlement when a same-body asset carries the planned name", () => {
    const res = resolvePlannedNames(sites, [
      planned({ assetKey: "poi:old-key", bodyId: 1, plannedName: "Hansen Settlement", originalName: "Old Settlement" }),
    ]);
    expect(res.orphans).toHaveLength(0);
    expect(res.bySiteKey.get("poi:abc")?.status).toBe("applied");
    expect(res.moves).toEqual([expect.objectContaining({ toKey: "poi:abc" })]);
  });

  it("keeps unmatched planned names as orphans and counts them as pending", () => {
    const res = resolvePlannedNames(sites, [
      planned({ assetKey: "signal:gone", bodyId: 9, plannedName: "Nowhere" }),
    ]);
    expect(res.orphans).toHaveLength(1);
    expect(computeRenameCost(sites, res, empty, DEFAULT_ARX_PER_RENAME, "pending").totalArx).toBe(5_000);
  });

  it("carries a plan-only planned name over to the observed market asset", () => {
    const res = resolvePlannedNames(sites, [
      planned({ assetKey: "plan:p9", bodyId: 1, originalName: "YTEC Hub", plannedName: "YTEC Hub Prime" }),
    ]);
    expect(res.bySiteKey.get("station:456")?.record.plannedName).toBe("YTEC Hub Prime");
    expect(res.moves[0]?.toKey).toBe("market:456");
  });
});

describe("budget helper", () => {
  it("computes shortfall and packs", () => {
    expect(arxBudgetShortfall(15_000, 6_000, 5_000)).toEqual({ shortfall: 9_000, packs: 2 });
    expect(arxBudgetShortfall(5_000, 9_000, null)).toEqual({ shortfall: 0, packs: null });
  });
});
