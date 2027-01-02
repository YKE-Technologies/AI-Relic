-- =============================================================================
-- Migration 0017: Plan 90 — Dynamic Cross-Domain Squadron Event Engine
-- =============================================================================
-- Upgrades `squadron_events` & `squadron_event_rsvps` with composable domain
-- modules, lifecycle status, role slots, expedition waypoints, and automatic
-- Flight Chronicle AAR links, plus opt-in per-pilot contribution & check-in tables.
-- =============================================================================

ALTER TABLE public.ytec_squadron_events
  ADD COLUMN IF NOT EXISTS code TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('draft', 'scheduled', 'live', 'completed', 'cancelled')),
  ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS staging_carrier TEXT,
  ADD COLUMN IF NOT EXISTS comms_room_id TEXT,
  ADD COLUMN IF NOT EXISTS modules_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS role_slots_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS waypoints_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS aar_log_id TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.ytec_event_rsvps
  ADD COLUMN IF NOT EXISTS role_slot TEXT,
  ADD COLUMN IF NOT EXISTS ship_name TEXT;

CREATE TABLE IF NOT EXISTS public.squadron_event_contributions (
  event_id TEXT NOT NULL REFERENCES public.ytec_squadron_events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  module_id TEXT NOT NULL CHECK (
    module_id IN ('hauling', 'mining', 'engineering', 'trade', 'expedition', 'bgs_missions', 'roleplay')
  ),
  cmdr_name TEXT NOT NULL DEFAULT 'Commander',
  amount BIGINT NOT NULL DEFAULT 0 CHECK (amount >= 0),
  unit TEXT NOT NULL DEFAULT 't',
  detail_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id, module_id)
);

CREATE TABLE IF NOT EXISTS public.squadron_event_checkins (
  event_id TEXT NOT NULL REFERENCES public.ytec_squadron_events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  waypoint_seq INTEGER NOT NULL CHECK (waypoint_seq >= 1),
  cmdr_name TEXT NOT NULL DEFAULT 'Commander',
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('journal_jump', 'journal_location', 'manual')),
  PRIMARY KEY (event_id, user_id, waypoint_seq)
);

CREATE INDEX IF NOT EXISTS idx_ytec_squadron_events_status_starts
  ON public.ytec_squadron_events (status, starts_at ASC);

CREATE INDEX IF NOT EXISTS idx_squadron_event_contributions_event
  ON public.squadron_event_contributions (event_id, module_id);

CREATE INDEX IF NOT EXISTS idx_squadron_event_contributions_user
  ON public.squadron_event_contributions (user_id);

CREATE INDEX IF NOT EXISTS idx_squadron_event_checkins_event
  ON public.squadron_event_checkins (event_id, waypoint_seq);

CREATE INDEX IF NOT EXISTS idx_squadron_event_checkins_user
  ON public.squadron_event_checkins (user_id);

ALTER TABLE public.squadron_event_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squadron_event_checkins ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.squadron_event_contributions FROM anon;
REVOKE ALL ON TABLE public.squadron_event_checkins FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.squadron_event_contributions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.squadron_event_checkins TO authenticated;

DROP POLICY IF EXISTS "event_contrib_select_approved" ON public.squadron_event_contributions;
CREATE POLICY "event_contrib_select_approved"
  ON public.squadron_event_contributions FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "event_contrib_write_own" ON public.squadron_event_contributions;
CREATE POLICY "event_contrib_write_own"
  ON public.squadron_event_contributions FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "event_contrib_update_own" ON public.squadron_event_contributions;
CREATE POLICY "event_contrib_update_own"
  ON public.squadron_event_contributions FOR UPDATE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
  )
  WITH CHECK (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "event_contrib_delete_own" ON public.squadron_event_contributions;
CREATE POLICY "event_contrib_delete_own"
  ON public.squadron_event_contributions FOR DELETE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
  );

DROP POLICY IF EXISTS "event_checkins_select_approved" ON public.squadron_event_checkins;
CREATE POLICY "event_checkins_select_approved"
  ON public.squadron_event_checkins FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "event_checkins_write_own" ON public.squadron_event_checkins;
CREATE POLICY "event_checkins_write_own"
  ON public.squadron_event_checkins FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "event_checkins_delete_own" ON public.squadron_event_checkins;
CREATE POLICY "event_checkins_delete_own"
  ON public.squadron_event_checkins FOR DELETE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
  );
