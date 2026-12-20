# Phase 13: Universal E2EE Social, Live Realtime Comms, Native VOIP & Rack Backend Path

- **Status:** `Planned (v1.2+)`
- **Target Area:** Rust Backend (`crypto/e2ee.rs`, `sync`, `commands`) + Supabase (`0007`) + Frontend (`CommsPage`, `ProfileRosterPage`, `toastStore`, WebRTC Voice Engine)
- **Depends On:** [08-social-encrypted-comms.md](08-social-encrypted-comms.md), [YTEC_CLOUD_SETUP.md](../YTEC_CLOUD_SETUP.md)

## 1. Goal
Upgrade YTEC Social from a manual-refresh message board with DM-only encryption into a live, universally encrypted squadron comms and native VOIP hub that works cleanly on $0 Supabase Cloud Free Tier today and migrates directly to a self-hosted home server rack later without code rewrites.

## 2. Universal Client-Side Encryption (Channels + Depot Threads + DMs)
- **Why:** Currently only DMs are client-side E2EE; squadron channels (`#colony-ops`, `#hauling-dispatch`, `#carrier-traffic`) and Depot Threads sit as plaintext in Postgres behind RLS.
- **Design (Wrapped Squadron Channel Key):**
  - Generate a 256-bit `AES-256-GCM` Squadron Channel Key (`key_epoch = 1`).
  - Wrap a copy of the channel key for each approved YTEC member using their `X25519` public key and store the wrapped envelopes in a `ytec_channel_keys` table.
  - When a member is removed from `ytec_members`, increment `key_epoch` and distribute a fresh wrapped key to remaining members (forward secrecy for future channel messages).
  - Keep UI chrome minimal: quiet `Encrypted` lock badge with click-to-inspect Safety Number, never repeating cipher names across the screen.

## 3. Live Realtime Push, Presence & Media
- **Supabase Realtime WebSocket:** Subscribe to `hip88323_comms_messages` inserts so new messages appear instantly without clicking `Refresh`.
- **Unread Badges & Notification Bell Integration:** Track per-room `last_read_at`, show unread counts on channels/DMs, and emit into AI-Relic's Typed Event Toast + Windows focus-aware toast system (respecting per-category mutes and Minecraft-style sound packs).
- **Live Squadron Presence in Comms:** Surface online/in-HIP-88323 status dots and current ship/location next to colleagues in the DM sidebar (fed by `0006_pilot_presence.sql`).
- **`F10` Screenshot Sharing:** Compress Elite Dangerous screenshots (`WebP` ~80–150 KB, encrypted client-side before upload) so commanders can drop orbital/surface/mining shots straight into channels or DMs.

## 4. Native Built-In VOIP (Zero Discord Dependency)
- **Stage A ($0 Hosting, 2–8 Pilots): P2P WebRTC Mesh in WebView2**
  - Chromium/WebView2 natively ships Opus audio, acoustic echo cancellation, and mandatory DTLS-SRTP encryption.
  - Use Supabase Realtime Broadcast solely as the lightweight SDP/ICE signaling channel; voice audio flows peer-to-peer with zero hosted media server cost.
  - Features: global Push-to-Talk hotkey (shared with Nadir PTT design), per-CMDR volume sliders, mute/deafen, and optional diegetic cockpit radio squelch DSP (Web Audio API bandpass + soft click-in/out).
  - Keep the existing `Discord Voice Wing` link as an optional fallback.
- **Stage B (Future Home Server Rack, 15+ Pilots): Self-Hosted LiveKit or Mumble**
  - Host **LiveKit** (modern WebRTC SFU) or **Mumble/Murmur** directly on the home rack alongside Nadir's GPU for persistent low-latency voice channels and zero NAT traversal friction.

## 5. Backend Strategy: Supabase Cloud Today -> Self-Hosted Rack Tomorrow
- **Why Supabase Cloud Free Tier First:** $0/month, 24/7 uptime even when your gaming PC is off, zero home-router port forwarding, and native Discord OAuth + Postgres + Realtime out of the box. (Only caveat: Free Tier pauses after 7 days of zero activity; 1-click unpause.)
- **Zero-Lock-In Migration to Home Rack:** Supabase is 100% open-source Docker Compose (`Postgres + PostgREST + GoTrue + Realtime + Storage`). When the home rack is online, `pg_dump` the database from Supabase Cloud, `pg_restore` into self-hosted Supabase on the rack (behind Tailscale or Cloudflare Tunnel), and change **one Project URL** in AI-Relic. All SQL migrations (`0001`–`0007`), RLS policies, and Rust client code carry over untouched.
- **Alternative Considered (`PocketBase`):** Single Go binary + SQLite + Realtime + Discord OAuth; ultra-lightweight for a $5 VPS or small box, but would require rewriting all existing Postgres migrations and the Rust Supabase client. Keeping Supabase preserves zero rework across both Cloud and Rack phases.
