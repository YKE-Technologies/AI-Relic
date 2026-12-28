import { describe, expect, it } from "vitest";
import {
  backgroundComputeAllowed,
  classifyGameActivity,
  decideComputeMode,
  defaultThreadCap,
  idleRestartAllowed,
  isCancelledQueryError,
  resolveThreadCap,
  shouldIdleUnload,
  shouldQuerySidecar,
  sidecarDisplayLabel,
  sidecarDisplayState,
  voiceRestartAllowed,
  shouldTeardownVoice,
  DEFAULT_IDLE_UNLOAD_MINUTES,
  DEFAULT_VRAM_FLOOR_MIB,
} from "../ai/resourceBudget";

describe("Plan 29 thread cap", () => {
  it("leaves at least half the logical cores (minimum 2) for the game", () => {
    expect(defaultThreadCap(1)).toBe(1);
    expect(defaultThreadCap(2)).toBe(1);
    expect(defaultThreadCap(4)).toBe(2);
    expect(defaultThreadCap(8)).toBe(4);
    expect(defaultThreadCap(16)).toBe(8);
  });

  it("treats null/0 override as auto and clamps overrides to the core count", () => {
    expect(resolveThreadCap(8, null)).toBe(4);
    expect(resolveThreadCap(8, 0)).toBe(4);
    expect(resolveThreadCap(8, 2)).toBe(2);
    expect(resolveThreadCap(8, 64)).toBe(8);
  });
});

describe("Plan 29 idle unload and Zero-AI restart guard", () => {
  const base = {
    enabled: true,
    running: true,
    starting: false,
    inFlightQueries: 0,
    idleUnloadMinutes: DEFAULT_IDLE_UNLOAD_MINUTES,
    idleSeconds: 601,
  };

  it("defaults to a 10 minute idle period and 2048 MiB VRAM floor", () => {
    expect(DEFAULT_IDLE_UNLOAD_MINUTES).toBe(10);
    expect(DEFAULT_VRAM_FLOOR_MIB).toBe(2048);
  });

  it("unloads only when enabled, running, idle, and not mid-reply", () => {
    expect(shouldIdleUnload(base)).toBe(true);
    expect(shouldIdleUnload({ ...base, enabled: false })).toBe(false);
    expect(shouldIdleUnload({ ...base, inFlightQueries: 1 })).toBe(false);
    expect(shouldIdleUnload({ ...base, starting: true })).toBe(false);
    expect(shouldIdleUnload({ ...base, idleUnloadMinutes: 0 })).toBe(false);
    expect(shouldIdleUnload({ ...base, idleSeconds: 30 })).toBe(false);
  });

  it("never restarts after idle unload while Zero-AI Mode is off or after manual Stop", () => {
    expect(idleRestartAllowed(true, true, false, false)).toBe(true);
    expect(idleRestartAllowed(false, true, false, false)).toBe(false);
    expect(idleRestartAllowed(true, true, true, false)).toBe(false);
    expect(shouldQuerySidecar({ enabled: false, running: false, idleUnloaded: true })).toBe(false);
    expect(shouldQuerySidecar({ enabled: true, running: false, idleUnloaded: true })).toBe(true);
    expect(
      shouldQuerySidecar({ enabled: true, running: false, idleUnloaded: true, manuallyStopped: true })
    ).toBe(false);
    expect(shouldQuerySidecar({ enabled: true, running: false })).toBe(false);
  });

  it("distinguishes unloaded (idle) from stopped", () => {
    expect(sidecarDisplayState({ enabled: true, running: false, idleUnloaded: true })).toBe("unloaded_idle");
    expect(sidecarDisplayState({ enabled: true, running: false, manuallyStopped: true })).toBe("stopped");
    expect(sidecarDisplayState({ enabled: false, running: false })).toBe("off");
    expect(sidecarDisplayLabel("unloaded_idle")).toContain("UNLOADED (IDLE)");
  });
});

describe("Plan 29 in-game VRAM headroom and throttle decisions", () => {
  it("falls back to CPU when free VRAM is below the floor while Elite is running", () => {
    expect(decideComputeMode("vulkan", true, 1024).effectiveMode).toBe("cpu");
    expect(decideComputeMode("vulkan", true, null).effectiveMode).toBe("cpu");
    expect(decideComputeMode("vulkan", true, 4096).effectiveMode).toBe("vulkan");
    expect(decideComputeMode("vulkan", false, null).effectiveMode).toBe("vulkan");
    expect(decideComputeMode("cpu", true, 8000).effectiveMode).toBe("cpu");
  });

  it("classifies game activity and defers background compute while active or in combat", () => {
    expect(classifyGameActivity(false, 0)).toBe("closed");
    expect(classifyGameActivity(true, 1)).toBe("docked");
    expect(classifyGameActivity(true, 1 << 22)).toBe("combat");
    expect(classifyGameActivity(true, 0)).toBe("active");
    expect(classifyGameActivity(true, null, "docked")).toBe("docked");

    expect(backgroundComputeAllowed(true, "closed", false)).toBe(true);
    expect(backgroundComputeAllowed(true, "docked", false)).toBe(true);
    expect(backgroundComputeAllowed(true, "active", false)).toBe(false);
    expect(backgroundComputeAllowed(true, "combat", false)).toBe(false);
    expect(backgroundComputeAllowed(false, "docked", false)).toBe(false);
    expect(backgroundComputeAllowed(true, "docked", true)).toBe(false);
  });

  it("tears down voice when Nadir is disabled or memory is pressured", () => {
    expect(shouldTeardownVoice(false, false)).toBe(true);
    expect(shouldTeardownVoice(true, true)).toBe(true);
    expect(voiceRestartAllowed(true, false)).toBe(true);
    expect(voiceRestartAllowed(false, false)).toBe(false);
  });

  it("recognizes a cancelled query", () => {
    expect(isCancelledQueryError("Nadir query cancelled by commander.")).toBe(true);
    expect(isCancelledQueryError(new Error("local sidecar unreachable"))).toBe(false);
  });
});
