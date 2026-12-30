---
id: "75"
title: "Real Construction-to-Plan Linking via Depot plan_id"
status: completed
approval: pending-dylan
target_version: "v1.6.5"
priority: p2
ai_connectivity: none
identity: Grok
depends_on:
  - "[[66-colony-plan-stage-and-era-completion-tracking]]"
  - "[[71-global-sync-stale-row-clobber]]"
shipped_modules: []
tags: [plan, grok, construction, planning, depots, plan-linking, sync, sqlite, supabase]
updated: 2026-12-30
---

## Antigravity Prompt (Copy & Paste)

```text
Do not start until Dylan has approved Plan 75 (approval: pending-dylan) and answered Open Questions Q1-Q3 if he wants to override the defaults. Once approved, read C:\Users\YTEC\Projects\AI-Relic\plans\backlog\75-depot-plan-linking.md in full and implement Plan 75 (M75.1-M75.7) following the locked decisions D1-D12 in Section 4: persist active_depots.plan_id when an observed depot is imported into a plan and when a plan item is placed or staged next to an unambiguous depot, auto-match arriving journal depots (handle_construction_depot and the docked stub) to a plan on the same system and body only when the match is unambiguous, add a manual link/unlink command and UI fallback, mark a linked plan built when its depot completes and queue the global status push for the next sync, drive the Planning "IN PLAN" badge from the real link with the old name match kept only as a "SUGGESTED LINK" hint, fix the three latent sync gaps (pull ON CONFLICT dropping plan_id, push sending local NULL over a remote link, local plan delete leaving a dangling plan_id), add the local plan_id index and one-time unambiguous backfill, and write no Supabase migration (never apply 0013_npc_encounters.sql). Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, and run these tests one after another: cargo test --jobs 2, npx.cmd tsc --noEmit, npx.cmd vitest run --maxWorkers=2. When the code and tests pass, move the plan to plans/completed/, update plans/README.md, and write plans/review/75-review.md, including a copy-pasteable follow-up prompt if there are follow-ups.
```

---

# Plan 75: Real Construction-to-Plan Linking via Depot plan_id

> **Identity: Grok**
> **Status:** Ready for implementation, but **do not build until Dylan approves** (`approval: pending-dylan`). Planning only; no app source or database changed.
> **Source:** Dylan (2026-12-28 voice) approved writing a plan for real construction-to-plan linking after the read-only trace showed that depot rows carry a `plan_id` column that no code ever writes. Grounded in that trace of `PlanningTab.tsx`, `ObservedAssetsPanels.tsx`, `planner.ts`, `ipc.ts`, `commands.rs`, `db/mod.rs`, `journal/parser.rs`, `sync/ytec_client.rs`, `supabase/migrations/0001` and `0014`, the local `relic.db` (read-only), and live Supabase reads.

---

## 1. Verified Current State (from the trace)

### 1.1 Two different "constructions"
- **Planned construction (plan item):** local `construction_plans` (`id TEXT PRIMARY KEY, layer, body_id, slot_kind, slot_index, facility_key, custom_name, status, priority, notes, updated_by, updated_at`, `src-tauri/src/db/mod.rs:301-314`; plus `owner_user_id` at `:687` and `system_address` at `:997-1002`). Cloud copy: `hip88323_plans` (`supabase/migrations/0001_ytec_core.sql:23-35`, `system_address` added in `0009:39-40`). Status is `planned | active | built`.
- **In-game construction (journal depot):** local `active_depots` (`market_id INTEGER PRIMARY KEY, body_id, plan_id TEXT, station_name, progress, complete, failed, ...`, `db/mod.rs:316-328`; plus `build_type` at `:695` and `system_address` at `:991-996`). Cloud copy: `hip88323_depots` (`0001:37-48`).

### 1.2 The link column exists but is never written
- Supabase: `hip88323_depots.plan_id TEXT REFERENCES public.hip88323_plans(id) ON DELETE SET NULL` (`0001:40`). Live constraint `hip88323_depots_plan_id_fkey` confirmed with the same definition. `0014_rls_hardening.sql:395-396` adds `idx_hip88323_depots_plan_id`.
- Local: `active_depots.plan_id TEXT` (`db/mod.rs:319`) has **no foreign key**; `PRAGMA foreign_key_list(active_depots)` is empty and `PRAGMA foreign_keys` is 0.
- No join table; plan rows carry no market id.
- `plan_id` appears in Rust only as the column, reads (`db/mod.rs:1903, 1919, 1941, 1958`; `journal/models.rs:39`), the push payload (`sync/ytec_client.rs:121`) and the pull insert (`ytec_client.rs:468, 488`). No `INSERT`/`UPDATE` in app code sets it.
- Data: all 9 local depots and all 4 live depots have `plan_id` NULL.

