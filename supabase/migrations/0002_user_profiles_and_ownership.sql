-- YKE Technologies (YTEC) — Per-User Profiles, Ownership & Auto-Enrollment Migration
-- Additive migration on top of 0001_ytec_core.sql so user-specific features
-- (ship haul capacity, pad preference, pinned commodities, claim ownership, sandbox attribution)
-- never require retroactive schema rewrites.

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

ALTER TABLE public.ytec_user_profiles ENABLE ROW LEVEL SECURITY;

-- Approved YTEC members can view fleet profiles (ship haul capacity / home carrier) for coordination
DROP POLICY IF EXISTS "profiles_read_self_or_approved" ON public.ytec_user_profiles;
CREATE POLICY "profiles_read_self_or_approved"
    ON public.ytec_user_profiles FOR SELECT
    USING (user_id = auth.uid() OR public.is_approved_ytec_member());

-- Users manage their own profile preferences; architects may assist if needed
DROP POLICY IF EXISTS "profiles_upsert_self" ON public.ytec_user_profiles;
CREATE POLICY "profiles_upsert_self"
    ON public.ytec_user_profiles FOR ALL
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

-- Automatically create a pending allowlist entry + default profile on first Discord OAuth login
-- so an architect only has to flip `approved = true` (and optionally `role = 'architect'`).
CREATE OR REPLACE FUNCTION public.handle_new_discord_member()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_discord_id TEXT;
    v_handle TEXT;
BEGIN
    v_discord_id := COALESCE(
        NEW.raw_user_meta_data->>'provider_id',
        NEW.raw_user_meta_data->>'sub',
        NEW.id::text
    );
    v_handle := COALESCE(
        NEW.raw_user_meta_data->>'full_name',
        NEW.raw_user_meta_data->>'name',
        'YTEC Pilot'
    );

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
