import { describe, expect, it } from "vitest";
import {
  applyPresenceDiff,
  computeBackoffDelayMs,
  extractPresenceMembers,
} from "../realtime";

describe("Multiplexed Realtime Social Gateway helpers", () => {
  it("merges Phoenix presence_state and presence_diff joins/leaves cleanly", () => {
    const initial = {
      "uid-dylan": {
        metas: [
          {
            phx_ref: "ref-1",
            userId: "uid-dylan",
            cmdrName: "Dylan Duval",
            handle: "dylan_duval",
            shipType: "Panther Clipper",
            systemName: "HIP 88323",
            mode: "docked",
            onlineAt: "2026-12-30T15:00:00Z",
          },
        ],
      },
    };

    const afterJoin = applyPresenceDiff(initial, {
      joins: {
        "uid-test": {
          metas: [
            {
              phx_ref: "ref-2",
              userId: "uid-test",
              cmdrName: "Test",
              handle: null,
              shipType: "Sidewinder",
              systemName: "HIP 88323",
              mode: "normal_space",
              onlineAt: "2026-12-30T15:01:00Z",
            },
          ],
        },
      },
    });

    const online = extractPresenceMembers(afterJoin);
    expect(online).toHaveLength(2);
    expect(online.map((m) => m.cmdrName)).toEqual(["Dylan Duval", "Test"]);

    const afterLeave = applyPresenceDiff(afterJoin, {
      leaves: {
        "uid-test": {
          metas: [{ phx_ref: "ref-2" }],
        },
      },
    });

    const remaining = extractPresenceMembers(afterLeave);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].userId).toBe("uid-dylan");
  });

  it("keeps a multi-device user online when only one device phx_ref leaves", () => {
    const twoDevices = {
      "uid-dylan": {
        metas: [
          {
            phx_ref: "desktop-ref",
            userId: "uid-dylan",
            cmdrName: "Dylan Duval",
            systemName: "HIP 88323",
          },
          {
            phx_ref: "laptop-ref",
            userId: "uid-dylan",
            cmdrName: "Dylan Duval",
            systemName: "HIP 88536",
          },
        ],
      },
    };

    const afterLaptopLeaves = applyPresenceDiff(twoDevices, {
      leaves: {
        "uid-dylan": {
          metas: [{ phx_ref: "laptop-ref" }],
        },
      },
    });

    const members = extractPresenceMembers(afterLaptopLeaves);
    expect(members).toHaveLength(1);
    expect(members[0].systemName).toBe("HIP 88323");
  });

  it("caps reconnect backoff with jitter", () => {
    expect(computeBackoffDelayMs(0, 0)).toBe(2000);
    expect(computeBackoffDelayMs(10, 0)).toBe(30000);
    expect(computeBackoffDelayMs(10, 1)).toBe(37500);
  });

  it("extracts live voice occupancy fields and preserves active voice across multi-device metas (Plan 95 M95.1)", () => {
    const state = {
      "uid-dylan": {
        metas: [
          {
            phx_ref: "desktop-ref",
            userId: "uid-dylan",
            cmdrName: "Dylan Duval",
            voiceRoomId: "squadron-voice-wing",
            voiceMuted: true,
            voiceDeafened: false,
            voiceScreenSharing: true,
          },
          {
            phx_ref: "laptop-ref",
            userId: "uid-dylan",
            cmdrName: "Dylan Duval",
            voiceRoomId: null,
          },
        ],
      },
      "uid-wing": {
        metas: [
          {
            phx_ref: "wing-ref",
            userId: "uid-wing",
            cmdrName: "Wingmate",
          },
        ],
      },
    };

    const members = extractPresenceMembers(state);
    const dylan = members.find((m) => m.userId === "uid-dylan");
    const wing = members.find((m) => m.userId === "uid-wing");
    expect(dylan?.voiceRoomId).toBe("squadron-voice-wing");
    expect(dylan?.voiceMuted).toBe(true);
    expect(dylan?.voiceDeafened).toBe(false);
    expect(dylan?.voiceScreenSharing).toBe(true);
    expect(wing?.voiceRoomId).toBeNull();
    expect(wing?.voiceMuted).toBe(false);
  });
});
