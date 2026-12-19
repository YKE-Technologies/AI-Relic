-- YKE Technologies (YTEC) — Rich Commander Profiles & Stage-2 E2EE Readiness
-- Additive migration on top of 0002_user_profiles_and_ownership.sql.

ALTER TABLE public.ytec_user_profiles
    ADD COLUMN IF NOT EXISTS handle TEXT,
    ADD COLUMN IF NOT EXISTS squadron_title TEXT,
    ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS avatar_url TEXT,
    ADD COLUMN IF NOT EXISTS encryption_pubkey TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ytec_profiles_handle_lower
    ON public.ytec_user_profiles (lower(handle))
    WHERE handle IS NOT NULL AND length(trim(handle)) > 0;
