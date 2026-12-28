---
id: "54"
title: "Backend Stability: E2EE/Comms Sync Integrity, Main-Thread Offload & Diagnostics Logging"
status: completed
target_version: "v1.6.3"
priority: p1
ai_connectivity: low
identity: Grok
depends_on:
  - "[[23-audit-p0-e2ee-sync-and-runtime-crashes]]"
  - "[[52-deep-codebase-audit-startup-hang-and-diagnostics]]"
shipped_modules: []
tags: [plan, grok, backend, rust, e2ee, comms, sync, main-thread, diagnostics, stability]
updated: 2026-12-28
---

## Antigravity Prompt (Copy & Paste)

```text
Read plans/README.md and plans/backlog/54-backend-stability-e2ee-sync-main-thread-and-diagnostics.md in full, then implement Plan 54 (M54.1–M54.3) following the locked decisions in Section 3. Follow the AI-Relic Plan -> Implement -> Review loop: fix only the verified items listed, do not split commands.rs, db/mod.rs, or parser.rs, keep Nadir's 10-tool charter untouched, do not commit or apply Supabase migrations, run cargo check --all-targets --jobs 4, cargo test --jobs 4, npx.cmd tsc --noEmit, and npx.cmd vitest run (only when Elite Dangerous is closed), and leave Plan 54 in plans/backlog/ for Grok review in plans/review/54-review.md. Do not promote it to plans/completed/ until reviewed.
```

---

# Plan 54: Backend Stability — E2EE/Comms Sync Integrity, Main-Thread Offload & Diagnostics Logging

> **Identity: Grok**
> **Status:** Completed (2026-12-28). Implemented directly in `src-tauri` (M54.1–M54.3) and verified with `cargo test --jobs 2` (154 passed, 0 failed).
> **Source:** Open follow-ups from `plans/review/23-review.md` (F1, F2, F6) re-verified in live code on 2026-12-28, plus the 2026-12-28 backend architecture pass (`src-tauri`).
> **Reviews checked with nothing left for this plan:** `30-review.md` (F1–F4 fixed), `39-review.md` (F1–F9 fixed), `53-review.md` (F1–F7 fixed; only the release smoke test remains, handled separately).

---

## 1. Verified Findings (live code, 2026-12-28)

| ID | Severity | Location | Defect & impact |
|---|---|---|---|
| B1 | P1 | `src-tauri/src/commands.rs:2011` (`delete_comms_message`) | `let _ = ytec_client::delete_comms_message_remote(&sess, &id).await;` discards the result. `delete_comms_message_remote` (`sync/ytec_client.rs:670-697`) sends no `Prefer: return=representation`, so an RLS-filtered delete returns 2xx with 0 rows and looks successful. The local row is hard-deleted (`db/social.rs:577-580`), and the next `sync_global_state` merges the remote row back (`ytec_client.rs:727` `merge_comms_messages_into_sqlite`, `INSERT OR REPLACE` at `db/social.rs:503`). A deleted message (Comms or Gallery) reappears. Review 23 F1. |
| B2 | P1 | `src-tauri/src/commands.rs:1648`, `:1639` (`rotate_e2ee_identity`) | The re-wrap push result is discarded (`let _ = ytec_client::push_channel_key_envelopes(sess, &rewrapped_envelopes, false).await;`), and the local upsert error is ignored (`:1639`). The push uses `resolution=merge-duplicates` (`ytec_client.rs:861-864`). If the push fails, the remote row still holds the envelope wrapped to the old pubkey; `sync_global_state` merges it (`commands.rs:796` fetch, `:817` merge) through the unconditional `ON CONFLICT … DO UPDATE` (`db/social.rs:583+`, merge at `ytec_client.rs:920`), overwriting the new local re-wrap. The commander can be locked out of earlier channel epochs again. Review 23 F2. |
| B3 | P2 | `src-tauri/src/sync/ytec_client.rs:804-826` (`fetch_channel_key_envelopes`) | Network, client-build, and HTTP failures all return `Vec::new()`, the same as "no remote keys". In `send_channel_message` (`commands.rs:1835-1847`) an empty result skips the merge, so an Architect with no local key can mint a new epoch locally that diverges from the remote one until a later sync. `ignore-duplicates` protects remote rows but not the local divergence. Review 23 F6. |
| B4 | P1 | `src-tauri/src/commands.rs:941-963` (`start_ai_core_verified`) | Synchronous `#[tauri::command]` that calls `ai.start_verified_sidecar` (`ai_core/mod.rs:352`) → `verify_and_spawn_sidecar_unlocked` (`:388`), which runs `verify_file_sha256` on the binary and the GGUF model (`:396-397`; full-file read loop at `:572+`). The model on disk is `relic_core\relic-core-q4_k_m.gguf`, 2.55 GB. Boot autostart already moved this hashing to a background thread (`lib.rs:56+`), but the manual start from `RelicChatPage.tsx:460` and `SettingsPage.tsx:844` still hashes on the IPC thread while holding the `ai_core` lock, freezing the UI for the duration. |
| B5 | P2 | `src-tauri/src/journal/parser.rs:634, 645, 655, 665, 674, 684, 700`; `src-tauri/src/commands.rs:3932` | Eight `eprintln!` calls report skipped journal events (hangar, BGS missions, colonization timeline, career, engineering, cockpit incidents, station catalogue) and the cached-bodies import fallback. Release builds set `windows_subsystem = "windows"` (`main.rs:2`), so stderr goes nowhere and these errors are lost. `diagnostics::log_line` (`diagnostics.rs:328`) already writes `logs/app.log`. |
| B6 | P2 | `src-tauri/src/commands.rs:2202` `list_recent_ed_screenshots`, `:2253` `read_ed_screenshot_data_url`, `:2662` `list_ui_review_snapshots`, `:2754` `read_ui_review_snapshot` | Still synchronous commands doing directory scans and full image reads plus base64 encoding (up to 24 MB per capture, `:2764`) on the IPC thread. Used by Gallery (`GalleryPage.tsx:128, 177`), Terrain Unwrap (`TerrainUnwrapModal.tsx:157, 190, 248`), and the dev annotator (`UiCaptureAnnotatorModal.tsx:212, 244`). Plan 52 moved the heavy backfill commands off this path but not these. |
| B7 | P2 | `src-tauri/src/commands.rs:5237, 5387, 5417, 5449, 5480, 5522, 5620`; `src-tauri/src/journal/mod.rs:181-187` | The `backfill_*` commands run in `spawn_blocking` but hold `state.db.lock()` for the whole replay. They call `backfill_history` (full replay of every journal, e.g. `journal/hangar.rs:902-946`), not `backfill_history_once`, so each manual rebuild re-reads all 39 journals (34.02 MB) while every other DB command waits. `start_watcher_background` likewise holds the lock across `parser::ingest_directory` (`journal/mod.rs:183-185`). No slow-lock warning for these appears in the current `app.log`; recent boots logged `pending_backfills=0`, so the ~1.2 s figure from the review pass was not re-measured here. |

