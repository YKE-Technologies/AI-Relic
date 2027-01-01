---
id: 95
title: "Social & Voice Wing Fidelity v2: Passive Live Voice Channel Occupancy, Compact E2EE Chrome & Icon Post Reactions"
status: completed
target_version: v2.0.2
priority: P1
ai_connectivity: none
depends_on: [13, 80, 88]
shipped_modules:
  - src/lib/comms/realtime.ts
  - src/lib/comms/voiceWing.ts
  - src/components/social/CommsPage.tsx
  - src/lib/ipc/comms.ts
  - src/lib/types.ts
  - src/App.tsx
  - supabase/migrations/0022_comms_reactions.sql
  - src-tauri/src/db/schema.rs
  - src-tauri/src/db/types.rs
  - src-tauri/src/db/social.rs
  - src-tauri/src/sync/ytec_client.rs
  - src-tauri/src/commands/comms.rs
  - src-tauri/src/lib.rs
tags: [social, comms, voice-wing, webrtc, realtime, presence, reactions, e2ee, ux]
updated: 2027-01-01
---

# Plan 95: Social & Voice Wing Fidelity v2 (Live Voice Occupancy, Compact E2EE Chrome & Icon Reactions)

> **Antigravity Prompt (Standalone):**
> Implement Plan 95 ([`plans/backlog/95-social-and-voice-wing-fidelity-v2.md`](plans/backlog/95-social-and-voice-wing-fidelity-v2.md)):
> 1. **Fix Passive Voice Channel Occupancy Bug (`voiceWing.ts`, `realtime.ts`, `appStore.ts`, `CommsPage.tsx`):** Broadcast `voiceRoomId`, `voiceMuted`, and `voiceSpeaking` directly on the already-connected multiplexed `realtime:ytec-presence-hub` CRDT channel so any member viewing Comms sees Person A seated in a Voice Channel immediately without having to join the VC first (with instant disconnect cleanup and zero Postgres writes). Harden Voice Wing join/leave cues, reconnect recovery, and speaking-ring visibility.
> 2. **Compact E2EE Message Layout (`CommsPage.tsx`):** Replace verbose per-message `E2EE` badges with a compact micro lock indicator (tooltip reveals key epoch and status), group consecutive messages from the same CMDR within 5 minutes (collapsing repeated headers), and keep full safety-number/vault controls in the channel header.
> 3. **Icon-Based Post Reactions (`0022_comms_reactions.sql` + SQLite + `CommsPage.tsx`):** Add fast, monochrome-friendly tactical icon reactions (`Check`, `ThumbsUp`, `Flame`, `Rocket`, `Shield`, `Star`, `AlertTriangle`, `Package`) with 1-click toggle, counts, reactor tooltip list, Realtime `postgres_changes` live updates, and strict approved-member RLS.
> Verify with `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`.

---

## 1. Problems Addressed

Real two-device squadron testing surfaced three concrete Social UX issues:
1. **Voice Channel Ghost-Occupancy Anomaly (P1 Bug):** When **Person A** joins a Voice Channel (`#bridge-voice`, `#hauling-wing`, etc.), **Person B** watching the Comms sidebar cannot see Person A inside that voice channel until Person B clicks **Join** themselves — only then does Person A's avatar/name pop in.
   - **Root Cause:** `voiceWing.ts` opens its own per-room signaling/presence subscription only after the local user calls `joinVoiceChannel()`. Passive observers in `CommsPage.tsx` have no subscription to voice room occupancy!
2. **Noisy Per-Message E2EE Tags:** Every single message in an encrypted channel repeats a wide bordered `E2EE` / `Encrypted` pill, eating horizontal space and making rapid squadron chatter feel cluttered and heavy instead of sleek and scannable.
3. **Missing Lightweight Feedback (Reactions) & Social Fidelity:** Acknowledging a hauling callout, carrier jump notice, or F10 screenshot currently forces a full text reply (`"o7"`, `"on it"`, `"copied"`). Clean icon-based reactions keep channels high-signal and lively while matching AI-Relic's monochrome containment chassis.

---

## 2. Architecture & Design

