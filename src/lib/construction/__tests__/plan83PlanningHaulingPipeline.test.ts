import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  deriveStagedBlueprintsAwaitingDepot,
  findUnlinkedActiveDepots,
} from "../pipeline";
import {
  KNOWN_PAGE_SUB_TABS,
  VALID_NAV_SECTIONS,
  validateNavigateRequest,
} from "../../bridge/controlBridge";
import type {
  ConstructionPlanItem,
  TrailblazersCatalog,
} from "../../trailblazers/planner";
import type { ActiveDepot, SystemBody } from "../../types";

const REPO_ROOT = resolve(__dirname, "../../../..");

const SAMPLE_CATALOG: TrailblazersCatalog = {
  schemaVersion: 2,
  notes: "test",
  facilities: [
    {
      key: "starport_coriolis",
      name: "Coriolis Starport",
      category: "Starport",
      location: "orbital",
      tier: 2,
      isPort: true,
      costT2: 3,
      costT3: 0,
      rewardT2: 0,
      rewardT3: 1,
      economy: "Industrial",
      stats: {
        population: 2,
        security: 1,
        techLevel: 2,
        wealth: 3,
        standardOfLiving: 2,
        developmentLevel: 3,
      },
      estimatedTons: 54000,
      commodities: [
        { symbol: "steel", name: "Steel", amount: 14000 },
        { symbol: "cmmcomposite", name: "CMM Composite", amount: 11200 },
        { symbol: "aluminium", name: "Aluminium", amount: 10000 },
      ],
    },
  ],
};

const SAMPLE_BODIES: SystemBody[] = [
  {
    bodyId: 23,
    name: "HIP 88323 B 3",
    bodyType: "Planet",
    subType: "High metal content body",
    parentId: 2,
    parentType: "Star",
    distanceToArrivalLs: 1200,
    radiusM: 6e6,
    mass: 1.0,
    massUnit: "EM",
    surfaceTempK: 288,
    gravityG: 1.0,
    landable: true,
    atmosphereType: null,
    volcanismType: null,
    semiMajorAxisM: 1e11,
    eccentricity: 0,
    inclinationRad: 0,
    periapsisRad: 0,
    ascendingNodeRad: 0,
    meanAnomalyRad: 0,
    orbitalPeriodS: 1e7,
    rotationPeriodS: 86400,
    axialTiltRad: 0,
    epochUtc: 0,
    rings: [],
    orbitalSlots: 3,
    surfaceSlots: 4,
    source: "spansh",
  },
];

function makePlan(overrides: Partial<ConstructionPlanItem>): ConstructionPlanItem {
  return {
    id: "plan-1",
    layer: "global",
    bodyId: 23,
    slotKind: "orbital",
    slotIndex: 0,
    facilityKey: "starport_coriolis",
    customName: "Aegis Foundry",
    status: "active",
    priority: 1,
    notes: "",
    updatedBy: null,
    updatedAt: "2026-12-29T00:00:00Z",
    ...overrides,
  };
}

function makeDepot(overrides: Partial<ActiveDepot>): ActiveDepot {
  return {
    marketId: 1001,
    bodyId: 23,
    planId: null,
    stationName: "Orbital Construction Site: Aegis Foundry",
    progress: 0.25,
    complete: false,
    failed: false,
    resources: [],
    sourceCmdr: "Dylan",
    updatedAt: "2026-12-29T00:00:00Z",
    ...overrides,
  };
}

describe("Plan 83: Split Construction into Planning & Hauling with Bidirectional Pipeline", () => {
  it("derives staged active blueprints awaiting an in-game beacon and excludes linked depots (no double counting)", () => {
    const plans: ConstructionPlanItem[] = [
      makePlan({ id: "p-staged", status: "active", customName: "Staged Port" }),
      makePlan({ id: "p-linked", status: "active", customName: "Linked Port" }),
      makePlan({ id: "p-planned", status: "planned", customName: "Future Port" }),
      makePlan({ id: "p-built", status: "built", customName: "Done Port" }),
    ];
    const depots: ActiveDepot[] = [
      makeDepot({ marketId: 2001, planId: "p-linked" }),
      makeDepot({ marketId: 2002, planId: null }),
    ];

    const staged = deriveStagedBlueprintsAwaitingDepot(
      plans,
      depots,
      SAMPLE_CATALOG,
      SAMPLE_BODIES
    );
    expect(staged).toHaveLength(1);
    expect(staged[0].plan.id).toBe("p-staged");
    expect(staged[0].bodyName).toBe("HIP 88323 B 3");
    expect(staged[0].estimatedTons).toBe(54000);
    expect(staged[0].topCommodities[0].name).toBe("Steel");

    const unlinked = findUnlinkedActiveDepots(depots);
    expect(unlinked).toHaveLength(1);
    expect(unlinked[0].marketId).toBe(2002);
  });

  it("registers planning & hauling views, redirects legacy construction sub-tabs, and updates Trailblazers NavRail", () => {
    expect(VALID_NAV_SECTIONS).toContain("planning");
    expect(VALID_NAV_SECTIONS).toContain("hauling");
    expect(KNOWN_PAGE_SUB_TABS.hauling).toEqual(["depots", "timeline"]);

    const toPlan = validateNavigateRequest(
      { view: "construction", subTab: "planning" },
      false
    );
    expect(toPlan.ok).toBe(true);
    if (toPlan.ok) {
      expect(toPlan.target.resolvedView).toBe("planning");
      expect(toPlan.target.redirected).toBe(true);
    }

    const toTimeline = validateNavigateRequest(
      { view: "construction", subTab: "timeline" },
      false
    );
    expect(toTimeline.ok).toBe(true);
    if (toTimeline.ok) {
      expect(toTimeline.target.resolvedView).toBe("hauling");
      expect(toTimeline.target.subTab).toBe("timeline");
    }

    const navSrc = readFileSync(
      resolve(REPO_ROOT, "src/components/shell/NavRail.tsx"),
      "utf8"
    );
    expect(navSrc).toContain('label: "Trailblazers"');
    expect(navSrc).toContain('{ id: "planning", label: "Planning"');
    expect(navSrc).toContain('{ id: "hauling", label: "Hauling"');
    expect(navSrc).toContain('{ id: "carriers", label: "Carriers"');
  });
});
