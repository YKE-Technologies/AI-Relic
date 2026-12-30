import { describe, expect, it } from "vitest";
import {
  buildSquadronPresenceIndex,
  formatPresenceModeLabel,
  normalizeCmdrKey,
} from "../presenceIndex";
import {
  classifyWmmMission,
  evaluateWmmReadiness,
  formatCreditsCompact,
  formatWmmShareCardText,
} from "../../missions/wmmReadiness";
import type {
  ManagedSystem,
  MissionRecord,
  PilotKinematicAnchor,
  UserProfile,
} from "../../types";

function makeProfile(overrides: Partial<UserProfile>): UserProfile {
  return {
    userId: "user-1",
    authProvider: "discord_ytec",
    cmdrName: "Argent",
    handle: "argent",
    squadronTitle: "Director",
    timezone: "UTC",
    bio: "",
    avatarDataUrl: null,
    encryptionPubkey: null,
    discordHandle: null,
    role: "architect",
    approved: true,
    shipCargoCapacity: 1040,
    defaultPadSize: "L",
    defaultSourcingLy: 45,
    homeCarrierMarketId: null,
    pinnedCommodities: [],
    totalDeliveredTons: 0,
    updatedAt: "2026-12-29T05:00:00Z",
    ...overrides,
  };
}

function makeAnchor(overrides: Partial<PilotKinematicAnchor>): PilotKinematicAnchor {
  return {
    userId: "user-1",
    cmdrName: "Argent",
    handle: "argent",
    shipType: "Panther Clipper Mk II",
    isSelf: false,
    systemAddress: 560182888811,
    inHip88323: true,
    mode: "docked",
    confidence: "exact",
    originBodyId: 1,
    originStationName: "YTEC Orbital",
    destBodyId: null,
    destName: null,
    departedAtUtc: 0,
    scoActive: false,
    fuelBurnRateTps: 0,
    latLonAlt: null,
    paceFactor: 1.0,
    privacyMode: "live_telemetry",
    updatedAt: "2026-12-29T05:05:00Z",
    ...overrides,
  };
}

function makeMission(overrides: Partial<MissionRecord>): MissionRecord {
  return {
    missionId: "1",
    name: "Mission_Mining_Expansion",
    localisedName: "Mining rush for 750 units of Bertrandite",
    faction: "YKE Technologies",
    targetFaction: null,
    influence: "++",
    reputation: "+++",
    destinationSystem: "HIP 88323",
    destinationStation: "YTEC Foundry",
    commodity: "$Bertrandite_Name;",
    commodityCount: 750,
    reward: 50_000_000,
    wing: true,
    status: "active",
    originSystem: "HIP 88323",
    effects: [],
    ...overrides,
  };
}

