---
id: 99
title: "Sync Bandwidth Hardening (98% Egress/Write Reduction) & Self-Hosted Backend Sovereignty"
status: in-progress
target_version: v2.0.1
priority: P0
ai_connectivity: none
depends_on: [88]
shipped_modules:
  - src-tauri/src/db/social.rs
  - src-tauri/src/sync/ytec_client.rs
  - src-tauri/src/commands/auth.rs
  - supabase/migrations/0025_trim_realtime_high_churn_tables.sql
  - src/lib/comms/realtime.ts
  - src/App.tsx
tags: [supabase, networking, sync, egress, self-hosted, sovereignty, docker, postgres, performance]
updated: 2027-01-01
---

# Plan 99: Sync Bandwidth Hardening & Self-Hosted Backend Sovereignty

> **Antigravity Prompt (Standalone):**
> Implement Plan 99 Phase 1 ([`plans/backlog/99-sync-bandwidth-hardening-and-self-hosted-backend-sovereignty.md`](plans/backlog/99-sync-bandwidth-hardening-and-self-hosted-backend-sovereignty.md)) immediately to eliminate Supabase Free Tier limit breaches before squadron rollout:
> 1. Add per-table SHA-256 push-digest caching in `src-tauri/src/sync/ytec_client.rs` so `sync_global_state` skips HTTP `POST` upserts whenever local `managed_systems`, `colony_regions`, `ytec_system_bgs_snapshots`, `ytec_station_markets`, `ytec_system_stations`, `ytec_pilot_activity_totals`, `hip88323_depots`, `hip88323_carriers`, or `ytec_user_profiles` have not changed since the last push.
> 2. Convert full-table `select=*` pulls in `ytec_client.rs` into incremental watermark pulls (`updated_at=gt.<cursor>` stored in SQLite `app_settings`) for BGS snapshots, station markets, system stations, comms messages, and roster profiles (preserving full initial pull on fresh DB / sign-in).
> 3. Stop unnecessary `hip88323_pilot_presence` Postgres writes when the kinematic anchor has not changed (and extend docked/idle heartbeat cadence while relying on zero-DB-write Phoenix Presence CRDT on `realtime:ytec-presence-hub`).
> 4. Author migration `0025_trim_realtime_high_churn_tables.sql` removing bulk-sync tables (`managed_systems`, `colony_regions`, `ytec_system_bgs_snapshots`, `ytec_station_markets`, `ytec_system_stations`, `ytec_pilot_activity_totals`) from `supabase_realtime` so Realtime messages stay reserved for Chat, Reactions, Voice, Approvals, and Live Depots.
> Verify with `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run`.

---

## 1. Forensic Root Cause of the Supabase Limit Email (Verified 2027-01-01)

Live inspection of `pg_stat_user_tables` on project `cznwdvqwbhfijmdfafnd` proved that **database storage was NOT the problem** (~4 MB total out of 500 MB free tier). The real culprit was **write amplification + Realtime message amplification + repeated full-table egress**:

| Table | Live Rows | Observed `n_tup_upd` | Observed `seq_scan` | Cause |
|---|---|---|---|---|
| `managed_systems` | 140 | `1,408,630` | `10,184` | Blind re-upsert of all 140 rows on every sync |
| `ytec_system_stations` | 79 | `807,883` | `10,179` | Blind re-upsert + `select=*` on every sync |
| `ytec_system_bgs_snapshots` | 37 | `363,669` | `10,179` | Blind re-upsert + large JSON egress on every sync |
| `colony_regions` | 8 | `80,892` | `10,254` | Blind re-upsert on every sync |
| `ytec_station_markets` | 7 | `70,870` | `10,179` | Blind re-upsert + market quote JSON egress on every sync |
| `hip88323_pilot_presence` | 1 | `32,647` | `34,997` | Frequent polling writes even when idle/unchanged |
| `ytec_members` | 2 | `4` | `22,530,758` idx scans | Evaluated by RLS on every single row update above |

