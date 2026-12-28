# Supabase Operations & Security Guide

Practical reference for managing the private YTEC Supabase project (`cznwdvqwbhfijmdfafnd`, `https://cznwdvqwbhfijmdfafnd.supabase.co`).

## 1. Environment Variables & Key Separation

| Variable / Secret | Where it lives | Allowed in client / git? |
|---|---|---|
| `VITE_YTEC_SUPABASE_URL` | `.env.local` (gitignored), optional `ytec-config.json` | Yes (public URL) |
| `VITE_YTEC_SUPABASE_ANON_KEY` | `.env.local` (gitignored), optional `ytec-config.json` | Yes (public anon/publishable key; RLS enforces access) |
| `service_role` / secret key | Supabase Dashboard only (or local untracked vault if ever needed for admin scripts) | **NEVER** in client code, Tauri bundle, `.env.local`, `ytec-config.json`, or git |
| Database password | Supabase Dashboard → **Project Settings → Database** | **NEVER** in repo; entered interactively for `supabase link` |
| Personal Access Token (`sbp_...`) | Saved by `supabase login` in user credential store, or `SUPABASE_ACCESS_TOKEN` env var | **NEVER** in repo |

**Why key separation matters:** The Tauri desktop client (`src-tauri/src/sync/ytec_client.rs`) authenticates with the public anon key in `apikey` plus the signed-in user's Discord OAuth JWT in `Authorization: Bearer <jwt>`. Postgres RLS policies enforce every read and write. The `service_role` key bypasses RLS completely and must never ship inside `ai-relic.exe` or any tracked file.

## 2. RLS Policy Patterns

Every table in `public` must follow these rules:

1. **Enable RLS and revoke `anon` privileges** (defense-in-depth):
   ```sql
   ALTER TABLE public.example_table ENABLE ROW LEVEL SECURITY;
   REVOKE ALL ON TABLE public.example_table FROM anon;
   ```
2. **Always specify `TO authenticated`** (never omit `TO`, and never use deprecated `auth.role()`).
3. **Wrap `auth.uid()` as `(SELECT auth.uid())`** so Postgres evaluates it once per statement instead of once per row (`auth_rls_initplan`).
4. **Separate `SELECT` from write policies** (`INSERT`, `UPDATE`, `DELETE`) instead of `FOR ALL` on tables that already have a `FOR SELECT` policy, and always provide both `USING` and `WITH CHECK` on `UPDATE`:
   ```sql
   CREATE POLICY "example_select_approved"
       ON public.example_table FOR SELECT TO authenticated
       USING (public.is_approved_ytec_member());

   CREATE POLICY "example_update_own"
       ON public.example_table FOR UPDATE TO authenticated
       USING (public.is_approved_ytec_member() AND user_id = (SELECT auth.uid()))
       WITH CHECK (public.is_approved_ytec_member() AND user_id = (SELECT auth.uid()));
   ```
5. **Lock down `SECURITY DEFINER` functions:** Always set `SET search_path = public` and revoke default `PUBLIC` / `anon` `EXECUTE` (and revoke `authenticated` too on trigger functions like `handle_new_discord_member()`).
6. **Dashboard Auth hardening:** **Leaked Password Protection** (HaveIBeenPwned check) is configured in Supabase Dashboard → **Authentication → Sign In / Providers → Email** (`Prevent use of leaked passwords`, `/dashboard/project/cznwdvqwbhfijmdfafnd/auth/providers?provider=Email`). **Plan note:** This feature requires the **Pro Plan or above**; the `YKE Technologies` org is currently on the **Free plan** (`tier_free`), so the Security Advisor will continue to flag it until upgraded (AI-Relic currently authenticates via Discord OAuth rather than email/password).

## 3. Supabase CLI Setup (Login & Link)

The Supabase CLI is installed at `%USERPROFILE%\bin\supabase\supabase.exe` and added to your User `PATH`. Open a **new** PowerShell window in `C:\Users\YTEC\Projects\AI-Relic` and run:

