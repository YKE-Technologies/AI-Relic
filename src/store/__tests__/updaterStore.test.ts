import { beforeEach, describe, expect, it, vi } from "vitest";

const ipcMocks = vi.hoisted(() => ({
  getUpdateChannelState: vi.fn(),
  setUpdateChannel: vi.fn(),
  checkForAppUpdate: vi.fn(),
  installAppUpdate: vi.fn(),
  isTauriRuntime: vi.fn(() => true),
}));

vi.mock("../../lib/ipc", () => ipcMocks);
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
}));

import { useUpdaterStore } from "../updaterStore";

describe("Plan 105: updaterStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUpdaterStore.setState({
      channelState: null,
      checkResult: null,
      checking: false,
      installing: false,
      progress: null,
      installError: null,
      dismissedVersion: null,
      bootChecked: false,
    });
  });

  it("blocks update checks with zero outbound calls when Local-Only Mode is active", async () => {
    ipcMocks.getUpdateChannelState.mockResolvedValue({
      channel: "stable",
      currentVersion: "1.9.0",
      localOnlyMode: true,
      endpoint: "https://github.com/YKE-Technologies/YKE-Network/releases/latest/download/latest.json",
      lastCheckedAt: null,
    });

    const res = await useUpdaterStore.getState().runCheck(false);
    expect(res?.status).toBe("blocked_local_only");
    expect(ipcMocks.checkForAppUpdate).not.toHaveBeenCalled();
  });

  it("surfaces available updates and supports channel switching + banner dismissal", async () => {
    ipcMocks.getUpdateChannelState.mockResolvedValue({
      channel: "stable",
      currentVersion: "1.9.0",
      localOnlyMode: false,
      endpoint: "https://github.com/YKE-Technologies/YKE-Network/releases/latest/download/latest.json",
      lastCheckedAt: null,
    });
    ipcMocks.checkForAppUpdate.mockResolvedValue({
      status: "available",
      channel: "stable",
      currentVersion: "1.9.0",
      availableVersion: "2.0.0",
      body: "Signed release notes",
      date: "2027-01-01",
      message: null,
    });

    const res = await useUpdaterStore.getState().runCheck(true);
    expect(res?.status).toBe("available");
    expect(res?.availableVersion).toBe("2.0.0");

    useUpdaterStore.getState().dismissBanner("2.0.0");
    expect(useUpdaterStore.getState().dismissedVersion).toBe("2.0.0");

    ipcMocks.setUpdateChannel.mockResolvedValue({
      channel: "nightly",
      currentVersion: "1.9.0",
      localOnlyMode: false,
      endpoint: "https://github.com/YKE-Technologies/YKE-Network/releases/download/nightly/latest.json",
      lastCheckedAt: null,
    });
    await useUpdaterStore.getState().switchChannel("nightly");
    expect(useUpdaterStore.getState().channelState?.channel).toBe("nightly");
    expect(useUpdaterStore.getState().checkResult).toBeNull();
  });
});
