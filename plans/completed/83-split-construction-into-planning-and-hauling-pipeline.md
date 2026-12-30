---
id: "83"
title: "Split Construction into Dedicated Planning & Hauling Tabs with Bidirectional Pipeline"
status: completed
target_version: "v1.7.2"
priority: p1
ai_connectivity: low
depends_on:
  - "[[70-field-manual-to-archive]]"
  - "[[75-depot-plan-linking]]"
  - "[[80-squadron-cohesion-presence-identity-and-contextual-comms]]"
  - "[[81-missions-tab-overhaul-and-navrail-placement]]"
shipped_modules: []
tags: [plan, trailblazers, planning, hauling, pipeline, navrail, ux]
updated: 2026-12-30
---

# Plan 83: Split Construction into Dedicated Planning & Hauling Tabs with Bidirectional Pipeline

> **Antigravity Prompt:**
> Implement Plan 83 (`plans/backlog/83-split-construction-into-planning-and-hauling-pipeline.md`): split `ConstructionPage.tsx` into two dedicated top-level tabs inside `Trailblazers` in `NavRail.tsx`—**`Planning`** (`planning` view: architecture, 3D slot placement, Two-Light Accord master blueprint, Trailblazers points & Top-2 economy protection, ARX planned names, and observed-asset linking) and **`Hauling`** (`hauling` view: active construction depots, ship cargo match, hauling claims, sourcing drawer, Depot Comms, Colony Haulage Ledger, and Colonization Timeline)—while keeping `Trailblazers` cleanly ordered as `Planning`, `Hauling`, `Carriers` and redirecting legacy `construction` routes seamlessly (`construction --tab planning` → `planning`, `construction` / `construction --tab hauling|timeline` → `hauling`). Wire a bidirectional **Planning ↔ Hauling Pipeline** via `appStore.ts`: (1) **Planning → Hauling** ("Stage for Hauling" promotes a planned slot to `active`, pre-computes its shopping manifest, and opens `Hauling` focused on that staged build with a `"Staged Blueprint · Awaiting Beacon"` card that auto-binds to the real `active_depots.plan_id` via Plan 75 once deployed in-game); (2) **Hauling → Planning** ("Open / Adopt in Planning" on any unlinked depot jumps straight into `Planning` focused on that `bodyId` + `slotKind` + inferred facility type, plus a completion handoff banner when a linked depot finishes). Zero Supabase migrations; verify with `tsc --noEmit`, `vitest run`, and Plan 74 token compliance.

> **Status:** Ready for Approval (`v1.7.2`)
> **Depends on:** Plans `70`, `75`, `80`, `81`
> **Goal:** Separate Trailblazers architectural Planning from cockpit Hauling execution into two focused top-level workspaces connected by a first-class Planning ↔ Hauling pipeline.

---

## 1. Current Codebase Gap & Non-Goals

- **Current Gap:**
  - `ConstructionPage.tsx` currently bundles two fundamentally different mental modes behind sub-tabs:
    1. **System Architecture (`PlanningTab.tsx`):** Long-horizon multi-era slot planning, 3D body placement, Trailblazers T2/T3 escalation math, Top-2 economy cannibalization checks, ARX planned names, and observed asset reconciliation.
    2. **Live Cockpit Execution (`HaulingTab.tsx` + `ConstructionTimelineTab.tsx`):** Active construction depot deficits, live ship hold matching, hauling task claims, Sourcing Drawer, Depot Comms, and delivery history.
  - Because `Planning` and `Hauling` share one `construction` nav entry, switching between designing a build and hauling its commodities requires nested sub-tab hops, and there is no explicit handoff pipeline connecting a staged blueprint in Planning to an active hauling queue (or an unlinked in-game depot back to Planning).
