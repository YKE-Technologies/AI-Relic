---
id: "89"
title: "YTEC Discord Relay: GalNet Replacement, Live Ops Boards & Signal-First Squadron Dispatch"
status: done
target_version: "v2.1"
priority: p1
ai_connectivity: none
depends_on:
  - "[[88-squadron-v1-launch-readiness-and-multi-user-polish]]"
  - "[[87-ytec-corporate-roleplay-initiatives-chronicles-and-profile-overhaul]]"
  - "[[83-split-construction-into-planning-and-hauling-pipeline]]"
  - "[[82-fintech-trade-desk-treasury-and-macro-planner]]"
shipped_modules:
  - "supabase/migrations/0016_discord_relay.sql"
  - "supabase/functions/discord-relay/index.ts"
  - "src-tauri/src/commands/discord_relay.rs"
  - "src/lib/ipc/discordRelay.ts"
  - "src/components/settings/DiscordRelayPanel.tsx"
  - "src/components/social/DiscordDispatchButton.tsx"
tags: [plan, discord, galnet, supabase, edge-functions, ops, anti-noise, rack-ready]
updated: 2027-01-02
---

> **Antigravity Prompt (Copy-Paste Ready):**
> Implement Plan 89 (`plans/backlog/89-ytec-discord-relay-galnet-and-ops-dispatch.md`) in AI-Relic (`C:\Users\YTEC\Projects\AI-Relic`). Replace the defunct `pluginpatch/galnet-discord-bot` with a server-side YTEC Discord Relay powered by Supabase migration `0016_discord_relay.sql`, a Supabase Edge Function (`discord-relay`) driven by `pg_cron`, and Architect-gated controls in AI-Relic. Keep all Discord webhook secrets strictly server-side (never in the desktop installer), enforce audience isolation (`public_partner` vs. `ytec_internal`), and implement the 3-tier anti-noise model: edit-in-place live status boards for Hauling/Carriers/Initiatives, scheduled digests for Trade/Engineering/BGS, and deduplicated event alerts for GalNet (`field_galnet_guid`, `page[limit]=5`). Verify with Deno/Edge tests, `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run`.

# Plan 89: YTEC Discord Relay: GalNet Replacement, Live Ops Boards & Signal-First Squadron Dispatch

> **Status:** Planned (`v2.1`)
> **Depends on:** [[88-squadron-v1-launch-readiness-and-multi-user-polish]], [[87-ytec-corporate-roleplay-initiatives-chronicles-and-profile-overhaul]], [[83-split-construction-into-planning-and-hauling-pipeline]], [[82-fintech-trade-desk-treasury-and-macro-planner]]
> **Goal:** Replace YTEC's broken third-party GalNet Discord bot with an AI-Relic-native, server-side Discord Relay that cleanly delivers GalNet news to YTEC and allied partner servers while extending disciplined, anti-noise operational visibility for Hauling, Trade, Engineering/Mining, Carriers, BGS, and Squadron Initiatives.

---

## 1. Current Codebase Gap, Root Cause & Non-Goals

