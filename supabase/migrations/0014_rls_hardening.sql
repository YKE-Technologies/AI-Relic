-- YKE Technologies (YTEC) — RLS, Function Privilege & FK Index Hardening (0014)
-- Drafted from static SQL audit + live Supabase Security/Performance Advisor findings.
-- Safe to apply after 0008_squadron_factions.sql through 0012_audit_hardening.sql.
-- Does NOT depend on 0013 (0013_npc_encounters.sql is ON HOLD — DO NOT APPLY).
-- Preserves 0012_audit_hardening.sql intent while wrapping auth.uid() and splitting FOR ALL policies.

-- =============================================================================
-- 1. Defense-in-depth: revoke all table privileges from anon on public tables
-- =============================================================================
REVOKE ALL ON TABLE
    public.ytec_members,
    public.ytec_user_profiles,
    public.hip88323_bodies,
    public.hip88323_plans,
    public.hip88323_depots,
    public.hip88323_carriers,
    public.hip88323_hauler_claims,
    public.hip88323_notes,
    public.hip88323_comms_messages,
    public.hip88323_pilot_presence,
    public.squadrons,
    public.squadron_factions,
    public.managed_systems,
    public.ytec_channel_keys,
    public.colony_regions
FROM anon;

-- =============================================================================
-- 2. Lock down SECURITY DEFINER function EXECUTE privileges
--    (All three functions already declare SET search_path = public.)
-- =============================================================================
-- Trigger function: never callable via PostgREST /rest/v1/rpc by anon or authenticated.
REVOKE ALL ON FUNCTION public.handle_new_discord_member() FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.handle_new_discord_member() SET search_path = public;

-- RLS helper functions: revoke anon/PUBLIC RPC exposure; keep authenticated for RLS evaluation.
REVOKE ALL ON FUNCTION public.is_approved_ytec_member() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_approved_ytec_member() TO authenticated, service_role;
ALTER FUNCTION public.is_approved_ytec_member() SET search_path = public;

REVOKE ALL ON FUNCTION public.is_ytec_architect() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_ytec_architect() TO authenticated, service_role;
ALTER FUNCTION public.is_ytec_architect() SET search_path = public;

-- =============================================================================
-- 3. Scope all policies TO authenticated, wrap (SELECT auth.uid()) for
--    auth_rls_initplan, and split FOR ALL write policies so they do not
--    duplicate SELECT evaluation.
-- =============================================================================

-- 3.1 public.ytec_members (private membership/allowlist)
DROP POLICY IF EXISTS "ytec_members_read_self_or_approved" ON public.ytec_members;
CREATE POLICY "ytec_members_read_self_or_approved"
    ON public.ytec_members FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR public.is_approved_ytec_member());

DROP POLICY IF EXISTS "ytec_members_architect_manage" ON public.ytec_members;
DROP POLICY IF EXISTS "ytec_members_architect_insert" ON public.ytec_members;
CREATE POLICY "ytec_members_architect_insert"
    ON public.ytec_members FOR INSERT TO authenticated
    WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "ytec_members_architect_update" ON public.ytec_members;
CREATE POLICY "ytec_members_architect_update"
    ON public.ytec_members FOR UPDATE TO authenticated
    USING (public.is_ytec_architect())
    WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "ytec_members_architect_delete" ON public.ytec_members;
CREATE POLICY "ytec_members_architect_delete"
    ON public.ytec_members FOR DELETE TO authenticated
    USING (public.is_ytec_architect());

-- 3.2 public.ytec_user_profiles (private pilot profiles & preferences)
DROP POLICY IF EXISTS "profiles_read_self_or_approved" ON public.ytec_user_profiles;
CREATE POLICY "profiles_read_self_or_approved"
    ON public.ytec_user_profiles FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) OR public.is_approved_ytec_member());

