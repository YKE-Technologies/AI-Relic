import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../../../store/appStore";
import { useToastStore } from "../../../store/toastStore";

const ipcMocks = vi.hoisted(() => ({
  appendDevNote: vi.fn(async () => {}),
  captureUiReviewSnapshot: vi.fn(),
  clearDevNotes: vi.fn(async () => {}),
  isTauriRuntime: vi.fn(() => true),
  readDevNotes: vi.fn(async () => ""),
}));

vi.mock("../../../lib/ipc", () => ipcMocks);

import {
  DevFloatingWidget,
  extractStemFromPath,
  runDevUiSnapshotCapture,
} from "../DevFloatingWidget";

beforeEach(() => {
  vi.clearAllMocks();
  ipcMocks.isTauriRuntime.mockReturnValue(true);
  useAppStore.setState({ activeView: "dashboard" });
  useToastStore.setState({ visible: [], history: [], unreadCount: 0, recentDedupe: {} });
});

describe("Plan 56 M56.2 — DevFloatingWidget component & capture IPC", () => {
  it("renders floating dev controls with xray-ignore marker", () => {
    const html = renderToStaticMarkup(createElement(DevFloatingWidget));
    expect(html).toContain('data-dev-xray-ignore="true"');
  });

  it("extractStemFromPath strips directory and .png extension cleanly", () => {
    expect(extractStemFromPath("C:\\captures\\2026-12-28_dashboard.png")).toBe(
      "2026-12-28_dashboard"
    );
    expect(extractStemFromPath("/tmp/galaxy.PNG")).toBe("galaxy");
    expect(extractStemFromPath("not_a_png.jpg")).toBeNull();
    expect(extractStemFromPath(null)).toBeNull();
  });

  it("skips capture IPC when not running inside Tauri", async () => {
    const res = await runDevUiSnapshotCapture({
      inTauri: false,
      activeView: "galaxy",
      xrayOn: false,
      delayMs: 0,
    });
    expect(res).toEqual({ saved: null, stem: null, error: null });
    expect(ipcMocks.captureUiReviewSnapshot).not.toHaveBeenCalled();
  });

  it("triggers captureUiReviewSnapshot IPC and pushes success toast on capture", async () => {
    ipcMocks.captureUiReviewSnapshot.mockResolvedValueOnce(
      "C:\\Users\\YTEC\\Projects\\AI-Relic\\ui-captures\\snap_mining.png"
    );

    const res = await runDevUiSnapshotCapture({
      inTauri: true,
      activeView: "mining",
      xrayOn: false,
      openAnnotatorAfter: false,
      delayMs: 0,
    });

    expect(ipcMocks.captureUiReviewSnapshot).toHaveBeenCalledWith(
      "mining",
      expect.any(String)
    );
    expect(res.error).toBeNull();
    expect(res.stem).toBe("snap_mining");
    expect(useToastStore.getState().visible.some((t) => t.title === "UI Snapshot Saved")).toBe(true);
  });

  it("handles capture IPC errors cleanly without throwing or pushing success toast", async () => {
    ipcMocks.captureUiReviewSnapshot.mockRejectedValueOnce(new Error("WebView capture failed"));

    const res = await runDevUiSnapshotCapture({
      inTauri: true,
      activeView: "galaxy",
      xrayOn: false,
      delayMs: 0,
    });

    expect(res.saved).toBeNull();
    expect(res.stem).toBeNull();
    expect(res.error).toContain("WebView capture failed");
    expect(useToastStore.getState().visible).toHaveLength(0);
  });
});