```powershell
# 1. Authenticate CLI (opens browser to generate an access token)
supabase login

# 2. Link this repo to the live YTEC project (prompts for your Database password)
supabase link --project-ref cznwdvqwbhfijmdfafnd
```

If you don't remember your Database password, reset or view its connection settings in **Supabase Dashboard → Project Settings → Database**.

## 4. Migration Workflow & Repairing Mixed History

### Current Remote State (verified 2026-12-28)
- **`0001`–`0007`**: Applied manually in the Dashboard SQL Editor — **no rows** in remote `supabase_migrations.schema_migrations`.
- **`0008_squadron_factions.sql`**: Applied via Supabase MCP — remote version `20261228230224`.
- **`0009_multi_system_colony.sql`**: Applied via Supabase MCP — remote version `20261228230244`.
- **`0010_channel_e2ee_keys.sql`**: Applied via Supabase MCP — remote version `20261228231109`.
- **`0011_colony_regions.sql`**: Applied via Supabase MCP — remote version `20261228231110`.
- **`0012_audit_hardening.sql`**: Applied via Supabase MCP — remote version `20261228231111`.
- **`0013_npc_encounters.sql`**: **ON HOLD — NEVER APPLY** (see Section 5).
- **`0014_rls_hardening.sql`**: Applied via Supabase MCP — remote version `20261228231142` (revokes `anon` on all 15 live `public` tables, locks down the 3 `SECURITY DEFINER` functions, scopes all policies `TO authenticated` with `(SELECT auth.uid())`, splits `FOR ALL` write policies, hardens `ytec-gallery` storage UPDATE/DELETE, and indexes unindexed FKs).

### Do NOT Run `supabase db push` Blindly
Running `supabase db push` before reconciling history would try to re-apply `0001`–`0009` and push `0010`–`0014` — **including the held `0013_npc_encounters.sql`**.

### Reconciling CLI Migration History
1. Always inspect first:
   ```powershell
   supabase migration list
   ```
2. Mark the hand-applied `0001`–`0007` migrations as applied in remote history (use the exact version numbers shown in the `Local` column of `supabase migration list`):
   ```powershell
   supabase migration repair --status applied 0001 0002 0003 0004 0005 0006 0007
   ```
3. For `0008`–`0012` and `0014`, the remote table already records MCP timestamp versions (`20261228230224`, `20261228230244`, `20261228231109`, `20261228231110`, `20261228231111`, `20261228231142`) while local files are prefixed `0008`–`0012` and `0014`. To align CLI history without re-running them, either:
   - Mark local `0008`–`0012` and `0014` as applied (`supabase migration repair --status applied 0008 0009 0010 0011 0012 0014`) and mark the six MCP timestamps as reverted in history-only (`supabase migration repair --status reverted 20261228230224 20261228230244 20261228231109 20261228231110 20261228231111 20261228231142`), **or**
   - Continue applying individual approved migrations via the **Supabase MCP connector** (Section 6) instead of `supabase db push` until `0013` is either retired or moved out of `supabase/migrations/`.
4. Re-verify with `supabase migration list` before ever running `supabase db push --dry-run`.

## 5. `0013_npc_encounters.sql` Hold

`supabase/migrations/0013_npc_encounters.sql` (Plan 41) is **ON HOLD**. Never apply it to the live database or include it in any batch push without explicit approval. `0014_rls_hardening.sql` does not depend on `0013` and keeps its hardening notes commented out.

## 6. Supabase MCP Connector (Eve)

Eve is connected to the official Supabase MCP server (`https://mcp.supabase.com/mcp`) via OAuth. Through MCP, Eve can:
- Inspect live tables, RLS policies, and migration history.
- Run Security and Performance Advisors.
- Apply specific approved migrations directly without storing a `service_role` key or database password in the repo.