### 1.3 Create paths
- **Placing a plan item:** `PlanningTab.handleAddPlan` (`src/components/construction/PlanningTab.tsx:482-503`) -> `upsertPlanItem` (`src/lib/ipc.ts:264-268`) -> `upsert_plan_item` (`src-tauri/src/commands.rs:206-269`). Global layer pushes to `hip88323_plans` first (`commands.rs:243-261`, `ytec_client.rs:599-621`), then SQLite upsert (`commands.rs:267`, `db/mod.rs:2441-2485`). Depots are never touched.
- **Importing an observed depot into the plan:** `handleImportObservedToPlan` (`PlanningTab.tsx:373-394`) creates a new plan row with a generated id, copying body, slot kind, suggested facility and clean name, with notes `Imported from <source> (<stationType>)`. It stores no market id and sets no `plan_id`. The button is in `ObservedAssetsPanels.tsx:346-358`, fed by `onImportAsset` (`PlanningTab.tsx:1378`).
- **Blueprint staging:** `handleStageBlueprintBatch` (`PlanningTab.tsx:566-585`) writes plans only.
- **Journal depot:** `ColonisationConstructionDepot` (`journal/parser.rs:1184`) -> `handle_construction_depot` (`parser.rs:2046`), insert at `parser.rs:2137-2155`. Docked depot stub `register_docked_construction_depot` insert at `parser.rs:1996-2012` (called at `parser.rs:1000`). Neither insert includes `plan_id`. `body_id` is filled later by `COALESCE` (`parser.rs:658, 1985, 2144`). Nothing matches a depot to a plan, and there is no manual link action.

### 1.4 The only association today is a display-only name match
- `selectedPlanCleanNames` (`PlanningTab.tsx:427-435`) collects `stripConstructionPrefix(p.customName).toLowerCase()` for plans on the selected body.
- `BodyObservedAssetsPanel` marks an asset `alreadyPlanned` when `plannedCleanNames.has(asset.cleanName.toLowerCase())` (`ObservedAssetsPanels.tsx:261-263`) and shows **IN PLAN** (`:340-344`).
- `stripConstructionPrefix` removes `Orbital|Planetary Construction Site:` (`src/lib/trailblazers/planner.ts:973-976`). Depot assets carry `marketId` and key `depot:<marketId>` (`planner.ts:1142-1169`).
- `snapshot.plans` is loaded for the active layer only (`db/mod.rs:2199`, `load_construction_plans_for_system` at `:2393-2406`).

### 1.5 Update and delete
- Plan status is changed by hand, cycling planned -> active -> built -> planned (`PlanningTab.tsx:513-535`). Depot progress/completion comes only from the journal (`parser.rs:2149-2151`, `:2250`, and completion via `mark_matching_depot_completed_if_permanent` at `:920`, `:1016`, defined at `:2564-2575`). Neither side updates the other.
- Delete plan: `handleDelete` (`PlanningTab.tsx:557-559`) / batch removal (`:587-595`) -> `deletePlanItem` (`ipc.ts:273`) -> `delete_plan_item` (`commands.rs:272-300`). Global plans are deleted remotely first (`commands.rs:290-293`, `ytec_client.rs:623-641`), then locally (`db/mod.rs:2487-2491`). Remote FK sets depot `plan_id` NULL; locally nothing clears it.
- No depot delete exists anywhere, and sync never deletes depots.

### 1.6 Sync gaps (latent today because every `plan_id` is NULL)
- **Pull:** depot merge inserts `plan_id` (`ytec_client.rs:467-470`) but the `ON CONFLICT DO UPDATE` list (`ytec_client.rs:471-482`) omits `plan_id`, so an existing local depot never receives a remote link.
- **Push:** payload always includes `"plan_id": d.plan_id` (`ytec_client.rs:121`) when the local row is newer (`:114`, `local_row_is_newer` at `:29`). A newer local row with NULL would overwrite a remote link.
- **Plans pull replaces global plans wholesale:** `DELETE FROM construction_plans WHERE layer = 'global'` then reinsert (`ytec_client.rs:416`). Any local-only status change to a global plan is lost on the next sync unless pushed.
- **Plan pushes are architect-only:** `push_architect_plan_item` rejects non-architects (`ytec_client.rs:602-604`).
- Global sync runs from `sync_global_state` (`commands.rs:752`, depot push/pull at `:784`, merge at `:813`), called from `App.tsx:529`, Settings, Comms and Gallery.

