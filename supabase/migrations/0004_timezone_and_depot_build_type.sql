-- YKE Technologies (YTEC) — Commander Timezone & Active Depot Build-Type Metadata
-- Additive migration on top of 0003_rich_profiles_and_e2ee_ready.sql.

ALTER TABLE public.ytec_user_profiles
    ADD COLUMN IF NOT EXISTS timezone TEXT;

ALTER TABLE public.hip88323_depots
    ADD COLUMN IF NOT EXISTS build_type TEXT;
