/**
 * Plan 103 M103.2 — W3C TextQuoteSelector Resilient Anchoring & Overlap Interval Splitter.
 * Resolves exact_text + prefix + suffix inside plain prose without relying on fragile DOM offsets.
 */

export type HighlightColorKey = "amber" | "blue" | "emerald" | "crimson";
export type HighlightScope = "local" | "global";

export interface AnchorableHighlight {
  id: string;
  scope: HighlightScope;
  colorKey: HighlightColorKey;
  exactText: string;
  prefix: string;
  suffix: string;
  note: string;
  ownerCmdr: string;
}

export interface ResolvedHighlightSpan {
  highlight: AnchorableHighlight;
  start: number;
  end: number;
}

export interface TextHighlightSegment {
  text: string;
  start: number;
  end: number;
  highlights: AnchorableHighlight[];
}

export interface AnchorResolutionResult {
  spans: ResolvedHighlightSpan[];
  orphans: AnchorableHighlight[];
}

function findAllOccurrences(haystack: string, needle: string): number[] {
  const hits: number[] = [];
  if (!needle) return hits;
  let pos = 0;
  while (pos <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, pos);
    if (idx < 0) break;
    hits.push(idx);
    pos = idx + 1;
  }
  return hits;
}

/**
 * Resolves each highlight against `sourceText` using prefix/suffix disambiguation.
 * Unmatched highlights are returned in `orphans` so user notes are never silently lost.
 */
export function resolveHighlightRanges(
  sourceText: string,
  highlights: readonly AnchorableHighlight[]
): AnchorResolutionResult {
  const spans: ResolvedHighlightSpan[] = [];
  const orphans: AnchorableHighlight[] = [];

  for (const hl of highlights) {
    const needle = hl.exactText.trim();
    if (!needle) {
      orphans.push(hl);
      continue;
    }

    const candidates = findAllOccurrences(sourceText, needle);
    if (candidates.length === 0) {
      orphans.push(hl);
      continue;
    }

    if (candidates.length === 1) {
      spans.push({ highlight: hl, start: candidates[0], end: candidates[0] + needle.length });
      continue;
    }

    // Disambiguate duplicate phrases using prefix + suffix context score
    let bestIdx = candidates[0];
    let bestScore = -1;
    const pref = hl.prefix.trim();
    const suff = hl.suffix.trim();

    for (const start of candidates) {
      let score = 0;
      if (pref) {
        const before = sourceText.slice(Math.max(0, start - pref.length - 8), start);
        if (before.endsWith(pref)) score += 4;
        else if (before.includes(pref)) score += 2;
      }
      if (suff) {
        const after = sourceText.slice(
          start + needle.length,
          Math.min(sourceText.length, start + needle.length + suff.length + 8)
        );
        if (after.startsWith(suff)) score += 4;
        else if (after.includes(suff)) score += 2;
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = start;
      }
    }

    spans.push({ highlight: hl, start: bestIdx, end: bestIdx + needle.length });
  }

  return { spans, orphans };
}

/**
 * Splits `sourceText` into flat, non-overlapping atomic segments so overlapping Local + Global
 * highlights never produce nested `<mark>` elements.
 */
export function segmentTextWithHighlights(
  sourceText: string,
  highlights: readonly AnchorableHighlight[]
): { segments: TextHighlightSegment[]; orphans: AnchorableHighlight[] } {
  if (!sourceText || highlights.length === 0) {
    return {
      segments: sourceText
        ? [{ text: sourceText, start: 0, end: sourceText.length, highlights: [] }]
        : [],
      orphans: [],
    };
  }

  const { spans, orphans } = resolveHighlightRanges(sourceText, highlights);
  if (spans.length === 0) {
    return {
      segments: [{ text: sourceText, start: 0, end: sourceText.length, highlights: [] }],
      orphans,
    };
  }

  const boundarySet = new Set<number>([0, sourceText.length]);
  for (const s of spans) {
    boundarySet.add(s.start);
    boundarySet.add(s.end);
  }
  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);

  const segments: TextHighlightSegment[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    if (end <= start) continue;
    const active = spans
      .filter((s) => s.start <= start && s.end >= end)
      .map((s) => s.highlight);
    segments.push({
      text: sourceText.slice(start, end),
      start,
      end,
      highlights: active,
    });
  }

  return { segments, orphans };
}