### 1.7 Layer constraint
- Local-layer plans exist only in SQLite (`plan-a2a-coriolis-refinery`, `plan-a2-mining-t1-01`); live `hip88323_plans` has neither id. Pushing a local-layer plan id into `hip88323_depots.plan_id` would violate the remote FK and fail the depot push.

---

## 2. Backfill Check on Current Local Data (read-only, 2026-12-28)

Rule evaluated: same `system_address` and `body_id`, normalized depot name (`stripConstructionPrefix` + trim + lowercase) equals normalized plan `custom_name`, slot kind agrees (depot name contains "planetary" -> surface, else orbital, as `planner.ts:1145-1146`), and the plan is not already linked to another depot.

| Depot | Body | State | Name match | Result |
|---|---|---|---|---|
| 3960427010 Chaviano Relay | 1 (HIP 88323 A) | complete | `accord-e0-06-chaviano` (built) | link |
| 3961601538 Fibonacci City | 5 (A 1) | complete | none (only `accord-e1-02-a1-gate` "A 1 Sun-Gate Trade Outpost", planned) | NULL |
| 3965534722 Magellan's Pride | 6 (A 2) | in progress | none (orbital plan there is `accord-e1-06-a2-ocellus`) | NULL |
| 4411824643 Dhillon Mineralogic Territory | 6 (A 2) | complete | `accord-e0-13-dhillon` (built) | link |
| 3966627842 Evangelisti Reach | 7 (A 2 a) | complete | `plan-1798108819702-c70hk` (built); local `plan-a2a-coriolis-refinery` has a different name | link |
| 3963599618 Friend Enterprise | 23 (B 3) | complete | `accord-e0-12-friend` (built) | link |
| 3954568706 North Terminal | 38 (C 3) | complete | `accord-e0-11-north` (built) | link |
| 3963589890 Lee's Inheritance | 42 (C 5) | complete | `accord-e0-07-lees` (built) | link |
| 3967712514 Raimi Expedition | 30 (system 628902365547) | in progress | no plans in that system | NULL (out of scope) |

**6 of 9 local depots would be linked** by the one-time backfill. All 6 matched plans are already `built`, so the backfill changes no plan status. Facility/build-type fallback adds no further links on today's data: Fibonacci City and Magellan's Pride have `build_type` NULL.

---

## 3. Milestones

### M75.1 — Link engine in Rust (matching, linking, unlinking)
- New module functions in `src-tauri/src/db/` (one file, e.g. `db/depot_plan_links.rs`, no folder reshuffle):
  - `normalize_link_name(name)`: strip leading `Orbital Construction Site:` / `Planetary Construction Site:` (case-insensitive), trim, lowercase. Mirrors `stripConstructionPrefix` (`planner.ts:973-976`) plus the badge's `toLowerCase()`.
  - `depot_slot_kind(station_name)`: "planetary" in name -> `surface`, else `orbital` (`planner.ts:1145-1146`).
  - `match_depot_to_plan(conn, market_id) -> Option<String>`: candidates are plans with the same `system_address` and `body_id` as the depot, same slot kind, and not already linked to a different depot.
    1. Name tier: candidates whose normalized `custom_name` equals the normalized depot name. Exactly one -> match.
    2. Facility tier, only if the name tier found none and the depot has a known `build_type`: candidates with `facility_key = build_type`. Exactly one -> match.
    3. Otherwise (zero or several) -> no match, leave NULL.
    - Skip depots with `body_id` NULL and names starting with `$EXT_PANEL_` (colonisation ships).
    - If both a global and a local plan match, prefer the global plan only when it is the single global match; otherwise ambiguous -> NULL.
  - `link_depot_to_plan(conn, market_id, plan_id)`: validates the plan exists, is in the same system, and is not linked to another depot; sets `plan_id` and bumps `updated_at`; clears `plan_link_cleared`. If the depot is `complete = 1`, runs the M75.3 built transition.
  - `unlink_depot_plan(conn, market_id)`: sets `plan_id = NULL`, `plan_link_cleared = 1`, bumps `updated_at`.
  - `auto_link_depot(conn, market_id)`: if the depot's `plan_id` is NULL and `plan_link_cleared = 0`, link to `match_depot_to_plan`.
