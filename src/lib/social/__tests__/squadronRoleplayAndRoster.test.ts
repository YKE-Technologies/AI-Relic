import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CORPORATE_DIVISIONS,
  computeInitiativeTier,
  inferDivisionForProfile,
  resolveDivisionSpec,
} from "../corporateDivisions";
import { KNOWN_PAGE_SUB_TABS, validateNavigateRequest } from "../../bridge/controlBridge";

const src = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("Plan 87 — YKE Technologies Corporate Divisions, Initiatives & Roster Overhaul", () => {
  it("defines 5 canonical YTEC corporate divisions and infers roles accurately", () => {
    expect(CORPORATE_DIVISIONS).toHaveLength(5);
    expect(resolveDivisionSpec("xenological").defaultSponsor).toBe(
      "Xenological Protection Agency"
    );
    expect(inferDivisionForProfile("XPA Survey Lead", "member").id).toBe("xenological");
    expect(inferDivisionForProfile("Director", "architect").id).toBe("directorate");
    expect(inferDivisionForProfile("Exchange Analyst", "hauler").id).toBe("treasury");
    expect(inferDivisionForProfile("Deep-Space Astrometry", "member").id).toBe("astrometry");
    expect(inferDivisionForProfile("Colony Hauler", "hauler").id).toBe("trailblazers");
  });

  it("computes 4-tier Squadron Initiative milestone progression accurately", () => {
    expect(computeInitiativeTier(0, 1000).tier).toBe(0);
    expect(computeInitiativeTier(250, 1000).tier).toBe(1);
    expect(computeInitiativeTier(500, 1000).tier).toBe(2);
    expect(computeInitiativeTier(750, 1000).tier).toBe(3);
    const full = computeInitiativeTier(1200, 1000);
    expect(full.tier).toBe(4);
    expect(full.pct).toBe(100);
    expect(full.complete).toBe(true);
    expect(full.remaining).toBe(0);
  });

  it("exposes all 5 Squadron sub-tabs through the Control Bridge registry", () => {
    expect(KNOWN_PAGE_SUB_TABS.squadron).toEqual([
      "initiatives",
      "events",
      "chronicle",
      "charter",
      "contributions",
    ]);
    const res = validateNavigateRequest(
      { view: "squadron", subTab: "chronicle" },
      false
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.target.subTab).toBe("chronicle");
    }
  });

  it("keeps dev wing preview strictly gated behind IS_DEV_BRIDGE_BUILD", () => {
    const previewSrc = src("src/lib/social/devSquadronPreview.ts");
    expect(previewSrc).toContain("IS_DEV_BRIDGE_BUILD");
    const profileSrc = src("src/components/social/ProfileRosterPage.tsx");
    expect(profileSrc).toContain("IS_DEV_BRIDGE_BUILD");
    expect(profileSrc).toContain("<CommanderDossierBanner");
  });
});
