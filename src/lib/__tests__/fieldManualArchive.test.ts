import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyPageSubTab,
  clearSubTabRegistryForTests,
  KNOWN_PAGE_SUB_TABS,
  registerPageSubTab,
  validateNavigateRequest,
} from "../bridge/controlBridge";
import {
  getPersistedSubTab,
  resetPersistedSubTabs,
  setPersistedSubTab,
} from "../shell/subTabMemory";

afterEach(() => {
  clearSubTabRegistryForTests();
  resetPersistedSubTabs();
});

describe("Plan 70: Move Field Manual from Construction to Lore Archive", () => {
  it("updates KNOWN_PAGE_SUB_TABS and rejects legacy construction/manual in bridge validation (D4)", () => {
    expect(KNOWN_PAGE_SUB_TABS.construction).toEqual([
      "hauling",
      "planning",
      "timeline",
    ]);
    expect(KNOWN_PAGE_SUB_TABS.archive).toContain("field_manual");
    expect(KNOWN_PAGE_SUB_TABS.archive).toHaveLength(8);

    const okArchive = validateNavigateRequest(
      { view: "archive", subTab: "field_manual" },
      true
    );
    expect(okArchive.ok).toBe(true);

    const badConstruction = validateNavigateRequest(
      { view: "construction", subTab: "manual" },
      true
    );
    expect(badConstruction.ok).toBe(false);
    if (!badConstruction.ok) {
      expect(badConstruction.error).toContain("hauling");
      expect(badConstruction.error).toContain("planning");
      expect(badConstruction.error).toContain("timeline");
    }
  });

  it("queues archive/field_manual jump via applyPageSubTab and applies it on mount", () => {
    const queued = applyPageSubTab("archive", "field_manual");
    expect(queued).toEqual({ ok: true, appliedImmediately: false });

    let active = "crossref";
    registerPageSubTab(
      "archive",
      KNOWN_PAGE_SUB_TABS.archive,
      () => active,
      (next) => {
        active = next;
      }
    );
    expect(active).toBe("field_manual");
  });

  it("falls a remembered construction manual tab back to hauling while keeping valid tabs (D4)", () => {
    resetPersistedSubTabs();
    setPersistedSubTab("construction", "manual");
    expect(
      getPersistedSubTab("construction", "hauling", [
        "hauling",
        "planning",
        "timeline",
      ])
    ).toBe("hauling");

    setPersistedSubTab("construction", "planning");
    expect(
      getPersistedSubTab("construction", "hauling", [
        "hauling",
        "planning",
        "timeline",
      ])
    ).toBe("planning");
  });

  it("wires Field Manual into LoreArchivePage and links from ConstructionPage", () => {
    const root = resolve(process.cwd(), "src");
    const archiveSrc = readFileSync(
      resolve(root, "components/archive/LoreArchivePage.tsx"),
      "utf8"
    );
    const constructionSrc = readFileSync(
      resolve(root, "components/construction/ConstructionPage.tsx"),
      "utf8"
    );
    expect(archiveSrc).toContain('"field_manual"');
    expect(archiveSrc).toContain("FieldManualTab");
    expect(constructionSrc).not.toContain('id: "manual"');
    expect(constructionSrc).not.toContain('subTab === "manual"');
    expect(constructionSrc).toContain(
      'applyPageSubTab("archive", "field_manual")'
    );
  });
});
