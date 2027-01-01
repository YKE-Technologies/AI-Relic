---
id: 95-review
title: "Plan 95 Review — Social & Voice Wing Fidelity v2"
status: completed
updated: 2027-01-01
---

# Plan 95 Review: Social & Voice Wing Fidelity v2

## Scope Shipped
1. **Passive Live Voice Channel Occupancy (`M95.1` + `M95.2`):**
   - Extended `OnlinePresenceMember` and `PresenceTrackInput` in `src/lib/comms/realtime.ts` with `voiceRoomId`, `voiceMuted`, `voiceDeafened`, and `voiceScreenSharing`, plus `publishGatewayVoicePresence()` which forces an immediate Phoenix Presence CRDT track bypassing the 3.5 s throttle while preserving voice state across ship/system updates from `App.tsx`.
   - Multi-device presence parsing (`extractPresenceMembers`) prefers the active voice meta if one of a commander's connected devices is seated in voice.
   - Updated `src/components/social/CommsPage.tsx` to broadcast voice join/leave/mute/deafen/screen-share transitions (and clear on `beforeunload`/unmount) and render seated participants in the **Voice** sidebar whenever any member is seated (`seatedVoiceMembers`), even before the observer clicks Join.
   - Extended `VoiceWingClient.setPeerVolume` clamp to `0.0..2.0` (`0%`–`200%`) in `src/lib/comms/voiceWing.ts` and surfaced per-peer volume slider + `Connecting`/`Reconnecting`/`Failed` connection badges in the seated voice roster.
2. **Compact E2EE Chrome & 5-Minute Message Grouping (`M95.3`):**
   - Replaced wide per-message bordered `E2EE` text pills in `CommsPage.tsx` with a compact micro `Lock` glyph carrying key-epoch hover tooltips (switching to `text-status-warning` on decrypt errors), while keeping full safety-number and multi-device vault controls in the channel header.
   - Added 5-minute consecutive same-sender message grouping (`MESSAGE_GROUP_WINDOW_MS`) collapsing repeated sender headers into dense continuation lines with hover timestamps and hover actions.
3. **Synced 8-Icon Tactical Post Reactions (`M95.4`):**
   - Authored and applied live Supabase migration `supabase/migrations/0022_comms_reactions.sql` (`public.ytec_comms_reactions`, 8-key CHECK constraint, `user_id` FK index, `REPLICA IDENTITY FULL`, RLS enabled, `anon` revoked, `is_approved_ytec_member()` + `user_id = (select auth.uid())` policies, added to `supabase_realtime`).
   - Added SQLite `comms_reactions` cache table (`src-tauri/src/db/schema.rs`), sign-out cleanup and CRUD helpers (`src-tauri/src/db/social.rs`, `src-tauri/src/db/types.rs`), Supabase REST sync (`src-tauri/src/sync/ytec_client.rs`), and Tauri commands `list_comms_reactions` + `toggle_comms_reaction` (`src-tauri/src/commands/comms.rs`, registered in `src-tauri/src/lib.rs`).
   - Subscribed `realtime:ytec-social-feed` in `src/lib/comms/realtime.ts` to `public.ytec_comms_reactions` (`onReactionChange` wired to `bumpCommsRealtime()` in `src/App.tsx`) and replaced local-only `TACTICAL_ACKS` in `CommsPage.tsx` with optimistic synced Lucide icon reactions (`Check`, `Shield`, `Package`, `Rocket`, `Flame`, `Star`, `ThumbsUp`, `AlertTriangle`) with counts, reactor tooltips, and a compact hover `+` picker.

## Verification Output (2027-01-01)
- **Live Postgres Policy & Realtime Check (`ytec_comms_reactions`):** `rls_enabled = true`, `replica_identity = 'f'`, `policies = {comms_reactions_delete_self, comms_reactions_insert_self, comms_reactions_select_approved}`, `in_realtime = true`, `anon_select = false`, `auth_select = true`. (Note: Supabase Management API `get_advisors` returned a transient query timeout during this window; table RLS, grants, replica identity, FK index, and publication membership were verified directly via `pg_class`/`pg_policy`/`pg_publication_tables`.)
- **TypeScript:** `npx.cmd tsc --noEmit` exited `0` (0 errors).
- **Frontend Unit Tests:** `npx.cmd vitest run` passed **71/71 test files (451/451 tests)**, including new tests in `socialGateway.test.ts` (multi-device voice presence extraction) and `voiceWing.test.ts` (`0%`–`200%` peer volume clamp).
- **Rust Check & Unit Tests:** `cargo check --manifest-path src-tauri\Cargo.toml --all-targets --jobs 4` exited `0`; `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` passed **185/185 tests**, including `comms_reactions_toggle_and_clear_on_sign_out`.

## Remaining Manual Field Check
- Two-device live check (Desktop + Laptop) after rebuild: confirm Person B sees Person A seated in **Squadron Voice Wing** immediately before joining, sees Person A vanish on app close, and sees icon reactions appear live across both accounts.
