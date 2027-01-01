-- Plan 99 M99.3: Trim high-churn bulk-sync tables from `supabase_realtime`.
-- Forensic stats on 2027-01-01 showed ~2.8M row updates across bulk tables
-- (`managed_systems`, `colony_regions`, `ytec_system_bgs_snapshots`,
-- `ytec_station_markets`, `ytec_system_stations`, `ytec_pilot_activity_totals`)
-- consuming Realtime message quotas without needing sub-second push delivery.
-- Keep Realtime strictly focused on Chat, Channel Keys, User Profiles (E2EE mesh),
-- Approvals, Live Depots, Plans, Carriers, Claims, Initiatives, Flight Logs, and Events.

DO $$
DECLARE
  tbl TEXT;
  drop_tables TEXT[] := ARRAY[
    'managed_systems',
    'colony_regions',
    'ytec_system_bgs_snapshots',
    'ytec_station_markets',
    'ytec_system_stations',
    'ytec_pilot_activity_totals'
  ];
BEGIN
  FOREACH tbl IN ARRAY drop_tables LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;
