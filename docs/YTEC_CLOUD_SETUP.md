# YTEC Private Supabase & Discord OAuth Setup Checklist (Phase 6B)

Run these steps once in your private YTEC Supabase dashboard to activate Global HIP 88323 sync, Squadron Roster, and Encrypted Comms.

> **Operations, CLI & RLS Hardening:** See [SUPABASE_OPS.md](./SUPABASE_OPS.md) for environment variables, key separation, RLS policy patterns, CLI linking, migration history repair, and the Supabase MCP workflow.

## 1. Apply SQL Migrations (In Order)
Open **Supabase Dashboard -> SQL Editor** and run each file in `supabase/migrations/`:
1. `0001_ytec_core.sql` — Core HIP 88323 tables (`ytec_members`, bodies, plans, depots, carriers, claims) + strict RLS.
2. `0002_user_profiles_and_ownership.sql` — Unified `ytec_profiles` + ownership columns on plans/claims.
3. `0003_rich_profiles_and_e2ee_ready.sql` — Custom `@handle`, squadron title, bio, avatar data URL, `encryption_pubkey`, delivered tonnage.
4. `0004_timezone_and_depot_build_type.sql` — Timezone column + explicit depot `build_type`.
5. `0005_comms_and_presence.sql` — Private YTEC squadron channels, per-depot threads, and E2EE DM table + RLS.
6. `0006_pilot_presence.sql` — Multi-commander live HIP 88323 System Map presence anchors + strict RLS.

## 2. Enable Discord OAuth Provider
1. In **Discord Developer Portal**, create an application for YTEC AI-Relic and copy its **Client ID** and **Client Secret**.
2. In **Supabase -> Authentication -> Providers -> Discord**, enable Discord and paste the Client ID + Secret.
3. Copy Supabase's callback URL (`https://<your-project>.supabase.co/auth/v1/callback`) into your Discord app's **OAuth2 Redirects**.
4. In **Supabase -> Authentication -> URL Configuration -> Redirect URLs**, add `http://127.0.0.1:*/callback` (and optionally `http://127.0.0.1:**`) so the desktop app's ephemeral loopback listener is accepted.

## 3. Approve Yourself as First Architect
Sign in once from **Containment -> Sign in with Discord**, then run in Supabase SQL Editor (automatically promotes your first signed-in Discord user to `architect`):

```sql
insert into public.ytec_members (user_id, discord_user_id, cmdr_name, role, approved)
select
  id,
  coalesce(raw_user_meta_data->>'provider_id', raw_user_meta_data->>'sub', id::text),
  'Dylan Duval',
  'architect',
  true
from auth.users
order by created_at asc
limit 1
on conflict (user_id) do update
set cmdr_name = 'Dylan Duval', role = 'architect', approved = true;
```

## 4. Connect in AI-Relic
1. Open **Containment** in AI-Relic.
2. Paste your Project URL (`https://<your-project>.supabase.co`) and **Publishable Anon Key** (never the service role key).
3. Click **Save Config**, then **Sign in with Discord**, then **Sync Global State**.
