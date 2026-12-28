---
id: 51
title: "Hybrid NavRail: Nested Map Zoom Ladder & Flat Groups"
status: done
target_version: v1.7
priority: P2
ai_connectivity: None
depends_on: [36, 39]
shipped_modules: []
tags: [plan, ui, navrail, maps, navigation, stub, grok]
updated: 2026-12-28
---

# Plan 51 — Hybrid NavRail: Nested Map Zoom Ladder & Flat Groups

> **Identity:** `Grok`  
> **Status:** Stub — captures the hybrid left-rail navigation pattern agreed on 2026-12-28. Do not implement until expanded into full milestones and open decisions are locked.

---

## 1. Core Idea

Use a **hybrid left-hand NavRail** in `src/components/shell/NavRail.tsx`:
- **Maps uses a nested zoom ladder** that mirrors Plan 39's actual scale hierarchy (`Galaxy › System › Body`):
  - `Galactic Map` (top scale)
    - `3D Map` / `2D Orrery` (system scale — nested one level under Galaxy)
      - `Planetary` (body scale — nested under System)
- **All other sections remain flat groups** (pinned `Dashboard`, `Colony Ops`, `System & BGS`, `Archive`, bottom `Comms` dock, plus any agreed `Commander` / `Pilot & Fleet` group). No multi-level nesting outside Maps so the rail stays fast to scan and compact on `DISPLAY2` at `150%` zoom.

---

## 2. Why This Works

- **Matches mental model:** Only Maps has a strict parent-child spatial containment (`Galaxy -> System -> Body`). Nesting it visually reinforces Plan 39's `MapScaleBreadcrumb` and `Escape` step-up without turning the rest of the app into a deep folder tree.
- **Keeps collapsed-rail mode clean:** When the rail is collapsed to icon width, flat groups behave as today and the zoom ladder degrades cleanly to ordered scale icons with a subtle vertical connector/indent when expanded.

---

## 3. Scope Notes & Related Cleanup (To Confirm When Expanding Stub)

- **Milestone 1 prerequisite:** Inspect the live `NavRail.tsx` layout on `DISPLAY2` (`150%` zoom) before making any CSS or DOM changes.
- **Companion UX opportunities from the 2026-12-28 UI audit (opt-in when scoping):**
  - Decide whether `Commander / Fleet` (Plans 43, 46, 47) gets its own flat group in the rail or stays in existing pages.
  - Persist active sub-tab per page in store/session so switching views doesn't reset multi-tab pages back to tab 1.
  - Update `WORKSPACE_KEYBIND_TARGETS` (`src/lib/keybinds.ts`) so F-key presets match the current rail (including Dashboard, Galactic Map, Mining, Territory, Squadron).
- **Zero-AI Mode:** Preserve `<AiGate>` hiding of Nadir in the Archive group.

---

## 4. Open Decisions (To Lock Before Implementation)

- **D1 (Ladder expand/collapse):** Keep the 3-level Map zoom ladder always expanded when the rail is open, or allow collapsing under `Galactic Map` while showing the active scale?
- **D2 (System-scale peers):** Show `3D Map` and `2D Orrery` as sibling entries at level 2 under `Galactic Map`, or collapse them into one `System Map` item that respects the user's preferred 3D/2D mode?
- **D3 (Flat-group roster):** Keep the current flat groups unchanged, or promote a flat `Commander` / `Pilot & Fleet` group in the same pass?