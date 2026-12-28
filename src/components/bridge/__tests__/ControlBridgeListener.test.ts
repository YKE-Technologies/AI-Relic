import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearSubTabRegistryForTests,
  registerPageSubTab,
  subscribeCaptureHide,
} from "../../../lib/bridge/controlBridge";
import { useAppStore } from "../../../store/appStore";

const ipcMocks = vi.hoisted(() => ({
  getControlBridgeStatus: vi.fn(),
  isTauriRuntime: vi.fn(() => true),
  replyControlBridgeRequest: vi.fn(async () => {}),
  subscribeControlBridgeFinishCapture: vi.fn(),
  subscribeControlBridgeRequest: vi.fn(),
  subscribeControlBridgeStatus: vi.fn(),
}));

vi.mock("../../../lib/ipc", () => ipcMocks);

import {
  ControlBridgeListener,
  dispatchControlBridgeRequest,
  isViewFallbackMounted,
  startControlBridgeSubscriptions,
  waitForSettle,
} from "../ControlBridgeListener";

const originalDocument = globalThis.document;

function setMockDocumentFallback(mounted: boolean) {
  (globalThis as unknown as { document: unknown }).document = {
    documentElement: {
      scrollWidth: 1920,
      scrollHeight: 1080,
      clientWidth: 1920,
      clientHeight: 1080,
    },
    querySelector: (selector: string) =>
      mounted && selector === '[data-view-fallback="true"]' ? { dataset: { viewFallback: "true" } } : null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearSubTabRegistryForTests();
  useAppStore.setState({
    activeView: "dashboard",
    settingsOpen: false,
    settingsTab: "appearance",
    selectedBodyId: null,
    aiCoreStatus: null,
    snapshot: null,
    systemTransition: {
      ...useAppStore.getState().systemTransition,
      phase: "idle",
      error: null,
    },
  });
  setMockDocumentFallback(false);
});

afterEach(() => {
  clearSubTabRegistryForTests();
  (globalThis as unknown as { document: unknown }).document = originalDocument;
});

describe("Plan 56 M56.2 — ControlBridgeListener component & request dispatch", () => {
  it("renders headless (empty static markup)", () => {
    expect(renderToStaticMarkup(createElement(ControlBridgeListener))).toBe("");
  });

  it("subscribes to request & finish-capture events, dispatches with requestId ack, and cleans up on unmount", async () => {
    const handlers: {
      req?: (req: { requestId: string; kind: string; args?: Record<string, unknown> }) => void;
      finish?: (payload: unknown) => void;
    } = {};
    const unsubReq = vi.fn();
    const unsubFinish = vi.fn();

    ipcMocks.subscribeControlBridgeRequest.mockImplementation(async (cb) => {
      handlers.req = cb;
      return unsubReq;
    });
    ipcMocks.subscribeControlBridgeFinishCapture.mockImplementation(async (cb) => {
      handlers.finish = cb;
      return unsubFinish;
    });

    const hideEvents: boolean[] = [];
    const unsubHide = subscribeCaptureHide((h) => hideEvents.push(h));

    const cleanup = startControlBridgeSubscriptions();
    await Promise.resolve();

    expect(ipcMocks.subscribeControlBridgeRequest).toHaveBeenCalledTimes(1);
    expect(ipcMocks.subscribeControlBridgeFinishCapture).toHaveBeenCalledTimes(1);

    // Emit get_ui_state request through subscription
    handlers.req?.({ requestId: "req-1", kind: "get_ui_state", args: {} });
    await new Promise((r) => setTimeout(r, 15));

    expect(ipcMocks.replyControlBridgeRequest).toHaveBeenCalledWith(
      "req-1",
      true,
      expect.objectContaining({ activeView: "dashboard", settingsOpen: false })
    );

    // Finish capture clears hide flag
    handlers.finish?.({});
    expect(hideEvents).toContain(false);

    // Cleanup unsubscribes both listeners and resets capture hide
    cleanup();
    expect(unsubReq).toHaveBeenCalledTimes(1);
    expect(unsubFinish).toHaveBeenCalledTimes(1);
    unsubHide();
  });

  it("dispatches navigate_view with sub-tab and replies with settled result", async () => {
    let currentTab = "active";
    const unregister = registerPageSubTab(
      "mining",
      ["active", "sites", "materials", "engineering"],
      () => currentTab,
      (next) => {
        currentTab = next;
      }
    );

    await dispatchControlBridgeRequest({
      requestId: "req-nav-1",
      kind: "navigate_view",
      args: { view: "mining", subTab: "engineering" },
    });

    expect(useAppStore.getState().activeView).toBe("mining");
    expect(currentTab).toBe("engineering");
    expect(ipcMocks.replyControlBridgeRequest).toHaveBeenCalledWith(
      "req-nav-1",
      true,
      expect.objectContaining({
        requested: "mining",
        activeView: "mining",
        subTab: "engineering",
        settled: true,
      })
    );
    unregister();
  });

  it("replies with ok=false on invalid view or unsupported request kind", async () => {
    await dispatchControlBridgeRequest({
      requestId: "req-bad-view",
      kind: "navigate_view",
      args: { view: "not_a_real_view" },
    });
    expect(ipcMocks.replyControlBridgeRequest).toHaveBeenCalledWith(
      "req-bad-view",
      false,
      undefined,
      expect.stringContaining("not_a_real_view")
    );

    await dispatchControlBridgeRequest({
      requestId: "req-bad-kind",
      kind: "bogus_kind",
      args: {},
    });
    expect(ipcMocks.replyControlBridgeRequest).toHaveBeenCalledWith(
      "req-bad-kind",
      false,
      undefined,
      expect.stringContaining("Unsupported control-bridge request kind")
    );
  });
});

describe("Plan 56 M56.4 — Lazy-view Suspense fallback settle detection", () => {
  it("App.tsx ViewFallback carries data-view-fallback=true marker", () => {
    const appSrc = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    expect(appSrc).toContain('data-view-fallback="true"');
  });

  it("stays unsettled while fallback marker is mounted and settles after it unmounts", async () => {
    setMockDocumentFallback(true);
    expect(isViewFallbackMounted()).toBe(true);

    let resolved: boolean | null = null;
    const p = waitForSettle(null, "galaxy", 600).then((v) => {
      resolved = v;
      return v;
    });

    await new Promise((r) => setTimeout(r, 90));
    expect(resolved).toBeNull();

    setMockDocumentFallback(false);
    const settled = await p;
    expect(settled).toBe(true);
  });

  it("returns settled=false when bounded timeout expires with fallback still mounted", async () => {
    setMockDocumentFallback(true);
    const settled = await waitForSettle(null, "roster", 120);
    expect(settled).toBe(false);
  });

  it("settles immediately for eager views when no fallback marker is present", async () => {
    setMockDocumentFallback(false);
    const settled = await waitForSettle(null, "dashboard", 300);
    expect(settled).toBe(true);
  });
});