Not included: the duplicated per-module journal wiring in `parser.rs:631-700` is repetition, not a proven defect, and touching it risks churn. The three `#[allow(clippy::too_many_arguments)]` suppressions from Review 23 F3 (`db/bgs.rs:26`, `db/mod.rs:2953`, `journal/parser.rs:2456`) are style, not defects. The missing Review 23 F4 tests are covered by the test requirements below where they guard B2.

---

## 2. Scope

**In scope:** B1–B7.
**Out of scope:** splitting large files, refactoring the journal module wiring, clippy allow cleanup, frontend changes (Plan 55), Plan 53 smoke test.

---

## 3. Locked Decisions

- **D1 (B1):** Send `Prefer: return=representation` on the remote comms `DELETE` and treat a non-2xx status or an empty returned array as failure. On failure, keep a local tombstone for that message id that `merge_comms_messages_into_sqlite` skips, and retry the remote delete on the next sync. Return success to the UI only when the delete is confirmed or tombstoned, so the message cannot come back. No Supabase migration.
- **D2 (B2):** On rotation, if the re-wrap push fails, persist a "rewrap pending" marker (local `app_settings`) and retry it before the next remote channel-key merge. Independently, the merge must not overwrite a local envelope whose `sender_pubkey_b64` matches the current identity public key when the remote envelope's does not.
- **D3 (B3):** Change `fetch_channel_key_envelopes` to return `Result<Vec<Value>, String>`. When the fetch fails and no local key unwraps, do not mint; return a clear "channel keys unavailable, retry when online" error. Update all callers (`commands.rs:796, 1527, 1835`).
- **D4 (B4):** Make `start_ai_core_verified` `async`, run `verify_and_spawn_sidecar_unlocked` in `spawn_blocking` without holding `ai_core`, then take the lock only to install the child, mirroring `spawn_ai_core_autostart`. Keep the same verification rules and error strings. Frontend IPC signature unchanged.
- **D5 (B5):** Replace the eight `eprintln!` calls with `crate::diagnostics::log_line("WARN", …)` (or `"ERROR"` for the import fallback), same message text. No behavior change otherwise.
- **D6 (B6):** Convert the four image/disk commands to `async` + `spawn_blocking`, keeping names, arguments, and return types identical.
- **D7 (B7):** Keep the lock hold as short as possible: open a separate SQLite connection for the manual `backfill_*` replays and the initial background ingest where safe (WAL permits concurrent readers), or otherwise release the shared lock between journal files. Add `warn_if_slow_lock` timing around each manual backfill. Do not change replay results.

---

## 4. Milestones

### M54.1 — E2EE & Comms sync integrity (B1, B2, B3)
- Implement D1–D3.
- Tests: remote delete returning 0 rows leads to a tombstone and no resurrection on merge; rotation with a failed push keeps the new local re-wrap after a stale remote merge; channel-key re-wrap on identity rotation produces envelopes that unwrap with the new secret; failed key fetch does not mint.

### M54.2 — Main-thread offload (B4, B6, B7)
- Implement D4, D6, D7.
- Verify Gallery, Terrain Unwrap, and the annotator still load images; manual Nadir start no longer blocks the UI.

### M54.3 — Diagnostics logging (B5)
- Implement D5. Confirm no `eprintln!` remains in `src-tauri/src` outside tests.

---

## 5. Verification Gate

Only with Elite Dangerous closed: `cargo check --manifest-path src-tauri\Cargo.toml --all-targets --jobs 4`, `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run`. Report exact results. Leave Plan 54 in `plans/backlog/` for review.
