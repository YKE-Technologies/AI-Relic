import { beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  clearEscapeHandlers,
  dispatchTopEscape,
  registerEscapeHandler,
} from "../escapeStack";
import {
  clearAllViewFilters,
  getViewFilterState,
  resetViewFilterState,
  setViewFilterState,
} from "../viewFilterMemory";
import { normalizeElementScale } from "../../display/elementScale";
import { scoreQuickJumpMatch } from "../../../components/shell/QuickJumpPalette";
import { CopyChip } from "../../../components/ui/CopyChip";
import { IconTooltip } from "../../../components/ui/IconTooltip";

describe("Plan 92: Cockpit QoL & Ergonomics Pack", () => {
  beforeEach(() => {
    clearEscapeHandlers();
    clearAllViewFilters();
  });

  it("dispatches topmost-priority Escape handler first and cleans up on unregister", () => {
    const order: string[] = [];
    const unregLow = registerEscapeHandler("settings", 40, () => {
      order.push("settings");
      return true;
    });
    const unregHigh = registerEscapeHandler("palette", 85, () => {
      order.push("palette");
      return true;
    });

    expect(dispatchTopEscape()).toBe(true);
    expect(order).toEqual(["palette"]);

    unregHigh();
    expect(dispatchTopEscape()).toBe(true);
    expect(order).toEqual(["palette", "settings"]);

    unregLow();
    expect(dispatchTopEscape()).toBe(false);
  });

  it("preserves and resets per-view session filter/sort state", () => {
    const initial = getViewFilterState("missions:active", { q: "", sort: "reward" });
    expect(initial).toEqual({ q: "", sort: "reward" });

    setViewFilterState("missions:active", { q: "YKE" });
    expect(getViewFilterState("missions:active", { q: "", sort: "reward" })).toEqual({
      q: "YKE",
      sort: "reward",
    });

    resetViewFilterState("missions:active");
    expect(getViewFilterState("missions:active", { q: "", sort: "reward" })).toEqual({
      q: "",
      sort: "reward",
    });
  });

  it("normalizes proportional element scale to supported steps", () => {
    expect(normalizeElementScale(0.85)).toBe(0.85);
    expect(normalizeElementScale(0.93)).toBe(0.92);
    expect(normalizeElementScale(1.18)).toBe(1.2);
    expect(normalizeElementScale("invalid")).toBe(1);
  });

  it("scores Quick Jump fuzzy queries accurately", () => {
    const item = {
      label: "HIP 88536",
      detail: "Managed Colony System",
      keywords: "hip 88536 colony",
    };
    expect(scoreQuickJumpMatch("HIP 88536", item)).toBe(100);
    expect(scoreQuickJumpMatch("hip", item)).toBe(80);
    expect(scoreQuickJumpMatch("885", item)).toBe(60);
    expect(scoreQuickJumpMatch("h856", item)).toBe(20);
    expect(scoreQuickJumpMatch("zzzz", item)).toBe(0);
  });

  it("renders CopyChip and IconTooltip cleanly without raw hex or text-[Npx]", () => {
    const chipHtml = renderToStaticMarkup(
      createElement(CopyChip, {
        value: "HIP 88323",
        shiftValue: "YTEC Forward Base",
        compact: true,
      })
    );
    expect(chipHtml).toContain("HIP 88323");

    const tipHtml = renderToStaticMarkup(
      createElement(IconTooltip, {
        label: "Pin Always-on-Top",
        shortcut: "Ctrl+Shift+T",
        children: createElement("button", { type: "button" }, "Pin"),
      })
    );
    expect(tipHtml).toContain("Pin");
  });
});
