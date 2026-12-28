---
plan_id: "23"
plan_file: "plans/backlog/23-audit-p0-e2ee-sync-and-runtime-crashes.md"
reviewer: Grok
implementer: Antigravity
verdict: needs-followup
reviewed: 2026-12-27
---

# Review 23: Code Audit Track A (P0 Runtime Crashes, E2EE Key Sync, Realtime/Voice Leaks & Supabase Hardening)

> **Plan:** [[23-audit-p0-e2ee-sync-and-runtime-crashes]] (still in `plans/backlog/`, `status: planned`; not yet promoted to `plans/completed/` at review time)
> **Reviewer:** Grok · **Implementer:** Antigravity
> **Method:** Read-only code and `git diff` inspection. No builds, tests, clippy, or vitest were run (Elite Dangerous running, 16 GB RAM, audit gate in progress), so test and clippy results below are **not verified by execution**.

## Summary

13 of the 16 defect items are implemented and look sound on inspection. Both P0 crashes (Planetary Map hooks order, zero-SMA `NaN`), all 8 `"journal://updated"` emitters, `UserProfilePatch` null-clearing, the PKCE Winsock fix, E2EE pubkey upload, newest-200 Comms ordering, JWT refresh, Realtime fresh-ticket reconnect, Voice Wing teardown and ICE queue, the `0012` composite PK, and the carrier ownership filter all check out.

Two items are only partly fixed, and both can still lose data quietly:
- **Item 9:** `delete_comms_message` sends the remote `DELETE` but throws away the result (`let _ =`). A failed or RLS-filtered delete still brings the message back on the next sync.
- **Item 7:** `rotate_e2ee_identity` re-wraps the channel keys locally, but it also throws away the remote push result. The next sync then merges the old remote envelope back over the new local one, which can lock the commander out again.

The clippy item was handled by adding `#[allow]` attributes instead of refactoring, and 2 of the acceptance tests the plan asked for are missing.

## Acceptance Checklist

### M23.1: P0 crashes, math guards, IPC/auth contracts

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | `PlanetaryMapView` hooks order | ✅ Implemented | `src/components/planetary/PlanetaryMapView.tsx:1072-1076` now computes `radiusM` and `surveyGuide = useMemo(...)` **before** the early return at `:1078`. No hook calls appear after `:1078`. The empty-state text is now system-aware (`:1081`). |
| 2 | `projection.ts` zero-SMA `Infinity`/`NaN` | ✅ Implemented | `src/lib/orbital/projection.ts:175-176` and `:234` clamp `Math.max(1, … semiMajorAxisM ?? 1)`. `:310` guards `Number.isFinite(node.orbitScaleFactor)` in `propagateCompressedPositions`, and `:330` does the same in `sampleCompressedOrbit`. Test added: `src/lib/orbital/__tests__/orbital.test.ts:282`. |
| 3 | 8× `"journal:updated"` mismatch | ✅ Implemented | `src-tauri/src/commands.rs:356, 3550, 3597, 3730, 3801, 3838, 3856, 3988` all emit `"journal://updated"`, covering `sync_hip_88323_public_assets`, `set_active_system`, `refresh_active_system_astrometry`, `import_all_controlled_systems`, `hydrate_region_systems`, `update_colony_region`, `remove_managed_system`, and `adopt_managed_system`. Zero `"journal:updated"` strings remain in `src-tauri/src`. The listener is at `src/lib/ipc.ts:816`. |
| 4 | `UserProfilePatch` `Option<Option<T>>` | ✅ Implemented | `src-tauri/src/db/types.rs:280-285` adds `deserialize_double_option`, applied with `#[serde(default, deserialize_with = ...)]` to `handle`, `squadron_title`, `timezone`, `avatar_data_url`, and `home_carrier_market_id` (`:290-303`). `src-tauri/src/db/social.rs:372-428` applies `Some(None)` as a clear. The frontend sends `null` (`ProfileRosterPage.tsx:297-305`). Test: `types.rs:313`. |
| 5 | PKCE Winsock non-blocking inherit | ✅ Implemented | `src-tauri/src/auth/pkce.rs:96` calls `let _ = stream.set_nonblocking(false);` before `set_read_timeout` (`:97`) and `read` (`:99`). |

