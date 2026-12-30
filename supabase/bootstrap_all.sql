-- ============================================================================
-- LEGACY BOOTSTRAP SNAPSHOT (0001..0006 ONLY)
-- For fresh deployments, apply supabase/migrations/0001 through 0015 in order
-- (skipping 0013_npc_encounters.sql if NPC cloud sync remains disabled).
-- ============================================================================
-- YTEC AI-Relic (HIP 88323) - Complete Idempotent Setup (0001..0006 + Architect)
-- Paste into Supabase SQL Editor and click Run.
-- ============================================================================

-- 0001: Core tables & RLS
CREATE TABLE IF NOT EXISTS public.ytec_members (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    discord_user_id TEXT UNIQUE NOT NULL,
    cmdr_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'hauler' CHECK (role IN ('architect', 'hauler')),
    approved BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hip88323_bodies (
    body_id INTEGER PRIMARY KEY,
    payload JSONB NOT NULL,
    orbital_slots INTEGER,
    surface_slots INTEGER,
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hip88323_plans (
    id TEXT PRIMARY KEY,
    body_id INTEGER NOT NULL,
    slot_kind TEXT NOT NULL CHECK (slot_kind IN ('orbital', 'surface')),
    slot_index INTEGER NOT NULL DEFAULT 0,
    facility_key TEXT NOT NULL,
    custom_name TEXT,
    status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'built')),
    priority INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hip88323_depots (
    market_id BIGINT PRIMARY KEY,
    body_id INTEGER,
    plan_id TEXT REFERENCES public.hip88323_plans(id) ON DELETE SET NULL,
    station_name TEXT NOT NULL,
    progress DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    complete BOOLEAN NOT NULL DEFAULT false,
    failed BOOLEAN NOT NULL DEFAULT false,
    resources_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    source_cmdr TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hip88323_carriers (
    market_id BIGINT PRIMARY KEY,
    callsign TEXT NOT NULL,
    name TEXT,
    carrier_type TEXT NOT NULL DEFAULT 'FleetCarrier',
    owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    owner_cmdr TEXT,
    current_system TEXT,
    parked_body_id INTEGER,
    tritium INTEGER,
    total_capacity INTEGER,
    cargo_used INTEGER,
    free_space INTEGER,
    cargo_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    source TEXT NOT NULL DEFAULT 'journal_delta',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hip88323_hauler_claims (
    claim_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    depot_market_id BIGINT NOT NULL REFERENCES public.hip88323_depots(market_id) ON DELETE CASCADE,
    commodity_symbol TEXT NOT NULL,
    cmdr_name TEXT NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    claimed_tons INTEGER NOT NULL CHECK (claimed_tons > 0),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '4 hours'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hip88323_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    body_id INTEGER,
    author_cmdr TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.is_approved_ytec_member()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.ytec_members
        WHERE user_id = auth.uid() AND approved = true
    );
$$;

CREATE OR REPLACE FUNCTION public.is_ytec_architect()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.ytec_members
        WHERE user_id = auth.uid() AND approved = true AND role = 'architect'
    );
$$;

ALTER TABLE public.ytec_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_bodies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_depots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_carriers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_hauler_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ytec_members_read_self_or_approved" ON public.ytec_members;
CREATE POLICY "ytec_members_read_self_or_approved" ON public.ytec_members FOR SELECT
    USING (user_id = auth.uid() OR public.is_approved_ytec_member());

DROP POLICY IF EXISTS "ytec_members_architect_manage" ON public.ytec_members;
CREATE POLICY "ytec_members_architect_manage" ON public.ytec_members FOR ALL
    USING (public.is_ytec_architect()) WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "bodies_read_approved" ON public.hip88323_bodies;
CREATE POLICY "bodies_read_approved" ON public.hip88323_bodies FOR SELECT USING (public.is_approved_ytec_member());
DROP POLICY IF EXISTS "plans_read_approved" ON public.hip88323_plans;
CREATE POLICY "plans_read_approved" ON public.hip88323_plans FOR SELECT USING (public.is_approved_ytec_member());
DROP POLICY IF EXISTS "depots_read_approved" ON public.hip88323_depots;
CREATE POLICY "depots_read_approved" ON public.hip88323_depots FOR SELECT USING (public.is_approved_ytec_member());
DROP POLICY IF EXISTS "carriers_read_approved" ON public.hip88323_carriers;
CREATE POLICY "carriers_read_approved" ON public.hip88323_carriers FOR SELECT USING (public.is_approved_ytec_member());
DROP POLICY IF EXISTS "claims_read_approved" ON public.hip88323_hauler_claims;
CREATE POLICY "claims_read_approved" ON public.hip88323_hauler_claims FOR SELECT USING (public.is_approved_ytec_member());
DROP POLICY IF EXISTS "notes_read_approved" ON public.hip88323_notes;
CREATE POLICY "notes_read_approved" ON public.hip88323_notes FOR SELECT USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "plans_write_architect" ON public.hip88323_plans;
CREATE POLICY "plans_write_architect" ON public.hip88323_plans FOR ALL
    USING (public.is_ytec_architect()) WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "bodies_upsert_approved" ON public.hip88323_bodies;
CREATE POLICY "bodies_upsert_approved" ON public.hip88323_bodies FOR ALL
    USING (public.is_approved_ytec_member()) WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "depots_upsert_approved" ON public.hip88323_depots;
CREATE POLICY "depots_upsert_approved" ON public.hip88323_depots FOR ALL
    USING (public.is_approved_ytec_member()) WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "notes_write_approved" ON public.hip88323_notes;
CREATE POLICY "notes_write_approved" ON public.hip88323_notes FOR ALL
    USING (public.is_approved_ytec_member()) WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "carriers_upsert_owner_or_architect" ON public.hip88323_carriers;
CREATE POLICY "carriers_upsert_owner_or_architect" ON public.hip88323_carriers FOR ALL
    USING (public.is_approved_ytec_member() AND (owner_user_id = auth.uid() OR owner_user_id IS NULL OR public.is_ytec_architect()))
    WITH CHECK (public.is_approved_ytec_member() AND (owner_user_id = auth.uid() OR owner_user_id IS NULL OR public.is_ytec_architect()));

DROP POLICY IF EXISTS "claims_manage_own_or_architect" ON public.hip88323_hauler_claims;
CREATE POLICY "claims_manage_own_or_architect" ON public.hip88323_hauler_claims FOR ALL
    USING (public.is_approved_ytec_member() AND (user_id = auth.uid() OR public.is_ytec_architect()))
    WITH CHECK (public.is_approved_ytec_member() AND (user_id = auth.uid() OR public.is_ytec_architect()));

-- 0002..0004: User profiles, ownership, rich profile fields, timezone & depot build type
CREATE TABLE IF NOT EXISTS public.ytec_user_profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    cmdr_name TEXT,
    ship_cargo_capacity INTEGER NOT NULL DEFAULT 720 CHECK (ship_cargo_capacity > 0 AND ship_cargo_capacity <= 10000),
    default_pad_size TEXT NOT NULL DEFAULT 'L' CHECK (default_pad_size IN ('L', 'M')),
    default_sourcing_ly INTEGER NOT NULL DEFAULT 50 CHECK (default_sourcing_ly >= 5 AND default_sourcing_ly <= 500),
    home_carrier_market_id BIGINT,
    pinned_commodities_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    ui_prefs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.hip88323_plans
    ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.ytec_user_profiles
    ADD COLUMN IF NOT EXISTS handle TEXT,
    ADD COLUMN IF NOT EXISTS squadron_title TEXT,
    ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS avatar_url TEXT,
    ADD COLUMN IF NOT EXISTS encryption_pubkey TEXT,
    ADD COLUMN IF NOT EXISTS timezone TEXT;

ALTER TABLE public.hip88323_depots
    ADD COLUMN IF NOT EXISTS build_type TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ytec_profiles_handle_lower
    ON public.ytec_user_profiles (lower(handle))
    WHERE handle IS NOT NULL AND length(trim(handle)) > 0;

ALTER TABLE public.ytec_user_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_read_self_or_approved" ON public.ytec_user_profiles;
CREATE POLICY "profiles_read_self_or_approved" ON public.ytec_user_profiles FOR SELECT
    USING (user_id = auth.uid() OR public.is_approved_ytec_member());

DROP POLICY IF EXISTS "profiles_upsert_self" ON public.ytec_user_profiles;
CREATE POLICY "profiles_upsert_self" ON public.ytec_user_profiles FOR ALL
    USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.handle_new_discord_member()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_discord_id TEXT;
    v_handle TEXT;
BEGIN
    v_discord_id := COALESCE(NEW.raw_user_meta_data->>'provider_id', NEW.raw_user_meta_data->>'sub', NEW.id::text);
    v_handle := COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', 'YTEC Pilot');

    INSERT INTO public.ytec_members (user_id, discord_user_id, cmdr_name, role, approved)
    VALUES (NEW.id, v_discord_id, v_handle, 'hauler', false)
    ON CONFLICT (user_id) DO NOTHING;

    INSERT INTO public.ytec_user_profiles (user_id, cmdr_name)
    VALUES (NEW.id, v_handle)
    ON CONFLICT (user_id) DO NOTHING;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_ytec ON auth.users;
CREATE TRIGGER on_auth_user_created_ytec
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_discord_member();

-- 0005: Squadron Comms & E2EE Direct Messages
CREATE TABLE IF NOT EXISTS public.hip88323_comms_messages (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    room_kind TEXT NOT NULL CHECK (room_kind IN ('channel', 'depot', 'dm')),
    sender_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
    sender_cmdr TEXT NOT NULL,
    sender_handle TEXT,
    recipient_id UUID REFERENCES auth.users (id) ON DELETE CASCADE,
    body_text TEXT,
    ciphertext_b64 TEXT,
    nonce_b64 TEXT,
    sender_pubkey_b64 TEXT,
    recipient_pubkey_b64 TEXT,
    attachment_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT hip88323_comms_dm_requires_ciphertext CHECK (
        (room_kind = 'dm' AND recipient_id IS NOT NULL AND ciphertext_b64 IS NOT NULL AND nonce_b64 IS NOT NULL AND body_text IS NULL)
        OR
        (room_kind IN ('channel', 'depot') AND body_text IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_hip88323_comms_room_created
    ON public.hip88323_comms_messages (room_id, created_at DESC);

ALTER TABLE public.hip88323_comms_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "comms_select_approved_or_dm_participant" ON public.hip88323_comms_messages;
CREATE POLICY "comms_select_approved_or_dm_participant" ON public.hip88323_comms_messages FOR SELECT
USING (
    public.is_approved_ytec_member()
    AND (room_kind IN ('channel', 'depot') OR (room_kind = 'dm' AND (auth.uid() = sender_id OR auth.uid() = recipient_id)))
);

DROP POLICY IF EXISTS "comms_insert_own_approved" ON public.hip88323_comms_messages;
CREATE POLICY "comms_insert_own_approved" ON public.hip88323_comms_messages FOR INSERT
WITH CHECK (public.is_approved_ytec_member() AND auth.uid() = sender_id);

DROP POLICY IF EXISTS "comms_delete_own_or_architect" ON public.hip88323_comms_messages;
CREATE POLICY "comms_delete_own_or_architect" ON public.hip88323_comms_messages FOR DELETE
USING (
    public.is_approved_ytec_member()
    AND (auth.uid() = sender_id OR (room_kind IN ('channel', 'depot') AND public.is_ytec_architect()))
);

-- 0006: Live Multi-Commander System Map Presence
CREATE TABLE IF NOT EXISTS public.hip88323_pilot_presence (
    user_id UUID PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
    cmdr_name TEXT NOT NULL,
    handle TEXT,
    ship_type TEXT,
    in_hip88323 BOOLEAN NOT NULL DEFAULT true,
    mode TEXT NOT NULL DEFAULT 'offline',
    confidence TEXT NOT NULL DEFAULT 'sector_only',
    origin_body_id INTEGER,
    origin_station_name TEXT,
    dest_body_id INTEGER,
    dest_name TEXT,
    departed_at_utc DOUBLE PRECISION NOT NULL DEFAULT 0,
    sco_active BOOLEAN NOT NULL DEFAULT false,
    lat_lon_alt_json JSONB,
    pace_factor DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.hip88323_pilot_presence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "presence_select_approved_ytec" ON public.hip88323_pilot_presence;
CREATE POLICY "presence_select_approved_ytec" ON public.hip88323_pilot_presence FOR SELECT
USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "presence_upsert_own_approved" ON public.hip88323_pilot_presence;
CREATE POLICY "presence_upsert_own_approved" ON public.hip88323_pilot_presence FOR ALL
USING (public.is_approved_ytec_member() AND auth.uid() = user_id)
WITH CHECK (public.is_approved_ytec_member() AND auth.uid() = user_id);

-- Promote your first signed-in Discord account to Architect
-- Replace 'YOUR_CMDR_NAME' before running in the Supabase SQL Editor.
INSERT INTO public.ytec_members (user_id, discord_user_id, cmdr_name, role, approved)
SELECT
    id,
    COALESCE(raw_user_meta_data->>'provider_id', raw_user_meta_data->>'sub', id::text),
    'YOUR_CMDR_NAME',
    'architect',
    true
FROM auth.users
ORDER BY created_at ASC
LIMIT 1
ON CONFLICT (user_id) DO UPDATE
SET cmdr_name = 'YOUR_CMDR_NAME', role = 'architect', approved = true;

INSERT INTO public.ytec_user_profiles (user_id, cmdr_name)
SELECT id, 'YOUR_CMDR_NAME'
FROM auth.users
ORDER BY created_at ASC
LIMIT 1
ON CONFLICT (user_id) DO NOTHING;

SELECT cmdr_name, role, approved FROM public.ytec_members;
