import { describe, expect, it } from "vitest";
import {
  buildTimelineYearBuckets,
  sliceFocusedWindow,
  type TimelineTrackItem,
} from "../timelineTrack";

function makeItems(years: number[]): TimelineTrackItem[] {
  return years.map((year, idx) => ({
    key: `ev:${idx}`,
    year,
    dateLabel: `${year}`,
    title: `Event ${idx}`,
    lane: "milestone",
  }));
}

describe("Plan 110: Horizontal Lore Timeline Track", () => {
  it("groups entries by year and computes normalized density heights", () => {
    const items = makeItems([2026, 2044, 3303, 3303, 3303, 3303, 3312, 3312]);
    const buckets = buildTimelineYearBuckets(items);
    expect(buckets.map((b) => b.year)).toEqual([2026, 2044, 3303, 3312]);
    expect(buckets[2].count).toBe(4);
    expect(buckets[2].densityNorm).toBe(1);
    expect(buckets[3].count).toBe(2);
    expect(buckets[3].densityNorm).toBe(0.5);
  });

  it("slices a bounded focused window around the active event", () => {
    const items = makeItems(Array.from({ length: 100 }, (_, i) => 3220 + i));
    const mid = sliceFocusedWindow(items, 50, 10);
    expect(mid.items.length).toBe(21);
    expect(mid.startIndex).toBe(40);
    expect(mid.endIndex).toBe(60);

    const start = sliceFocusedWindow(items, 2, 10);
    expect(start.startIndex).toBe(0);
    expect(start.endIndex).toBe(20);

    const end = sliceFocusedWindow(items, 98, 10);
    expect(end.startIndex).toBe(79);
    expect(end.endIndex).toBe(99);
  });
});
