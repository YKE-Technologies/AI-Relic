-- =============================================================================
-- Migration 0021: Stage 2 YTEC Collective Database (BGS, Markets, Stations &
-- Per-Pilot Partitioned Squadron Activity Totals)
-- =============================================================================
-- Conflict-safe multi-user ingestion modeled after Spansh / EDDN:
--   1. `ytec_system_bgs_snapshots`: gated by in-game journal UTC timestamp.
--   2. `ytec_station_markets`: atomic per-station snapshot gated by Market.json UTC timestamp.
--   3. `ytec_system_stations`: completeness-preserving merge (never clobbers known pads/coords/body_id).
--   4. `ytec_pilot_activity_totals`: strictly partitioned by `(user_id, window_key)` so two
--      pilots NEVER collide on totals; Global totals are `SUM(...)` across approved members.
-- All 4 tables enforce strict `0014` RLS and join `supabase_realtime`.
-- =============================================================================

-- 1. Shared System BGS Snapshots (one canonical row per system per UTC day)
CREATE TABLE IF NOT EXISTS public.ytec_system_bgs_snapshots (
  system_address bigint NOT NULL,
  observed_day date NOT NULL,
  system_name text NOT NULL,
  controlling_faction text,
  allegiance text,
  government text,
  security text,
  economy text,
  second_economy text,
  population bigint NOT NULL DEFAULT 0,
  factions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  conflicts_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  journal_timestamp_utc timestamptz NOT NULL,
  observer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  observer_cmdr text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (system_address, observed_day)
);

CREATE OR REPLACE FUNCTION public.guard_ytec_bgs_timestamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.journal_timestamp_utc < OLD.journal_timestamp_utc THEN
    RETURN OLD;
  END IF;
  NEW.updated_at := GREATEST(OLD.updated_at, COALESCE(NEW.updated_at, now()));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ytec_bgs_timestamp ON public.ytec_system_bgs_snapshots;
CREATE TRIGGER trg_ytec_bgs_timestamp
BEFORE UPDATE ON public.ytec_system_bgs_snapshots
FOR EACH ROW
EXECUTE FUNCTION public.guard_ytec_bgs_timestamp();

