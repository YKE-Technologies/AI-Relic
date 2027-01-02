import { describe, expect, it } from "vitest";
import {
  extractWikiHeadings,
  parseWikiInline,
  parseWikiMarkdown,
} from "../wikiMarkdown";

describe("WikiEncyclopedia Markdown parser", () => {
  it("parses single-newline headings across levels 1-6 without leaking raw hashtags", () => {
    const sample = [
      "# Overview",
      "Lead paragraph immediately after H1.",
      "## System Layout",
      "- 78 Ursae Majoris A (Class F star)",
      "- * 78 Ursae Majoris A 1 (Landfall world)",
      "### Minor Factions",
      "- **78 Ursae Majoris Blue Boys** (Anarchy)",
      "##### Deep Note",
      "Detail text.",
    ].join("\n");

    const blocks = parseWikiMarkdown(sample);
    const headings = extractWikiHeadings(blocks);
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, "Overview"],
      [2, "System Layout"],
      [3, "Minor Factions"],
      [5, "Deep Note"],
    ]);

    const lists = blocks.filter((b) => b.kind === "list");
    expect(lists.length).toBe(2);
    if (lists[0].kind === "list") {
      expect(lists[0].items).toEqual([
        { depth: 0, text: "78 Ursae Majoris A (Class F star)" },
        { depth: 1, text: "78 Ursae Majoris A 1 (Landfall world)" },
      ]);
    }
  });

  it("recovers broken '- *Title**' lead lines into bold lead paragraphs and parses inline styles", () => {
    const blocks = parseWikiMarkdown(
      "- *Fort Asch** is an abandoned settlement in *HIP 22460*."
    );
    expect(blocks).toEqual([
      {
        kind: "paragraph",
        text: "**Fort Asch** is an abandoned settlement in *HIP 22460*.",
      },
    ]);
    expect(parseWikiInline(blocks[0].kind === "paragraph" ? blocks[0].text : "")).toEqual([
      { kind: "bold", text: "Fort Asch" },
      { kind: "text", text: " is an abandoned settlement in " },
      { kind: "italic", text: "HIP 22460" },
      { kind: "text", text: "." },
    ]);
  });

  it("parses pipe tables immediately following a heading", () => {
    const blocks = parseWikiMarkdown(
      "## Logs\n| Log No. | Log Text |\n| --- | --- |\n| 1/5 | **Project Seraph** |"
    );
    expect(blocks[0]).toMatchObject({ kind: "heading", level: 2, text: "Logs" });
    expect(blocks[1]).toEqual({
      kind: "table",
      headers: ["Log No.", "Log Text"],
      rows: [["1/5", "**Project Seraph**"]],
    });
  });
});