### 2.1 Zero-DB-Write Passive Voice Channel Occupancy (`realtime.ts` + `voiceWing.ts`)
Our Multiplexed Realtime Social Gateway (`src/lib/comms/realtime.ts`) ALREADY maintains a persistent Phoenix Presence CRDT channel (`realtime:ytec-presence-hub`) for every signed-in approved member from app boot!
- Extend `PresenceTrackInput` and `OnlinePresenceMember` with:
  ```ts
  voiceRoomId?: string | null;
  voiceMuted?: boolean;
  voiceDeafened?: boolean;
  ```
- When `voiceWing.ts` joins a voice channel (or toggles mute/deafen, or leaves), call `publishGatewayPresence({ ...current, voiceRoomId, voiceMuted, voiceDeafened })` immediately (force-track, bypassing the 3.5 s throttle on voice-state transitions).
- Derive seated participants per voice channel in `CommsPage.tsx` from the union of:
  1. `onlinePresence.filter((m) => m.voiceRoomId === channel.id)` (visible to **every** passive observer immediately, including Person B before joining!), and
  2. Active WebRTC `voiceState.peers` (enriching live speaking-ring & RTT/ICE connection state once Person B joins).
- **Automatic crash/disconnect cleanup:** Because Phoenix Presence tracks per-socket `phx_ref`, if Person A closes the app or loses internet, Person A vanishes from the voice channel list within seconds automatically with zero stale ghost rows.
- **Additional Voice Wing Tightening:**
  - Consistent join/leave/mute audio cues (respecting Sound Engine mute toggle).
  - Clear peer audio connection badges (`Connecting`, `Live`, `Reconnecting`) and per-peer volume slider (`0%–200%`).
  - Automatic microphone track cleanup and `voiceRoomId: null` broadcast on `beforeunload` / unmount / sign-out.

### 2.2 Compact E2EE Message Chrome & Message Grouping (`CommsPage.tsx`)
- **Message-level E2EE minimization:** Replace verbose text pills (`E2EE`, `ENCRYPTED`) on each message row with a subtle `11×11` `Lock` icon in `text-ink-tertiary` (switching to `text-status-warning` only on decrypt error or unverified epoch), with a clear hover tooltip (`End-to-end encrypted · Key epoch #N`).
- **Consecutive Message Grouping:** If consecutive messages in a room share the same `senderId` within 5 minutes and have no attachment/card change, collapse the repeated sender name + badge header and render a crisp compact continuation line (showing short `HH:MM` timestamp on hover) — dramatically improving scan density while preserving full readability.
- **Channel Header Safety Status:** Keep the existing clickable `Encrypted` safety-number & multi-device vault status button cleanly in the top channel header so security transparency stays 1 click away without cluttering every message bubble.

### 2.3 Tactical Icon-Based Post Reactions (`0022_comms_reactions.sql`)
Avoid garish OS emoji mismatches across Windows themes by using a curated, crisp **8-icon tactical reaction set** rendered with semantic `--relic-*` tokens:
- `ack` (`Check` — Acknowledged / Copy that)
- `salute` (`Shield` — o7 / Salute)
- `hauling` (`Package` — Hauling / En route)
- `boost` (`Rocket` — Launch / Full send)
- `alert` (`Flame` — Priority / Hot)
- `star` (`Star` — Highlight / Great shot)
- `thumbs_up` (`ThumbsUp` — Agree)
- `caution` (`AlertTriangle` — Heads up)

**Supabase Migration (`supabase/migrations/0022_comms_reactions.sql`):**
```sql
CREATE TABLE IF NOT EXISTS public.ytec_comms_reactions (
  message_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cmdr_name TEXT NOT NULL DEFAULT 'Commander',
  reaction_key TEXT NOT NULL CHECK (
    reaction_key IN ('ack','salute','hauling','boost','alert','star','thumbs_up','caution')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, reaction_key)
);
```
- Enable RLS (`REVOKE ALL` from `anon`):
  - `SELECT`: `is_approved_ytec_member()`
  - `INSERT`: `is_approved_ytec_member() AND user_id = (select auth.uid())`
  - `DELETE`: `is_approved_ytec_member() AND user_id = (select auth.uid())`