describe("Plan 80: Squadron Presence Index", () => {
  it("normalizes CMDR keys and resolves multi-system online presence & active wing", () => {
    const nowMs = Date.parse("2026-12-29T05:07:00Z");
    const managedSystems: ManagedSystem[] = [
      {
        systemAddress: 560182888811,
        name: "HIP 88323",
        starPosLy: [-253.4, 138.1, 47.3],
        overseenFaction: "YKE Technologies",
        isHome: true,
        hydrated: true,
        bodyCount: 38,
        adoptedAt: "2026-12-28T00:00:00Z",
      },
      {
        systemAddress: 628902365547,
        name: "HIP 88536",
        starPosLy: [-249.1, 133.5, 52.0],
        overseenFaction: "Xenological Protection Agency",
        isHome: false,
        hydrated: true,
        bodyCount: 25,
        adoptedAt: "2026-12-28T00:00:00Z",
      },
    ];

    const idx = buildSquadronPresenceIndex({
      roster: [
        makeProfile({ userId: "u-self", cmdrName: "Dylan" }),
        makeProfile({ userId: "u-arg", cmdrName: "Argent" }),
        makeProfile({ userId: "u-stale", cmdrName: "Vesper" }),
      ],
      activeProfile: makeProfile({ userId: "u-self", cmdrName: "Dylan" }),
      remoteAnchors: [
        makeAnchor({
          userId: "u-arg",
          cmdrName: "Argent",
          systemAddress: 628902365547,
          inHip88323: false,
          mode: "supercruise_transit",
          destName: "XPA Depot",
          updatedAt: "2026-12-29T05:05:30Z",
        }),
        makeAnchor({
          userId: "u-stale",
          cmdrName: "Vesper",
          systemAddress: 560182888811,
          updatedAt: "2026-12-29T04:00:00Z", // stale (> 5 min)
        }),
      ],
      managedSystems,
      activeWing: {
        inWing: true,
        members: ["CMDR Argent", "Outsider"],
        pendingInvites: [],
        updatedAt: "2026-12-29T05:06:00Z",
      },
      nowMs,
    });

    expect(normalizeCmdrKey("  CMDR   Argent ")).toBe("argent");
    expect(idx.onlinePilots).toHaveLength(1);
    expect(idx.onlinePilots[0].cmdrName).toBe("Argent");
    expect(idx.onlinePilots[0].systemName).toBe("HIP 88536");
    expect(idx.onlinePilots[0].isInWing).toBe(true);
    expect(idx.onlinePilots[0].locationDetail).toBe("SC -> XPA Depot");
    expect(idx.pilotsInSystem(628902365547)).toHaveLength(1);
    expect(idx.pilotsInSystem(560182888811)).toHaveLength(0);
    expect(idx.inWing).toBe(true);
    expect(idx.wingMembers[0].matched?.userId).toBe("u-arg");
    expect(idx.wingMembers[1].matched).toBeNull();
    expect(formatPresenceModeLabel("supercruise_transit")).toBe("Supercruise");
  });
});

describe("Plan 80: WMM Wing-Share Readiness", () => {
  it("classifies buyable WMM missions vs Bromellite/Indium/Source-and-Return traps and computes 4-CMDR share", () => {
    const missions: MissionRecord[] = [
      makeMission({
        missionId: "1",
        commodity: "$Bertrandite_Name;",
        commodityCount: 800,
        reward: 50_000_000,
      }),
      makeMission({
        missionId: "2",
        commodity: "$Gold_Name;",
        commodityCount: 200,
        reward: 45_000_000,
      }),
      makeMission({
        missionId: "3",
        commodity: "$Bromellite_Name;",
        localisedName: "Mine 120 units of Bromellite",
        commodityCount: 120,
        reward: 35_000_000,
      }),
      makeMission({
        missionId: "4",
        name: "Mission_Collect_Wing",
        localisedName: "Industry needs 400 units of Silver",
        commodity: "$Silver_Name;",
        commodityCount: 400,
        reward: 25_000_000,
      }),
      makeMission({
        missionId: "5",
        wing: false,
        commodity: "$Indite_Name;",
        commodityCount: 600,
        reward: 40_000_000,
      }),
    ];

    expect(classifyWmmMission(missions[0])).toBe("wmm_buyable");
    expect(classifyWmmMission(missions[2])).toBe("wmm_trap_commodity");
    expect(classifyWmmMission(missions[3])).toBe("wmm_trap_source_return");
    expect(classifyWmmMission(missions[4])).toBe("solo");

    const readiness = evaluateWmmReadiness(missions);
    expect(readiness.totalActiveWingMissions).toBe(4);
    expect(readiness.validWmmCount).toBe(2);
    expect(readiness.shareableRewardCredits).toBe(95_000_000);
    expect(readiness.projectedFourPilotShareCredits).toBe(380_000_000);
    expect(readiness.totalCommodityTons).toBe(1000);
    expect(readiness.warnings).toHaveLength(2);
    expect(formatCreditsCompact(380_000_000)).toBe("380.0M Cr");
    expect(formatCreditsCompact(3_500_000_000)).toBe("3.50B Cr");

    const card = formatWmmShareCardText(readiness, "Dylan", "HIP 88323");
    expect(card).toContain("[WMM SHARE] CMDR Dylan: 2/20");
    expect(card).toContain("800t Bertrandite");
    expect(card).toContain("[JUMP:missions]");
  });
});