-- 2. Shared Atomic Two-Sided Station Markets
CREATE TABLE IF NOT EXISTS public.ytec_station_markets (
  market_id bigint PRIMARY KEY,
  system_address bigint,
  system_name text NOT NULL DEFAULT '',
  station_name text NOT NULL DEFAULT '',
  station_type text NOT NULL DEFAULT '',
  items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  journal_timestamp_utc timestamptz NOT NULL,
  observer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  observer_cmdr text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.guard_ytec_market_timestamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.journal_timestamp_utc < OLD.journal_timestamp_utc THEN
    RETURN OLD;
  END IF;
  IF NEW.items_json IS NULL OR jsonb_typeof(NEW.items_json) <> 'array' OR jsonb_array_length(NEW.items_json) = 0 THEN
    NEW.items_json := OLD.items_json;
  END IF;
  NEW.system_name := COALESCE(NULLIF(NEW.system_name, ''), OLD.system_name);
  NEW.station_name := COALESCE(NULLIF(NEW.station_name, ''), OLD.station_name);
  NEW.station_type := COALESCE(NULLIF(NEW.station_type, ''), OLD.station_type);
  NEW.updated_at := GREATEST(OLD.updated_at, COALESCE(NEW.updated_at, now()));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ytec_market_timestamp ON public.ytec_station_markets;
CREATE TRIGGER trg_ytec_market_timestamp
BEFORE UPDATE ON public.ytec_station_markets
FOR EACH ROW
EXECUTE FUNCTION public.guard_ytec_market_timestamp();

-- 3. Shared Observed System Stations (completeness-preserving merge)
CREATE TABLE IF NOT EXISTS public.ytec_system_stations (
  system_address bigint NOT NULL,
  market_id bigint NOT NULL,
  body_id integer,
  name text NOT NULL,
  station_type text NOT NULL DEFAULT 'Station',
  controlling_faction text,
  primary_economy text,
  economies_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  services_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  distance_to_arrival_ls double precision,
  landing_pads_json jsonb,
  state text,
  latitude_deg double precision,
  longitude_deg double precision,
  source text NOT NULL DEFAULT 'journal',
  observer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (system_address, market_id)
);

CREATE OR REPLACE FUNCTION public.guard_ytec_station_completeness()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.body_id := COALESCE(NEW.body_id, OLD.body_id);
  NEW.controlling_faction := COALESCE(NULLIF(NEW.controlling_faction, ''), OLD.controlling_faction);
  NEW.primary_economy := COALESCE(NULLIF(NEW.primary_economy, ''), OLD.primary_economy);
  NEW.distance_to_arrival_ls := COALESCE(NEW.distance_to_arrival_ls, OLD.distance_to_arrival_ls);
  NEW.landing_pads_json := COALESCE(NEW.landing_pads_json, OLD.landing_pads_json);
  NEW.latitude_deg := COALESCE(NEW.latitude_deg, OLD.latitude_deg);
  NEW.longitude_deg := COALESCE(NEW.longitude_deg, OLD.longitude_deg);
  IF NEW.economies_json IS NULL OR jsonb_array_length(NEW.economies_json) = 0 THEN
    NEW.economies_json := OLD.economies_json;
  END IF;
  IF NEW.services_json IS NULL OR jsonb_array_length(NEW.services_json) = 0 THEN
    NEW.services_json := OLD.services_json;
  END IF;
  NEW.updated_at := GREATEST(OLD.updated_at, COALESCE(NEW.updated_at, now()));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ytec_station_completeness ON public.ytec_system_stations;
CREATE TRIGGER trg_ytec_station_completeness
BEFORE UPDATE ON public.ytec_system_stations
FOR EACH ROW
EXECUTE FUNCTION public.guard_ytec_station_completeness();

-- 4. Per-Pilot Partitioned Collective Activity Totals (zero cross-pilot write collisions)
CREATE TABLE IF NOT EXISTS public.ytec_pilot_activity_totals (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  window_key text NOT NULL CHECK (window_key IN ('all', '30d', '7d')),
  cmdr_name text NOT NULL,
  colony_tons bigint NOT NULL DEFAULT 0,
  colony_deliveries bigint NOT NULL DEFAULT 0,
  colony_built_slots bigint NOT NULL DEFAULT 0,
  mining_refined_tons bigint NOT NULL DEFAULT 0,
  mining_raw_collected bigint NOT NULL DEFAULT 0,
  mining_cores_cracked bigint NOT NULL DEFAULT 0,
  missions_active bigint NOT NULL DEFAULT 0,
  missions_completed bigint NOT NULL DEFAULT 0,
  missions_failed bigint NOT NULL DEFAULT 0,
  missions_abandoned bigint NOT NULL DEFAULT 0,
  missions_reward_credits bigint NOT NULL DEFAULT 0,
  missions_donated_credits bigint NOT NULL DEFAULT 0,
  trade_bought_tons bigint NOT NULL DEFAULT 0,
  trade_sold_tons bigint NOT NULL DEFAULT 0,
  trade_realized_pnl_credits bigint NOT NULL DEFAULT 0,
  last_activity_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, window_key)
);

-- RLS & Grants across all 4 tables
ALTER TABLE public.ytec_system_bgs_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_station_markets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_system_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_pilot_activity_totals ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.ytec_system_bgs_snapshots,
  public.ytec_station_markets,
  public.ytec_system_stations,
  public.ytec_pilot_activity_totals
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.ytec_system_bgs_snapshots,
  public.ytec_station_markets,
  public.ytec_system_stations,
  public.ytec_pilot_activity_totals
TO authenticated;

-- BGS policies (approved members share observations)
DROP POLICY IF EXISTS "bgs_select_approved" ON public.ytec_system_bgs_snapshots;
CREATE POLICY "bgs_select_approved" ON public.ytec_system_bgs_snapshots FOR SELECT TO authenticated
USING (public.is_approved_ytec_member());
DROP POLICY IF EXISTS "bgs_insert_approved" ON public.ytec_system_bgs_snapshots;
CREATE POLICY "bgs_insert_approved" ON public.ytec_system_bgs_snapshots FOR INSERT TO authenticated
WITH CHECK (public.is_approved_ytec_member() AND (observer_user_id IS NULL OR observer_user_id = (select auth.uid())));
DROP POLICY IF EXISTS "bgs_update_approved" ON public.ytec_system_bgs_snapshots;
CREATE POLICY "bgs_update_approved" ON public.ytec_system_bgs_snapshots FOR UPDATE TO authenticated
USING (public.is_approved_ytec_member())
WITH CHECK (public.is_approved_ytec_member() AND (observer_user_id IS NULL OR observer_user_id = (select auth.uid())));