DROP POLICY IF EXISTS "profiles_upsert_self" ON public.ytec_user_profiles;
DROP POLICY IF EXISTS "profiles_insert_self" ON public.ytec_user_profiles;
CREATE POLICY "profiles_insert_self"
    ON public.ytec_user_profiles FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "profiles_update_self" ON public.ytec_user_profiles;
CREATE POLICY "profiles_update_self"
    ON public.ytec_user_profiles FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "profiles_delete_self" ON public.ytec_user_profiles;
CREATE POLICY "profiles_delete_self"
    ON public.ytec_user_profiles FOR DELETE TO authenticated
    USING (user_id = (SELECT auth.uid()));

-- 3.3 public.hip88323_bodies (shared in-game body survey telemetry)
DROP POLICY IF EXISTS "bodies_read_approved" ON public.hip88323_bodies;
CREATE POLICY "bodies_read_approved"
    ON public.hip88323_bodies FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "bodies_upsert_approved" ON public.hip88323_bodies;
DROP POLICY IF EXISTS "bodies_insert_approved" ON public.hip88323_bodies;
CREATE POLICY "bodies_insert_approved"
    ON public.hip88323_bodies FOR INSERT TO authenticated
    WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "bodies_update_approved" ON public.hip88323_bodies;
CREATE POLICY "bodies_update_approved"
    ON public.hip88323_bodies FOR UPDATE TO authenticated
    USING (public.is_approved_ytec_member())
    WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "bodies_delete_approved" ON public.hip88323_bodies;
CREATE POLICY "bodies_delete_approved"
    ON public.hip88323_bodies FOR DELETE TO authenticated
    USING (public.is_approved_ytec_member());

-- 3.4 public.hip88323_plans (shared colony build plans, architect-managed)
DROP POLICY IF EXISTS "plans_read_approved" ON public.hip88323_plans;
CREATE POLICY "plans_read_approved"
    ON public.hip88323_plans FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "plans_write_architect" ON public.hip88323_plans;
DROP POLICY IF EXISTS "plans_insert_architect" ON public.hip88323_plans;
CREATE POLICY "plans_insert_architect"
    ON public.hip88323_plans FOR INSERT TO authenticated
    WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "plans_update_architect" ON public.hip88323_plans;
CREATE POLICY "plans_update_architect"
    ON public.hip88323_plans FOR UPDATE TO authenticated
    USING (public.is_ytec_architect())
    WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "plans_delete_architect" ON public.hip88323_plans;
CREATE POLICY "plans_delete_architect"
    ON public.hip88323_plans FOR DELETE TO authenticated
    USING (public.is_ytec_architect());

-- 3.5 public.hip88323_depots (shared in-game construction depot telemetry)
DROP POLICY IF EXISTS "depots_read_approved" ON public.hip88323_depots;
CREATE POLICY "depots_read_approved"
    ON public.hip88323_depots FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "depots_upsert_approved" ON public.hip88323_depots;
DROP POLICY IF EXISTS "depots_insert_approved" ON public.hip88323_depots;
CREATE POLICY "depots_insert_approved"
    ON public.hip88323_depots FOR INSERT TO authenticated
    WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "depots_update_approved" ON public.hip88323_depots;
CREATE POLICY "depots_update_approved"
    ON public.hip88323_depots FOR UPDATE TO authenticated
    USING (public.is_approved_ytec_member())
    WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "depots_delete_approved" ON public.hip88323_depots;
CREATE POLICY "depots_delete_approved"
    ON public.hip88323_depots FOR DELETE TO authenticated
    USING (public.is_approved_ytec_member());

-- 3.6 public.hip88323_carriers (shared in-game fleet carriers, owner/architect writes)
DROP POLICY IF EXISTS "carriers_read_approved" ON public.hip88323_carriers;
CREATE POLICY "carriers_read_approved"
    ON public.hip88323_carriers FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "carriers_upsert_owner_or_architect" ON public.hip88323_carriers;
