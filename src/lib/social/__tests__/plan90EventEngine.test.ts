import { describe, expect, it } from "vitest";
import {
  computeRoleSlotFill,
  extractExpeditionTrackPoints,
  findMatchingActiveEvents,
  SQUADRON_EVENT_PRESETS,
} from "../eventEngine";
import type { SquadronEventFull } from "../../ipc/events";

function makeEvent(overrides: Partial<SquadronEventFull> = {}): SquadronEventFull {
  return {
    id: "evt-1",
    code: "YTEC-EVT-01",
    title: "Steel Push",
    eventKind: "hauling_convoy",
    division: "trailblazers",
    hostCmdr: "Dylan",
    status: "live",
    stagingSystem: "HIP 88323",
    stagingStation: null,
    stagingCarrier: null,
    commsRoomId: null,
    brief: "Haul steel",
    startsAt: "2027-01-02T12:00:00Z",
    endsAt: null,
    rsvpStatus: "going",
    goingCount: 2,
    tentativeCount: 0,
    initiativeId: null,
    discordNotify: false,
    aarLogId: null,
    modules: [{ moduleId: "hauling", label: "Steel", goalAmount: 5000, unit: "t" }],
    moduleProgress: [
      {
        moduleId: "hauling",
        label: "Steel",
        localProgress: 720,
        remoteProgress: 1000,
        totalProgress: 1720,
        goalAmount: 5000,
        unit: "t",
      },
    ],
    roleSlots: [
      { slotId: "hauler", label: "Haulers", targetCount: 4 },
      { slotId: "carrier", label: "Carrier", targetCount: 1 },
    ],
    waypoints: [],
    signups: [
      {
        eventId: "evt-1",
        userId: "u1",
        cmdrName: "Dylan",
        rsvpStatus: "going",
        roleSlot: "hauler",
        shipName: "Type-9 Heavy",
        updatedAt: "2027-01-02T11:00:00Z",
      },
      {
        eventId: "evt-1",
        userId: "u2",
        cmdrName: "Echo",
        rsvpStatus: "tentative",
        roleSlot: "hauler",
        shipName: "Imperial Cutter",
        updatedAt: "2027-01-02T11:05:00Z",
      },
    ],
    checkins: [],
    createdAt: "2027-01-02T10:00:00Z",
    updatedAt: "2027-01-02T10:00:00Z",
    ...overrides,
  };
}

describe("Plan 90 — Dynamic Cross-Domain Squadron Event Engine", () => {
  it("provides all 7 domain presets covering hauling, mining, engineering, trade, expedition, bgs, roleplay", () => {
    const domains = new Set(SQUADRON_EVENT_PRESETS.flatMap((p) => p.modules.map((m) => m.moduleId)));
    expect(domains.has("hauling")).toBe(true);
    expect(domains.has("mining")).toBe(true);
    expect(domains.has("engineering")).toBe(true);
    expect(domains.has("trade")).toBe(true);
    expect(domains.has("expedition")).toBe(true);
    expect(domains.has("bgs_missions")).toBe(true);
    expect(domains.has("roleplay")).toBe(true);
  });

  it("matches live and imminent (<60m) events for the right domain only", () => {
    const now = Date.parse("2027-01-02T12:00:00Z");
    const liveHaul = makeEvent({ id: "live-haul", status: "live" });
    const imminentHaul = makeEvent({
      id: "soon-haul",
      status: "scheduled",
      startsAt: "2027-01-02T12:45:00Z",
    });
    const farHaul = makeEvent({
      id: "far-haul",
      status: "scheduled",
      startsAt: "2027-01-03T12:00:00Z",
    });
    const doneHaul = makeEvent({ id: "done-haul", status: "completed" });

    const matches = findMatchingActiveEvents(
      [liveHaul, imminentHaul, farHaul, doneHaul],
      "hauling",
      now
    );
    expect(matches.map((m) => m.id)).toEqual(["live-haul", "soon-haul"]);
    expect(findMatchingActiveEvents([liveHaul], "mining", now)).toHaveLength(0);
  });

  it("counts only 'going' signups toward wing role slot fill and extracts ordered expedition tracks", () => {
    const ev = makeEvent({
      waypoints: [
        { seq: 2, label: "WP2", systemName: "California Sector", x: 100, y: -20, z: -300 },
        { seq: 1, label: "WP1", systemName: "HIP 88323", x: 10, y: 5, z: -20 },
        { seq: 3, label: "WP3-NoCoords", systemName: "Unknown" },
      ],
      checkins: [
        { eventId: "evt-1", userId: "u1", waypointSeq: 1, cmdrName: "Dylan", checkedInAt: "2027-01-02T12:10:00Z", source: "journal_jump" },
      ],
    });
    const fill = computeRoleSlotFill(ev);
    expect(fill[0]).toEqual({ slotId: "hauler", label: "Haulers", filled: 1, target: 4 });

    const track = extractExpeditionTrackPoints(ev);
    expect(track.map((p) => p.label)).toEqual(["WP1", "WP2"]);
    expect(track[0].checkins).toBe(1);
  });
});
