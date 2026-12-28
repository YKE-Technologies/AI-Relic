---
id: "08"
title: "Social Hub, Encrypted YTEC Comms & Squadron Presence"
status: done
target_version: "v1.0"
priority: p1
ai_connectivity: medium
depends_on:
  - "[[00-ai-relic-v1-foundation-roadmap]]"
shipped_modules:
  - src-tauri/src/crypto/e2ee.rs
  - src-tauri/src/db/social.rs
  - src/components/social/CommsPage.tsx
  - src/components/social/ProfileRosterPage.tsx
  - supabase/migrations/0005_comms_and_presence.sql
tags: [plan, social, comms, e2ee, supabase]
updated: 2026-12-27
---

# Phase 8: Social Hub, Encrypted YTEC Comms & Squadron Presence

- **Status:** `Verified (Code Complete — Apply 0005 for Live Multi-User Sync)`
- **Target Area:** Rust Backend (`crypto/e2ee.rs`, `db`, `sync`, `commands`) + Supabase (`0005`) + Frontend (`CommsPage`, `ProfileRosterPage`, `NavRail`)
- **Depends On:** Profile & Roster Stage 1 (`0003`/`0004`)

## 1. Goal
Build a cohesive, high-trust YTEC Social section anchored at the bottom of `NavRail` (`Comms` + `Profile & Roster`). Combine HIP 88323 operations channels, automatic per-depot discussion threads with live shortage headers, true client-side end-to-end encrypted DMs (`X25519` + `HKDF-SHA256` + `AES-256-GCM`), live telemetry attachment cards, Discord voice wing deep-links, and a timezone-aware squadron shift roster.

## 2. Guardrails Check
- [x] Hard-scoped to HIP 88323 (`560182888811`)
- [x] Zero outbound public telemetry
- [x] E2EE private keys stored strictly in Windows Credential Manager (`keyring.rs`), never in SQLite or Supabase
- [x] Supabase DM rows store ciphertext + nonce + sender pubkey only, protected by `approved = true` and `sender_id/recipient_id` RLS

## 3. Data, Schema & IPC Changes
- **Rust Crypto (`src-tauri/src/crypto/e2ee.rs`):**
  - `x25519-dalek` + `hkdf` + `sha2` + `aes-gcm` pure-Rust E2EE engine.
  - Persistent static `X25519` private key in Windows Credential Manager (`ytec_e2ee_x25519_privkey`), base64 pubkey synced to `user_profiles.encryption_pubkey`.
  - Pairwise Safety Fingerprints (`SHA-256` hex blocks) for out-of-band identity verification.
- **Local SQLite (`comms_messages`):** Stores channel messages, depot threads (`depot:<marketId>`), and E2EE DMs (`dm:<sorted_uid_pair>`) with optional `attachment_json` telemetry cards.
- **Supabase Migration (`supabase/migrations/0005_comms_and_presence.sql`):**
  - `hip88323_comms_messages` with strict RLS (channels for `approved = true`, DMs restricted strictly to sender & recipient).
  - `ytec_comms_config` / `voice_wing_url` setting for optional `discord://` voice wing links.
- **Tauri IPC:** `get_e2ee_identity`, `rotate_e2ee_identity`, `list_comms_messages`, `send_channel_message`, `send_encrypted_dm`, `delete_comms_message`, `set_voice_wing_url`.

## 4. UI Surfaces
- **NavRail (`SOCIAL` block):** `Comms` + `Profile & Roster`.
- **CommsPage (`src/components/social/CommsPage.tsx`):**
  - Left sidebar (collapsible on narrow screens): Squadron Channels (`#colony-ops`, `#hauling-dispatch`, `#carrier-traffic`), Active Depot Threads (auto-derived from live depots), and Encrypted DMs (with lock icon + Safety Fingerprint badge).
  - Main feed: Live Depot Telemetry Banner (on depot threads), E2EE Safety Number Banner (on DMs), inline clickable Telemetry Attachment Cards (Body -> focus 3D map, Depot -> Construction, Carrier -> Carriers), Discord Voice Wing button, and composer with 1-click Pin Body / Pin Depot / Pin Carrier chips.
- **ProfileRosterPage:** Add live Timezone Shift Clock strip (live local wall-clock for each member's timezone), E2EE Key Fingerprint card, and 1-click "Message CMDR (E2EE)" jump button.

## 5. Verification Gate
1. `cargo test` passes X25519 + HKDF + AES-256-GCM round-trip, wrong-key rejection, and tampered-AAD rejection tests.
2. `npm.cmd run test` and `npm.cmd run build` pass.
3. Live visual verification at `1280x760` and `1100x720` confirms crisp channels, depot threads, self/colleague E2EE DM round-trip, attachment deep-links, and timezone shift strip.
