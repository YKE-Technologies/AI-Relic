import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildActiveMissionSourcingBasket,
  classifyMission,
  cleanMissionCommodityName,
  computeMissionCargoProgress,
  evaluateMassacreStacks,
  extractBgsStateTag,
  formatExpiryCountdown,
} from "../missionClassifier";
import { validateNavigateRequest } from "../../bridge/controlBridge";
import type { MissionRecord } from "../../types";

const REPO_ROOT = resolve(__dirname, "../../../..");

function makeMission(overrides: Partial<MissionRecord>): MissionRecord {
  return {
    missionId: "m-1",
    name: "Mission_DeliveryWing_CivilWar",
    localisedName:
      "Take 5724 units of Non-Lethal Weapons in support of the current civil war",
    faction: "Xenological Protection Agency",
    targetFaction: "Dukes of Belevnis",
    destinationSystem: "Belevnis",
    destinationStation: "Kozin Depot",
    commodity: "$NonLethalWeapons_Name;",
    commodityCount: 5724,
    cargoTotal: 5724,
    cargoCollected: 584,
    cargoDelivered: 0,
    reward: 13_997_279,
    wing: true,
    status: "active",
    effects: [],
    ...overrides,
  };
}

describe("Plan 81: Missions Overhaul, Dedicated Passengers Tab & NavRail Placement", () => {
  it("classifies real Frontier mission Names, shapes, commodities, and BGS state suffixes", () => {
    const civilWarHaul = classifyMission(makeMission({}));
    expect(civilWarHaul.category).toBe("Transportation");
    expect(civilWarHaul.shape).toBe("Delivery");
    expect(civilWarHaul.bgsStateTag).toBe("Civil War");
    expect(civilWarHaul.cleanCommodity?.toLowerCase()).toContain("non");

    const courier = classifyMission(
      makeMission({
        name: "Mission_Courier_Expansion",
        localisedName: "Boom data delivery",
        commodity: null,
        commodityCount: null,
      })
    );
    expect(courier.category).toBe("Transportation");
    expect(courier.shape).toBe("Courier");
    expect(courier.bgsStateTag).toBe("Expansion");

    const donation = classifyMission(
      makeMission({
        name: "Mission_AltruismCredits",
        localisedName: "Donate 500,000 Cr",
        donated: 500_000,
      })
    );
    expect(donation.category).toBe("Support");
    expect(donation.shape).toBe("Donation");

    const sightseeing = classifyMission(
      makeMission({
        name: "Mission_PassengerVIP_Sightseeing",
        localisedName: "Famous Explorer wants to visit Sirius Atmospherics",
        passengerMission: true,
      })
    );
    expect(sightseeing.category).toBe("Passengers");
    expect(sightseeing.shape).toBe("Sightseeing");

    expect(extractBgsStateTag("Mission_Collect_Boom")).toBe("Boom");
    expect(cleanMissionCommodityName("$Bertrandite_Name;")).toBe("Bertrandite");
  });

  it("computes multi-trip cargo progress, ship hold match, and expiry urgency buckets", () => {
    const m = makeMission({});
    const hold = new Map<string, number>([["nonlethalweapons", 584]]);
    const prog = computeMissionCargoProgress(m, hold, 1040);
    expect(prog).not.toBeNull();
    expect(prog!.remainingTons).toBe(5724);
    expect(prog!.inHoldTons).toBe(584);
    expect(prog!.tripsRemaining).toBe(6);

    const now = Date.parse("2026-12-29T06:00:00Z");
    expect(formatExpiryCountdown("2026-12-29T06:25:00Z", now).urgency).toBe("urgent");
    expect(formatExpiryCountdown("2026-12-29T08:00:00Z", now).urgency).toBe("soon");
    expect(formatExpiryCountdown("2026-12-30T06:00:00Z", now).urgency).toBe("ok");
    expect(formatExpiryCountdown("2026-12-29T05:50:00Z", now).urgency).toBe("expired");
  });

  it("evaluates Pirate Massacre parallel vs sequential issuer stacking", () => {
    const stacks = evaluateMassacreStacks([
      makeMission({
        missionId: "1",
        name: "Mission_MassacreWing",
        faction: "YKE Technologies",
        targetFaction: "HIP 88323 Crimson Gang",
        destinationSystem: "HIP 88323",
        reward: 40_000_000,
      }),
      makeMission({
        missionId: "2",
        name: "Mission_MassacreWing",
        faction: "Xenological Protection Agency",
        targetFaction: "HIP 88323 Crimson Gang",
        destinationSystem: "HIP 88323",
        reward: 35_000_000,
      }),
      makeMission({
        missionId: "3",
        name: "Mission_MassacreWing",
        faction: "YKE Technologies",
        targetFaction: "HIP 88323 Crimson Gang",
        destinationSystem: "HIP 88323",
        reward: 25_000_000,
      }),
    ]);

    expect(stacks).toHaveLength(1);
    expect(stacks[0].missionCount).toBe(3);
    expect(stacks[0].parallelMultiplier).toBe(2);
    expect(stacks[0].hasSequentialOverlap).toBe(true);
    expect(stacks[0].sequentialIssuerNames).toEqual(["YKE Technologies"]);
    expect(stacks[0].totalRewardCredits).toBe(100_000_000);
  });

  it("redirects legacy missions --tab passengers to top-level passengers view and verifies NavRail layout", () => {
    const redirected = validateNavigateRequest(
      { view: "missions", subTab: "passengers" },
      false
    );
    expect(redirected.ok).toBe(true);
    if (redirected.ok) {
      expect(redirected.target.resolvedView).toBe("passengers");
      expect(redirected.target.redirected).toBe(true);
      expect(redirected.target.subTab).toBeNull();
    }

    const legacyMissionsTab = validateNavigateRequest(
      { view: "missions", subTab: "missions" },
      false
    );
    expect(legacyMissionsTab.ok).toBe(true);
    if (legacyMissionsTab.ok) {
      expect(legacyMissionsTab.target.resolvedView).toBe("missions");
      expect(legacyMissionsTab.target.subTab).toBe("active");
    }

    const appSrc = readFileSync(resolve(REPO_ROOT, "src/App.tsx"), "utf8");
    expect(appSrc).toContain('activeView === "passengers"');
    expect(appSrc).toContain("<PassengersPage />");
  });

  it("aggregates active Source & Return needs minus ship hold, excludes Delivery, and anchors on primary turn-in system", () => {
    const missions: MissionRecord[] = [
      // Source & Return #1: 400t Silver, 100t already delivered -> 300t rem
      makeMission({
        missionId: "sr-1",
        name: "Mission_CollectWing_Boom",
        localisedName: "Industry needs 400 units of Silver",
        destinationSystem: "HIP 88536",
        commodity: "$Silver_Name;",
        commodityCount: 400,
        cargoTotal: 400,
        cargoDelivered: 100,
        reward: 35_000_000,
      }),
      // Source & Return #2: 200t Silver -> combined 500t rem, minus 150t in hold = 350t net
      makeMission({
        missionId: "sr-2",
        name: "Mission_Collect_Boom",
        localisedName: "Source and return 200 units of Silver",
        destinationSystem: "HIP 88536",
        commodity: "$Silver_Name;",
        commodityCount: 200,
        cargoTotal: 200,
        cargoDelivered: 0,
        reward: 15_000_000,
      }),
      // Source & Return #3: 100t Gold, completely covered by 120t in hold -> 0t net
      makeMission({
        missionId: "sr-3",
        name: "Mission_Collect",
        localisedName: "Source and return 100 units of Gold",
        destinationSystem: "HIP 88323",
        commodity: "$Gold_Name;",
        commodityCount: 100,
        cargoTotal: 100,
        cargoDelivered: 0,
        reward: 12_000_000,
      }),
      // Delivery mission: must be excluded (depot supplies cargo)
      makeMission({
        missionId: "del-1",
        name: "Mission_DeliveryWing_CivilWar",
        destinationSystem: "Belevnis",
        commodity: "$NonLethalWeapons_Name;",
        cargoTotal: 5000,
        cargoDelivered: 0,
        reward: 14_000_000,
      }),
    ];

    const hold = new Map<string, number>([
      ["silver", 150],
      ["gold", 120],
    ]);

    const basket = buildActiveMissionSourcingBasket(missions, hold);
    expect(basket.primaryTurnInSystem).toBe("HIP 88536");
    expect(basket.coveredByHoldCount).toBe(1);
    expect(basket.totalNetTons).toBe(350);
    expect(basket.deficitsForDrawer).toHaveLength(1);
    expect(basket.deficitsForDrawer[0]).toEqual({
      name: "Silver",
      deficit: 350,
      rewardCredits: 50_000_000,
      missionCount: 2,
    });
  });
});