- Never overwrite an existing non-NULL `plan_id` automatically.

### M75.2 — Write the link on create/update
- **Import observed depot:** after `upsert_construction_plan` in the import flow, link the depot. Add an optional `linkMarketId` argument to `upsert_plan_item` (`commands.rs:206`) that the import path passes from `asset.marketId` (`PlanningTab.tsx:373-394`); when present and the depot is unlinked, set `active_depots.plan_id` to the saved plan id.
- **Place or stage a plan item:** at the end of `upsert_plan_item`, for each unlinked depot on the same system and body, run `auto_link_depot`. This covers `handleAddPlan` (`PlanningTab.tsx:482-503`) and blueprint staging (`:566-585`) without UI changes.
- **Journal depot arrives:** call `auto_link_depot` after the upserts in `handle_construction_depot` (`parser.rs:2137-2155`) and `register_docked_construction_depot` (`parser.rs:1996-2012`), and after `body_id` is filled in (`parser.rs:658`, `:1985`), because matching needs `body_id`.
- Link writes bump `active_depots.updated_at` so Plan 71's newer-row check (`ytec_client.rs:114`) pushes them.

### M75.3 — Mark the linked plan built when its depot completes
- Add `mark_linked_plan_built(conn, market_id)`: if the depot is `complete = 1`, `failed = 0`, and has `plan_id`, and that plan's status is not `built`, set `construction_plans.status = 'built'` and bump the plan's `updated_at`.
- Call it from `mark_matching_depot_completed_if_permanent` (`parser.rs:2564-2575`, reached from `:920` and `:1016`), after the `ColonisationConstructionDepot` upsert when `complete` is true (`parser.rs:2150`), and after linking an already-complete depot (M75.1/M75.2).
- **Global plans:** the parser is synchronous and cannot push. Record the plan id in a local pending list (`app_settings` key `pending_plan_status_pushes`, JSON array). `sync_global_state` (`commands.rs:752`) pushes pending ids through `push_architect_plan_item` (`ytec_client.rs:599-621`) **before** pulling plans, then removes pushed ids. If the session is not an architect, or the push fails, keep the id pending and log a `WARN`; the local status may be reverted by the wholesale global plan replace (`ytec_client.rs:416`) until an architect's client pushes it.
- **Local-layer plans:** local status update only; they never sync.
- **Failed depot (`failed = 1`):** keep the link, do not change plan status (D7).
- Never move a plan backwards (built stays built).

### M75.4 — Manual link / unlink fallback
- New command `set_depot_plan_link(market_id: i64, plan_id: Option<String>)` in `commands.rs`, registered in `lib.rs` next to `set_depot_build_type` (`lib.rs:444`); `Some` links (M75.1 validation), `None` unlinks. Wrapper `setDepotPlanLink` in `src/lib/ipc.ts` next to `setDepotBuildType` (`ipc.ts:293-303`).
- UI in `BodyObservedAssetsPanel` (`ObservedAssetsPanels.tsx`), only for assets with `kind === "depot"` and a `marketId`:
  - Unlinked depot: a compact "Link to plan" select listing plans on the same body and slot kind that are not linked elsewhere, plus any "SUGGESTED LINK" plan preselected.
  - Linked depot: show the linked plan's name and an "Unlink" button.
- No new page, no directory changes.

### M75.5 — Badge uses the real link
- `PlanningTab.tsx:427-435`: replace `selectedPlanCleanNames` with a lookup from `snapshot.depots` `planId` -> plan. Pass linked plan ids to the panel.
- `ObservedAssetsPanels.tsx:261-263, 340-344`: **IN PLAN** only when the depot's `planId` points to an existing plan. For a depot asset with no `planId` whose name matches a plan on the body (the old rule), show **SUGGESTED LINK** instead, with the manual link action (D8).
- Non-depot observed assets (stations, installations, settlements) have no `plan_id`; keep the existing name-match **IN PLAN** display for them, since they have no depot row to link.
- `ActiveDepot.planId` already exists in `src/lib/types.ts:178`.

### M75.6 — Fix the three latent sync gaps
- **Pull (`ytec_client.rs:471-482`):** add to the conflict update, applied only when `excluded.updated_at >= active_depots.updated_at` (existing guard at `:482`):
  - `plan_id = CASE WHEN excluded.plan_id IS NOT NULL THEN excluded.plan_id WHEN active_depots.plan_link_cleared = 1 THEN NULL ELSE active_depots.plan_id END`
  - `plan_link_cleared = CASE WHEN excluded.plan_id IS NOT NULL THEN 0 ELSE active_depots.plan_link_cleared END`
  - A newer remote NULL therefore does not erase a local link that has not been pushed yet; an explicit local unlink stays cleared.
