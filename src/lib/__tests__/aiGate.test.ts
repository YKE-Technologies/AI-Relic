import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import {
  redirectViewForAiState,
  resolveAiEnabled,
  shouldListAiCoreSettingsTab,
  ZERO_AI_FALLBACK_VIEW,
} from "../ai/zeroAiMode";
import { AiGateView } from "../../components/ai/AiGate";
import { useAppStore } from "../../store/appStore";
import type { AiCoreStatus, NavSection } from "../types";

const src = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

function status(enabled: boolean): AiCoreStatus {
  return {
    enabled,
    running: false,
    starting: false,
    boundEndpoint: null,
    computeMode: "cpu",
    binaryPresent: false,
    modelPresent: false,
    vaultPresent: false,
    binaryVerified: false,
    modelVerified: false,
    lastError: null,
    accountUserId: "local:default",
    pinnedBinarySha256: "",
    pinnedModelSha256: "",
  } as AiCoreStatus;
}

beforeEach(() => {
  useAppStore.setState({ aiCoreStatus: null, snapshot: null, activeView: "dashboard" });
});

describe("Plan 35 M35.1 — Zero-AI Mode flag", () => {
  it("defaults to OFF (Zero-AI Mode) when nothing is known yet", () => {
    expect(resolveAiEnabled({})).toBe(false);
    expect(resolveAiEnabled({ aiCoreStatus: null, snapshot: null })).toBe(false);
  });

  it("prefers the per-account aiCoreStatus flag and falls back to the snapshot flag", () => {
    expect(resolveAiEnabled({ aiCoreStatus: { enabled: true } })).toBe(true);
    expect(resolveAiEnabled({ aiCoreStatus: null, snapshot: { aiCoreEnabled: true } })).toBe(true);
    expect(
      resolveAiEnabled({ aiCoreStatus: { enabled: false }, snapshot: { aiCoreEnabled: true } })
    ).toBe(false);
  });

  it("persists through the existing backend per-account command (no second flag)", () => {
    const ipc = src("src/lib/ipc.ts");
    expect(ipc).toContain('"set_ai_core_enabled"');
    expect(src("src/lib/ai/zeroAiMode.ts")).not.toMatch(/localStorage/);
  });
});

describe("Plan 35 M35.1 — active-tab redirect", () => {
  it("redirects the Nadir tab to a non-AI view while AI is off", () => {
    expect(redirectViewForAiState("relic", false)).toBe(ZERO_AI_FALLBACK_VIEW);
    expect(ZERO_AI_FALLBACK_VIEW).not.toBe("relic");
  });

  it("keeps the Nadir tab when AI is on and never touches other views", () => {
    expect(redirectViewForAiState("relic", true)).toBe("relic");
    for (const v of ["dashboard", "map3d", "construction", "hauling"] as string[]) {
      expect(redirectViewForAiState(v as NavSection, false)).toBe(v);
    }
  });

  it("store redirects a persisted or active Nadir tab when the toggle turns off", () => {
    useAppStore.setState({ aiCoreStatus: status(true), activeView: "relic" });
    expect(useAppStore.getState().activeView).toBe("relic");
    useAppStore.getState().setAiCoreStatus(status(false));
    expect(useAppStore.getState().activeView).toBe(ZERO_AI_FALLBACK_VIEW);
  });

  it("store refuses to open the Nadir tab while Zero-AI Mode is active", () => {
    useAppStore.setState({ aiCoreStatus: status(false), activeView: "construction" });
    useAppStore.getState().setActiveView("relic");
    expect(useAppStore.getState().activeView).toBe(ZERO_AI_FALLBACK_VIEW);
    useAppStore.getState().setAiCoreStatus(status(true));
    useAppStore.getState().setActiveView("relic");
    expect(useAppStore.getState().activeView).toBe("relic");
  });
});

describe("Plan 35 M35.1 — <AiGate>", () => {
  const aiOn = () => {
    const s = useAppStore.getState();
    return resolveAiEnabled({ aiCoreStatus: s.aiCoreStatus, snapshot: s.snapshot });
  };
  const child = createElement("span", { "data-nadir-hook": "1" }, "Nadir (NDR-11)");

  it("renders nothing when AI is disabled (unknown state counts as disabled)", () => {
    expect(renderToStaticMarkup(createElement(AiGateView, { enabled: aiOn() }, child))).toBe("");
    useAppStore.setState({ aiCoreStatus: status(false) });
    expect(renderToStaticMarkup(createElement(AiGateView, { enabled: aiOn() }, child))).toBe("");
  });

  it("renders an optional non-AI fallback when disabled", () => {
    useAppStore.setState({ aiCoreStatus: status(false) });
    const html = renderToStaticMarkup(
      createElement(AiGateView, { enabled: false, fallback: createElement("i", null, "plain") }, child)
    );
    expect(html).toBe("<i>plain</i>");
  });

  it("renders its children when AI is enabled", () => {
    useAppStore.setState({ aiCoreStatus: status(true) });
    const html = renderToStaticMarkup(createElement(AiGateView, { enabled: aiOn() }, child));
    expect(html).toContain("Nadir (NDR-11)");
    expect(html).toContain("data-nadir-hook");
  });
});

describe("Plan 35 M35.1 — release settings tab & gated surfaces", () => {
  it("lists Settings > AI Core in release builds with the master toggle", () => {
    expect(shouldListAiCoreSettingsTab()).toBe(true);
    const settings = src("src/components/settings/SettingsPage.tsx");
    expect(settings).toContain("shouldListAiCoreSettingsTab()");
    expect(settings).not.toMatch(/import\.meta\.env\.DEV\s*\?\s*\[\{ id: "ai"/);
    expect(settings).toContain("Enable Nadir (AI Co-pilot) — This Account");
    expect(settings).toContain("Zero-AI Mode");
  });

  it("routes the existing AI surfaces through AiGate / useAiEnabled", () => {
    expect(src("src/App.tsx")).toMatch(/<AiGate>\s*<RelicChatPage \/>/);
    expect(src("src/components/shell/NavRail.tsx")).toContain("<AiGate>");
    expect(src("src/components/dashboard/DashboardPage.tsx")).toContain("<AiGate>");
    expect(src("src/components/settings/KeybindsPanel.tsx")).toContain("useAiEnabled()");
  });
});
