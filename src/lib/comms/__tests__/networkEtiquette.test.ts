import { describe, expect, it } from "vitest";
import {
  computeJitteredDelayMs,
  shouldRunBackgroundNetworkTick,
} from "../networkEtiquette";

describe("Network Etiquette timer helpers", () => {
  it("applies bounded symmetric jitter around base delay", () => {
    expect(computeJitteredDelayMs(10_000, 0.2, () => 0)).toBe(8_000);
    expect(computeJitteredDelayMs(10_000, 0.2, () => 0.5)).toBe(10_000);
    expect(computeJitteredDelayMs(10_000, 0.2, () => 1)).toBe(12_000);
    // Floor prevents sub-50ms hot loops
    expect(computeJitteredDelayMs(10, 0.5, () => 0)).toBe(50);
  });

  it("blocks ticks offline and slows hidden-window ticks by hiddenMultiplier", () => {
    expect(
      shouldRunBackgroundNetworkTick({
        online: false,
        visibilityState: "visible",
        tickCount: 4,
      })
    ).toBe(false);

    expect(
      shouldRunBackgroundNetworkTick({
        online: true,
        visibilityState: "visible",
        tickCount: 1,
      })
    ).toBe(true);

    expect(
      shouldRunBackgroundNetworkTick({
        online: true,
        visibilityState: "hidden",
        tickCount: 1,
        hiddenMultiplier: 4,
      })
    ).toBe(false);

    expect(
      shouldRunBackgroundNetworkTick({
        online: true,
        visibilityState: "hidden",
        tickCount: 4,
        hiddenMultiplier: 4,
      })
    ).toBe(true);
  });
});