- **Push (`ytec_client.rs:117-130`):** extend the Plan 71 depot pre-read (`fetch_remote_timestamps`, `:97`) to also read remote `plan_id`. Merge rule for the outgoing `plan_id`:
  - local non-NULL -> send local value;
  - local NULL and `plan_link_cleared = 1` -> send NULL (explicit unlink);
  - local NULL and not cleared -> send the remote `plan_id` (never push NULL over a remote link);
  - linked plan is `layer = 'local'` -> send the remote `plan_id` unchanged (local-layer ids are not in `hip88323_plans` and would violate the FK, see 1.7).
- **After pull merge:** clear `active_depots.plan_id` where it references a plan id that no longer exists in `construction_plans` (covers remote plan deletes whose FK set the remote link NULL, and remote unlinks). Run inside `apply_global_sync_to_sqlite` after plans are replaced (`ytec_client.rs:416`).
- **Local delete:** in `delete_plan_item` (`commands.rs:272-300`), after `db::delete_construction_plan` (`:299`), run `UPDATE active_depots SET plan_id = NULL WHERE plan_id = ?1`. Do **not** enable `PRAGMA foreign_keys` globally: it is off today, and turning it on would start enforcing every other implicit relationship in the schema.

### M75.7 — Local schema, backfill, Supabase
- Local SQLite in `initialize_schema_and_seed` (`db/mod.rs:241`):
  - `ensure_column(conn, "active_depots", "plan_link_cleared", "INTEGER NOT NULL DEFAULT 0")`
  - `CREATE INDEX IF NOT EXISTS idx_active_depots_plan_id ON active_depots(plan_id);`
  - One-time backfill guarded by `app_settings` key `depot_plan_link_backfill_v1`: for each depot with `plan_id` NULL, run `auto_link_depot`; set the key afterwards. Expected on current data: 6 of 9 linked (Section 2). Backfilled links bump `updated_at` so they sync.
- Supabase: **no new migration.** The FK with `ON DELETE SET NULL` (`0001:40`) already exists live, and the `plan_id` index is part of `0014_rls_hardening.sql:395-396`. If a remote migration ever becomes necessary, the next number is `0015`. `0013_npc_encounters.sql` is **ON HOLD and must never be applied.**
- Remote backfill happens through normal sync: local backfilled links are pushed when the local row is newer.

---

## 4. Locked Decisions & Open Questions

### Locked Decisions (D1–D12)
- **D1 — The link lives on the depot row** (`active_depots.plan_id` / `hip88323_depots.plan_id`). No join table, no market id on plans.
- **D2 — One depot per plan and one plan per depot.** Linking refuses a plan already linked to another depot.
- **D3 — Auto-match only when unambiguous:** same system + body + slot kind; normalized-name tier first, then `build_type` = `facility_key` tier only when the name tier is empty; exactly one candidate required.
- **D4 — Normalization matches the current badge:** `stripConstructionPrefix` + trim + lowercase.
- **D5 — Automatic logic never overwrites an existing link and never re-links a depot the user explicitly unlinked** (`plan_link_cleared = 1`) until the user links it manually.
- **D6 — Completion marks the linked plan `built`**; status never moves backwards.
- **D7 — A failed depot keeps its link and leaves the plan status unchanged.**
- **D8 — IN PLAN uses the real link for depot assets;** the old name match becomes a **SUGGESTED LINK** hint that preselects the manual link. Non-depot assets keep the name-match display.
- **D9 — Sync merge:** never push local NULL over a remote non-NULL unless explicitly unlinked; pull adopts remote non-NULL; dangling links are cleared after the plans pull.
- **D10 — Local plan delete clears `active_depots.plan_id` in `delete_plan_item`;** `PRAGMA foreign_keys` stays off.
- **D11 — Local-layer plan links stay local** and are never pushed as `plan_id`.
- **D12 — No Supabase migration; 0013 stays on hold and is never applied.** No commit or push.

### Open Questions for Dylan
- **Q1 — Global status push by non-architects:** default is to keep the built change pending until an architect's client syncs. Alternative: leave plan status manual for global plans and only auto-build local-layer plans.
- **Q2 — Facility/build-type fallback tier:** default is enabled (only when the name tier finds nothing and `build_type` is known). Alternative: name match only.
- **Q3 — Suggested-link hint:** default is to keep the name match as **SUGGESTED LINK**. Alternative: drop the name match entirely for depots.

