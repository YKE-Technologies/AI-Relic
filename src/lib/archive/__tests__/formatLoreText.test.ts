import { describe, expect, it } from "vitest";
import { parseLoreBlocks } from "../formatLoreText";

describe("Plan 98 M98.6 — Codex & Lore archive text sanitizer", () => {
  it("cleans leaked triple quotes and stanza breaks in The Federation - Introduction", () => {
    const raw = `"""For I dipped into the future, far as human eye could see,

Saw the Vision of the world, and all the wonder that would be.

Saw the heavens fill with commerce, argosies of magic sails,

Pilots of the purple twilight dropping down with costly bales...

Till the war-drum throbbed no longer, and the battle-flags were furled
In Parliament of man, the Federation of the world." — Alfred, Lord Tennyson, Locksley Hall (1835)

"""How, then, to attempt the impossible task of summing up the Federation?""" — Isaac Gellan, Federation President, inaugural speech (2862)

The Federation is the oldest of the galaxy's three superpowers.`;

    const blocks = parseLoreBlocks(raw, "codex");
    expect(blocks).toHaveLength(3);

    expect(blocks[0].kind).toBe("quote");
    expect(blocks[0].lines[0]).toBe(
      "For I dipped into the future, far as human eye could see,"
    );
    expect(blocks[0].lines).toHaveLength(6);
    expect(blocks[0].attribution).toContain("Alfred, Lord Tennyson");
    expect(blocks[0].lines.join("\n")).not.toContain('"""');

    expect(blocks[1].kind).toBe("quote");
    expect(blocks[1].lines[0]).toBe(
      "How, then, to attempt the impossible task of summing up the Federation?"
    );
    expect(blocks[1].attribution).toContain("Isaac Gellan");

    expect(blocks[2].kind).toBe("paragraph");
    expect(blocks[2].lines[0]).toBe(
      "The Federation is the oldest of the galaxy's three superpowers."
    );
  });

  it("splits beacon slash separators cleanly into paragraphs", () => {
    const blocks = parseLoreBlocks("Log 1 / Log 2 / Log 3", "beacon");
    expect(blocks).toHaveLength(3);
    expect(blocks.map((b) => b.lines[0])).toEqual(["Log 1", "Log 2", "Log 3"]);
  });
});
