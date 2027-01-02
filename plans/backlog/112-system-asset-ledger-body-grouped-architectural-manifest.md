---
id: "112"
title: "System Asset Ledger: Body-Grouped Architectural Manifest & Inspector"
status: planned
target_version: "v2.2"
priority: P1
ai_connectivity: none
depends_on:
  - "[[91-ergonomic-reading-monochrome-additive-design-system-and-appearance-config]]"
  - "[[106-element-normalization-workspace-taxonomy-and-3d-model-viewer]]"
shipped_modules: []
tags: [plan, economy, system-asset-ledger, layout, architecture, ux, ui-capture]
updated: "2027-01-02"
---

# Plan 112: System Asset Ledger — Body-Grouped Architectural Manifest & Inspector

> **Antigravity Prompt (Standalone):**
> Implement Plan 112 ([`plans/backlog/112-system-asset-ledger-body-grouped-architectural-manifest.md`](plans/backlog/112-system-asset-ledger-body-grouped-architectural-manifest.md)) based on `ui-captures/economy_20270102_004241_581_annotated.png`:
> 1. **Eliminate Wide-Screen Horizontal Column Voids:** Replace the stretched full-width flat 84-row table in `EconomyPage.tsx` with a proportional **Master-Detail Architectural Manifest** (left: tight, body-grouped or filterable asset manifest with compact 6-stat readouts and zero dead rivers between columns; right: sticky **Asset & Body Economic Inspector**).
> 2. **Unique Layout Identity (Not a Tourist Beacon Clone):** Group assets cleanly by **Orbital Body** (`A 2`, `A 2 a`, `BC 1 e`, `BC 1 b`, `C 3`, etc.) with collapsible body headers showing per-body slot totals (`Orbital / Surface`) and aggregate `DEV / TEC / WLT / SOL / SEC / POP` yield, plus quick filters (`All | Built | Active | Planned`, search, and `By Body | By Origin | Flat` toggle).
> 3. **Sticky Economic Inspector:** Clicking any asset (or body header) populates the right-hand inspector with its full 6-stat contribution bars, Strong/Weak economy link profile, facility class, built/planned status, and quick jump to `Planning` or `3D Map`.
> Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `uiTokenAudit.test.ts`.

> **Source Capture:** `ui-captures/economy_20270102_004241_581_annotated.png` (`DEV_NOTES.md`: *"System Asset Ledger has significant room for improvement. It's got an awful lot of empty space at this scale. Something like the Tourist Beacon list would be great but I dont want to fall backward into the trap of duplicating the same list style everywhere."*)

---

## 1. Current Visual Problem

- At 1440p / 85% zoom, the System Asset Ledger stretches 6 sparse columns across ~2,000 px, leaving wide empty gaps between `ASSET`, `BODY`, `FACILITY TYPE`, and the 6 right-aligned stat columns (`DEV / TEC / WLT / SOL / SEC / POP`).
- All 84 assets (20 Built + 64 Planned/Active) sit in one flat ungrouped scroll with no filtering, no grouping by body, and no detail inspection.

---

## 2. Target Architecture (Distinct From Tourist Beacons)

### 2.1 Left Pane: Body-Grouped Architectural Manifest (~62% width)
- **Filter & Grouping Toolbar:** Compact search input, status pills (`All 84 | Built 20 | Active 4 | Planned 60`), and grouping mode (`By Body` default | `By Facility Class` | `Flat`).
- **Collapsible Body Clusters:** Each star/planet/moon (`A 2`, `A 2 a`, `BC 1 e`, `BC 1 b`, etc.) renders a subtle structural header strip displaying the body label, orbital/surface counts, and summed body economic deltas (`DEV +13 · TEC +13 · WLT +14 · POP +13`).
- **Tight Proportional Rows:** Inside each body cluster, assets align cleanly (`Name + [ORB/SURF]` | `Origin badge` | `Facility Type` | compact 6-column tabular stat matrix) with zero wasted horizontal void.

### 2.2 Right Pane: Sticky Asset & Body Economic Inspector (~38% width)
- Shows the selected asset's architectural profile:
  - Facility name, slot type (`Orbital` / `Surface`), origin (`Built` / `Active` / `Planned`), and parent body.
  - Visual 6-stat contribution bars (`Development`, `Tech Level`, `Wealth`, `Standard of Living`, `Security`, `Population`) showing exact share of the system's built vs. planned totals.
  - Economy archetype & strong/weak link notes (e.g., Refinery, High Tech, Agriculture, Tourism, Military).
  - Quick navigation buttons: **Inspect in Planning** / **Focus Body in 3D Map**.

---

## 3. Milestones

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M112.1 — Body Grouping & Rollup Helper** | Pure helper `src/lib/status/assetLedgerGrouping.ts` grouping system assets by body/class with summed 6-stat rollups and status filtering. | Unit tests in `src/lib/status/__tests__/assetLedgerGrouping.test.ts`. |
| **M112.2 — Master-Detail Architectural Manifest UI** | Upgrade `EconomyPage.tsx`'s System Asset Ledger into the body-grouped split manifest + sticky economic inspector using Plan 91 semantic tokens. | `tsc --noEmit`, `vitest run`, `uiTokenAudit.test.ts` green. |

---

## 4. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/112-system-asset-ledger-body-grouped-architectural-manifest.md`](plans/backlog/112-system-asset-ledger-body-grouped-architectural-manifest.md). Implement `assetLedgerGrouping.ts` (M112.1) with unit tests, then redesign the System Asset Ledger section of `src/components/economy/EconomyPage.tsx` (M112.2) into the body-grouped architectural manifest and sticky inspector.
