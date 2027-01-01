import { afterEach, describe, expect, it } from "vitest";
import {
  applyPageSubTab,
  clearSubTabRegistryForTests,
  getRegisteredSubTab,
  KNOWN_PAGE_SUB_TABS,
  notifyCaptureHide,
  registerPageSubTab,
  subscribeCaptureHide,
  VALID_NAV_SECTIONS,
  validateNavigateRequest,
} from "../controlBridge";

afterEach(() => {
  clearSubTabRegistryForTests();
});

describe("Plan 53 Local Control Bridge frontend rules (M53.2)", () => {
  it("accepts all 35 NavSection IDs and rejects unknown view IDs", () => {
    expect(VALID_NAV_SECTIONS).toHaveLength(35);
    for (const view of VALID_NAV_SECTIONS) {
      const res = validateNavigateRequest({ view }, true);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.target.requestedView).toBe(view);
        expect(res.target.resolvedView).toBe(view);
        expect(res.target.redirected).toBe(false);
      }
    }

    const bad = validateNavigateRequest({ view: "nope" }, true);
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error).toContain("nope");
      expect(bad.error).toContain("galaxy");
      expect(bad.error).toContain("dashboard");
    }
  });

  it("reports Zero-AI Mode redirect for relic while keeping non-AI views unchanged", () => {
    const redirected = validateNavigateRequest({ view: "relic" }, false);
    expect(redirected.ok).toBe(true);
    if (redirected.ok) {
      expect(redirected.target.requestedView).toBe("relic");
      expect(redirected.target.resolvedView).toBe("map3d");
      expect(redirected.target.redirected).toBe(true);
      expect(redirected.target.redirectReason).toBe("Zero-AI Mode");
    }

    const enabled = validateNavigateRequest({ view: "relic" }, true);
    expect(enabled.ok).toBe(true);
    if (enabled.ok) {
      expect(enabled.target.resolvedView).toBe("relic");
      expect(enabled.target.redirected).toBe(false);
      expect(enabled.target.redirectReason).toBeNull();
    }
  });

  it("validates sub-tabs across all 8 tabbed surfaces and handles queued late mounts", () => {
    const surfaces = [
      "construction",
      "mining",
      "economy",
      "factions",
      "commodities",
      "profile",
      "archive",
      "settings",
    ] as const;
    for (const s of surfaces) {
      expect(KNOWN_PAGE_SUB_TABS[s]?.length).toBeGreaterThan(0);
    }

    // Valid sub-tab before page mounts queues cleanly and applies on register
    const okReq = validateNavigateRequest(
      { view: "mining", subTab: "materials" },
      false
    );
    expect(okReq.ok).toBe(true);

    // Plan 77 D4: legacy mining --tab engineering redirects to top-level engineering view
    const legacyEng = validateNavigateRequest(
      { view: "mining", subTab: "engineering" },
      false
    );
    expect(legacyEng.ok).toBe(true);
    if (legacyEng.ok) {
      expect(legacyEng.target.resolvedView).toBe("engineering");
      expect(legacyEng.target.redirected).toBe(true);
      expect(legacyEng.target.subTab).toBeNull();
    }

    const queued = applyPageSubTab("mining", "materials");
    expect(queued).toEqual({ ok: true, appliedImmediately: false });

    let current = "active";
    const unregister = registerPageSubTab(
      "mining",
      ["active", "sites", "materials"],
      () => current,
      (next) => {
        current = next;
      }
    );
    expect(current).toBe("materials");
    expect(getRegisteredSubTab("mining")).toBe("materials");

    // Live switch works immediately
    const live = applyPageSubTab("mining", "sites");
    expect(live).toEqual({ ok: true, appliedImmediately: true });
    expect(current).toBe("sites");

    // Invalid sub-tab lists valid IDs and leaves state unchanged
    const badSub = validateNavigateRequest(
      { view: "mining", subTab: "bogus" },
      false
    );
    expect(badSub.ok).toBe(false);
    if (!badSub.ok) {
      expect(badSub.error).toContain("materials");
    }
    expect(current).toBe("sites");

    // Unregister cleans up cleanly
    unregister();
    expect(getRegisteredSubTab("mining")).toBeNull();
  });

  it("validates settingsTab and mapScale options", () => {
    const okSettings = validateNavigateRequest(
      { view: "settings", settingsTab: "diagnostics" },
      false
    );
    expect(okSettings.ok).toBe(true);

    const badSettings = validateNavigateRequest(
      { view: "settings", settingsTab: "missing_tab" },
      false
    );
    expect(badSettings.ok).toBe(false);

    const okScale = validateNavigateRequest(
      { view: "map3d", mapScale: "galaxy" },
      false
    );
    expect(okScale.ok).toBe(true);

    const badScale = validateNavigateRequest(
      { view: "map3d", mapScale: "universe" },
      false
    );
    expect(badScale.ok).toBe(false);
  });

  it("notifies and cleans up capture-hide listeners", () => {
    const events: boolean[] = [];
    const unsub = subscribeCaptureHide((h) => events.push(h));
    notifyCaptureHide(true);
    notifyCaptureHide(false);
    unsub();
    notifyCaptureHide(true);
    expect(events).toEqual([true, false]);
  });
});