### Why the Old Bot (`pluginpatch/galnet-discord-bot`) Failed
- The third-party repo has not been updated since September 2022 (`discord.js ^13.6.0`, `better-sqlite3 ^7.5.0`) and its hosted instance stopped posting across all Discord servers in July 2025 (upstream Issue #10).
- Frontier's GalNet CMS API (`https://cms.zaonce.net/{lang}/jsonapi/node/galnet_article`) is still live and healthy, and AI-Relic already parses it locally in `src-tauri/src/commands.rs` (`sync_live_galnet`).
- Even self-hosting the legacy bot is fragile: unguarded `JSON.parse()` crashes the process on Cloudflare 502/HTML responses, `page[limit]=1` plus a moving `last_sync = Date.now()` clock permanently drops simultaneous or slightly backdated articles, and `discord.js` v13 is obsolete.

### Current Codebase Gap
- AI-Relic already holds authoritative squadron state across Trailblazers Hauling, Trade Desk, Engineering/Mining, Fleet Carriers, BGS Territory, and Squadron Initiatives/Chronicles, plus a live GalNet reader, yet none of it bridges cleanly to Discord where many YTEC members and allied partners check in before launching Elite Dangerous.
- There is no server-side relay, no audience-scoped channel routing table, and no edit-in-place board mechanism to share operational status without flooding Discord channels.

### Non-Goals
- **No direct desktop-to-Discord webhook posting:** Desktop clients must never hold writable Discord webhook URLs or auto-post on journal events (prevents credential leaks, duplicate multi-client spam, and dead feeds when pilots are offline).
- **No real-time chat mirror:** AI-Relic's E2EE Comms (`channel:*`, `dm:*`, `depot:*`) remain end-to-end encrypted inside AI-Relic and are never bridged into Discord plaintext channels.
- **No spam firehose:** Never emit per-delivery hauling messages, per-dock market scans, per-asteroid mining pings, or unthrottled `@everyone` mentions.
- **No public telemetry leakage:** Allied partner Discord channels can never receive internal YTEC build plans, carrier cargo, BGS strategy, or trade buy-orders.

---

## 2. Guardrails Check

- [ ] Preserves HIP 88323 (`560182888811`) as Primary Home and leaves Local-Only Mode 100% offline with zero outbound Discord calls
- [ ] Zero outbound public telemetry: `public_partner` Discord routes are enforced at the database + Edge Function boundary to allow only `galnet` and explicitly approved `public_press` dispatches
- [ ] Zero secrets in the desktop binary or tracked git files: Discord webhook URLs and any future Bot token live strictly in Supabase Vault / Edge Function secrets or server-only tables inaccessible to standard client RLS roles
- [ ] Architect-only administration (`is_ytec_architect()` RLS) for route configuration, test sends, and manual broadcasts
- [ ] Rack-portable design: Edge Function logic uses standard HTTP + Postgres queries so it migrates 1:1 into a lightweight container on YTEC's future self-hosted server rack with zero schema rewrite
- [ ] Local Nadir AI Core stays completely untouched and OFF by default

---

## 3. Anti-Noise Architecture (Three Delivery Modes)

To keep YTEC's Discord high-signal, scannable, and calm rather than bloated with constant unread badges, every feed maps to exactly one of three delivery modes:

| Mode | Discord Mechanism | Ping / Unread Impact | Used For |
|---|---|---|---|
| **1. Edit-in-Place Live Board** | Maintains 1 persistent message per channel (`anchor_message_id`) and updates it via `PATCH /webhooks/{id}/{token}/messages/{msg_id}` | **Zero new notifications** after initial post | **Hauling Progress Board** (active Trailblazers depots + top 5 shortages), **Carrier Flight Board** (docking locations + next scheduled jump), **Active Mandates Board** (Squadron Initiatives progress bars) |
| **2. Scheduled Digest** | Posts 1 compact, structured summary embed at a configurable UTC cadence (e.g., daily post-BGS-tick or twice-daily) and skips posting entirely if nothing materially changed | **At most 1 message / day** per opted-in channel | **Trade Desk Digest** (top verified local/regional arbitrage loops & active squadron buy-orders), **Engineering & Mining Bulletin** (needed raw/manufactured/ring resources matching current colony deficits), **BGS & Territory Tick Summary** (active Wars/Elections/Expansions/Retreats across YTEC + XPA) |
| **3. High-Signal Event Alert** | Posts a new message only on strict threshold crossings or explicit Architect dispatch, protected by deduplication keys, per-route cooldowns, and quiet hours | **Low-frequency, actionable only** | **GalNet News** (exact drop-in replacement for old bot, deduped by `field_galnet_guid`), **Hauling Milestones** (new depot opened, 75% final push, 100% completed), **Carrier Jump Departure** (`T-15m` countdown alert), **Manual Architect Broadcast** (curated Trade/Engineering/Initiative/Chronicle callout) |

### Anti-Noise Enforcement Rules (Server-Side, Non-Bypassable)
1. **Hard Idempotency Ledger (`discord_dispatches`):** Every outbound post carries a deterministic `dedupe_key` (e.g. `galnet:en-GB:6b23b9a3b29343b37309641c`, `depot:milestone:39512345:75`, `digest:trade:2026-12-30`). Duplicate triggers are rejected at the Postgres `UNIQUE` index before any HTTP call leaves Supabase.
2. **Per-Route Cooldowns & Daily Caps:** Each route defines `min_interval_seconds` (default `900s` for event feeds, `0` for `galnet` bursts up to `max_per_run = 3`) and `max_posts_per_24h` (default `6` for ops channels).
3. **Quiet Hours & Silent Edits:** Live boards always edit in place. Optional `quiet_hours_utc` defers non-urgent digests until the window ends.
4. **Role Mention Discipline:** Optional opt-in role ID per route (`mention_role_id`, matching the old bot's Feature Request #7) with `@everyone` / `@here` explicitly stripped via Discord `allowed_mentions: { parse: [], roles: [roleId] }`.
5. **Change-Only Digests:** Every digest hashes its normalized payload (`payload_hash`); if the hash matches the last posted digest for that route, the job logs `skipped_unchanged` and posts nothing.

---

## 4. Familiar "Old Bot" Experience + YTEC Expansion

### Preserving What Made `pluginpatch/galnet-discord-bot` Easy to Love
- **Clean GalNet Formatting:** Title, `3312` in-game GalNet date, direct `community.elitedangerous.com` link, clean excerpt/full body split safely under Discord's 4,096-char embed / 2,000-char message limits, and optional Frontier thumbnail.
- **Multi-Language Support:** Configurable `language` per GalNet route (`en-GB` default, plus `de-DE`, `fr-FR`, `es-ES`, `ru-RU`, `pt-BR`, `pl-PL`), polling `https://cms.zaonce.net/{language}/jsonapi/node/galnet_article?sort=-published_at&page[offset]=0&page[limit]=5`.
- **Multi-Server / Partner Support:** Allied partner squadrons can register a `public_partner` GalNet route (or later invite the optional rack-hosted bot) to receive the exact same reliable GalNet feed plus optional YTEC public press dispatches.
- **"Post Latest Now" Command:** Preserved as a 1-click Architect action in AI-Relic (`Post Latest GalNet Now`) and later as `/galnet now` in the optional rack Bot Gateway.

### Domain Extensions (AI-Relic Native)
| AI-Relic Domain | Automated Mode | Manual Architect / Officer Action in App | Anti-Noise Guard |
|---|---|---|---|
| **GalNet** | Event alert every 15 min (`pg_cron`), fetches top 5, deduped by `field_galnet_guid` | `Post Latest GalNet Now` in Settings -> Discord Relay | Skips already-posted GUIDs; HTML/502 errors safely caught and logged without crashing |
| **Hauling (Trailblazers)** | Edit-in-place `#hauling-board` every 15 min (only PATCHes when `payload_hash` changes) + optional `opened / 75% / 100%` milestone alerts | `Post Shortage Callout` button on an active depot in `HaulingPage.tsx` | Never posts per-delivery updates; milestone alerts fire once per `(market_id, threshold)` |
| **Trade Desk** | Daily digest of top verified regional loops / active carrier buy-orders (opt-in channel) | `Dispatch Trade Alert` button on a curated route or buy-order in `TradePage.tsx` | Skips digest if no routes meet minimum profit/ton threshold (`min_margin_cr`) |
| **Engineering & Mining** | Folded into Daily Ops Bulletin (active construction-deficit commodities available via ring mining + top needed engineering materials) | `Pin Hotspot / Material Tip` from `MiningPage.tsx` or `EngineeringBenchTab.tsx` | Never fires on raw asteroid prospect events; strictly curated or daily-rolled |
| **Fleet Carriers** | Edit-in-place `#carrier-board` + optional single `T-15m` jump departure alert | `Announce Jump` on `CarrierStagingPage.tsx` | Deduped per `(carrier_callsign, departure_time)` |
| **Squadron Initiatives & Chronicle** | Edit-in-place `#initiatives-board` + alert on new Initiative opened / goal reached | `Broadcast to Discord` toggle on `SquadronInitiativesPanel.tsx` and `FlightChroniclePanel.tsx` | Only Architect-flagged Chronicles/Initiatives leave AI-Relic |
| **BGS & Territory** | Single daily post-tick digest (state transitions: War, Election, Expansion, Retreat, Boom) | `Post Tick Brief` from `FactionsPage.tsx` | Only reports changed states or active conflicts; silent on steady-state days |

---

## 5. Architecture, Schema & IPC Surface

### Supabase Migration (`supabase/migrations/0016_discord_relay.sql`)
- **`public.discord_routes`** (metadata readable by Architects; writable only by `is_ytec_architect()`):
  - `id uuid primary key default gen_random_uuid()`
  - `slug text unique not null` (e.g. `ytec-galnet`, `partner-xpa-galnet`, `ytec-hauling-board`, `ytec-ops-digest`)
  - `label text not null`
  - `audience text not null check (audience in ('public_partner', 'ytec_internal'))`
  - `feed_kind text not null check (feed_kind in ('galnet', 'public_press', 'hauling_board', 'hauling_milestones', 'trade_digest', 'engineering_mining', 'carrier_board', 'initiatives_board', 'bgs_digest', 'manual_ops'))`
  - **Audience isolation constraint:** `check (audience = 'ytec_internal' or feed_kind in ('galnet', 'public_press'))`
  - `delivery_mode text not null check (delivery_mode in ('event', 'live_board', 'digest'))`
  - `language text not null default 'en-GB'`
  - `webhook_secret_name text not null` (references a named secret in Supabase Edge Function secrets / Vault — raw webhook URL is **never** stored in a client-readable column)
  - `anchor_message_id text` (for `live_board` PATCH updates)
  - `mention_role_id text` (optional single role ID, never `@everyone`)
  - `min_interval_seconds integer not null default 900`
  - `max_posts_per_24h integer not null default 6`
  - `quiet_hours_utc text` (optional e.g. `"04:00-08:00"`)
  - `last_payload_hash text`
  - `last_dispatched_at timestamptz`
  - `enabled boolean not null default true`
  - `created_at timestamptz not null default now()`
  - `updated_at timestamptz not null default now()`
- **`public.discord_dispatches`** (audit log + idempotency ledger, Architect read-only, Edge Function service-role write):
  - `id uuid primary key default gen_random_uuid()`
  - `route_id uuid not null references public.discord_routes(id) on delete cascade`
  - `dedupe_key text not null`
  - `feed_kind text not null`
  - `delivery_action text not null check (delivery_action in ('post', 'edit', 'skipped_unchanged', 'skipped_cooldown', 'failed'))`
  - `discord_message_id text`
  - `http_status integer`
  - `error_summary text`
  - `triggered_by uuid` (nullable for `pg_cron`, user UUID for manual Architect dispatches)
  - `created_at timestamptz not null default now()`
  - `unique (route_id, dedupe_key)` (for non-edit event rows; partial unique index `where delivery_action = 'post'`)
- **RLS & Security:**
  - `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` on both tables.
  - Zero access for `anon` or unapproved users; `SELECT` / `INSERT` / `UPDATE` / `DELETE` on `discord_routes` restricted strictly to `is_ytec_architect()` (using `(select auth.uid())` initPlan discipline).
  - `pg_cron` schedules invoke the `discord-relay` Edge Function via `pg_net` with an internal cron bearer secret.

### Supabase Edge Function (`supabase/functions/discord-relay/index.ts`)
- **Action 1: `poll_galnet` (cron every 15 min or Architect `post_now`):**
  - Fetches `https://cms.zaonce.net/{lang}/jsonapi/node/galnet_article?sort=-published_at&page[offset]=0&page[limit]=5` with strict timeout (`8s`), status check, and safe JSON parse.
  - Processes oldest-to-newest among unseen `field_galnet_guid` entries (capped at 3 per tick on initial bootstrap so a fresh channel does not get flooded with 50 historical articles).
  - Formats a clean YTEC monochrome/fusion-blue Discord embed (`#3B82F6` accent, GalNet date footer, `community.elitedangerous.com` permalink, safely chunked markdown).
- **Action 2: `refresh_live_boards` (cron every 15 min):**
  - Queries Supabase `hip88323_depots` / `construction_depots`, `carrier_registry`, and `squadron_initiatives`.
  - Computes deterministic `payload_hash`. If unchanged, exits immediately (`0` Discord API calls).
  - If changed, issues `PATCH /webhooks/{id}/{token}/messages/{anchor_message_id}` (or creates + persists `anchor_message_id` on first run, falling back cleanly if the anchor message was manually deleted in Discord).
- **Action 3: `run_daily_digest` (cron 1x/day after BGS tick):**
  - Compiles concise Trade, Engineering/Mining deficit, and BGS state-change summaries; skips empty or unchanged digests.
- **Action 4: `manual_dispatch` (authenticated Architect JWT required):**
  - Verifies JWT + `is_ytec_architect()` via Postgres RPC, enforces audience constraint, cooldown, and `allowed_mentions`, posts formatted embed, and logs to `discord_dispatches`.

### Rust Backend & Tauri IPC (`src-tauri/src/sync/ytec_client.rs`, `commands.rs`, `src/lib/ipc.ts`)
- `list_discord_routes()` -> Architect-only route list + last 25 `discord_dispatches` health rows (never returns webhook URLs).
- `upsert_discord_route(input)` -> Create/update route metadata, cooldowns, quiet hours, enabled flag, `mention_role_id`.
- `trigger_discord_relay(action, route_id, payload)` -> Calls `POST {supabase_url}/functions/v1/discord-relay` with the signed-in Architect's JWT for:
  - `post_latest_galnet` (exact parity with old bot's `post-now`)
  - `test_route` (sends a clean test embed to verify webhook wiring)
  - `refresh_board_now` (forces immediate live-board PATCH)
  - `manual_dispatch` (from Hauling, Trade, Engineering/Mining, Carriers, or Squadron Initiatives)
- Blocked cleanly in Local-Only Mode with a clear inline notice.

### UI Surfaces (`src/components/`)
- **`src/components/settings/DiscordRelayPanel.tsx`** (inside `Settings -> YTEC Cloud`, Architect-only alongside `MemberApprovalsPanel.tsx`):
  - Clean route table showing `Audience` badge (`Public / Partner` vs `YTEC Internal`), `Mode` (`Live Board` / `Digest` / `Event`), `Status`, last dispatch timestamp, cooldown/cap settings, and 1-click `Post Latest GalNet Now` / `Refresh Board` / `Test` buttons.
  - Recent Dispatch Health log (shows `post` / `edit` / `skipped_unchanged` / `failed` so Architects immediately know if Discord returned 404/429 without digging in server logs).
- **Quiet Contextual Dispatch Triggers (Architect/Officer-only, hidden in Local-Only Mode):**
  - Small icon+label `"Discord"` dispatch button beside existing `"Share to Comms"` triggers on `HaulingPage.tsx`, `TradePage.tsx`, `MiningPage.tsx`, `CarrierStagingPage.tsx`, and `SquadronInitiativesPanel.tsx`, opening a compact confirmation popover showing the target route and exact embed preview before sending.

### Optional Phase 2: Rack-Hosted Discord Bot Gateway (Post-Supabase Migration Path)
- When YTEC's self-hosted server rack comes online (planned alongside TraceForge / Rack Planner), a small Dockerized worker (`discord-gateway-bot`) connects to the exact same `discord_routes` and `discord_dispatches` Postgres tables to add interactive slash commands (`/galnet now`, `/ytec hauling`, `/ytec carrier`, `/ytec trade`, `/ytec initiatives`) and self-service partner channel registration without changing a single table or formatter.

---

## 6. Phased Milestones & Acceptance Tests

| Milestone | Scope | Acceptance Test & Verification |
|---|---|---|
| **M89.1 — Schema & Security Isolation (`0016_discord_relay.sql`)** | Create `discord_routes` + `discord_dispatches` tables, audience `CHECK` constraint (`public_partner` restricted to `galnet`/`public_press`), partial unique dedupe index, and `is_ytec_architect()` RLS policies. | Apply via `supabase_mcp:apply_migration`; verify `get_advisors` (`security` + `performance`) returns 0 warnings on new tables; SQL test confirms `public_partner` + `hauling_board` fails constraint. |
| **M89.2 — Edge Function GalNet Drop-In Replacement (`discord-relay`)** | Implement `poll_galnet` (`page[limit]=5`, `field_galnet_guid` dedupe, safe HTML/502 handling, bootstrap cap = 3, safe embed chunking, `allowed_mentions` lock) + `post_latest_galnet` + `pg_cron` 15-min schedule. | Deploy Edge Function, configure `DISCORD_WEBHOOK_GALNET` secret, trigger `post_latest_galnet`, verify clean embed posts to YTEC test channel and second run logs `skipped_unchanged` with 0 duplicate posts. |
| **M89.3 — Edit-in-Place Live Boards (Hauling, Carriers, Initiatives)** | Implement `refresh_live_boards` with `payload_hash` change detection, Discord webhook `PATCH` (`?wait=true` on initial post to capture `anchor_message_id`), and deleted-anchor self-healing. | Mutate a test depot/initiative row, run `refresh_live_boards`, verify message edits in place (same `discord_message_id`, 0 new channel pings); re-run unchanged and verify 0 Discord HTTP calls. |
| **M89.4 — Scheduled Digests (Trade, Engineering/Mining, BGS)** | Implement `run_daily_digest` formatter combining Trade opportunities, deficit-linked Mining/Engineering needs, and BGS state transitions with quiet-hours and empty-digest suppression. | Unit tests verify digest suppression on zero changes, quiet-hours deferral, daily cap enforcement, and zero `@everyone` leakage. |
| **M89.5 — AI-Relic Architect Console & Contextual Dispatch Triggers** | Add Rust `ytec_client.rs` / `commands.rs` IPC, `DiscordRelayPanel.tsx` in Settings -> YTEC Cloud, and compact preview-before-send Discord dispatch buttons on Hauling, Trade, Mining/Engineering, Carriers, and Initiatives. | `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, `npx.cmd vitest run` (new `plan89DiscordRelay.test.ts` verifying zero webhook URLs in frontend/Rust client, audience isolation, and Local-Only Mode blocking). |
| **M89.6 — Optional Rack Bot Gateway Spec & Container (Deferred to Rack Launch)** | Package shared formatter + Discord slash commands (`/galnet`, `/ytec hauling`, `/ytec carrier`, `/ytec trade`) as a standalone container targeting YTEC's self-hosted Postgres when rack infrastructure is ready. | Verified end-to-end against local Postgres + staging Discord guild before migrating off Supabase `pg_cron`. |

---

## 7. Risks & Edge Cases

- **Discord Webhook Deleted or Channel Recreated:** If Discord returns `404` on `PATCH` to `anchor_message_id`, clear `anchor_message_id`, post a fresh anchor message once, and persist the new ID. If Discord returns `401`/`404` on the webhook itself, auto-pause the route (`enabled = false`) and record the error in `discord_dispatches` so Architects see it immediately in Settings instead of failing silently for months like the old bot.
- **Discord Rate Limits (`429`) & Payload Limits:** Respect `Retry-After` headers, cap embeds strictly below Discord's 4,096-character description / 6,000-character total embed ceiling, and never exceed 3 articles per GalNet tick.
- **Partner Server Trust Boundary:** Never share one webhook secret across `public_partner` and `ytec_internal` routes. Even if an Architect misclicks in the UI, the Postgres `CHECK` constraint and Edge Function audience check both reject internal feed kinds on partner routes.
- **First-Time GalNet Bootstrap Flood:** On a brand-new GalNet route with zero rows in `discord_dispatches`, post only the single newest article (or mark older ones seeded without posting) so hooking up a new partner server never dumps 5 old articles at once.

---

## 8. Open Decisions Before Implementation

1. **Initial Channel Map:** Confirm which Discord channels you want wired in Phase 1 (e.g. `#galnet-news` for GalNet, `#trailblazers-ops` for the edit-in-place Hauling board + milestones, and `#ytec-daily-brief` for the combined Trade / Engineering / BGS digest) so `0016` seeds clean default route slugs.
2. **Discord Embed Visual Style:** Match AI-Relic's monochrome/fusion-blue identity (`#3B82F6` for YTEC Ops, `#D97706` amber for GalNet / urgent hauling shortages, `#10B981` emerald for completed milestones) or keep a uniform single-color bar across all embeds.

---

> **Detailed Follow-Up Prompt (For Execution Session):**
> Read `AGENTS.md`, `plans/backlog/89-ytec-discord-relay-galnet-and-ops-dispatch.md`, `supabase/migrations/0015_squadron_roleplay.sql`, `src-tauri/src/commands.rs` (`sync_live_galnet`), `src-tauri/src/sync/ytec_client.rs`, and `src/components/social/MemberApprovalsPanel.tsx`. Implement M89.1 through M89.5 cleanly in order: (1) apply `0016_discord_relay.sql` via Supabase MCP and verify zero security/performance advisor warnings, (2) build and deploy the `discord-relay` Supabase Edge Function with GalNet (`field_galnet_guid` dedupe, `page[limit]=5`, safe error handling), edit-in-place live boards (`PATCH` + `payload_hash`), and daily digests with anti-noise cooldowns/caps, (3) add Architect-only Tauri IPC commands and `DiscordRelayPanel.tsx` plus contextual preview-before-send dispatch buttons on Hauling, Trade, Mining/Engineering, Carriers, and Squadron Initiatives (strictly hidden in Local-Only Mode and zero webhook URLs in client code), and (4) add unit tests in `src/lib/__tests__/plan89DiscordRelay.test.ts` and verify `cargo test --jobs 4`, `npx.cmd tsc --noEmit`, and `npx.cmd vitest run`.
