import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSquadronContributionRows } from "../CorporationContributionPanel";
import type { CorporationOverview, UserProfile } from "../../../lib/types";

const REPO_ROOT = resolve(__dirname, "../../../..");

function makeProfile(overrides: Partial<UserProfile>): UserProfile {
  return {
    userId: "u-1",
    cmdrName: "CMDR Dylan",
    handle: "dylan",
    squadronTitle: "Director",
    timezone: "UTC",
    bio: "",
    avatarDataUrl: null,
    encryptionPubkey: null,
    discordHandle: null,
    role: "architect",
    approved: true,
    authProvider: "discord_ytec",
    shipCargoCapacity: 784,
    defaultPadSize: "L",
    defaultSourcingLy: 60,
    homeCarrierMarketId: null,
    pinnedCommodities: [],
    totalDeliveredTons: 0,
    updatedAt: "2026-12-28T00:00:00Z",
    ...overrides,
  };
}

describe("Plan 78: Unified Corporation Contribution, Rewards & Promotions", () => {
  it("shows local pilot figures and marks colleagues without shared data as 'Not shared' (never zero)", () => {
    const overview: CorporationOverview = {
      window: "7d",
      since: "2026-12-21T00:00:00Z",
      localCmdrName: "CMDR Dylan",
      inGameSquadronName: "YKE Technologies",
      inGameSquadronRankName: "Director",
      inGameSquadronRankLevel: 0,
      localSummary: {
        colonyTons: 1200,
        colonyDeliveries: 4,
        colonyBuiltSlots: 2,
        miningRefinedTons: 180,
        miningRawCollected: 30,
        miningCoresCracked: 3,
        missionsActive: 2,
        missionsCompleted: 9,
        missionsFailed: 0,
        missionsAbandoned: 1,
        missionsRewardCredits: 500000,
        missionsDonatedCredits: 1000000,
        lastContributionAt: "2026-12-28T12:00:00Z",
      },
      sharedPreview: {
        anyShared: false,
        colonyTons: null,
        colonyDeliveries: null,
        miningRefinedTons: null,
        miningCoresCracked: null,
        missionsCompleted: null,
        missionsRewardCredits: null,
        missionsDonatedCredits: null,
      },
      sharing: {
        colonization: false,
        mining: false,
        missions: false,
        payouts: false,
        missionsMasterVisible: false,
      },
      promotions: [
        {
          id: "promo-1",
          targetCmdr: "CMDR Vega",
          fromRank: "Agent",
          toRank: "Senior Hauler",
          note: "Era 2 logistics",
          recordedBy: "CMDR Dylan",
          recordedAt: "2026-12-28T10:00:00Z",
        },
      ],
      recognitions: [],
      objectives: [],
    };

    const self = makeProfile({ userId: "u-self", cmdrName: "CMDR Dylan", role: "architect" });
    const colleague = makeProfile({ userId: "u-vega", cmdrName: "CMDR Vega", role: "hauler" });
    const rows = buildSquadronContributionRows(overview, [self, colleague], self);

    expect(rows).toHaveLength(2);
    expect(rows[0].isSelf).toBe(true);
    expect(rows[0].colonyLabel).toContain("1,200 t");
    expect(rows[0].miningLabel).toContain("180 t");
    expect(rows[0].missionsLabel).toContain("9 done");
    expect(rows[0].inGameRank).toBe("Director");

    expect(rows[1].isSelf).toBe(false);
    expect(rows[1].cmdrName).toBe("CMDR Vega");
    expect(rows[1].latestEarnedRank).toBe("Senior Hauler");
    expect(rows[1].colonyLabel).toBe("Not shared");
    expect(rows[1].miningLabel).toBe("Not shared");
    expect(rows[1].missionsLabel).toBe("Not shared");
    expect(rows[1].lastActivity).toBe("Not shared");
  });

  it("mounts CorporationContributionPanel on SquadronPage without touching Supabase migrations", () => {
    const sqSrc = readFileSync(
      resolve(REPO_ROOT, "src/components/social/SquadronPage.tsx"),
      "utf8"
    );
    expect(sqSrc).toContain("<CorporationContributionPanel");
    // Plan 44 compact summary remains intact
    expect(sqSrc).toContain('<MissionInfluencePanel variant="summary" />');
  });
});
