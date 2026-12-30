import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  NpcDossierKillerSummary,
  NpcKillerBadge,
} from "../NpcEncountersTab";

describe("Plan 58: NPC killer badge rendering", () => {
  it("renders nothing when killedCommanderCount is 0, undefined, or negative", () => {
    expect(renderToStaticMarkup(createElement(NpcKillerBadge, { count: 0 }))).toBe("");
    expect(renderToStaticMarkup(createElement(NpcKillerBadge, { count: undefined }))).toBe("");
    expect(renderToStaticMarkup(createElement(NpcKillerBadge, { count: null }))).toBe("");
    expect(renderToStaticMarkup(createElement(NpcKillerBadge, { count: -1 }))).toBe("");
    expect(
      renderToStaticMarkup(
        createElement(NpcDossierKillerSummary, { count: 0, timestamps: [] })
      )
    ).toBe("");
  });

  it("renders the Killed you badge only when count > 0 and includes timestamps", () => {
    const html = renderToStaticMarkup(
      createElement(NpcKillerBadge, {
        count: 1,
        timestamps: ["2026-12-18T16:35:59Z"],
        utc: true,
      })
    );
    expect(html).toContain("Killed you ×1");
    expect(html).toContain("2026-12-18 16:35:59 UTC");
  });

  it("renders dossier killer summary with count and all death timestamps", () => {
    const html = renderToStaticMarkup(
      createElement(NpcDossierKillerSummary, {
        count: 2,
        timestamps: ["2026-12-18T16:35:59Z", "2026-12-19T08:10:00Z"],
        utc: true,
      })
    );
    expect(html).toContain("Killed you ×2");
    expect(html).toContain("2026-12-18 16:35:59 UTC");
    expect(html).toContain("2026-12-19 08:10:00 UTC");
  });
});