- **Non-Goals:**
  - No Rust database or Supabase schema changes (reuses `construction_plans.status = 'planned' | 'active' | 'built'` and Plan 75's `active_depots.plan_id` real linking).
  - No breaking external Control Bridge or saved keybind regressions (`construction` stays accepted as a backwards-compatible redirect to `hauling`, or `planning` when `--tab planning` is passed).

---

## 2. Guardrails Check

- [x] Preserves HIP 88323 (`560182888811`) as Primary Home and all Two-Light Accord blueprint data
- [x] Zero outbound public telemetry; works 100% in Local-Only Mode and Zero-AI Mode
- [x] Backwards-compatible Control Bridge & FlightStatusStrip / Dashboard / ShareCard navigation (`construction` redirects cleanly; `planning` and `hauling` become first-class `NavSection` IDs)
- [x] Plan 74 UI token compliance (zero raw hex / arbitrary px classes)

---

## 3. Architecture, Pipeline & UI Surface

- **NavRail (`Trailblazers` Group):**
  - `Trailblazers`: **`Planning`** (`Compass`), **`Hauling`** (`Truck`, with live active-depot count badge), **`Carriers`** (`Ship`).
- **Top-Level Views (`PlanningPage.tsx` & `HaulingPage.tsx`):**
  - **`PlanningPage.tsx` (`planning` view):**
    - Dedicated architectural command header (system name, Global/Local layer badge, live `T2 NET` / `T3 NET` points badges, `Field Manual` link to `Archive`, and 1-click **Open Hauling Queue** pill).
    - Renders `PlanningTab` (with full `DockedMarketProvider` + `SourcingDrawer` support) and consumes `pendingPlanningFocus` from `appStore.ts` to auto-scroll/select a target `bodyId`, `slotKind`, or unlinked depot for adoption.
  - **`HaulingPage.tsx` (`hauling` view):**
    - Dedicated execution command header (active depots count, staged blueprints count, live hold match, and 1-click **Open Planning Blueprint** pill).
    - Focused sub-tabs: **`Active Depots`** (existing `HaulingTab` + new **Staged from Planning** strip for `plan.status === "active"` blueprints awaiting in-game beacon drop) and **`Timeline`** (`ConstructionTimelineTab`).
    - Wraps `DockedMarketProvider`, `DockedStationBanner`, `ActiveShipCargoBar`, and `SourcingDrawer` so cockpit hauling stays 100% uninterrupted.
- **Bidirectional Planning ↔ Hauling Pipeline (`src/lib/construction/pipeline.ts` + `appStore.ts`):**
  - **Forward (`Planning` → `Hauling`):**
    - Pure helper `deriveStagedBlueprintsAwaitingDepot(plans, depots, catalog, bodies)` identifies `plan.status === "active"` items that do not yet have a linked `active_depots.plan_id` match and computes their exact estimated commodity shopping manifest from `catalog`.
    - In `PlanningTab`, clicking **"Stage for Hauling"** on a planned slot updates its status to `"active"` (via existing `upsertConstructionPlan`), sets `pendingHaulingFocus = { planId }`, and navigates straight to `hauling`!
    - In `HaulingPage`, a compact **"Staged from Planning (Awaiting In-Game Beacon)"** strip shows staged builds with their pre-computed commodity tonnage, 1-click **Sourcing** and **Stage on Carrier** triggers, and an **Unstage** toggle. The moment the commander deploys the beacon in-game, Plan 75 auto-links the depot to `plan_id` and it graduates seamlessly into the live Active Depots section.
  - **Reverse (`Hauling` → `Planning`):**
    - Pure helper `findUnlinkedActiveDepots(depots, plans)` identifies observed active depots whose `planId == null`.
    - On every unlinked depot header in `HaulingTab`, a crisp **"Link / Adopt in Planning"** button sets `pendingPlanningFocus = { bodyId, marketId, stationName, inferredFacilityKey }` and opens `planning` right at that body/slot!
    - When a linked depot completes (`depot.complete && depot.planId`), show a concise **"Completed · Review Next Slot in Planning"** jump button.
- **Control Bridge & Compatibility (`controlBridge.ts`, `types.ts`, `keybinds.ts`, `uiPrefs.ts`, `App.tsx`, `FlightStatusStrip.tsx`):**
  - Add `"planning"` and `"hauling"` to `NavSection`, `VALID_NAV_SECTIONS`, `WORKSPACE_KEYBIND_TARGETS`, `HIDEABLE_WORKSPACES`, `shareCard.ts`, and `control_bridge.rs`.
  - In `controlBridge.ts`: `construction --tab planning` redirects to `planning`; `construction` or `construction --tab hauling` redirects to `hauling` (`subTab: "depots"`); `construction --tab timeline` redirects to `hauling` (`subTab: "timeline"`).
  - Update `FlightStatusStrip` hold/depot-match click target to open `"hauling"` directly.

---

## 4. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M83.1** | Pure `src/lib/construction/pipeline.ts` (`deriveStagedBlueprintsAwaitingDepot`, `findUnlinkedActiveDepots`) + `appStore` handoff state (`openPlanningWithFocus`, `openHaulingWithFocus`) | Vitest suite (`plan83PlanningHaulingPipeline.test.ts`) verifying forward staged-blueprint manifest resolution, Plan 75 auto-graduation once `depot.planId` binds, and reverse unlinked-depot detection |
| **M83.2** | `PlanningPage.tsx` + `HaulingPage.tsx` + `NavRail.tsx` (`Trailblazers`: Planning, Hauling, Carriers) + `App.tsx` + `controlBridge.ts` redirects + `keybinds.ts` + `uiPrefs.ts` | Legacy `construction --tab planning/hauling/timeline` redirect tests + updated `VALID_NAV_SECTIONS` |
| **M83.3** | Wire **"Stage for Hauling"** in `PlanningTab.tsx` and **"Staged from Planning"** + **"Link / Adopt in Planning"** in `HaulingTab.tsx` / `HaulingPage.tsx` | `tsc --noEmit`, `vitest run`, Plan 74 zero-raw-hex compliance |

---

## 5. Risks & Edge Cases

- **Existing `"construction"` links across the app:** Dashboard, Comms `[JUMP:construction]`, Factions, and `FlightStatusStrip` currently call `setActiveView("construction")`. Keep `activeView === "construction"` in `App.tsx` rendering `<HaulingPage />` as a safe fallback while updating direct links (`hauling` for depot/hold actions, `planning` for blueprint actions).
- **Duplicate manifest counting:** Staged blueprints awaiting a beacon must NOT double-count commodities once a real `active_depots` row links via `plan_id`; `deriveStagedBlueprintsAwaitingDepot` strictly excludes any `plan.id` referenced by `depots.some((d) => d.planId === plan.id)`.

---

## Follow-Up Prompt

> Implement Plan 83 (`M83.1` → `M83.3`), run `npx.cmd tsc --noEmit` and `npx.cmd vitest run`, verify the bidirectional Planning ↔ Hauling handoff visually, write `plans/review/83-review.md`, and promote to `plans/completed/`.
