-- =============================================================================
-- Migration 0019: Publish `ytec_user_profiles` to Supabase Realtime for
-- Zero-Click Automatic E2EE Mesh Key Onboarding
-- =============================================================================
-- When a newly approved squadron member signs in, their client automatically
-- publishes their X25519 `encryption_pubkey` to `public.ytec_user_profiles`.
-- Publishing this table to `supabase_realtime` notifies any online approved
-- member holding the current Squadron Channel Key to immediately wrap that
-- existing Epoch key for the newcomer (`Prefer: resolution=ignore-duplicates`),
-- unlocking all Squadron channels within ~1 second with zero manual clicks.
--
-- Protected by existing `0014_rls_hardening.sql` SELECT policy
-- (`profiles_read_self_or_approved`). Private keys and encrypted key backups
-- never touch this table.
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'ytec_user_profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ytec_user_profiles;
  END IF;
END $$;
