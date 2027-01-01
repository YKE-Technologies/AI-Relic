export interface LoreBlock {
  kind: "paragraph" | "quote";
  lines: string[];
  attribution?: string;
}

/**
 * Plan 98 M98.6: Sanitizes raw Codex / Lore archive passages imported from CSV or
 * Frontier dumps:
 * - Strips leaked triple-quote (`"""`) and doubled-quote (`""`) artifacts
 * - Normalizes beacon `/` line breaks and Windows `\r\n` newlines
 * - Groups quoted verses/speeches (`"""For I dipped...""" — Alfred, Lord Tennyson`)
 *   into structured blockquote blocks with clean single-spaced stanza lines and
 *   separated attribution citations.
 */
export function parseLoreBlocks(raw: string, source?: string): LoreBlock[] {
  if (!raw) return [];
  let text = raw.replace(/\r\n/g, "\n").trim();
  if (!text) return [];
  if (source === "beacon") {
    text = text.replace(/\s*\/\s*/g, "\n\n");
  }

  // Collapse CSV-escaped triple quotes and extract explicit triple-quoted blocks first
  // e.g. """For I dipped...\n\nSaw the Vision...\nIn Parliament...""" — Alfred, Lord Tennyson (1835)
  const rawChunks = text.split(/\n{2,}/).map((c) => c.trim()).filter(Boolean);
  const blocks: LoreBlock[] = [];

  let i = 0;
  while (i < rawChunks.length) {
    const chunk = rawChunks[i];
    if (chunk.startsWith('"""')) {
      // Collect continuation chunks until closing """ or attribution marker
      const collected: string[] = [];
      let attribution: string | undefined;
      let closed = false;
      let j = i;
      while (j < rawChunks.length) {
        let part = rawChunks[j];
        if (j === i) {
          part = part.replace(/^"{3}\s*/, "");
        }
        const closeIdx = part.indexOf('"""');
        if (closeIdx !== -1) {
          const before = part.slice(0, closeIdx).trim();
          const after = part.slice(closeIdx + 3).trim();
          if (before) collected.push(before);
          if (after) {
            attribution = after.replace(/^[—–-]+\s*/, "").trim() || undefined;
          }
          closed = true;
          j++;
          break;
        }
        // Handle single-quote close with attribution on the last verse line:
        // `In Parliament of man, the Federation of the world." — Alfred, Lord Tennyson...`
        const attrMatch = part.match(/^(.*?)["”]\s*[—–-]+\s*(.+)$/s);
        if (attrMatch) {
          const before = attrMatch[1].trim();
          if (before) collected.push(before);
          attribution = attrMatch[2].trim();
          closed = true;
          j++;
          break;
        }
        collected.push(part);
        j++;
      }
      if (!closed) {
        j = i + 1;
      }
      const cleanLines = collected
        .flatMap((c) => c.split("\n"))
        .map((l) => l.replace(/""+/g, '"').trim())
        .filter(Boolean);
      if (cleanLines.length > 0) {
        blocks.push({ kind: "quote", lines: cleanLines, attribution });
      }
      i = j;
      continue;
    }

    // Standard paragraph: strip any stray triple quotes or CSV doubled quotes
    const cleaned = chunk
      .replace(/^"{2,3}/g, '"')
      .replace(/"{2,3}$/g, '"')
      .replace(/""+/g, '"')
      .trim();

    // Standalone quoted speech with attribution on one paragraph
    const singleQuoteAttr = cleaned.match(/^"([\s\S]+?)"\s*[—–-]+\s*(.+)$/);
    if (singleQuoteAttr) {
      blocks.push({
        kind: "quote",
        lines: singleQuoteAttr[1]
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean),
        attribution: singleQuoteAttr[2].trim(),
      });
    } else if (cleaned) {
      blocks.push({
        kind: "paragraph",
        lines: cleaned.split("\n").map((l) => l.trim()).filter(Boolean),
      });
    }
    i++;
  }

  return blocks;
}
