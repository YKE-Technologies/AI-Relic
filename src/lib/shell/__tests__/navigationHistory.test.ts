import { beforeEach, describe, expect, it } from "vitest";
import {
  buildPageScrollKey,
  canStepBack,
  canStepForward,
  createNavHistory,
  DEFAULT_NAV_HISTORY_PREFS,
  formatHistoryEntryLabel,
  getPageScrollTop,
  peekBackEntry,
  peekForwardEntry,
  pushNavHistory,
  resetPageScrollMemory,
  resolveMouseHistoryDirection,
  savePageScrollTop,
  stepNavHistoryBack,
  stepNavHistoryForward,
} from "../navigationHistory";

describe("Plan 92 Pillar 1 — Browser-Style Navigation History & Scroll Memory", () => {
  beforeEach(() => {
    resetPageScrollMemory();
  });

  it("pushes, deduplicates consecutive entries, truncates forward branch, and enforces maxEntries cap", () => {
    let h = createNavHistory("dashboard", null, 4);
    expect(canStepBack(h)).toBe(false);
    expect(canStepForward(h)).toBe(false);

    // Consecutive duplicate is ignored
    h = pushNavHistory(h, { view: "dashboard", subTab: null });
    expect(h.entries).toHaveLength(1);

    h = pushNavHistory(h, { view: "missions", subTab: "active" });
    h = pushNavHistory(h, { view: "missions", subTab: "history" });
    h = pushNavHistory(h, { view: "hauling", subTab: null });
    expect(h.entries).toHaveLength(4);
    expect(h.index).toBe(3);

    // Cap of 4 evicts oldest ("dashboard")
    h = pushNavHistory(h, { view: "commodities", subTab: "sourcing" });
    expect(h.entries).toHaveLength(4);
    expect(h.entries[0].view).toBe("missions");
    expect(h.entries[3].view).toBe("commodities");

    // Step back twice: hauling -> missions (history)
    const b1 = stepNavHistoryBack(h);
    expect(b1.target?.view).toBe("hauling");
    const b2 = stepNavHistoryBack(b1.nextState);
    expect(b2.target?.view).toBe("missions");
    expect(b2.target?.subTab).toBe("history");
    expect(canStepForward(b2.nextState)).toBe(true);
    expect(peekForwardEntry(b2.nextState)?.view).toBe("hauling");

    // Stepping forward returns to hauling
    const f1 = stepNavHistoryForward(b2.nextState);
    expect(f1.target?.view).toBe("hauling");

    // Pushing a new destination from the middle truncates forward ("commodities")
    const branched = pushNavHistory(b2.nextState, { view: "trade", subTab: "market" });
    expect(branched.entries.map((e) => e.view)).toEqual(["missions", "missions", "trade"]);
    expect(canStepForward(branched)).toBe(false);
  });

  it("respects pages_only scope by updating subTab in place on the current page", () => {
    let h = createNavHistory("missions", "active");
    h = pushNavHistory(h, { view: "missions", subTab: "history" }, "pages_only");
    expect(h.entries).toHaveLength(1);
    expect(h.entries[0].subTab).toBe("history");

    h = pushNavHistory(h, { view: "hauling", subTab: null }, "pages_only");
    expect(h.entries).toHaveLength(2);
    expect(peekBackEntry(h)?.subTab).toBe("history");
  });

  it("skips inaccessible entries such as Nadir when Zero-AI Mode is active", () => {
    let h = createNavHistory("dashboard", null);
    h = pushNavHistory(h, { view: "relic", subTab: null });
    h = pushNavHistory(h, { view: "hauling", subTab: null });

    const onlyNonAi = (e: { view: string }) => e.view !== "relic";
    expect(peekBackEntry(h, onlyNonAi)?.view).toBe("dashboard");
    const back = stepNavHistoryBack(h, onlyNonAi);
    expect(back.target?.view).toBe("dashboard");
    expect(back.nextState.index).toBe(0);

    const fwd = stepNavHistoryForward(back.nextState, onlyNonAi);
    expect(fwd.target?.view).toBe("hauling");
    expect(fwd.nextState.index).toBe(2);
  });

  it("maps Mouse 4/5 cleanly, respects swap, and suppresses accidental bumps during 3D drags", () => {
    expect(resolveMouseHistoryDirection(3, 8, DEFAULT_NAV_HISTORY_PREFS)).toBe("back");
    expect(resolveMouseHistoryDirection(4, 16, DEFAULT_NAV_HISTORY_PREFS)).toBe("forward");
    expect(resolveMouseHistoryDirection(0, 1, DEFAULT_NAV_HISTORY_PREFS)).toBeNull();
    expect(resolveMouseHistoryDirection(2, 2, DEFAULT_NAV_HISTORY_PREFS)).toBeNull();

    // Swapped
    const swapped = { enabled: true, swapMouseButtons: true };
    expect(resolveMouseHistoryDirection(3, 8, swapped)).toBe("forward");
    expect(resolveMouseHistoryDirection(4, 16, swapped)).toBe("back");

    // Disabled
    expect(resolveMouseHistoryDirection(3, 8, { enabled: false, swapMouseButtons: false })).toBeNull();

    // Active left/right/middle drag in 3D canvas suppresses thumb bumps
    expect(resolveMouseHistoryDirection(3, 8 | 1, DEFAULT_NAV_HISTORY_PREFS)).toBeNull();
    expect(resolveMouseHistoryDirection(4, 16 | 2, DEFAULT_NAV_HISTORY_PREFS)).toBeNull();
    expect(resolveMouseHistoryDirection(3, 8 | 4, DEFAULT_NAV_HISTORY_PREFS)).toBeNull();
  });

  it("formats readable tooltips and tracks per-page scroll positions", () => {
    expect(
      formatHistoryEntryLabel({ view: "hauling", subTab: null, visitedAtMs: 0 })
    ).toBe("Hauling");
    expect(
      formatHistoryEntryLabel({ view: "missions", subTab: "bgs_ledger", visitedAtMs: 0 })
    ).toBe("Missions (Bgs Ledger)");

    const key = buildPageScrollKey("commodities", "sourcing");
    expect(getPageScrollTop(key)).toBe(0);
    savePageScrollTop(key, 482.7);
    expect(getPageScrollTop(key)).toBe(483);
  });
});
