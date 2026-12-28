---
id: "66"
title: "Colony Plan, Stage & Era Completion Tracking (Sungate Built)"
status: completed
target_version: "v1.6.4"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[37-colony-planned-names-and-arx-rename-calculator]]"
shipped_modules: []
tags: [plan, grok, construction, planning, master-blueprint, eras, completion]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/66-colony-plan-stage-and-era-completion-tracking.md in full, then implement Plan 66 (M66.1-M66.3) following the locked decisions in Section 3. Reuse the existing construction_plans.status values (planned | active | built); do not add a new status column, table, or Supabase migration. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run only when Elite Dangerous is closed, and leave Plan 66 in plans/backlog/ for Grok review in plans/review/66-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 66: Colony Plan, Stage & Era Completion Tracking (Sungate Built)

> **Identity: Grok**
> **Status:** Backlog. Planning only; no app source changed.
> **Source:** Dylan (2026-12-28 voice): "I need to be able to mark plans, stages of plans or eras in planning as done. The Sungate trade outpost is built." Grounded in a 2026-12-28 read-only inspection of `src/lib/trailblazers/masterPlan.ts`, `src/lib/trailblazers/planner.ts`, `src/components/construction/MasterBlueprintPanel.tsx`, `src/components/construction/PlanningTab.tsx`, and `src-tauri/src/db/mod.rs`.

---

## 1. Verified Findings: How Colony Plans, Eras & Sungate Are Stored Today

### 1.1 Individual plans already have a three-state status
- `ConstructionPlanItem.status` is `"planned" | "active" | "built"` (`src/lib/trailblazers/planner.ts:67`).
- It is persisted in `relic.db` table `construction_plans`, column `status TEXT NOT NULL DEFAULT 'planned'` (`src-tauri/src/db/mod.rs:285-300`), read by `load_construction_plans_for_system` (`mod.rs:2377`) and written by `upsert_construction_plan_for_system` (`mod.rs:2425`).
- Frontend writes go through `upsertPlanItem` (`src/lib/ipc.ts:261`) -> `upsert_plan_item` (`src-tauri/src/commands.rs`), which also pushes `status` to the Supabase global layer for Global YTEC items (`commands.rs:~253`). No schema change is needed to store completion.
- **UI toggle already exists for individual plans:** `handleCycleStatus` (`PlanningTab.tsx:512-522`) cycles `planned -> active -> built -> planned` when the pilot clicks the status badge in the build queue (`PlanningTab.tsx:1650-1660`). The add-plan form offers Planned / Active / Built (`PlanningTab.tsx:1487-1489`). Queue filters: All, Queued (`status !== "built"`), Built, Era I-IV (`PlanningTab.tsx:1581-1589`, `:619-624`).

### 1.2 Eras exist only as static blueprint metadata
- `MasterPlanEraId = 0 | 1 | 2 | 3 | 4` and `MASTER_PLAN_ERAS` (`masterPlan.ts:4, 48-90`): Era 0 Observed Baseline, Era I Bright Gate & High-Tech Flagship, Era II Verdant Archipelago & Red Reach, Era III Accord Ring, Era IV Tilted Anvil & Crimson Skunkworks.
- A plan's era is derived, not stored: `extractEraFromPlanItem` (`masterPlan.ts`) parses the `accord-e<N>-` id prefix or the `[Era ...]` notes tag.
- **There is no "stage" entity separate from eras.** In the UI, "stage" is a verb: "Stage Era 0 + Era I", "Stage Full Plan", `buildMasterPlanStageBatch` (`masterPlan.ts`), `handleStageBlueprintBatch` (`PlanningTab.tsx:556`). So "stages of plans" maps onto eras.
- Era cards in `MasterBlueprintPanel.tsx:64-86` compute `loaded` (matching plan exists) and `built` (matching plan has `status === "built"`) per era, and show `"{built} built"` or `"{missing} open"`. The header shows `totals.built` / `totals.loaded` (`:180-186`). The progress bar uses `loaded / total` (staged), not built.
- **No era-level done state, badge, or collapse exists.** Era status badges on blueprint rows (`MasterBlueprintPanel.tsx:~388`) are read-only text (`built` / `planned` / `active` / `unloaded`).
- `MasterBlueprintPanel` renders only when the active system is HIP 88323 (`PlanningTab.tsx:949`, `isHip88323`).

### 1.3 Sungate
- The trade outpost is `TWO_LIGHT_ACCORD_PLAN` entry **`accord-e1-02-a1-gate`**, `customName: "A 1 Sun-Gate Trade Outpost"`, `era: 1`, `bodyId: 5`, `slotKind: "orbital"`, `facilityKey: "outpost_commercial"`, `priority: 15`, **`status: "planned"`** (`masterPlan.ts:337-346`).
- It is not referenced anywhere in `src-tauri/`; its live state is whatever row exists in `construction_plans` (matched by id, or by body + slot kind + cleaned name via `findMatchingExistingPlan`).
- Consequence: "Clear Unbuilt" (`MasterBlueprintPanel.tsx`, `totals.unbuiltAccordIds` = accord items with `status !== "built"`) would delete Sun-Gate while it is still `planned`/`active`.

