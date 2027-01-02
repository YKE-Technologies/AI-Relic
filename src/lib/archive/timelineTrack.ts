/**
 * Plan 110 M110.1 — Pure layout & windowing engine for the Horizontal Animated Lore Timeline.
 */

export interface TimelineTrackItem {
  key: string;
  year: number;
  dateLabel: string;
  title: string;
  lane: string;
}

export interface TimelineYearBucket {
  year: number;
  count: number;
  firstKey: string;
  lastKey: string;
  /** 0..1 normalized density height for sparkline bars */
  densityNorm: number;
}

/**
 * Groups ordered timeline entries into distinct year buckets with normalized density heights
 * so clusters like 3303-3312 read clearly without crushing earlier centuries.
 */
export function buildTimelineYearBuckets<T extends TimelineTrackItem>(
  entries: readonly T[]
): TimelineYearBucket[] {
  const map = new Map<number, TimelineYearBucket>();
  const order: number[] = [];

  for (const item of entries) {
    const existing = map.get(item.year);
    if (existing) {
      existing.count += 1;
      existing.lastKey = item.key;
    } else {
      order.push(item.year);
      map.set(item.year, {
        year: item.year,
        count: 1,
        firstKey: item.key,
        lastKey: item.key,
        densityNorm: 0,
      });
    }
  }

  let maxCount = 1;
  for (const b of map.values()) {
    if (b.count > maxCount) maxCount = b.count;
  }
  return order.map((yr) => {
    const b = map.get(yr)!;
    return {
      ...b,
      densityNorm: Math.max(0.18, b.count / maxCount),
    };
  });
}

export interface FocusedWindowSlice<T> {
  items: T[];
  startIndex: number;
  endIndex: number;
  total: number;
}

/**
 * Returns a bounded window around `activeIndex` so the side list never turns into a 343-item vertical marathon.
 */
export function sliceFocusedWindow<T>(
  entries: readonly T[],
  activeIndex: number,
  radius = 12
): FocusedWindowSlice<T> {
  const total = entries.length;
  if (total === 0) {
    return { items: [], startIndex: 0, endIndex: 0, total: 0 };
  }
  const safeIdx = Math.max(0, Math.min(total - 1, activeIndex < 0 ? 0 : activeIndex));
  const windowSize = radius * 2 + 1;
  if (total <= windowSize) {
    return { items: entries.slice(), startIndex: 0, endIndex: total - 1, total };
  }
  let start = Math.max(0, safeIdx - radius);
  let end = start + windowSize - 1;
  if (end >= total) {
    end = total - 1;
    start = Math.max(0, end - windowSize + 1);
  }
  return {
    items: entries.slice(start, end + 1),
    startIndex: start,
    endIndex: end,
    total,
  };
}