M23.1 tests: the zero-SMA test and the `UserProfilePatch` test are present. **The 0-landable-body `PlanetaryMapView` test is missing.**

### M23.2: E2EE pubkey sync, channel key safety, Comms integrity

| # | Item | Status | Evidence |
|---|---|---|---|
| 6 | E2EE pubkey never uploaded | ✅ Implemented | `src-tauri/src/auth/discord_ytec.rs:134-149` (`build_user_profile_payload`) includes `"encryption_pubkey": profile.encryption_pubkey` at `:142`. It is pushed from `get_e2ee_identity` (`commands.rs:1159`), `rotate_e2ee_identity` (`:1216`), and profile update (`:72`). `getE2eeIdentity()` runs on Comms and Profile mount (`CommsPage.tsx:498`, `ProfileRosterPage.tsx:155`), so existing NULL pubkeys get backfilled. Test: `discord_ytec.rs:624`. |
| 7 | Channel key split-brain, epoch overwrite, rotation lockout | ⚠️ Partial | Pull-before-mint: `commands.rs:1385-1412` fetches remote keys and roster when no local key unwraps. Architect-only minting: `:1414-1417` and `:1043-1048`. Remote max epoch is respected because remote envelopes are merged before `get_latest_channel_key_epoch` (`social.rs:646`). Send-path mint pushes with `ignore_duplicates=true` (`:1457`). HTTP errors are propagated (`ytec_client.rs:868-874`). Rotation unwraps with the old secret before `rotate_identity()` (`commands.rs:1167-1183`) and re-wraps under the new keypair (`:1195-1212`). `0012` adds `channel_keys_update_own_approved` so non-Architects can update their own envelope. **Gap:** `:1218` discards the re-wrap push result (`let _ =`), and `sync_global_state` (`:728, :741`) merges remote envelopes with an unconditional upsert (`social.rs:593-598`). See Finding F2. **The rotation re-wrap test is missing.** |
| 8 | Comms oldest-200 truncation | ✅ Implemented | `src-tauri/src/db/social.rs:544` uses `ORDER BY created_at DESC, rowid DESC`, and `:573` reverses the list. Test: `social.rs:661`. |
| 9 | Deleted messages resurrect, room-switch race, unread desync | ⚠️ Partial | `delete_comms_message` is now async and calls `delete_comms_message_remote` (`commands.rs:1558-1569`, `ytec_client.rs:657-686`). `loadRoomSeqRef` guards `loadRoom` (`CommsPage.tsx:424-442`). `setActiveView("comms")` clears only the active room and derives the count from the sum of `commsUnreadByRoom` (`appStore.ts:366-383`). **Gap:** `commands.rs:1567` ignores the remote delete result, and PostgREST returns success even when RLS filters out every row. See Finding F1. |

### M23.3: JWT refresh, Realtime reconnect, Voice Wing cleanup

| # | Item | Status | Evidence |
|---|---|---|---|
| 10 | Expired JWTs on cloud writes and Realtime reconnect | ✅ Implemented | `update_user_profile` (`:63`), `upsert_plan_item` (`:206`), `delete_plan_item` (`:267`), `claim_hauling_task` (`:375`), `release_hauling_task` (`:413`), `sync_global_state` (`:695`), `send_channel_message` (`:1374`), `send_encrypted_dm` (`:1491`), and `get_realtime_auth_ticket` (`:2715`) all use `ensure_fresh_session`. The remaining `load_session()` calls (`:54, :512, :755, :818, :1230, :1609`) are local reads. `connectCommsRealtime` takes a `fetchTicket` callback and awaits it on every `openSocket()` (`src/lib/comms/realtime.ts:15-33`). `App.tsx:384-385` passes `() => getRealtimeAuthTicket()`. |
| 11 | Voice Wing mic, AudioContext, peer, and ICE leaks | ✅ Implemented | `joinNonce` is captured at `voiceWing.ts:120` and checked after `getUserMedia`, stopping stale tracks (`:155-159`). `leave()` bumps the nonce (`:628`), and unmount calls `leave()` (`CommsPage.tsx:336-338`). `ws.onclose` calls `this.leave()` (`:241-244`), which tears down the heartbeat, peers, mic tracks, and AudioContext (`:637-661`). Early ICE is queued in `pendingIce` (`:460-462`) and flushed after `setRemoteDescription` (`:429, :450, :472-482`). `stopScreenShare` removes the track and renegotiates with a new offer (`:590-614`). Tests: `src/lib/comms/__tests__/voiceWing.test.ts:26, :56`. Minor note in F5. |

