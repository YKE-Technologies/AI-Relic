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
  clampDevWidgetPosition,
  DevFloatingWidget,
  extractStemFromPath,
  fromDevWidgetAnchor,
  runDevUiSnapshotCapture,
  toDevWidgetAnchor,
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

  it("embeds activeView and attached userNotes inside the screenshot sidecar JSON", async () => {
    ipcMocks.captureUiReviewSnapshot.mockResolvedValueOnce(
      "C:\\Users\\YTEC\\Projects\\AI-Relic\\ui-captures\\hauling_20261230.png"
    );

    const res = await runDevUiSnapshotCapture({
      inTauri: true,
      activeView: "hauling",
      xrayOn: false,
      userNotes: "  Tighten depot progress column spacing  ",
      openAnnotatorAfter: false,
      delayMs: 0,
    });

    expect(res.stem).toBe("hauling_20261230");
    const [, rawJson] = ipcMocks.captureUiReviewSnapshot.mock.calls[0] as [string, string];
    const parsed = JSON.parse(rawJson) as { activeView?: string; userNotes?: string; annotations?: unknown[] };
    expect(parsed.activeView).toBe("hauling");
    expect(parsed.userNotes).toBe("Tighten depot progress column spacing");
    expect(parsed.annotations).toEqual([]);
    expect(
      useToastStore.getState().visible.some((t) => t.title === "Screenshot & Note Saved")
    ).toBe(true);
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

  it("clamps and re-projects DevFloatingWidget cleanly across different monitor viewports and DPI scales", () => {
    const pill = { width: 144, height: 34 };
    const monitor1 = { width: 2560, height: 1440 };
    const monitor2 = { width: 1280, height: 720 };

    // Widget parked near bottom-right on 1440p primary monitor
    const parked = { x: 2408, y: 1394 };
    const anchor = toDevWidgetAnchor(parked, monitor1, pill);
    expect(anchor.rx).toBe(1);
    expect(anchor.ry).toBe(1);

    // Dragging the app to a smaller/scaled second monitor keeps it strictly inside bounds
    const onMonitor2 = fromDevWidgetAnchor(anchor, monitor2, pill);
    expect(onMonitor2.x).toBe(1280 - 144 - 8);
    expect(onMonitor2.y).toBe(720 - 34 - 12);

    // Dragging back to monitor 1 restores the exact parked position
    const backOnMonitor1 = fromDevWidgetAnchor(anchor, monitor1, pill);
    expect(backOnMonitor1).toEqual(parked);

    // Legacy raw pixel coords saved from a larger monitor are clamped into a smaller viewport
    const clampedLegacy = clampDevWidgetPosition({ x: 2400, y: 1380 }, monitor2, pill);
    expect(clampedLegacy.x).toBeLessThanOrEqual(monitor2.width - pill.width - 8);
    expect(clampedLegacy.y).toBeLessThanOrEqual(monitor2.height - pill.height - 12);
    expect(clampedLegacy.x).toBeGreaterThanOrEqual(8);
    expect(clampedLegacy.y).toBeGreaterThanOrEqual(48);
  });
});
