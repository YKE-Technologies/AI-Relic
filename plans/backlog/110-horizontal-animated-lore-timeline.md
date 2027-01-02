---
id: "110"
title: "Horizontal Animated Lore Timeline & Interactive Chronology Scrubber"
status: planned
target_version: "v2.2"
priority: P1
ai_connectivity: none
depends_on:
  - "[[102-rbac-codex-portraits-and-context-native-lore-archive]]"
  - "[[91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config]]"
shipped_modules: []
tags: [plan, lore-archive, timeline, visualization, animation, ux, ui-capture]
updated: "2027-01-02"
---

# Plan 110: Horizontal Animated Lore Timeline & Interactive Chronology Scrubber

> **Antigravity Prompt (Standalone):**
> Implement Plan 110 ([`plans/backlog/110-horizontal-animated-lore-timeline.md`](plans/backlog/110-horizontal-animated-lore-timeline.md)) based on `ui-captures/timeline_20270102_022553_051_annotated.png`:
> 1. **Preserve the Right-Hand Dossier Reader:** Keep the existing right-hand event dossier, serif quote blocks, entity tags, and collapsible Primary Archive Sources intact.
> 2. **Replace the 343-Item Vertical Scroll with an Interactive Horizontal Timeline Stage:** Build a horizontal chronological track (`2026` to `3312`) across the top of `TimelineView.tsx` featuring era zoom bands (`Pre-FTL`, `Superpower Era`, `First Contact`, `Modern Incursion`, `Thargoid War & Trailblazers`), an event-density sparkline, smooth animated pan/zoom (mouse wheel horizontal scrub, click-drag, `ArrowLeft`/`ArrowRight` stepping, and `prefers-reduced-motion` fallback), color-coded lane nodes (`Milestones`, `GalNet`, `Comm Goals`, `Field Logs`, `Beacons`, `Codex`, `Wiki`), and an active-node focus reticle.
> 3. **Focused Year-Window Strip:** Below the horizontal track, pair a compact focused-window list (only the events in the active year/era slice) beside the existing Dossier Reader so navigating 343+ events takes seconds instead of endless vertical scrolling.
> Verify with `npx.cmd tsc --noEmit` and `npx.cmd vitest run` (including `uiTokenAudit.test.ts`).

> **Source Capture:** `ui-captures/timeline_20270102_022553_051_annotated.png` (`DEV_NOTES.md`: *"Painfully long Scroll. Timeline needs to be reworked, I was imagining a horizontal timeline with a more animated visualization. The right-hand side looks solid though."*)

---

## 1. Current Visual Problem

- The right-hand **Event Dossier & Primary Archive Sources** pane is crisp and legible, but the left-hand column stacks all 343+ milestones in one tall vertical list with repetitive `[MILESTONES]` pills.
- Navigating between eras (e.g., `2026` Pre-FTL to `3303` Thargoid return to `3312` Trailblazers) requires a long, tedious vertical scroll with no spatial sense of historical clustering.

---

## 2. Target Architecture

### 2.1 Top Horizontal Chronology Track (`src/components/archive/HorizontalTimelineTrack.tsx`)
- **Chronological Axis & Era Bands:** Plots every filtered event along a smooth horizontal track with era markers and year ticks. Clicking any era pill (`2026-2299`, `2300-3099`, `3100-3299`, `3300-3305`, `3306-3312`) smoothly animates the viewport window into that era.
- **Density Histogram & Lane Nodes:** Subtle vertical density bars behind the rail show historical bursts (e.g., 3303 INRA/Thargoid revelations, 3308 Azimuth Proteus Wave, 3311-3312 Trailblazers), while color-coded nodes sit on the rail with a smooth animated focus halo around the selected event.
- **Direct Manipulation:** Mouse-wheel horizontal scroll, pointer drag-to-pan, `ArrowLeft` / `ArrowRight` event stepping, hover preview tooltip (date + title + lane), and a `prefers-reduced-motion` instant-snap fallback.

### 2.2 Split Stage Below the Track
- **Left (Compact Window List):** Shows only the events currently visible inside the focused horizontal window/era (with zero redundant `[MILESTONES]` pill spam when the lane filter is already active).
- **Right (Preserved Dossier Reader):** Unchanged high-legibility dossier, entity chips, serif quote cards, and Primary Archive Sources.

---

## 3. Milestones

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M110.1 — Horizontal Track Geometry & Windowing** | Pure layout helper `src/lib/archive/timelineTrack.ts` computing non-linear/era-scaled X positions, density buckets, and focused window slices. | Unit tests in `src/lib/archive/__tests__/timelineTrack.test.ts`. |
| **M110.2 — Animated `<HorizontalTimelineTrack />` & Integration** | Build interactive horizontal scrubber with smooth transitions, keyboard stepping, and hover previews; wire into `TimelineView.tsx` while keeping the right-hand Dossier Reader intact. | `tsc --noEmit`, `vitest run`, `uiTokenAudit.test.ts` green. |

---

## 4. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/110-horizontal-animated-lore-timeline.md`](plans/backlog/110-horizontal-animated-lore-timeline.md). Implement `timelineTrack.ts` (M110.1) with unit tests, then build `HorizontalTimelineTrack.tsx` and integrate it into `TimelineView.tsx` (M110.2) without regressing Unified Cross-Ref Search or the right-hand Dossier Reader.
