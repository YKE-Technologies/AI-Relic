import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  KNOWN_PAGE_SUB_TABS,
  VALID_NAV_SECTIONS,
  validateNavigateRequest,
} from "../../../lib/bridge/controlBridge";
import {
  getPersistedSubTab,
  setPersistedSubTab,
} from "../../../lib/shell/subTabMemory";

const REPO_ROOT = resolve(__dirname, "../../../..");

describe("Plan 77: Dedicated Engineering Tab", () => {
  it("registers engineering in VALID_NAV_SECTIONS and removes engineering from Mining sub-tabs", () => {
    expect(VALID_NAV_SECTIONS).toContain("engineering");
    expect(KNOWN_PAGE_SUB_TABS.mining).toEqual(["active", "sites", "materials"]);
  });

  it("redirects legacy bridge route mining --tab engineering to the engineering view", () => {
    const res = validateNavigateRequest(
      { view: "mining", subTab: "engineering" },
      false
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.target.resolvedView).toBe("engineering");
      expect(res.target.redirected).toBe(true);
      expect(res.target.subTab).toBeNull();
    }
  });

  it("falls back a remembered Mining sub-tab of engineering to active", () => {
    setPersistedSubTab("mining-plan77-test", "engineering");
    const restored = getPersistedSubTab("mining-plan77-test", "active", [
      "active",
      "sites",
      "materials",
    ]);
    expect(restored).toBe("active");
  });

  it("places Engineering in Colony Ops directly after Mining and links to it from MiningPage", () => {
    const navRailSrc = readFileSync(
      resolve(REPO_ROOT, "src/components/shell/NavRail.tsx"),
      "utf8"
    );
    const miningSrc = readFileSync(
      resolve(REPO_ROOT, "src/components/mining/MiningPage.tsx"),
      "utf8"
    );
    const appSrc = readFileSync(resolve(REPO_ROOT, "src/App.tsx"), "utf8");

    const miningNavIdx = navRailSrc.indexOf('{ id: "mining", label: "Mining"');
    const engNavIdx = navRailSrc.indexOf(
      '{ id: "engineering", label: "Engineering"'
    );
    expect(miningNavIdx).toBeGreaterThan(-1);
    expect(engNavIdx).toBeGreaterThan(miningNavIdx);

    expect(miningSrc).not.toContain("<EngineeringBenchTab");
    expect(miningSrc).toContain('setActiveView("engineering")');
    expect(appSrc).toContain('activeView === "engineering"');
    expect(appSrc).toContain("<EngineeringBenchTab />");
  });
});
