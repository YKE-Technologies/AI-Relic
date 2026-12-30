-- =============================================================================
-- Migration 0017: Enable Supabase Realtime Postgres Changes for Social Tables
-- =============================================================================
-- `supabase_realtime` ships with `puballtables = false` and zero member tables
-- unless tables are explicitly added. Without membership in `supabase_realtime`,
-- Supabase rejects `phx_join` for `postgres_changes` and live Comms push never
-- arrives. All three tables below already have strict RLS enabled (0014).
-- =============================================================================

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'hip88323_comms_messages',
    'ytec_channel_keys',
    'ytec_members'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;