### M23.4: Supabase 0012, sync safety, pruning, clippy

| # | Item | Status | Evidence |
|---|---|---|---|
| 12 | `hip88323_bodies` single-column PK | ✅ Implemented | `supabase/migrations/0012_audit_hardening.sql` adds `system_address` with default `560182888811`. An idempotent `DO $$` block reads the current PK columns and swaps to `PRIMARY KEY (system_address, body_id)` only when needed. It also adds `idx_hip88323_bodies_sys` and `hip88323_pilot_presence.system_address` plus an index. RLS helper functions are untouched. |
| 13 | Carrier `owner_user_id` hijack | ✅ Implemented | `src-tauri/src/sync/ytec_client.rs:77-79` skips `source == "global_ytec"`. `:80-88` also skips carriers whose `owner_cmdr` differs from `session.cmdr_name`. |
| 14 | Prune failure, hauler double-count, clippy | ⚠️ Partial | Prune fixed: `src-tauri/src/db/mod.rs:157-165` uses `rowid` and `recorded_at`, which exist in both the legacy (`:427`) and migrated (`:889-902`) `system_bgs_snapshots` schemas. Hauler stats fixed by dedup: `:2982-2985` uses `COUNT(DISTINCT system_address \|\| ':' \|\| body_id \|\| ':' \|\| slot_kind \|\| ':' \|\| slot_index)` across layers, which removes the local/global double count. Clippy: the `type_complexity` lint is fixed with a type alias (`mod.rs:1255`), but the `too_many_arguments` lints are **silenced** with `#[allow(clippy::too_many_arguments)]` (`bgs.rs:26`, `mod.rs:2728`, `parser.rs:2022`) instead of the parameter structs the plan asked for. See F3. |

## Findings / Gaps

- **F1 (Item 9, P1): Remote delete failures are swallowed, so resurrection is still possible.** `src-tauri/src/commands.rs:1567` runs `let _ = ytec_client::delete_comms_message_remote(&sess, &id).await;`. If the request fails (offline, expired session, 4xx/5xx), or if RLS `comms_delete_own_or_architect` (`0005_comms_and_presence.sql:57-66`) filters the row, PostgREST still returns 2xx with 0 rows affected. The next `sync_global_state` pulls the row (`ytec_client.rs:702`) and re-inserts it with `INSERT OR REPLACE` (`social.rs` `insert_comms_message`). The UI has already removed the message locally (`CommsPage.tsx:594-595`), so the user sees it vanish and then come back.
- **F2 (Item 7, P0-adjacent): Rotation re-wrap can be undone by the next sync.** `commands.rs:1218` ignores the result of `push_channel_key_envelopes(sess, &rewrapped_envelopes, false)`. If that push fails, the remote `ytec_channel_keys` row still holds the envelope wrapped to the **old** pubkey. The next sync merges it (`:728, :741`) through `upsert_squadron_channel_key`, whose `ON CONFLICT … DO UPDATE` (`social.rs:593-598`) overwrites the freshly re-wrapped local row. `load_unwrapped_channel_keys` (`commands.rs:1015-1021`) then fails to unwrap it with the new secret, and the commander is locked out of prior epochs again. Local upsert errors are also ignored (`:1209`).
- **F3 (Item 14, P2): Clippy lints suppressed, not refactored.** Three `#[allow(clippy::too_many_arguments)]` attributes were added instead of parameter structs. This reaches "zero warnings" only by suppression, which is not what the plan specified. Zero warnings was not verified by execution.
- **F4 (Tests): Two acceptance tests are missing.** There is no 0-landable-body `PlanetaryMapView` render test (M23.1) and no test that channel keys are re-wrapped on identity rotation (M23.2).
- **F5 (Item 11, minor): ICE candidate for an unknown peer is still dropped.** `voiceWing.ts:458-459` returns when `this.peers.get(sig.fromId)` is undefined, so a candidate that arrives before the offer creates the peer is lost. Candidates that arrive after the peer exists but before `setRemoteDescription` are queued correctly.
- **F6 (Item 7, minor): A failed remote fetch looks the same as "no keys".** `fetch_channel_key_envelopes` returns `Vec::new()` on network or HTTP failure (`ytec_client.rs:813-818`). An Architect who is offline or failing to fetch and has no local key can still mint a new epoch locally. `ignore-duplicates` protects existing remote rows, but the locally minted key can diverge until the next sync.
- **F7 (Process): Plan 23 has not been promoted.** It is still in `plans/backlog/` with `status: planned`, and `plans/README.md` / `plans/ROADMAP.md` still list it as "Next".

