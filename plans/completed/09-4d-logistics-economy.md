---
id: "09"
title: "4D Logistics Optimizer & System-Wide Economy Matrix"
status: done
target_version: "v1.0"
priority: p1
ai_connectivity: high
depends_on:
  - "[[00-ai-relic-v1-foundation-roadmap]]"
shipped_modules:
  - src/lib/orbital/logistics.ts
  - src/lib/trailblazers/planner.ts
  - src/components/carriers/CarrierStagingPage.tsx
  - src/components/construction/PlanningTab.tsx
tags: [plan, 4d-orbital, logistics, economy, carriers]
updated: 2026-12-27
---

# Phase 9: 4D Logistics Optimizer & System-Wide Economy Matrix

- **Status:** `Verified`
- **Target Area:** Frontend Math (`lib/orbital/logistics.ts`, `lib/trailblazers/planner.ts`) + UI (`CarrierStagingPage`, `PlanningTab`)
- **Depends On:** Phase 1 `f64` Kepler Engine, Phase 4 Trailblazers v2 Planner, Phase 5 Carrier Staging

## 1. Goal
Put HIP 88323's `f64` 4D orbital engine to direct operational use for haulers and architects: predict minimum/maximum supercruise transit distances over 7 to 30 days between parked carriers and active depots, auto-pack a 25,000 t carrier shopping manifest grouped by producing economy, and surface a system-wide Strong/Weak economy link matrix across all 38 HIP 88323 bodies.

## 2. Guardrails Check
- [x] Hard-scoped to HIP 88323 (`560182888811`)
- [x] Uses `f64` `propagateSystemAtEpoch` and `distanceBetweenBodiesLs`
- [x] Zero outbound public telemetry (sourcing stays read-only)

## 3. Math & Module Additions
- **`src/lib/orbital/logistics.ts`:**
  - `computeTransitWindowCurve(bodies, fromBodyId, toBodyId, startEpochS, days, samples)` -> `{ currentLs, minLs, minEpochS, maxLs, maxEpochS, meanLs, points }`.
  - `buildCarrierLoadoutPlan(depots, carriers, shipCargoCapacity, maxCarrierTons)` -> economy-grouped 25,000 t buy list minus staged holds, exact hauler trip counts.
- **`src/lib/trailblazers/planner.ts`:**
  - `computeSystemEconomyMatrix(bodies, plans, catalog)` -> summary of every body with planned/active/built slots, top-2 protected economies, Strong/Weak link counts, and cannibalization warnings.

## 4. UI Surfaces
- **CarrierStagingPage:** Collapsible **4D Supercruise Window Predictor** (interactive SVG distance curve + "Jump System Map to Optimal Window" button) and **25,000 t Carrier Loadout Manifest** grouped by producing economy.
- **PlanningTab:** Collapsible **HIP 88323 System-Wide Economy Link Matrix** above the body inspector.

## 5. Verification Gate
1. Vitest unit tests verify exact `f64` transit curve min/max windows, carrier 25,000 t loadout packing, and multi-body economy link bleed.
2. `npm.cmd run build` passes cleanly.
3. Live visual verification at `1280x760` and `1100x720` confirms clean SVG curve rendering and responsive tables.
