-- 0016_member_signup_cmdr_name.sql
-- Fix handle_new_discord_member() so Email+Password signups preserve the CMDR name
-- entered in AI-Relic (`raw_user_meta_data->>'cmdr_name'`) instead of defaulting every
-- applicant to 'YTEC Pilot' in the Architect Member Approvals queue.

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
        NULLIF(TRIM(NEW.raw_user_meta_data->>'cmdr_name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''),
        NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''),
        NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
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

REVOKE ALL ON FUNCTION public.handle_new_discord_member() FROM PUBLIC, anon, authenticated;

-- Backfill existing placeholder 'YTEC Pilot' rows where auth.users carries a real cmdr_name or email prefix.
UPDATE public.ytec_members m
SET cmdr_name = COALESCE(
    NULLIF(TRIM(u.raw_user_meta_data->>'cmdr_name'), ''),
    NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(u.raw_user_meta_data->>'name'), ''),
    NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
    m.cmdr_name
)
FROM auth.users u
WHERE m.user_id = u.id
  AND m.cmdr_name = 'YTEC Pilot';

UPDATE public.ytec_user_profiles p
SET cmdr_name = COALESCE(
    NULLIF(TRIM(u.raw_user_meta_data->>'cmdr_name'), ''),
    NULLIF(TRIM(u.raw_user_meta_data->>'full_name'), ''),
    NULLIF(TRIM(u.raw_user_meta_data->>'name'), ''),
    NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
    p.cmdr_name
)
FROM auth.users u
WHERE p.user_id = u.id
  AND p.cmdr_name = 'YTEC Pilot';
