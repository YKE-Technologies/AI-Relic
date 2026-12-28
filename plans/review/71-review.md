---
plan_id: "71"
plan_file: "plans/completed/71-global-sync-stale-row-clobber.md"
reviewer: Grok
implementer: Grok
verdict: pass
reviewed: 2026-12-28
---

# Plan 71 Review: Global Sync Stale Row Clobber

## Summary
Implemented client-side compare-before-push in `src-tauri/src/sync/ytec_client.rs` per locked decisions D1-D6. Before pushing local depots and carriers in `sync_global_ytec`, the client pre-reads `market_id,updated_at` from `hip88323_depots` and `hip88323_carriers`, compares parsed RFC 3339 timestamps via `local_row_is_newer`, pushes only when remote is missing or local is strictly newer, and skips all pushes for a table with a `WARN` log if its pre-read fails. No Supabase migration was added or applied.

## Acceptance Checklist
1. Local depot or carrier rows older than or equal to the remote row are not pushed — **Pass** (`local_row_is_newer` + 6 unit tests).
2. Local rows newer than remote, or missing remotely, are pushed as before — **Pass**.
3. Pre-read failure skips pushes for that table, logs `WARN` via `crate::diagnostics::log_line`, and still runs the pull — **Pass**.
4. Existing carrier skip rules, payloads, pull, and local merge guards unchanged — **Pass**.
5. No migration added and nothing run against live Supabase — **Pass**.
6. `cargo test --jobs 2` (199 passed, 0 failed, 0 warnings), `npx.cmd tsc --noEmit` (0 errors), `npx.cmd vitest run --maxWorkers=2` (48 files, 343 passed) — **Pass**.

## Findings / Gaps
- None. Note: depot pushes still include `system_address` (added by migration `0009`), so live Supabase will continue rejecting depot pushes until migrations `0008` and `0009` are applied remotely.

## Follow-Up Actions
- None for Plan 71. Promoted to `plans/completed/`.
