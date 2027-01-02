# Plan 89 Review — YTEC Discord Relay (GalNet Replacement, Live Ops Boards & Signal-First Dispatch)

**Reviewed:** 2027-01-02
**Status:** Verified & Promoted to `plans/completed/`

## Scope Shipped
1. **Schema & Audience Isolation (`supabase/migrations/0016_discord_relay.sql`):**
   - Created `public.discord_routes` and `public.discord_dispatches` with strict `is_ytec_architect()` RLS, `REVOKE ALL FROM anon`, partial unique post-deduplication index `(route_id, dedupe_key) WHERE delivery_action = 'post'`, and database-enforced `CHECK (audience = 'ytec_internal' OR feed_kind IN ('galnet', 'public_press'))`.
   - Seeded 3 disabled-by-default canonical route templates (`ytec-galnet`, `ytec-hauling-board`, `ytec-ops-digest`) referencing server-side secret names only (zero webhook URLs stored in client-readable columns).
2. **Rack-Portable Edge Function (`supabase/functions/discord-relay/index.ts`):**
   - Implemented `poll_galnet`, `post_latest_galnet`, `refresh_live_boards` (`PATCH` edit-in-place with `payload_hash` skip and 404 anchor self-healing), `run_daily_digest` (quiet-hours + change-only suppression), `test_route`, and `manual_dispatch`.
   - Locks `allowed_mentions` to optional single role IDs, strips `@everyone`/`@here`, caps GalNet bootstrap to 1 article and ticks to 3, and auto-pauses routes on 401/404 webhook failures.
3. **Rust Backend & Tauri IPC (`src-tauri/src/commands/discord_relay.rs`, `src/lib/ipc/discordRelay.ts`):**
   - Added `list_discord_routes`, `upsert_discord_route`, and `trigger_discord_relay`, hard-blocked in Local-Only Mode (`db::require_online_mode`), with client-side audience-isolation and raw-URL rejection guards.
4. **Architect Console & Preview-Before-Send UI (`DiscordRelayPanel.tsx`, `DiscordDispatchButton.tsx`, `SettingsPage.tsx`):**
   - Added `<DiscordRelayPanel />` in Settings -> Cloud behind `<RoleGate allow={["admin", "architect"]}>` with route toggles, 1-click `Post Latest GalNet Now` / `Refresh Live Boards` / `Test`, and recent dispatch health logs.
   - Added reusable `<DiscordDispatchButton />` with preview-before-send modal targeting `ytec_internal` routes only.

## Deployment Note
- The `supabase_mcp` remote call timed out during this session, so `supabase/migrations/0016_discord_relay.sql` and `supabase/functions/discord-relay/index.ts` are ready in the repo to apply/deploy once Supabase MCP or CLI is run, along with setting `DISCORD_WEBHOOK_GALNET`, `DISCORD_WEBHOOK_HAULING`, and `DISCORD_WEBHOOK_OPS_DIGEST` in Supabase Edge Function secrets.

## Verification
- `npx.cmd tsc --noEmit`: 0 errors.
- `npx.cmd vitest run`: 86/86 files, 496/496 tests passed (including `plan89DiscordRelay.test.ts` and `uiTokenAudit.test.ts`).
- `cargo test --manifest-path src-tauri\Cargo.toml --jobs 4`: 196/196 passed (including 2 new `commands::discord_relay::tests`).
