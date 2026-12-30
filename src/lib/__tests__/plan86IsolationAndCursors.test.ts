import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, beforeEach } from "vitest";
import { resolveBuildFlags } from "../buildFlags";
import {
  AGENT_CURSOR_TTL_MS,
  clearAgentCursors,
  getActiveAgentCursors,
  pruneExpiredAgentCursors,
  setAgentCursorsHiddenForCapture,
  areAgentCursorsHiddenForCapture,
  updateAgentCursor,
} from "../bridge/agentCursorStore";
import {
  COCKPIT_CURSOR_PRESETS,
  normalizeCockpitCursorStyle,
  resolveEffectiveCursorMode,
} from "../cursors/cockpitCursors";
import {
  applyViewFilter,
  collectViewTelemetry,
  registerViewFilterHandler,
  registerViewTelemetry,
} from "../bridge/viewTelemetry";

const src = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("Plan 86 M86.1 — Compile-time AI & Bridge Release Isolation", () => {
  it("excludes both AI Core and Control Bridge in main production release builds", () => {
    const main = resolveBuildFlags({ DEV: false, MODE: "production" });
    expect(main.aiCoreBuild).toBe(false);
    expect(main.devBridgeBuild).toBe(false);
    expect(main.profile).toBe("main");
  });

  it("enables Bridge v2 automatically in dev builds while keeping AI Core isolated", () => {
    const dev = resolveBuildFlags({ DEV: true, MODE: "development" });
    expect(dev.aiCoreBuild).toBe(false);
    expect(dev.devBridgeBuild).toBe(true);
    expect(dev.profile).toBe("dev");
  });

  it("enables both AI Core and Bridge v2 only in explicit lab builds", () => {
    const lab = resolveBuildFlags({
      DEV: false,
      MODE: "production",
      VITE_ENABLE_AI_CORE: "true",
      VITE_ENABLE_DEV_BRIDGE: "true",
    });
    expect(lab.aiCoreBuild).toBe(true);
    expect(lab.devBridgeBuild).toBe(true);
    expect(lab.profile).toBe("lab");
  });

  it("gates Rust ai_core and control_bridge modules behind Cargo features", () => {
    const cargo = src("src-tauri/Cargo.toml");
    expect(cargo).toContain("default = []");
    expect(cargo).toContain('lab = ["ai-core", "dev-bridge"]');

    const libRs = src("src-tauri/src/lib.rs");
    expect(libRs).toMatch(/#\[cfg\(feature = "ai-core"\)\]\s*pub mod ai_core;/);
    expect(libRs).toMatch(
      /#\[cfg\(any\(debug_assertions, feature = "dev-bridge"\)\)\]\s*pub mod control_bridge;/
    );
  });
});

describe("Plan 86 M86.2 — Bridge v2 Telemetry, Filters & Multi-Agent Cursors", () => {
  beforeEach(() => {
    clearAgentCursors();
    setAgentCursorsHiddenForCapture(false);
  });

  it("tracks multiple simultaneous agents independently and expires stale cursors", () => {
    updateAgentCursor({ agentId: "antigravity", x: 320, y: 180, action: "CLICK", pulse: true, nowMs: 1000 });
    updateAgentCursor({ agentId: "grok-auditor", label: "Grok", accent: "amber", x: 900, y: 420, action: "HOVER", nowMs: 2500 });

    const active = getActiveAgentCursors();
    expect(active).toHaveLength(2);
    expect(active.find((c) => c.agentId === "antigravity")?.accent).toBe("fusion");
    expect(active.find((c) => c.agentId === "grok-auditor")?.accent).toBe("amber");

    const removed = pruneExpiredAgentCursors(1000 + AGENT_CURSOR_TTL_MS + 100);
    expect(removed).toBe(1);
    expect(getActiveAgentCursors().map((c) => c.agentId)).toEqual(["grok-auditor"]);

    setAgentCursorsHiddenForCapture(true);
    expect(areAgentCursorsHiddenForCapture()).toBe(true);
  });

  it("routes view telemetry and filter patches through the registry", async () => {
    const unregTel = registerViewTelemetry("galaxy", () => ({
      nodeCount: 140,
      colorMode: "factions",
    }));
    const unregFilter = registerViewFilterHandler("galaxy", (patch) => ({
      applied: patch,
    }));

    const tel = collectViewTelemetry("galaxy", false);
    expect(tel.hasCustomProvider).toBe(true);
    expect(tel.hasFilterHandler).toBe(true);
    expect((tel.telemetry as Record<string, unknown>).nodeCount).toBe(140);

    const filt = await applyViewFilter("galaxy", { colorMode: "economy" });
    expect(filt.applied).toBe(true);

    unregTel();
    unregFilter();
  });
});

describe("Plan 86 M86.3 — Main-Build User Cockpit Cursors", () => {
  it("exposes 5 cursor presets and degrades animated halos under Reduced Motion", () => {
    expect(COCKPIT_CURSOR_PRESETS).toHaveLength(5);
    expect(normalizeCockpitCursorStyle("unknown")).toBe("os");
    expect(normalizeCockpitCursorStyle("telemetry-orbital")).toBe("telemetry-orbital");

    const full = resolveEffectiveCursorMode("reticle-animated", "system", false);
    expect(full.useCustomHardwareTip).toBe(true);
    expect(full.animateOverlay).toBe(true);
    expect(full.degradedForReducedMotion).toBe(false);

    const reduced = resolveEffectiveCursorMode("reticle-animated", "reduced", false);
    expect(reduced.useCustomHardwareTip).toBe(true);
    expect(reduced.animateOverlay).toBe(false);
    expect(reduced.degradedForReducedMotion).toBe(true);

    const osPref = resolveEffectiveCursorMode("os", "system", false);
    expect(osPref.useCustomHardwareTip).toBe(false);
    expect(osPref.animateOverlay).toBe(false);
  });
});