---

## 5. Tests

### Rust (`cargo test --jobs 2`)
- `normalize_link_name` strips both prefixes and lowercases; `depot_slot_kind` maps "Planetary" to surface.
- Matching: unique name match links; two same-name candidates -> NULL; no name match + unique `build_type` match links; no name match + NULL `build_type` -> NULL; different body or system -> NULL; `body_id` NULL -> NULL; `$EXT_PANEL_` name -> NULL; plan already linked elsewhere -> not reused.
- Explicit unlink sets `plan_link_cleared`, and `auto_link_depot` does not re-link it.
- Import/place path links the depot when `linkMarketId` is given.
- Completion -> built: linked complete depot sets plan `built`; failed depot leaves status; already-built stays built; global plan id is added to the pending push list.
- `delete_plan_item` path clears `active_depots.plan_id` for the deleted plan.
- Sync merge: pull conflict copies remote non-NULL `plan_id` onto an existing local depot; newer remote NULL keeps an unsynced local link; pull keeps an explicit local unlink cleared; push merge sends remote `plan_id` when local is NULL and not cleared, NULL when cleared, and remote value when the local link targets a local-layer plan; dangling cleanup clears links to missing plans.
- Backfill links only unambiguous depots and runs once.

### Vitest (`npx.cmd vitest run --maxWorkers=2`)
- Badge helper: depot with `planId` pointing to an existing plan -> IN PLAN; depot without `planId` with a name match -> SUGGESTED LINK; depot with `planId` pointing to a deleted plan -> neither; non-depot asset keeps name-match IN PLAN.
- `tsc --noEmit` clean.

Run one after another: `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`.

---

## 6. Files to Touch
- `src-tauri/src/db/mod.rs` (schema additions, index, backfill hook, delete clearing helper) and new `src-tauri/src/db/depot_plan_links.rs`
- `src-tauri/src/journal/parser.rs` (auto-link after depot upserts and body binding; built transition on completion)
- `src-tauri/src/commands.rs` (`upsert_plan_item` link hook, `delete_plan_item` clearing, new `set_depot_plan_link`, pending status push in `sync_global_state`)
- `src-tauri/src/lib.rs` (register `set_depot_plan_link`)
- `src-tauri/src/sync/ytec_client.rs` (pull conflict `plan_id`, push merge rule, pre-read `plan_id`, dangling cleanup)
- `src/lib/ipc.ts`, `src/lib/types.ts` if needed
- `src/components/construction/PlanningTab.tsx`, `src/components/construction/ObservedAssetsPanels.tsx`
- New Vitest file for the badge helper
- `plans/README.md` on promotion
- Not touched: `supabase/migrations/*`, `NavRail.tsx`, directory layout.

---

## 7. Acceptance Criteria
1. Importing an observed depot into the plan sets that depot's `plan_id` to the new plan id.
2. Placing or staging a plan item links an unlinked depot on the same body when the match is unambiguous.
3. A journal depot arriving on a body with exactly one matching plan gets `plan_id`; ambiguous cases stay NULL.
4. Manual link and unlink work from the Planning observed-assets panel; an unlinked depot is not auto-relinked.
5. When a linked depot completes, its plan becomes `built`; global changes are pushed on the next sync before plans are pulled. A failed depot changes nothing.
6. IN PLAN on depot assets reflects `plan_id`; name-only matches show SUGGESTED LINK.
7. Pull copies remote links to existing local depots; push never clears a remote link with a local NULL unless explicitly unlinked; deleting a plan clears local depot links.
8. Backfill links 6 of the 9 current local depots (Section 2) and runs once.
9. No Supabase migration is written or applied.
10. `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run --maxWorkers=2` pass.

---

## 8. Out of Scope
- The 5 local-only depots missing from live Supabase (Fibonacci City, Magellan's Pride, Evangelisti Reach, Dhillon Mineralogic Territory, and Raimi Expedition). The earlier trace said all five are in system 628902365547; re-checking local `relic.db` shows only Raimi Expedition is in 628902365547, and the other four are in HIP 88323 (560182888811). Separate observation; not investigated here.
- Linking non-depot observed assets (finished stations, installations, settlements) to plans.
- Any depot delete feature.
- Enabling SQLite foreign keys globally.
- Any release build; builds follow the current batch rule.