## Follow-Up Actions

1. **F1:** In `delete_comms_message` (`commands.rs:1558`), send `Prefer: return=representation` with the remote `DELETE` and treat a non-success status or an empty returned array as failure. Either return the error to the UI, or record a local tombstone that `merge_comms_messages_into_sqlite` skips so a deleted message cannot come back.
2. **F2:** In `rotate_e2ee_identity` (`commands.rs:1218`), propagate the re-wrap push error, or persist a "rewrap pending" flag and retry before merging remote envelopes. Also stop the remote merge from overwriting a local envelope whose `sender_pubkey_b64` matches the current identity when the remote one does not.
3. **F3 (optional):** Replace the three `#[allow(clippy::too_many_arguments)]` attributes with parameter structs, as the plan specified.
4. **F4:** Add the 0-landable-body `PlanetaryMapView` render test and a channel-key re-wrap-on-rotation test.
5. **F5 / F6 (optional):** Create or look up the peer entry when an ICE candidate arrives first. Make `fetch_channel_key_envelopes` return `Result` so a fetch failure does not trigger minting.
6. Run the audit gate (`cargo clippy --all-targets`, `cargo test`, `npm.cmd run test`, `npm.cmd run build`) and record the results. This review did not run them.
7. Promote Plan 23 to `plans/completed/` and update the indexes once the follow-ups are closed, or record it as shipped with known follow-ups.
---

## Antigravity Copy-Paste Prompt

```text
Please resolve the remaining follow-ups from Grok's review in `plans/review/23-review.md` before promoting Plan 23:

1. **F1 (Item 9 — Comms remote delete, `src-tauri/src/commands.rs:1567`):** Stop discarding the remote delete result. Verify the Supabase delete actually removed the row (e.g., check affected count / `Prefer: return=representation`) and propagate failure or tombstone locally so the next sync cannot resurrect a deleted message.
2. **F2 (Item 7 — E2EE identity rotation, `src-tauri/src/commands.rs:1218` & `728, 741` / `social.rs:593-598`):** Do not ignore the result of pushing re-wrapped channel keys. Surface or retry failed pushes, and prevent a subsequent sync from overwriting a newer local re-wrap with a stale remote envelope.
3. **F3 (Item 14 — Clippy):** Replace the three `#[allow(clippy::too_many_arguments)]` suppressions (`src-tauri/src/db/bgs.rs:26`, `src-tauri/src/db/mod.rs:2728`, `src-tauri/src/journal/parser.rs:2022`) with clean parameter structs as specified in Plan 23.
4. **F4 (Missing tests):** Add the 0-landable-body `PlanetaryMapView` Vitest test and the Rust unit test for channel-key re-wrap on identity rotation.
5. **F5 & F6 (Minor hardening):** Queue early ICE candidates received before peer creation (`src/lib/comms/voiceWing.ts:458-459`), and distinguish a failed channel-key fetch from an empty key list (`src-tauri/src/sync/ytec_client.rs:813-818`).
6. **F7 (Promotion):** Once tests, clippy, and build pass, promote Plan 23 from `plans/backlog/` to completed status and update `plans/README.md` and `plans/ROADMAP.md`.
```