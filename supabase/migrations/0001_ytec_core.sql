-- YKE Technologies (YTEC) — Private HIP 88323 Colony Operations Schema
-- Deploy into a private Supabase Postgres instance with Discord OAuth enabled.
-- Enforces strict member allowlist (approved = true) and Architect vs Hauler RLS.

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

-- Helper RLS functions (SECURITY DEFINER for clean membership lookup)
CREATE OR REPLACE FUNCTION public.is_approved_ytec_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.ytec_members
        WHERE user_id = auth.uid() AND approved = true
    );
$$;

CREATE OR REPLACE FUNCTION public.is_ytec_architect()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.ytec_members
        WHERE user_id = auth.uid() AND approved = true AND role = 'architect'
    );
$$;

-- Enable Row-Level Security on every table
ALTER TABLE public.ytec_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_bodies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_depots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_carriers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_hauler_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hip88323_notes ENABLE ROW LEVEL SECURITY;

-- Membership visibility: own row or approved members
DROP POLICY IF EXISTS "ytec_members_read_self_or_approved" ON public.ytec_members;
CREATE POLICY "ytec_members_read_self_or_approved"
    ON public.ytec_members FOR SELECT
    USING (user_id = auth.uid() OR public.is_approved_ytec_member());

DROP POLICY IF EXISTS "ytec_members_architect_manage" ON public.ytec_members;
CREATE POLICY "ytec_members_architect_manage"
    ON public.ytec_members FOR ALL
    USING (public.is_ytec_architect())
    WITH CHECK (public.is_ytec_architect());

-- Global read access strictly gated to approved YTEC members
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

-- Master HIP 88323 build plans & slot capacities: ARCHITECT ONLY
DROP POLICY IF EXISTS "plans_write_architect" ON public.hip88323_plans;
CREATE POLICY "plans_write_architect" ON public.hip88323_plans FOR ALL
    USING (public.is_ytec_architect())
    WITH CHECK (public.is_ytec_architect());

-- Bodies, Depots, Notes: approved members (architect or hauler) may upsert live telemetry
DROP POLICY IF EXISTS "bodies_upsert_approved" ON public.hip88323_bodies;
CREATE POLICY "bodies_upsert_approved" ON public.hip88323_bodies FOR ALL
    USING (public.is_approved_ytec_member())
    WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "depots_upsert_approved" ON public.hip88323_depots;
CREATE POLICY "depots_upsert_approved" ON public.hip88323_depots FOR ALL
    USING (public.is_approved_ytec_member())
    WITH CHECK (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "notes_write_approved" ON public.hip88323_notes;
CREATE POLICY "notes_write_approved" ON public.hip88323_notes FOR ALL
    USING (public.is_approved_ytec_member())
    WITH CHECK (public.is_approved_ytec_member());

-- Carriers: owner or architect may update their carrier row
DROP POLICY IF EXISTS "carriers_upsert_owner_or_architect" ON public.hip88323_carriers;
CREATE POLICY "carriers_upsert_owner_or_architect" ON public.hip88323_carriers FOR ALL
    USING (public.is_approved_ytec_member() AND (owner_user_id = auth.uid() OR owner_user_id IS NULL OR public.is_ytec_architect()))
    WITH CHECK (public.is_approved_ytec_member() AND (owner_user_id = auth.uid() OR owner_user_id IS NULL OR public.is_ytec_architect()));

-- Hauler Claims: approved members manage their own claims (architect can clear any)
DROP POLICY IF EXISTS "claims_manage_own_or_architect" ON public.hip88323_hauler_claims;
CREATE POLICY "claims_manage_own_or_architect" ON public.hip88323_hauler_claims FOR ALL
    USING (public.is_approved_ytec_member() AND (user_id = auth.uid() OR public.is_ytec_architect()))
    WITH CHECK (public.is_approved_ytec_member() AND (user_id = auth.uid() OR public.is_ytec_architect()));