A pre-fix Realtime self-echo loop triggered ~10,179 overlapping full syncs in one afternoon, firing **~2.8 million Postgres row updates and ~2.8 million Realtime `postgres_changes` events** (exceeding Supabase Free Tier's 2M Realtime messages / 5 GB egress caps) with only two test accounts. Even with the self-echo loop now patched, **blind full-table upserts and full-table `select=*` pulls will still scale poorly once 15–30 squadron pilots connect.**

---

## 2. Phase 1 — Zero-Waste Sync Protocol (Immediate, Cuts Traffic by >98%)

### M99.1 — Local Content-Digest Push Suppression (`src-tauri/src/sync/ytec_client.rs`)
- Compute a deterministic SHA-256 digest of each outbound batch (`managed_systems`, `colony_regions`, `bgs_snapshots`, `station_markets`, `system_stations`, `pilot_activity_totals`, `user_profile`) keyed by `(user_id, table_name)` in SQLite `app_settings` (`sync_push_digest:<table_name>`).
- If the local payload digest matches the last successfully pushed digest, **skip the HTTP `POST` completely** (0 REST requests, 0 Postgres UPDATEs, 0 RLS checks, 0 Realtime broadcasts).
- Clear push digests on sign-out or manual "Force Full Resync" in Settings.

### M99.2 — Incremental Watermark Delta Pulls (`updated_at=gt.<watermark>`)
- Store per-table remote high-water timestamps in SQLite `app_settings` (`sync_pull_watermark:<table_name>`).
- On subsequent syncs, query `?select=*&updated_at=gt.<watermark>` for heavy tables (`ytec_system_bgs_snapshots`, `ytec_station_markets`, `ytec_system_stations`, `ytec_pilot_activity_totals`, `ytec_user_profiles`, `hip88323_comms_messages`).
- On fresh install, account switch, or manual full sync, watermarks start empty and perform one complete baseline pull; every subsequent sync transfers **only changed rows** (typically 0–2 KB instead of 2–3 MB!).

### M99.3 — Trim High-Churn Bulk Tables from `supabase_realtime` (`0025_trim_realtime_high_churn_tables.sql`)
- Reserve Supabase Realtime `postgres_changes` strictly for genuinely real-time human/tactical events:
  - **Keep in Realtime:** `hip88323_comms_messages`, `ytec_comms_reactions` (Plan 95), `ytec_channel_keys`, `ytec_user_profiles` (pubkey mesh), `ytec_members` (approvals), `hip88323_depots`, `hip88323_plans`, `hip88323_carriers`, `hip88323_hauler_claims`, `ytec_squadron_initiatives`, `ytec_flight_logs`, `ytec_squadron_events`.
  - **Remove from Realtime (sync via lightweight 5-min watermark delta pull + on-switch/on-journal):** `managed_systems`, `colony_regions`, `ytec_system_bgs_snapshots`, `ytec_station_markets`, `ytec_system_stations`, `ytec_pilot_activity_totals`.
- Eliminates 95%+ of Realtime message volume permanently.

### M99.4 — Presence Write Deduplication (`commands/telemetry.rs` + `ytec_client.rs`)
- Hash the redacted `PilotKinematicAnchor` before calling `publish_pilot_presence`; skip the Postgres upsert if the pilot has not changed system, body, mode, or destination within the last 3 minutes (online/offline status already runs with **zero DB writes** over Phoenix Presence CRDT!).

---

## 3. Phase 2 — Self-Hosted & Local-First Backend Sovereignty Blueprint

Once Phase 1 lands, Supabase Free Tier comfortably supports 25+ active pilots with < 2% quota usage. When YKE Technologies is ready to leave hosted Supabase behind completely (zero third-party limits, full data sovereignty), two clean architectures are supported:

### Option A (Recommended First Step): Self-Hosted Supabase Stack (Docker)
- **Where it runs:** Existing home mini-PC / NAS (e.g. N100/Proxmox box) or a `$5–$7/mo` VPS (Hetzner / DigitalOcean) exposed over HTTPS via **Cloudflare Tunnel** (no open home router ports!) or **Tailscale Funnel**.
- **Migration Effort:** **Near-zero.** Every existing SQL migration (`0001`–`0025`), Postgres RLS policy, PostgREST query, GoTrue Auth flow, and Realtime Phoenix channel works **unchanged** — simply build AI-Relic with `VITE_YTEC_SUPABASE_URL=https://relay.yke-tech.org` and your self-hosted anon key!
- **Pros:** Zero rewrite, full Postgres 17 + Realtime + Auth + Studio UI, zero monthly message/egress caps.
- **Cons:** ~1.5–2 GB RAM footprint for the full Docker Compose stack.

### Option B (Long-Term Ultra-Lean Sovereign Server): Native Rust `ytec-relay` Binary
- **Where it runs:** Anything with 128 MB RAM (Raspberry Pi, old laptop, `$4/mo` VPS, or side-by-side on a dedicated YTEC box).
- **Stack:** Single static Rust binary (`axum` + `sqlx` Postgres/SQLite + `tokio-tungstenite` WebSocket hub + Argon2/JWT auth) exposing AI-Relic's exact domain endpoints behind an abstract `SyncTransport` trait in `src-tauri/src/sync/`.
- **Pros:** ~25 MB RAM, instant startup, zero Docker containers, zero vendor lock-in, trivially bundles Plan 89 Discord Relay (`galnet` + ops boards) in the same binary!
- **Cons:** Requires implementing auth + WebSocket hub + REST handlers (~2–3 weeks of focused engineering after v1.0 squadron validation).

**Recommended Path:** Ship **Phase 1 (`M99.1`–`M99.4`) immediately** so the current Supabase project stays tiny and healthy for squadron beta testing, then deploy **Option A (Self-Hosted Supabase via Docker + Cloudflare Tunnel)** as the zero-rewrite sovereignty step, and optionally migrate to **Option B (`ytec-relay`)** once the squadron schema stabilizes post-v2.1.

---

## 4. Verification Checklist

- [ ] Two back-to-back `sync_global_state` runs with zero local changes emit **0** table push POSTs and pull **0** redundant rows.
- [ ] `pg_stat_user_tables` shows near-zero idle `n_tup_upd` over a 30-minute idle session with 2 connected clients.
- [ ] `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run` all pass.

---

## 5. Detailed Implementation Follow-Up Prompt

> Read [`AGENTS.md`](AGENTS.md) and [`plans/backlog/99-sync-bandwidth-hardening-and-self-hosted-backend-sovereignty.md`](plans/backlog/99-sync-bandwidth-hardening-and-self-hosted-backend-sovereignty.md) completely, then implement Phase 1 (`M99.1` through `M99.4`):
> 1. Add SHA-256 push-digest caching (`sync_push_digest:<table_name>` in SQLite `app_settings`, cleared on sign-out) in `src-tauri/src/sync/ytec_client.rs` and `src-tauri/src/commands/auth.rs` so unchanged batches emit zero POST requests.
> 2. Add incremental `updated_at=gt.<watermark>` delta pulls (`sync_pull_watermark:<table_name>`) for BGS snapshots, station markets, system stations, pilot activity totals, roster profiles, and comms messages, keeping full baseline pull when watermark is empty.
> 3. Deduplicate `publish_pilot_presence` writes by hashing the redacted kinematic anchor (only pushing on real movement/mode changes or 3-minute keepalive while live in-game).
> 4. Author and apply `supabase/migrations/0025_trim_realtime_high_churn_tables.sql` removing bulk-sync tables from `supabase_realtime` and keeping Realtime focused on Chat, Reactions, Voice, Approvals, and Live Depots.
> 5. Add Rust unit tests verifying unchanged-digest skip and watermark query generation, run `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run`, and report real output.