- Publish `public.ytec_comms_reactions` to `supabase_realtime` so reactions appear live across Desktop and Laptop with zero polling!
- Local SQLite cache table `comms_reactions` (cleared on sign-out in `clear_remote_social_cache_on_sign_out`), optimistic UI toggle in `CommsPage.tsx`, and a clean hover reaction bar on each message.

---

## 3. Milestones

- **M95.1 — Passive Live Voice Occupancy via Presence Hub:** Extend `realtime.ts` presence payloads with `voiceRoomId` / `voiceMuted` / `voiceDeafened`, wire `voiceWing.ts` join/leave/mute transitions to force-publish presence, and merge presence occupancy into `CommsPage.tsx` seated participant lists so passive observers see VC members immediately.
- **M95.2 — Voice Wing Stability & Per-Peer Polish:** Add per-peer volume slider, clearer ICE connection badges, clean unload/sign-out teardown, and unit tests in `voiceWing.test.ts` + `socialGateway.test.ts`.
- **M95.3 — Compact E2EE Chrome & Message Grouping:** Minimize per-message E2EE indicators to micro lock glyphs with epoch tooltips and implement 5-minute consecutive sender message grouping in `CommsPage.tsx`.
- **M95.4 — Icon-Based Post Reactions (DB + Rust + Realtime + UI):** Apply `0022_comms_reactions.sql` (verify via Supabase Security Advisors), add SQLite cache + Rust toggle/fetch IPC commands (`toggle_comms_reaction`), subscribe `realtime.ts` to `ytec_comms_reactions`, and wire the hover reaction bar + pill counters in `CommsPage.tsx`.
- **M95.5 — Verification & 2-Account Live Test:** Verify `tsc`, `vitest`, `cargo test`, and confirm on Desktop + Laptop that Person B sees Person A join a VC immediately before joining, reactions sync live, and message density feels crisp.

---

## 4. Verification Checklist

- [ ] Person A joins `#bridge-voice` while Person B stays on text chat -> Person B sees Person A seated in `#bridge-voice` within < 2 seconds without joining VC.
- [ ] Person A closes the app -> Person A disappears cleanly from `#bridge-voice` within seconds.
- [ ] Consecutive messages from the same CMDR collapse cleanly and display a subtle micro lock icon instead of a noisy `E2EE` badge.
- [ ] Toggling any tactical icon reaction syncs live between two accounts via Supabase Realtime, enforces `user_id = auth.uid()` RLS, and passes Supabase Security Advisors with 0 new warnings.
- [ ] `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4` all pass.

---

## 5. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/95-social-and-voice-wing-fidelity-v2.md`](plans/backlog/95-social-and-voice-wing-fidelity-v2.md) completely, then implement Milestones `M95.1` through `M95.5`:
> 1. Extend `PresenceTrackInput` and `OnlinePresenceMember` in `src/lib/comms/realtime.ts` with `voiceRoomId`, `voiceMuted`, and `voiceDeafened` (allowing force-publish on voice state changes), hook `src/lib/comms/voiceWing.ts` join/leave/mute/teardown into `publishGatewayPresence`, and render live seated VC participants for passive observers in `src/components/social/CommsPage.tsx` before they join.
> 2. Upgrade `CommsPage.tsx` message rows to compact 5-minute consecutive sender grouping and a subtle micro E2EE lock glyph with epoch tooltip while preserving channel-header safety-number inspection.
> 3. Author and apply `supabase/migrations/0022_comms_reactions.sql` (strict approved-member + owner-write RLS, `anon` revoked, published to `supabase_realtime`), add local SQLite `comms_reactions` cache + sign-out cleanup + `toggle_comms_reaction` IPC in Rust, subscribe `realtime.ts` to `ytec_comms_reactions`, and wire the 8-icon tactical reaction picker & pill counters in `CommsPage.tsx`.
> 4. Run Supabase Security Advisors on `0022`, add unit tests in `socialGateway.test.ts` and `voiceWing.test.ts`, run `npx.cmd tsc --noEmit`, `npx.cmd vitest run`, and `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, and report real output.