### 1.4 Markdown `plans/` workflow status (read-only spot check)
- Backlog frontmatter: 13 files `status: backlog`, Plan 50 `status: brainstorm`. No `in_progress` in use.
- Completed frontmatter is inconsistent: mostly `done`, but also `planned` (e.g. 25-29, 31-34, 36-38), `review` (30), `completed` (35). Folder location, not the field, is the real done marker.
- This plan does **not** edit any file in `plans/completed/`. Normalizing those values is a separate housekeeping decision for Dylan.

---

## 2. Goal
Let a pilot mark any colony plan, and any Master Blueprint era, as Planned, In Progress, or Done (Built), see completed eras clearly and out of the way, and have the Sun-Gate Trade Outpost recorded as Built.

## 3. Locked Decisions
1. **Reuse existing status values.** Stored progression stays `planned` (= Planned) -> `active` (= In Progress) -> `built` (= Done / Built). No new column, table, enum value, or Supabase migration. Existing rows and every `status === "built"` check keep working unchanged.
2. **Era completion is derived by rollup, with an optional manual override.** An era is Done when every blueprint entry in it matches an existing plan with `status === "built"`; In Progress when any matching plan is `active` or `built` but not all are built; otherwise Planned. A manual override (Done / In Progress / Planned / Auto) wins over the rollup.
3. **Override storage is local and additive:** `localStorage` key `airelic.planning.eraStatus.v1:<systemAddress>:<layer>` holding a JSON map of era id -> override. Missing, malformed, or unknown values fall back to Auto. No `relic.db` change. Era overrides are per device and not synced (acceptable: they are a display preference over data that is itself synced).
4. **Sungate:** change `accord-e1-02-a1-gate` in `masterPlan.ts` from `status: "planned"` to `status: "built"` so future staging writes it as built. For databases where it is already staged as `planned`/`active`, add an explicit **"Mark Sun-Gate Built"** action in the Master Blueprint (no silent write on load), which upserts the matched row with `status: "built"` through the existing `upsertPlanItem` path. If it is not staged yet, staging Era I writes it as built.
5. Do not change ledger math, T2/T3 sequencing, staging dedupe, or "Clear Unbuilt" rules beyond the natural effect of Sun-Gate becoming `built`.
6. Master Blueprint stays HIP 88323-only as today.

---

## 4. Milestones

### M66.1 - Status Progression Model (`planned` | `active` | `built`)
- Add pure helpers in `src/lib/trailblazers/masterPlan.ts` (or a sibling module):
  - `planCompletionLabel(status)` -> `"Planned" | "In Progress" | "Done (Built)"`.
  - `deriveEraCompletion(eraId, plans)` using `findMatchingExistingPlan` over `TWO_LIGHT_ACCORD_PLAN` entries of that era, returning `{ state, built, total }` per Decision 2.
  - `loadEraOverrides(systemAddress, layer)` / `saveEraOverride(...)` per Decision 3, tolerant of missing or malformed JSON.
  - `resolveEraCompletion(derived, override)`.
- Flip `accord-e1-02-a1-gate` to `status: "built"` (Decision 4). Check `masterPlan.test.ts` still passes; update only assertions that depended on Sun-Gate being planned.

### M66.2 - UI Controls in Construction -> Planning / Master Blueprint
- **Individual plans:** keep the existing click-to-cycle badge in the build queue (`PlanningTab.tsx:1650`), but show the friendly labels (Planned / In Progress / Done) and update its tooltip. Optionally allow direct selection instead of cycling; cycling must still reach every state.
- **Blueprint rows:** make the read-only status badge on each staged Master Blueprint entry a control that sets Planned / In Progress / Done (Built) on the matched plan via `upsertPlanItem` + refresh. Unstaged entries keep showing `unloaded`.
- **Era cards:** show a completion badge (`Done`, `In Progress n/total built`, `Planned`) and a small override menu (Auto / Planned / In Progress / Done). Switch the era progress bar to built / total, keeping the staged count as text.
- **Completed eras:** a Done era card is visually distinct (built green accent, check icon) and its detail list is collapsed by default; the pilot can still expand it. Default the selected era to the first era that is not Done.
- **Sungate:** show "Mark Sun-Gate Built" on the `accord-e1-02-a1-gate` row only while its matched plan exists and is not `built`.
- Respect Global YTEC write permissions and Local-Only Mode exactly as existing plan edits do (same `upsertPlanItem` path; surface errors through the existing `planError`).

### M66.3 - Tests (Vitest)
- Status label mapping for all three stored values.
- Era rollup: all built -> Done; mixed active/built -> In Progress; none started or unstaged -> Planned; unmatched entries count as not built.
- Override precedence and fallback to Auto for missing/malformed stored values; key scoping by system address and layer.
- Backward compatibility: plans loaded without a meaningful status (default `'planned'`) behave as Planned.
- Sun-Gate: `accord-e1-02-a1-gate` is `built` in `TWO_LIGHT_ACCORD_PLAN`, and `buildMasterPlanStageBatch` stages it with `status: "built"`.
- Existing `masterPlan.test.ts` era checks still pass.

## 5. Out of Scope
- Editing `plans/completed/` frontmatter.
- Syncing era overrides to Supabase.
- Showing the Master Blueprint outside HIP 88323.
