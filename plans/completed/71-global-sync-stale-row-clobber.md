---
id: "71"
title: "Global Sync: Stop Stale Local Depot and Carrier Rows Overwriting Fresher Squadron Data"
status: completed
approval: approved
target_version: "v1.6.4"
priority: p1
ai_connectivity: none
identity: Grok
depends_on:
  - "[[20-recursive-2d-orrery-and-multi-system-cloud-sync]]"
  - "[[54-backend-stability-e2ee-sync-main-thread-and-diagnostics]]"
shipped_modules: []
tags: [plan, grok, sync, supabase, depots, carriers, audit]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Do not start until Dylan has approved Plan 71 (approval: pending-dylan). Once approved, read C:\Users\YTEC\Projects\AI-Relic\plans\backlog\71-global-sync-stale-row-clobber.md in full and implement Plan 71 (M71.1-M71.3) following the locked decisions D1-D6 in Section 3: before pushing local depots and carriers in sync_global_ytec, read the remote market_id + updated_at values and push a local row only when the remote row is missing or the local updated_at is strictly newer (compared as parsed timestamps), skip all pushes for a table if that pre-read fails, keep the existing pull and local merge unchanged, and add no Supabase migration. Follow the AI-Relic Plan -> Implement -> Review loop: build only what this plan lists, keep Nadir's 10-tool charter, Zero-AI Mode and Local-Only Mode untouched, do not commit or push, do not run anything against the live Supabase database, and run these tests one after another: cargo test --jobs 2, npx.cmd tsc --noEmit, npx.cmd vitest run --maxWorkers=2. When the code and tests pass, move the plan to plans/completed/, update plans/README.md, and write plans/review/71-review.md, including a copy-pasteable follow-up prompt if there are follow-ups.
```

---

# Plan 71: Global Sync: Stop Stale Local Depot and Carrier Rows Overwriting Fresher Squadron Data

> **Identity: Grok**
> **Status:** Ready for implementation, but **do not build until Dylan approves** (`approval: pending-dylan`). Planning only; no app source changed.
> **Source:** 2026-12-28 code audit hotspot (sync clobber), re-verified against the working tree on 2026-12-28 at about 5:00 PM ET after Plans 62-66 landed. Files read: `src-tauri/src/sync/ytec_client.rs`, `src-tauri/src/commands.rs`, `src-tauri/src/db/mod.rs`, `src-tauri/src/journal/parser.rs`, `src/App.tsx`, `supabase/migrations/0001`, `0009`, `docs/YTEC_CLOUD_SETUP.md`, and the local `relic.db` (read-only).

---

## 1. Problem (Verified Evidence)

### 1.1 Every local depot and carrier row is pushed before the pull, with no freshness check
- `src-tauri/src/sync/ytec_client.rs:31-36`: `sync_global_ytec(session, managed_system_names, local_depots, local_carriers)`.
- `:45-77`: step 1 loops over **every** local depot and POSTs it to `/rest/v1/hip88323_depots` with `Prefer: resolution=merge-duplicates` (`:65`). The payload carries the local `updated_at` (`:59`). Nothing compares it with the remote row.
- `:79-138`: the same for carriers, POSTed to `/rest/v1/hip88323_carriers` with `resolution=merge-duplicates` (`:127`), payload `updated_at` at `:121`. Carriers pulled from other commanders are skipped (`:81-83`, source `global_ytec`; `:84-90`, different `owner_cmdr`), and carriers outside managed systems are skipped (`:91-102`). The commander's **own** carrier is always pushed, even when the local copy is older than the remote one.
- `:164-169`: only after all pushes does the function pull `hip88323_plans`, `hip88323_depots`, `hip88323_carriers`, `hip88323_hauler_claims`.
- Callers: `src-tauri/src/commands.rs:752` `sync_global_state` loads all local depots and carriers (`:776-777`) and calls `sync_global_ytec` (`:784-789`). The frontend triggers it from `src/App.tsx:529` (comms realtime events) and from the manual sync control.

### 1.2 The server does not reject older writes
- `supabase/migrations/0001_ytec_core.sql:37-48` (`hip88323_depots`) and `:50-66` (`hip88323_carriers`) define `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`. `DEFAULT now()` only applies on insert; an upsert that sends `updated_at` stores the client's value.
- No migration defines a trigger on `hip88323_depots` or `hip88323_carriers`. The only `updated_at` trigger in the folder is `0013_npc_encounters.sql:60-74` (`npc_encounters`), which is on hold and unrelated.
- `merge-duplicates` makes PostgREST run `INSERT ... ON CONFLICT DO UPDATE` with every supplied column, so an older payload replaces a newer remote row.

### 1.3 The local side already protects newer rows, which shows the intended rule
- `ytec_client.rs:392-393` (depots) and `:441-442` (carriers): the SQLite merge uses `WHERE excluded.updated_at >= active_depots.updated_at` / `>= fleet_carriers.updated_at`. The protection exists only locally, after the damage on the server has already happened.

### 1.4 Failure sequence
1. Commander B updates depot X at T2 and syncs; remote X is T2.
2. Commander A still holds X at T1 (< T2) locally and syncs. A's push writes T1 over T2 on the server.
3. A's pull then returns T1, and every other member pulls T1 on their next sync. B's newer data is lost for the squadron.

The same applies to a commander's own carrier when another device or an Architect updated it more recently.

### 1.5 Local rows can be stale by construction
- Journal replay writes the **event** timestamp into `updated_at`: `src-tauri/src/journal/parser.rs:2137-2154` (depot upsert, `updated_at = excluded.updated_at`) and `:2287-2299` (carrier upsert). Local `relic.db` (read-only) confirms the format: all 8 depots and both carriers store `YYYY-MM-DDTHH:MM:SSZ` (length 20).
- A full journal rescan or a fresh install that replays old journals therefore produces rows older than what the squadron already synced.

### 1.6 Current live-server caveat
- The depot push payload includes `system_address` (`ytec_client.rs:49`), a column added by `supabase/migrations/0009_multi_system_colony.sql:42-43`. 0009 has not been applied to the live database, so depot pushes are expected to be rejected there until it is. Carrier pushes (`:105-122`) send no `system_address`. This does not fix the defect; it only delays depot clobbering until 0009 is applied. The fix must not depend on 0009.

### 1.7 Plan-item push checked: not the same gap
- `src-tauri/src/commands.rs:206-211`: `upsert_plan_item` sets `item.updated_at = Utc::now().to_rfc3339()` on every call, then pushes that item (`:244-259`) through `push_architect_plan_item` (`ytec_client.rs:509-532`).
- `sync_global_ytec` never pushes plans; it only pulls them (`:165`).
- So a plan write is always a fresh edit stamped at write time, not a replay of a stored local row. Two Architects editing the same plan is ordinary last-write-wins, not a stale-row clobber. **Plan items are out of scope.**

### 1.8 Change since the audit
- The audit cited `ytec_client.rs:46-77`, `:79-138`, `:164-169`, `:393`, `:442` and `App.tsx:516-520`. The sync lines are unchanged; the `App.tsx` trigger is now at `:529`. `ytec_client.rs` was last modified 2026-12-28 2:22 PM ET, before the 2:19 PM audit's follow-on plans. **The defect is still present.**

---

## 2. Goal

Global sync merges instead of overwriting blindly: a local depot or carrier row is pushed only when it is newer than the remote row (or the remote row does not exist). Fresher squadron data is never replaced by a stale local copy, and no Supabase schema change is required.

---

## 3. Locked Decisions

- **D1 (mechanism, decided from the code): client-side compare-before-push.** Before the push loops, `sync_global_ytec` reads `market_id,updated_at` from `hip88323_depots` and from `hip88323_carriers` (GET `?select=market_id,updated_at`, same `apikey`/bearer headers as `fetch_table` at `:141-158`). A local row is pushed only if its `market_id` is absent remotely, or its `updated_at` is strictly newer than the remote `updated_at`.
  - Why not a conditional upsert: PostgREST `merge-duplicates` cannot add a `WHERE excluded.updated_at > table.updated_at` condition to `ON CONFLICT DO UPDATE`.
  - Why not a server-side trigger: it needs a new migration applied by hand in the Dashboard SQL Editor (`docs/YTEC_CLOUD_SETUP.md:4-6`), and the remote schema already lags the repo (0008 and 0009 not applied, 0013 on hold).
- **D2 (no migration):** This plan adds no file under `supabase/migrations/` and runs nothing against the live Supabase database. It uses only columns that exist since `0001`.
- **D3 (timestamp comparison):** Compare parsed timestamps, not strings. Local values are `...Z` (Section 1.5); PostgREST returns `timestamptz` as `...+00:00` with optional fractional seconds, so string comparison is unreliable. Use `chrono::DateTime::parse_from_rfc3339`. If either timestamp cannot be parsed, treat the local row as **not newer** and skip the push when the remote row exists (never clobber on bad data).
- **D4 (pre-read failure):** If the pre-read for a table fails (network or non-success HTTP), skip all pushes for that table for this sync and log one `WARN` line through `crate::diagnostics::log_line`. Do not fall back to pushing everything. The pull and local merge still run.
- **D5 (unchanged behavior):** Keep the existing carrier skip rules (`:81-102`), payload shapes, error handling for rejected pushes (`:69-75`, `:131-137`), the pull (`:141-171`), and the local merge guards (`:392-393`, `:441-442`) exactly as they are.
- **D6 (scope):** Depots and carriers only. Plan items are excluded (Section 1.7). No new module or abstraction beyond one small pure helper for the push decision, placed in `ytec_client.rs` so it can be unit tested.

---

## 4. Implementation Steps

### M71.1 - Push decision helper
**File:** `src-tauri/src/sync/ytec_client.rs`
- Add a private `fn local_row_is_newer(local_updated_at: &str, remote_updated_at: Option<&str>) -> bool`:
  - `None` (no remote row) -> `true`.
  - Both parse as RFC 3339 -> `local > remote`.
  - Either fails to parse -> `false`.

### M71.2 - Compare before push in `sync_global_ytec`
**File:** `src-tauri/src/sync/ytec_client.rs`
- Before the depot loop (`:45`), GET `{base}/rest/v1/hip88323_depots?select=market_id,updated_at` and build a `HashMap<i64, String>`. On failure, mark depot pushes skipped and log `WARN` (D4).
- Before the carrier loop (`:79`), do the same for `hip88323_carriers`.
- In each loop, after the existing skip checks, `continue` when pushes for that table are skipped or when `local_row_is_newer(...)` is `false`.
- Leave the pull and return value unchanged.

### M71.3 - Tests
See Section 5.

---

## 5. Tests

`cargo test` unit tests in `ytec_client.rs` (no network, no HTTP mock crate is in `Cargo.toml`):
1. **Fresher remote wins:** local `2026-12-20T16:20:57Z`, remote `2026-12-23T12:07:26+00:00` -> `false` (stale local row is not pushed).
2. **Newer local pushes:** local `2026-12-28T20:30:18Z`, remote `2026-12-28T16:22:28+00:00` -> `true`.
3. **Equal timestamps:** same instant written as `Z` locally and `+00:00` remotely -> `false` (no needless rewrite, and proves parsed comparison rather than string comparison, where `Z` > `+`).
4. **Fractional seconds:** remote `2026-12-28T20:30:18.5+00:00`, local `2026-12-28T20:30:18Z` -> `false`.
5. **Missing remote row:** remote `None` -> `true`.
6. **Unparseable timestamp:** remote `Some("garbage")` -> `false` (D3).
7. **Existing sync tests still pass:** `applies_global_sync_payload_to_fresh_sqlite_with_zero_local_journals` (`:1756`) and `syncs_multi_system_plans_depots_and_managed_systems_independently` (`:1816`).

Run one after another: `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run --maxWorkers=2`.

---

## 6. Acceptance Criteria
1. A local depot or carrier row older than or equal to the remote row is not pushed during global sync.
2. A local row newer than the remote row, or with no remote row, is pushed as before.
3. If the remote timestamp pre-read fails, no rows of that table are pushed in that sync, and the pull still applies.
4. Existing carrier skip rules, payloads, pull, and local merge are unchanged.
5. No migration file is added, and nothing is run against the live Supabase database.
6. `cargo test --jobs 2`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run --maxWorkers=2` pass.

---

## 7. Out of Scope
- Plan-item writes (`upsert_plan_item`), see Section 1.7.
- Applying 0008, 0009, or 0013 to the remote database.
- Server-side triggers or conditional-upsert RPCs.
- Other `merge-duplicates` pushes (comms, channel keys, presence, managed systems, regions, NPC encounters).
- Any release build; builds follow the current batch rule.

---

## 8. Risks
- **Race window:** another member can write between the pre-read and the push. The window shrinks from "always overwrite" to milliseconds; closing it fully would need a server-side condition (migration), which D2 avoids.
- **Clock skew:** `updated_at` values come from journal event times and client clocks, as they already do for the local merge. No change.
- **Extra requests:** two small GETs per sync.
- **Live depot pushes:** until 0009 is applied remotely, depot pushes that include `system_address` may still be rejected (Section 1.6). That is a separate issue and not changed here.