DROP POLICY IF EXISTS "carriers_insert_owner_or_architect" ON public.hip88323_carriers;
CREATE POLICY "carriers_insert_owner_or_architect"
    ON public.hip88323_carriers FOR INSERT TO authenticated
    WITH CHECK (
        public.is_approved_ytec_member()
        AND (owner_user_id = (SELECT auth.uid()) OR owner_user_id IS NULL OR public.is_ytec_architect())
    );

DROP POLICY IF EXISTS "carriers_update_owner_or_architect" ON public.hip88323_carriers;
CREATE POLICY "carriers_update_owner_or_architect"
    ON public.hip88323_carriers FOR UPDATE TO authenticated
    USING (
        public.is_approved_ytec_member()
        AND (owner_user_id = (SELECT auth.uid()) OR owner_user_id IS NULL OR public.is_ytec_architect())
    )
    WITH CHECK (
        public.is_approved_ytec_member()
        AND (owner_user_id = (SELECT auth.uid()) OR owner_user_id IS NULL OR public.is_ytec_architect())
    );

DROP POLICY IF EXISTS "carriers_delete_owner_or_architect" ON public.hip88323_carriers;
CREATE POLICY "carriers_delete_owner_or_architect"
    ON public.hip88323_carriers FOR DELETE TO authenticated
    USING (
        public.is_approved_ytec_member()
        AND (owner_user_id = (SELECT auth.uid()) OR owner_user_id IS NULL OR public.is_ytec_architect())
    );

-- 3.7 public.hip88323_hauler_claims (squadron-shared claims, owner/architect writes)
DROP POLICY IF EXISTS "claims_read_approved" ON public.hip88323_hauler_claims;
CREATE POLICY "claims_read_approved"
    ON public.hip88323_hauler_claims FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "claims_manage_own_or_architect" ON public.hip88323_hauler_claims;
