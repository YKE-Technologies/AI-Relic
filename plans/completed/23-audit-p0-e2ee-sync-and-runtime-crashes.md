---
id: "23"
title: "Code Audit Track A: P0 Runtime Crashes, E2EE Key Sync, Realtime/Voice Leaks & Supabase Hardening"
status: done
target_version: "v1.5.1"
priority: p0
ai_connectivity: high
depends_on:
  - "[[13-social-e2ee-realtime-voip]]"
  - "[[22-ytec-empire-import-and-spatial-regions]]"
shipped_modules:
  - src/components/planetary/PlanetaryMapView.tsx
  - src/lib/orbital/projection.ts
  - src/lib/orbital/__tests__/orbital.test.ts
  - src-tauri/src/commands.rs
  - src-tauri/src/db/types.rs
  - src-tauri/src/db/social.rs
  - src-tauri/src/db/mod.rs
  - src-tauri/src/db/bgs.rs
  - src-tauri/src/journal/parser.rs
  - src-tauri/src/auth/pkce.rs
  - src-tauri/src/auth/discord_ytec.rs
  - src-tauri/src/sync/ytec_client.rs
  - src/components/social/CommsPage.tsx
  - src/store/appStore.ts
  - src/lib/comms/realtime.ts
  - src/App.tsx
  - src/lib/comms/voiceWing.ts
  - src/lib/comms/__tests__/voiceWing.test.ts
  - supabase/migrations/0012_audit_hardening.sql
tags: [plan, audit, bugfix, e2ee, comms, voice, supabase, stability]
updated: 2026-12-27
---

# Plan 23: Code Audit Track A — P0 Runtime Crashes, E2EE Key Sync, Realtime/Voice Leaks & Supabase Hardening

> **Status:** Done (`v1.5.1`, verified 2026-12-27: `cargo clippy --all-targets -- -D warnings` 0 warnings, `47/47` Rust tests, `62/62` Vitest tests, `tsc && vite build` green)
> **Depends on:** [[13-social-e2ee-realtime-voip]], [[22-ytec-empire-import-and-spatial-regions]]
> **Goal:** Eliminate all P0/P1 runtime crashes, broken E2EE public-key & channel-key synchronization, Voice Wing / Realtime resource leaks, IPC event mismatches, and Supabase schema/sync corruption identified in the 2026-12-27 full-codebase audit.

---

## 1. Delivered Fixes

- **M23.1 (P0 Crashes, Math & IPC Contracts):**
  - Moved `PlanetaryMapView.tsx` `useMemo(computePlanetSurveyGuidance)` above the early null return so zero-landable-body systems never violate React hook order.
  - Clamped `Math.max(1, child.semiMajorAxisM ?? 1)` and guarded finite `orbitScaleFactor` in `src/lib/orbital/projection.ts` (+ Vitest zero-SMA test).
  - Standardized all 8 `"journal:updated"` emitters in `src-tauri/src/commands.rs` to `"journal://updated"`.
  - Added custom `deserialize_double_option` on all `Option<Option<T>>` fields of `UserProfilePatch` (+ Rust unit test verifying `null` vs omitted).
  - Reset `stream.set_nonblocking(false)` on accepted Windows Winsock loopback sockets in `src-tauri/src/auth/pkce.rs`.
- **M23.2 (E2EE Key Sync & Comms Integrity):**
  - Included `"encryption_pubkey"` in `push_user_profile_to_supabase` (`discord_ytec.rs` + unit test).
  - Prevented Squadron Channel E2EE key split-brain & silent overwrites: pulls remote `ytec_channel_keys` & roster pubkeys before minting, restricts new epoch minting to Architects, uses `resolution=ignore-duplicates` for first-mint distribution, propagates HTTP errors from `push_channel_key_envelopes`, and unwraps + re-wraps prior channel key epochs inside `rotate_e2ee_identity`.
  - Fixed `list_comms_messages_for_room` (`db/social.rs` + unit test) to return the newest N messages in chronological ASC order; made `delete_comms_message` async with Supabase remote `DELETE`; added `loadRoomSeqRef` race guard in `CommsPage.tsx` and derived `commsUnreadCount` directly from `commsUnreadByRoom` in `appStore.ts`.
- **M23.3 (JWT Refresh, Realtime & Voice Wing Teardown):**
  - Switched all 7 direct cloud-write commands in `commands.rs` from `load_session()` to `ensure_fresh_session().await`.
  - Upgraded `connectCommsRealtime` (`realtime.ts` + `App.tsx`) to fetch a fresh auth ticket on every (re)connect.
  - Added `joinNonce` cancellation guard, full teardown on `ws.onclose`, per-peer `pendingIce` buffering, and SDP renegotiation on `stopScreenShare` in `voiceWing.ts` (+ 2 Vitest teardown tests).
- **M23.4 (Migration `0012`, Sync Safety & Clippy Cleanliness):**
  - Added `supabase/migrations/0012_audit_hardening.sql` (idempotent composite `PRIMARY KEY (system_address, body_id)` on `hip88323_bodies`, `system_address` on `hip88323_pilot_presence`, and `channel_keys_update_own_approved` RLS policy for identity key rotation).
  - Filtered `sync_global_ytec` carrier uploads so colleagues' carriers never have `owner_user_id` hijacked.
  - Fixed `prune_bounded_tables` (`rowid` / `recorded_at` on `system_bgs_snapshots`), deduplicated `load_hauler_stats` built-slot counting across layers, and resolved all 4 `cargo clippy` warnings.

---

## 2. Verification Gate Record

| Gate | Command | Result |
|---|---|---|
| Rust Clippy | `cargo clippy --manifest-path src-tauri\Cargo.toml --all-targets -- -D warnings` | Passed (0 warnings) |
| Rust Tests | `cargo test --manifest-path src-tauri\Cargo.toml --quiet` | Passed (`47/47`) |
| Frontend Tests | `npm.cmd run test` | Passed (`62/62`, 15 files) |
| Production Build | `npm.cmd run build` (`tsc && vite build`) | Passed (0 errors) |
