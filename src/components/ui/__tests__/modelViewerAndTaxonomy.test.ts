import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VALID_NAV_SECTIONS } from "../../../lib/bridge/controlBridge";
import {
  WORKSPACE_TAXONOMY,
  getWorkspaceTaxonomy,
} from "../../../lib/shell/workspaceTaxonomy";
import { ModelViewer3D } from "../ModelViewer3D";

describe("Plan 106: Workspace Taxonomy & Transparent ModelViewer3D", () => {
  it("classifies every valid NavSection with category, scope, and element archetype", () => {
    for (const nav of VALID_NAV_SECTIONS) {
      const entry = getWorkspaceTaxonomy(nav);
      expect(entry, `Missing taxonomy entry for ${nav}`).toBeDefined();
      expect(entry.id).toBe(nav);
      expect(["local", "global", "hybrid"]).toContain(entry.scope);
      expect(entry.scopeLabel.length).toBeGreaterThan(2);
      expect(entry.category.length).toBeGreaterThan(2);
    }
    expect(Object.keys(WORKSPACE_TAXONOMY).length).toBeGreaterThanOrEqual(
      VALID_NAV_SECTIONS.length
    );
  });

  it("renders windowless transparent ModelViewer3D container cleanly in SSR without opaque background classes", () => {
    const html = renderToStaticMarkup(
      createElement(ModelViewer3D, {
        fallback: "ship",
        label: "Krait Phantom 3D Preview",
        heightPx: 180,
      })
    );
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Krait Phantom 3D Preview"');
    expect(html).toContain("height:180px");
    expect(html).not.toContain("bg-surface");
  });
});