DROP POLICY IF EXISTS "claims_insert_own_or_architect" ON public.hip88323_hauler_claims;
CREATE POLICY "claims_insert_own_or_architect"
    ON public.hip88323_hauler_claims FOR INSERT TO authenticated
    WITH CHECK (
        public.is_approved_ytec_member()
        AND (user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
    );

DROP POLICY IF EXISTS "claims_update_own_or_architect" ON public.hip88323_hauler_claims;
CREATE POLICY "claims_update_own_or_architect"
    ON public.hip88323_hauler_claims FOR UPDATE TO authenticated
    USING (
        public.is_approved_ytec_member()
        AND (user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
    )
    WITH CHECK (
        public.is_approved_ytec_member()
        AND (user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
    );

DROP POLICY IF EXISTS "claims_delete_own_or_architect" ON public.hip88323_hauler_claims;
CREATE POLICY "claims_delete_own_or_architect"
    ON public.hip88323_hauler_claims FOR DELETE TO authenticated
    USING (
        public.is_approved_ytec_member()
        AND (user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
    );

-- 3.8 public.hip88323_notes (shared squadron colony notes)
DROP POLICY IF EXISTS "notes_read_approved" ON public.hip88323_notes;
CREATE POLICY "notes_read_approved"
    ON public.hip88323_notes FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "notes_write_approved" ON public.hip88323_notes;
DROP POLICY IF EXISTS "notes_insert_approved" ON public.hip88323_notes;
CREATE POLICY "notes_insert_approved"
    ON public.hip88323_notes FOR INSERT TO authenticated
    WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "notes_update_approved" ON public.hip88323_notes;
CREATE POLICY "notes_update_approved"
    ON public.hip88323_notes FOR UPDATE TO authenticated
    USING (public.is_approved_ytec_member())
    WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "notes_delete_approved" ON public.hip88323_notes;
CREATE POLICY "notes_delete_approved"
    ON public.hip88323_notes FOR DELETE TO authenticated
    USING (public.is_approved_ytec_member());

-- 3.9 public.hip88323_comms_messages (private E2EE DMs + squadron-private channels/depots)
DROP POLICY IF EXISTS "comms_select_approved_or_dm_participant" ON public.hip88323_comms_messages;
CREATE POLICY "comms_select_approved_or_dm_participant"
    ON public.hip88323_comms_messages FOR SELECT TO authenticated
    USING (
        public.is_approved_ytec_member()
        AND (
            room_kind IN ('channel', 'depot')
            OR (room_kind = 'dm' AND ((SELECT auth.uid()) = sender_id OR (SELECT auth.uid()) = recipient_id))
        )
    );

DROP POLICY IF EXISTS "comms_insert_own_approved" ON public.hip88323_comms_messages;
CREATE POLICY "comms_insert_own_approved"
    ON public.hip88323_comms_messages FOR INSERT TO authenticated
    WITH CHECK (
        public.is_approved_ytec_member()
        AND (SELECT auth.uid()) = sender_id
    );

DROP POLICY IF EXISTS "comms_delete_own_or_architect" ON public.hip88323_comms_messages;
CREATE POLICY "comms_delete_own_or_architect"
    ON public.hip88323_comms_messages FOR DELETE TO authenticated
    USING (
        public.is_approved_ytec_member()
        AND (
            (SELECT auth.uid()) = sender_id
            OR (room_kind IN ('channel', 'depot') AND public.is_ytec_architect())
        )
    );

-- 3.10 public.hip88323_pilot_presence (private/squadron-shared live pilot location)
DROP POLICY IF EXISTS "presence_select_approved_ytec" ON public.hip88323_pilot_presence;
CREATE POLICY "presence_select_approved_ytec"
    ON public.hip88323_pilot_presence FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "presence_upsert_own_approved" ON public.hip88323_pilot_presence;
DROP POLICY IF EXISTS "presence_insert_own_approved" ON public.hip88323_pilot_presence;
CREATE POLICY "presence_insert_own_approved"
    ON public.hip88323_pilot_presence FOR INSERT TO authenticated
    WITH CHECK (public.is_approved_ytec_member() AND (SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "presence_update_own_approved" ON public.hip88323_pilot_presence;
CREATE POLICY "presence_update_own_approved"
    ON public.hip88323_pilot_presence FOR UPDATE TO authenticated
    USING (public.is_approved_ytec_member() AND (SELECT auth.uid()) = user_id)
    WITH CHECK (public.is_approved_ytec_member() AND (SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "presence_delete_own_approved" ON public.hip88323_pilot_presence;
CREATE POLICY "presence_delete_own_approved"
    ON public.hip88323_pilot_presence FOR DELETE TO authenticated
    USING (public.is_approved_ytec_member() AND (SELECT auth.uid()) = user_id);

-- 3.11 public.squadrons, public.squadron_factions, public.managed_systems (0008/0009)
--      Already TO authenticated; split FOR ALL architect write policies to avoid SELECT overlap.
DROP POLICY IF EXISTS "squadrons_write_architect" ON public.squadrons;
DROP POLICY IF EXISTS "squadrons_insert_architect" ON public.squadrons;
CREATE POLICY "squadrons_insert_architect"
    ON public.squadrons FOR INSERT TO authenticated
    WITH CHECK (public.is_ytec_architect());
DROP POLICY IF EXISTS "squadrons_update_architect" ON public.squadrons;
CREATE POLICY "squadrons_update_architect"
    ON public.squadrons FOR UPDATE TO authenticated
    USING (public.is_ytec_architect())
    WITH CHECK (public.is_ytec_architect());
DROP POLICY IF EXISTS "squadrons_delete_architect" ON public.squadrons;
CREATE POLICY "squadrons_delete_architect"
    ON public.squadrons FOR DELETE TO authenticated
    USING (public.is_ytec_architect());

DROP POLICY IF EXISTS "squadron_factions_write_architect" ON public.squadron_factions;
DROP POLICY IF EXISTS "squadron_factions_insert_architect" ON public.squadron_factions;
CREATE POLICY "squadron_factions_insert_architect"
    ON public.squadron_factions FOR INSERT TO authenticated
    WITH CHECK (public.is_ytec_architect());
DROP POLICY IF EXISTS "squadron_factions_update_architect" ON public.squadron_factions;
CREATE POLICY "squadron_factions_update_architect"
    ON public.squadron_factions FOR UPDATE TO authenticated
    USING (public.is_ytec_architect())
    WITH CHECK (public.is_ytec_architect());
DROP POLICY IF EXISTS "squadron_factions_delete_architect" ON public.squadron_factions;
CREATE POLICY "squadron_factions_delete_architect"
    ON public.squadron_factions FOR DELETE TO authenticated
    USING (public.is_ytec_architect());

DROP POLICY IF EXISTS "managed_systems_write_architect" ON public.managed_systems;
DROP POLICY IF EXISTS "managed_systems_insert_architect" ON public.managed_systems;
CREATE POLICY "managed_systems_insert_architect"
    ON public.managed_systems FOR INSERT TO authenticated
    WITH CHECK (public.is_ytec_architect());
DROP POLICY IF EXISTS "managed_systems_update_architect" ON public.managed_systems;
CREATE POLICY "managed_systems_update_architect"
    ON public.managed_systems FOR UPDATE TO authenticated
    USING (public.is_ytec_architect())
    WITH CHECK (public.is_ytec_architect());
DROP POLICY IF EXISTS "managed_systems_delete_architect" ON public.managed_systems;
CREATE POLICY "managed_systems_delete_architect"
    ON public.managed_systems FOR DELETE TO authenticated
    USING (public.is_ytec_architect());

-- 3.12 storage.objects (0007 ytec-gallery): require approved membership on UPDATE and DELETE
--      so revoked members (approved = false) cannot overwrite or delete gallery captures.
DROP POLICY IF EXISTS "ytec_gallery_update_own" ON storage.objects;
CREATE POLICY "ytec_gallery_update_own"
    ON storage.objects FOR UPDATE TO authenticated
    USING (
        bucket_id = 'ytec-gallery'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND public.is_approved_ytec_member()
    )
    WITH CHECK (
        bucket_id = 'ytec-gallery'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND public.is_approved_ytec_member()
    );

DROP POLICY IF EXISTS "ytec_gallery_delete_own_or_architect" ON storage.objects;
CREATE POLICY "ytec_gallery_delete_own_or_architect"
    ON storage.objects FOR DELETE TO authenticated
    USING (
        bucket_id = 'ytec-gallery'
        AND public.is_approved_ytec_member()
        AND (
            (storage.foldername(name))[1] = (SELECT auth.uid())::text
            OR public.is_ytec_architect()
        )
    );

-- 3.13 public.ytec_channel_keys (0010 + 0012: E2EE wrapped channel keys)
--      Wrap (SELECT auth.uid()) and replace FOR ALL architect policy with
--      per-command policies so there are no duplicate permissive policies.
DROP POLICY IF EXISTS "channel_keys_select_own_approved" ON public.ytec_channel_keys;
DROP POLICY IF EXISTS "channel_keys_insert_approved" ON public.ytec_channel_keys;
DROP POLICY IF EXISTS "channel_keys_update_own_approved" ON public.ytec_channel_keys;
DROP POLICY IF EXISTS "channel_keys_manage_architect" ON public.ytec_channel_keys;
DROP POLICY IF EXISTS "channel_keys_delete_architect" ON public.ytec_channel_keys;

CREATE POLICY "channel_keys_select_own_approved"
    ON public.ytec_channel_keys FOR SELECT TO authenticated
    USING (
        (public.is_approved_ytec_member() AND (SELECT auth.uid()) = recipient_user_id)
        OR public.is_ytec_architect()
    );

CREATE POLICY "channel_keys_insert_approved"
    ON public.ytec_channel_keys FOR INSERT TO authenticated
    WITH CHECK (
        public.is_approved_ytec_member()
        OR public.is_ytec_architect()
    );

CREATE POLICY "channel_keys_update_own_approved"
    ON public.ytec_channel_keys FOR UPDATE TO authenticated
    USING (
        (public.is_approved_ytec_member() AND (SELECT auth.uid()) = recipient_user_id)
        OR public.is_ytec_architect()
    )
    WITH CHECK (
        (public.is_approved_ytec_member() AND (SELECT auth.uid()) = recipient_user_id)
        OR public.is_ytec_architect()
    );

CREATE POLICY "channel_keys_delete_architect"
    ON public.ytec_channel_keys FOR DELETE TO authenticated
    USING (public.is_ytec_architect());

-- 3.14 public.colony_regions (0011: operational colony regions)
--      Already TO authenticated; split FOR ALL architect write policy to avoid SELECT overlap.
DROP POLICY IF EXISTS "colony_regions_write_architect" ON public.colony_regions;
DROP POLICY IF EXISTS "colony_regions_insert_architect" ON public.colony_regions;
CREATE POLICY "colony_regions_insert_architect"
    ON public.colony_regions FOR INSERT TO authenticated
    WITH CHECK (public.is_ytec_architect());
DROP POLICY IF EXISTS "colony_regions_update_architect" ON public.colony_regions;
CREATE POLICY "colony_regions_update_architect"
    ON public.colony_regions FOR UPDATE TO authenticated
    USING (public.is_ytec_architect())
    WITH CHECK (public.is_ytec_architect());
DROP POLICY IF EXISTS "colony_regions_delete_architect" ON public.colony_regions;
CREATE POLICY "colony_regions_delete_architect"
    ON public.colony_regions FOR DELETE TO authenticated
    USING (public.is_ytec_architect());

-- =============================================================================
-- 4. Index unindexed foreign keys (Supabase Performance Advisor)
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_hip88323_carriers_owner_user_id
    ON public.hip88323_carriers (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_hip88323_comms_sender_id
    ON public.hip88323_comms_messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_hip88323_comms_recipient_id
    ON public.hip88323_comms_messages (recipient_id);
CREATE INDEX IF NOT EXISTS idx_hip88323_depots_plan_id
    ON public.hip88323_depots (plan_id);
CREATE INDEX IF NOT EXISTS idx_hip88323_hauler_claims_depot_market_id
    ON public.hip88323_hauler_claims (depot_market_id);
CREATE INDEX IF NOT EXISTS idx_hip88323_hauler_claims_user_id
    ON public.hip88323_hauler_claims (user_id);
CREATE INDEX IF NOT EXISTS idx_hip88323_plans_owner_user_id
    ON public.hip88323_plans (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_ytec_channel_keys_created_by
    ON public.ytec_channel_keys (created_by);
CREATE INDEX IF NOT EXISTS idx_colony_regions_squadron_id
    ON public.colony_regions (squadron_id);

-- =============================================================================
-- 5. Notes for unapplied migrations (DO NOT run until those migrations apply)
-- =============================================================================
-- * 0013_npc_encounters.sql (ON HOLD — DO NOT APPLY):
--   Before 0013 is ever applied, harden it with:
--     1. REVOKE ALL ON TABLE public.npc_encounters FROM anon;
--     2. Add SET search_path = public to public.npc_encounters_touch_updated_at()
--        and REVOKE ALL ON FUNCTION public.npc_encounters_touch_updated_at() FROM PUBLIC, anon, authenticated;
--     3. Wrap auth.uid() as (SELECT auth.uid()) in npc_encounters_insert_own,
--        npc_encounters_update_own, and npc_encounters_delete_own_or_architect.