-- Station Markets policies (approved members share atomic market snapshots)
DROP POLICY IF EXISTS "markets_select_approved" ON public.ytec_station_markets;
CREATE POLICY "markets_select_approved" ON public.ytec_station_markets FOR SELECT TO authenticated
USING (public.is_approved_ytec_member());
DROP POLICY IF EXISTS "markets_insert_approved" ON public.ytec_station_markets;
CREATE POLICY "markets_insert_approved" ON public.ytec_station_markets FOR INSERT TO authenticated
WITH CHECK (public.is_approved_ytec_member() AND (observer_user_id IS NULL OR observer_user_id = (select auth.uid())));
DROP POLICY IF EXISTS "markets_update_approved" ON public.ytec_station_markets;
CREATE POLICY "markets_update_approved" ON public.ytec_station_markets FOR UPDATE TO authenticated
USING (public.is_approved_ytec_member())
WITH CHECK (public.is_approved_ytec_member() AND (observer_user_id IS NULL OR observer_user_id = (select auth.uid())));

-- System Stations policies (approved members share observed station metadata)
DROP POLICY IF EXISTS "stations_select_approved" ON public.ytec_system_stations;
CREATE POLICY "stations_select_approved" ON public.ytec_system_stations FOR SELECT TO authenticated
USING (public.is_approved_ytec_member());
DROP POLICY IF EXISTS "stations_insert_approved" ON public.ytec_system_stations;
CREATE POLICY "stations_insert_approved" ON public.ytec_system_stations FOR INSERT TO authenticated
WITH CHECK (public.is_approved_ytec_member() AND (observer_user_id IS NULL OR observer_user_id = (select auth.uid())));
DROP POLICY IF EXISTS "stations_update_approved" ON public.ytec_system_stations;
CREATE POLICY "stations_update_approved" ON public.ytec_system_stations FOR UPDATE TO authenticated
USING (public.is_approved_ytec_member())
WITH CHECK (public.is_approved_ytec_member() AND (observer_user_id IS NULL OR observer_user_id = (select auth.uid())));

-- Pilot Activity Totals policies (strictly owner-write, approved-squadron-read)
DROP POLICY IF EXISTS "activity_totals_select_approved" ON public.ytec_pilot_activity_totals;
CREATE POLICY "activity_totals_select_approved" ON public.ytec_pilot_activity_totals FOR SELECT TO authenticated
USING (public.is_approved_ytec_member());
DROP POLICY IF EXISTS "activity_totals_insert_self" ON public.ytec_pilot_activity_totals;
CREATE POLICY "activity_totals_insert_self" ON public.ytec_pilot_activity_totals FOR INSERT TO authenticated
WITH CHECK (public.is_approved_ytec_member() AND user_id = (select auth.uid()));
DROP POLICY IF EXISTS "activity_totals_update_self" ON public.ytec_pilot_activity_totals;
CREATE POLICY "activity_totals_update_self" ON public.ytec_pilot_activity_totals FOR UPDATE TO authenticated
USING (public.is_approved_ytec_member() AND user_id = (select auth.uid()))
WITH CHECK (public.is_approved_ytec_member() AND user_id = (select auth.uid()));
DROP POLICY IF EXISTS "activity_totals_delete_self" ON public.ytec_pilot_activity_totals;
CREATE POLICY "activity_totals_delete_self" ON public.ytec_pilot_activity_totals FOR DELETE TO authenticated
USING (public.is_ytec_architect() OR user_id = (select auth.uid()));

-- Publish all 4 collective tables to supabase_realtime
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'ytec_system_bgs_snapshots',
    'ytec_station_markets',
    'ytec_system_stations',
    'ytec_pilot_activity_totals'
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
