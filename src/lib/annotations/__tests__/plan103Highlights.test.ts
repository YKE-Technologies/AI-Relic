import { describe, expect, it } from "vitest";
import {
  resolveHighlightRanges,
  segmentTextWithHighlights,
  type AnchorableHighlight,
} from "../quoteAnchor";

describe("Plan 103: W3C TextQuoteSelector Anchoring & Overlap Segmentation", () => {
  it("disambiguates duplicate phrases using prefix and suffix context", () => {
    const prose =
      "Alpha sector reported HIP 88323 status green. Later, Beta sector reported HIP 88323 status amber.";
    const hl: AnchorableHighlight = {
      id: "h1",
      scope: "local",
      colorKey: "amber",
      exactText: "HIP 88323",
      prefix: "Beta sector reported ",
      suffix: " status amber",
      note: "Second mention",
      ownerCmdr: "CMDR Tester",
    };

    const res = resolveHighlightRanges(prose, [hl]);
    expect(res.orphans).toHaveLength(0);
    expect(res.spans).toHaveLength(1);
    expect(prose.slice(res.spans[0].start, res.spans[0].end)).toBe("HIP 88323");
    expect(res.spans[0].start).toBeGreaterThan(50);
  });

  it("splits overlapping local and global highlights into flat atomic segments without nesting", () => {
    const prose = "YKE Technologies operates the Two-Light Accord in HIP 88323.";
    const localHl: AnchorableHighlight = {
      id: "local-1",
      scope: "local",
      colorKey: "amber",
      exactText: "YKE Technologies operates the Two-Light",
      prefix: "",
      suffix: "",
      note: "Personal",
      ownerCmdr: "CMDR Pilot",
    };
    const globalHl: AnchorableHighlight = {
      id: "global-1",
      scope: "global",
      colorKey: "emerald",
      exactText: "operates the Two-Light Accord",
      prefix: "",
      suffix: "",
      note: "Canon",
      ownerCmdr: "CMDR Admin",
    };

    const { segments, orphans } = segmentTextWithHighlights(prose, [localHl, globalHl]);
    expect(orphans).toHaveLength(0);
    expect(segments.map((s) => s.text).join("")).toBe(prose);

    const overlapSeg = segments.find((s) => s.highlights.length === 2);
    expect(overlapSeg?.text).toBe("operates the Two-Light");
  });

  it("preserves unmatched highlights as orphans instead of silently dropping notes", () => {
    const prose = "Updated galactic archive entry text.";
    const orphanHl: AnchorableHighlight = {
      id: "old-1",
      scope: "local",
      colorKey: "crimson",
      exactText: "deleted sentence from older seed",
      prefix: "",
      suffix: "",
      note: "Important research note",
      ownerCmdr: "CMDR Pilot",
    };

    const res = resolveHighlightRanges(prose, [orphanHl]);
    expect(res.spans).toHaveLength(0);
    expect(res.orphans).toHaveLength(1);
    expect(res.orphans[0].note).toBe("Important research note");
  });
});
