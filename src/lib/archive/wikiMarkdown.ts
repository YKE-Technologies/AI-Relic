/**
 * Line-oriented Markdown parser for the offline Elite Dangerous Wiki Encyclopedia.
 *
 * Handles real WikiDump structures that naive `\n\n` paragraph splitting breaks:
 * - `#` through `######` headings separated from lists/tables/prose by a single `\n`
 * - Nested MediaWiki-converted lists (`- `, `- * `, `* `) for System Layout trees
 * - Broken lead-line `- *Title** ...` artifacts (recovered into a clean bolded lead paragraph)
 * - Contiguous Markdown pipe tables and inline `**bold**` / `*italic*` spans
 */

export type WikiInlineSegment =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string };

export type WikiBlock =
  | { kind: "heading"; id: string; level: number; text: string }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "list"; items: Array<{ depth: number; text: string }> }
  | { kind: "paragraph"; text: string };

export interface WikiTocHeading {
  id: string;
  level: number;
  text: string;
}

const LEAD_BOLD_ARTIFACT_RE = /^-\s+\*([^*\n]+)\*\*(\s|$)/;
const HEADING_RE = /^(#{1,6})\s*(.+?)\s*#*\s*$/;
const TABLE_SEP_RE = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/;
const NESTED_BULLET_RE = /^-\s+(\*+)\s*(.+)$/;
const SIMPLE_BULLET_RE = /^(\s*)[-*•]\s+(.+)$/;

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/**
 * Normalizes a broken WikiDump lead-bullet (`- *Fort Asch** is...`) back into
 * standard bold Markdown (`**Fort Asch** is...`).
 */
export function normalizeWikiLine(rawLine: string): string {
  const trimmed = rawLine.trim();
  if (LEAD_BOLD_ARTIFACT_RE.test(trimmed)) {
    return trimmed.replace(LEAD_BOLD_ARTIFACT_RE, "**$1**$2");
  }
  return rawLine;
}

export function parseWikiMarkdown(body: string): WikiBlock[] {
  const rawLines = body.replace(/\r\n/g, "\n").split("\n");
  const blocks: WikiBlock[] = [];
  let headingIdx = 0;
  let i = 0;

  while (i < rawLines.length) {
    const normalized = normalizeWikiLine(rawLines[i]);
    const trimmed = normalized.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. ATX Heading (# through ######), even with single-newline neighbors
    const hMatch = trimmed.match(HEADING_RE);
    if (hMatch) {
      const level = Math.min(6, Math.max(1, hMatch[1].length));
      const text = hMatch[2].replace(/\*\*([^*]+)\*\*/g, "$1").trim();
      if (text) {
        blocks.push({
          kind: "heading",
          id: `wiki-sec-${headingIdx++}`,
          level,
          text,
        });
      }
      i += 1;
      continue;
    }

    // 2. Markdown pipe table
    if (
      trimmed.startsWith("|") &&
      i + 1 < rawLines.length &&
      TABLE_SEP_RE.test(rawLines[i + 1].trim())
    ) {
      const headers = splitTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < rawLines.length && rawLines[i].trim().startsWith("|")) {
        rows.push(splitTableCells(rawLines[i]));
        i += 1;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    // 3. Bullet list (including `- * Item` nested system-layout items)
    if (NESTED_BULLET_RE.test(trimmed) || SIMPLE_BULLET_RE.test(normalized)) {
      const items: Array<{ depth: number; text: string }> = [];
      while (i < rawLines.length) {
        const curNorm = normalizeWikiLine(rawLines[i]);
        const curTrim = curNorm.trim();
        if (!curTrim || HEADING_RE.test(curTrim) || curTrim.startsWith("|")) {
          break;
        }
        const nested = curTrim.match(NESTED_BULLET_RE);
        if (nested) {
          items.push({
            depth: Math.min(3, nested[1].length),
            text: nested[2].trim(),
          });
          i += 1;
          continue;
        }
        const simple = curNorm.match(SIMPLE_BULLET_RE);
        if (simple) {
          const indentDepth = Math.min(3, Math.floor(simple[1].length / 2));
          items.push({ depth: indentDepth, text: simple[2].trim() });
          i += 1;
          continue;
        }
        break;
      }
      if (items.length > 0) {
        blocks.push({ kind: "list", items });
        continue;
      }
    }

    // 4. Paragraph: gather contiguous prose lines until blank line, heading, list, or table
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < rawLines.length) {
      const nextNorm = normalizeWikiLine(rawLines[i]);
      const nextTrim = nextNorm.trim();
      if (
        !nextTrim ||
        HEADING_RE.test(nextTrim) ||
        (nextTrim.startsWith("|") &&
          i + 1 < rawLines.length &&
          TABLE_SEP_RE.test(rawLines[i + 1].trim())) ||
        NESTED_BULLET_RE.test(nextTrim) ||
        SIMPLE_BULLET_RE.test(nextNorm)
      ) {
        break;
      }
      paraLines.push(nextTrim);
      i += 1;
    }
    blocks.push({ kind: "paragraph", text: paraLines.join(" ") });
  }

  return blocks;
}

export function extractWikiHeadings(blocks: readonly WikiBlock[]): WikiTocHeading[] {
  const out: WikiTocHeading[] = [];
  for (const b of blocks) {
    if (b.kind === "heading") {
      out.push({ id: b.id, level: b.level, text: b.text });
    }
  }
  return out;
}

export function parseWikiInline(text: string): WikiInlineSegment[] {
  const segments: WikiInlineSegment[] = [];
  const re = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      segments.push({ kind: "text", text: text.slice(last, m.index) });
    }
    if (m[1] !== undefined) {
      segments.push({ kind: "bold", text: m[1] });
    } else if (m[2] !== undefined) {
      segments.push({ kind: "italic", text: m[2] });
    }
    last = re.lastIndex;
  }
  if (last < text.length) {
    segments.push({ kind: "text", text: text.slice(last) });
  }
  return segments;
}
