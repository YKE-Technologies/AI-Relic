---
id: "13"
title: "Universal E2EE Social, Live Realtime Comms, Native VOIP & Rack Backend Path"
status: done
target_version: "v1.4+"
priority: p2
ai_connectivity: medium
depends_on:
  - "[[08-social-encrypted-comms]]"
  - "[[17-integration-seams-and-v1-2-plan]]"
shipped_modules:
  - src-tauri/src/crypto/e2ee.rs
  - src-tauri/src/db/types.rs
  - src-tauri/src/db/mod.rs
  - src-tauri/src/db/social.rs
  - src-tauri/src/sync/ytec_client.rs
  - src-tauri/src/commands.rs
  - src-tauri/src/lib.rs
  - supabase/migrations/0010_channel_e2ee_keys.sql
  - src/lib/comms/realtime.ts
  - src/lib/comms/voiceWing.ts
  - src/lib/types.ts
  - src/lib/ipc.ts
  - src/store/appStore.ts
  - src/App.tsx
  - src/components/social/CommsPage.tsx
tags: [plan, social, e2ee, realtime, voip, rack]
updated: 2026-12-27
---

# Phase 13: Universal E2EE Social, Live Realtime Comms, Native VOIP & Rack Backend Path

> **Status:** Done (`v1.4+`, verified 2026-12-27: `42/42` Rust tests, `57/57` Vitest, `tsc && vite build` green; Stage B self-hosted rack LiveKit/Mumble remains an external infrastructure upgrade path when the home rack comes online)

## 1. Delivered Scope

- **Universal Client-Side Channel & Depot E2EE (`e2ee.rs`, `0010_channel_e2ee_keys.sql`, `social.rs`, `ytec_client.rs`, `commands.rs`):**
  - Added 256-bit `AES-256-GCM` Squadron Channel Keys wrapped per approved member via `X25519` + `HKDF-SHA256` (`wrap_channel_key`, `unwrap_channel_key`, `encrypt_channel_message`, `decrypt_channel_message`), stored in local `squadron_channel_keys` and Supabase `public.ytec_channel_keys` (`0010`) with strict RLS.
  - Upgraded `send_channel_message` and `list_comms_messages` so channels and depot threads encrypt client-side automatically (storing `body_text = NULL` + `ciphertext_b64` + `nonce_b64` + `key_epoch`), while remaining backwards-compatible with legacy plaintext messages.
  - Added Architect-gated `rotate_squadron_channel_key` IPC command for forward-secrecy epoch rotation, plus quiet `Encrypted` lock badge and key-epoch inspection drawer in `CommsPage.tsx`.
- **Live Realtime Push, Per-Room Unread Badges & Presence (`realtime.ts`, `appStore.ts`, `App.tsx`, `CommsPage.tsx`):**
  - Subscribes to `hip88323_comms_messages` INSERTs over Supabase Realtime WebSocket, tracking per-room unread counts (`commsUnreadByRoom`), focus-aware toasts, and live system presence dots in the Comms DM sidebar.
- **Native Stage A P2P WebRTC Voice Wing (`voiceWing.ts`, `CommsPage.tsx`):**
  - Built-in DTLS-SRTP P2P WebRTC audio + screen share over Supabase Realtime Broadcast with radio squelch DSP, per-CMDR volume sliders, mute/deafen, and Push-to-Talk (`PTT` toggle holding `` ` ``).

## 2. Verification Gate (Passed 2026-12-27)

- `cargo test --manifest-path src-tauri\Cargo.toml`: **42/42 passed** (including `wraps_unwraps_channel_key_and_enforces_epoch_forward_secrecy`).
- `npm.cmd run test`: **57/57 passed**.
- `npm.cmd run build`: `tsc && vite build` clean with zero errors.
