import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isMissionSharedWithSquadron,
  splitMissionsForTab,
} from "../MissionsPage";
import {
  KNOWN_PAGE_SUB_TABS,
  VALID_NAV_SECTIONS,
} from "../../../lib/bridge/controlBridge";
import type { MissionRecord } from "../../../lib/types";

const REPO_ROOT = resolve(__dirname, "../../../..");

function makeMission(overrides: Partial<MissionRecord>): MissionRecord {
  return {
    missionId: "1001",
    name: "Mission_Courier",
    localisedName: "Data Delivery",
    faction: "YKE Technologies",
    wing: false,
    status: "complete",
    effects: [],
    ...overrides,
  };
}

describe("Plan 76: Dedicated Missions Tab", () => {
  it("registers missions and passengers in VALID_NAV_SECTIONS and KNOWN_PAGE_SUB_TABS", () => {
    expect(VALID_NAV_SECTIONS).toContain("missions");
    expect(VALID_NAV_SECTIONS).toContain("passengers");
    expect(KNOWN_PAGE_SUB_TABS.missions).toEqual(["active", "history", "bgs"]);
  });

  it("splits passenger missions (flag=true) into the Passengers sub-tab and keeps false/null on Missions", () => {
    const sample = [
      makeMission({ missionId: "1", passengerMission: true }),
      makeMission({ missionId: "2", passengerMission: false }),
      makeMission({ missionId: "3", passengerMission: null }),
      makeMission({ missionId: "4" }),
    ];
    expect(splitMissionsForTab(sample, "passengers").map((m) => m.missionId)).toEqual(["1"]);
    expect(splitMissionsForTab(sample, "missions").map((m) => m.missionId)).toEqual([
      "2",
      "3",
      "4",
    ]);
  });

  it("treats a mission as shared with squadron only when master AND per-mission flags are both true", () => {
    expect(isMissionSharedWithSquadron(false, false)).toBe(false);
    expect(isMissionSharedWithSquadron(false, true)).toBe(false);
    expect(isMissionSharedWithSquadron(true, false)).toBe(false);
    expect(isMissionSharedWithSquadron(true, null)).toBe(false);
    expect(isMissionSharedWithSquadron(true, true)).toBe(true);
  });

  it("moves MissionInfluencePanel off FactionsPage and into MissionsPage with active-on-top, 7d history default, and Factions roster links", () => {
    const factionsSrc = readFileSync(
      resolve(REPO_ROOT, "src/components/bgs/FactionsPage.tsx"),
      "utf8"
    );
    const missionsSrc = readFileSync(
      resolve(REPO_ROOT, "src/components/missions/MissionsPage.tsx"),
      "utf8"
    );
    const navRailSrc = readFileSync(
      resolve(REPO_ROOT, "src/components/shell/NavRail.tsx"),
      "utf8"
    );

    expect(factionsSrc).not.toContain("<MissionInfluencePanel");
    expect(factionsSrc).toContain('setActiveView("missions")');

    expect(missionsSrc).toContain("<MissionInfluencePanel");
    expect(missionsSrc).toContain('useState<MissionLedgerWindow>("7d")');
    expect(missionsSrc).toContain('applyPageSubTab("factions", "roster")');
    expect(missionsSrc).toContain('setActiveView("factions")');
    expect(missionsSrc).toContain("No active missions.");
    expect(missionsSrc).toContain("No missions in this period.");

    // Plan 81 + Plan 93 + Plan 94: Operations holds Missions, Passengers, Trade, Commodities, Mining, Engineering;
    // Lore Archive is its own dedicated NavRail category with Galactic Wiki, GalNet, Corporations, etc.
    expect(navRailSrc).toContain('label: "Trailblazers"');
    expect(navRailSrc).toContain('label: "Operations"');
    expect(navRailSrc).toContain('{ id: "missions", label: "Missions"');
    expect(navRailSrc).toContain('{ id: "passengers", label: "Passengers"');
    expect(navRailSrc).toContain('{ id: "commodities", label: "Commodities"');
    const loreArchiveIdx = navRailSrc.indexOf('label: "Lore Archive"');
    const wikiIdx = navRailSrc.indexOf('{ id: "wiki", label: "Galactic Wiki"');
    expect(loreArchiveIdx).toBeGreaterThan(-1);
    expect(wikiIdx).toBeGreaterThan(loreArchiveIdx);
  });
});
