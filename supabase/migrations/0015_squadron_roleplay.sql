-- YKE Technologies (YTEC) — Shared Squadron Initiatives, Flight Chronicles & Events (0015)
-- Plan 88 M88.3: Enables multi-commander cloud sync for Squadron Initiatives (with per-pilot
-- contribution rollups), opt-in shared Flight Logs (`squadron_shared = true` only; private
-- logs remain strictly local SQLite), and Squadron Events with multi-pilot RSVP counts.
-- Follows 0014_rls_hardening.sql and Supabase Postgres best practices:
--   - REVOKE ALL FROM anon; explicit authenticated grants + RLS on every table
--   - TO authenticated + wrapped (SELECT auth.uid()) for auth_rls_initplan
--   - Split SELECT/INSERT/UPDATE/DELETE policies with both USING and WITH CHECK
--   - Indexed foreign keys and query sort columns

CREATE TABLE IF NOT EXISTS public.ytec_squadron_initiatives (
    id TEXT PRIMARY KEY,
    squadron_id TEXT NOT NULL DEFAULT 'ytec' REFERENCES public.squadrons(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    narrative_brief TEXT NOT NULL DEFAULT '',
    division TEXT NOT NULL DEFAULT 'trailblazers',
    sponsor_faction TEXT NOT NULL DEFAULT 'YKE Technologies',
    activity_kind TEXT NOT NULL DEFAULT 'colonization',
    target_system TEXT,
    target_commodity TEXT,
    target_amount BIGINT NOT NULL DEFAULT 1000 CHECK (target_amount >= 1),
    unit TEXT NOT NULL DEFAULT 't',
    manual_progress BIGINT NOT NULL DEFAULT 0 CHECK (manual_progress >= 0),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
    starts_at TIMESTAMPTZ,
    ends_at TIMESTAMPTZ,
    created_by TEXT NOT NULL DEFAULT 'YKE Directorate',
    created_by_user_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ytec_initiatives_squadron_updated
    ON public.ytec_squadron_initiatives (squadron_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.ytec_initiative_contributions (
    initiative_id TEXT NOT NULL REFERENCES public.ytec_squadron_initiatives(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    cmdr_name TEXT NOT NULL,
    contributed_amount BIGINT NOT NULL DEFAULT 0 CHECK (contributed_amount >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (initiative_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_ytec_init_contrib_user
    ON public.ytec_initiative_contributions (user_id);

CREATE TABLE IF NOT EXISTS public.ytec_flight_logs (
    id TEXT PRIMARY KEY,
    squadron_id TEXT NOT NULL DEFAULT 'ytec' REFERENCES public.squadrons(id) ON DELETE CASCADE,
    author_user_id UUID NOT NULL,
    cmdr_name TEXT NOT NULL,
    entry_kind TEXT NOT NULL DEFAULT 'flight_log'
        CHECK (entry_kind IN ('flight_log', 'story', 'dispatch', 'expedition')),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    division TEXT NOT NULL DEFAULT 'astrometry',
    system_name TEXT,
    body_name TEXT,
    ship_name TEXT,
    tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    initiative_id TEXT REFERENCES public.ytec_squadron_initiatives(id) ON DELETE SET NULL,
    pinned BOOLEAN NOT NULL DEFAULT false,
    logged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ytec_flight_logs_logged_at
    ON public.ytec_flight_logs (squadron_id, logged_at DESC);
CREATE INDEX IF NOT EXISTS idx_ytec_flight_logs_author
    ON public.ytec_flight_logs (author_user_id);
CREATE INDEX IF NOT EXISTS idx_ytec_flight_logs_initiative
    ON public.ytec_flight_logs (initiative_id)
    WHERE initiative_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ytec_squadron_events (
    id TEXT PRIMARY KEY,
    squadron_id TEXT NOT NULL DEFAULT 'ytec' REFERENCES public.squadrons(id) ON DELETE CASCADE,
    host_user_id UUID NOT NULL,
    host_cmdr TEXT NOT NULL,
    title TEXT NOT NULL,
    event_kind TEXT NOT NULL DEFAULT 'hauling_convoy'
        CHECK (event_kind IN ('expedition', 'hauling_convoy', 'bgs_push', 'roleplay_assembly', 'survey')),
    division TEXT NOT NULL DEFAULT 'trailblazers',
    staging_system TEXT,
    staging_station TEXT,
    brief TEXT NOT NULL DEFAULT '',
    starts_at TIMESTAMPTZ NOT NULL,
    initiative_id TEXT REFERENCES public.ytec_squadron_initiatives(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ytec_events_starts_at
    ON public.ytec_squadron_events (squadron_id, starts_at ASC);
CREATE INDEX IF NOT EXISTS idx_ytec_events_initiative
    ON public.ytec_squadron_events (initiative_id)
    WHERE initiative_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ytec_event_rsvps (
    event_id TEXT NOT NULL REFERENCES public.ytec_squadron_events(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    cmdr_name TEXT NOT NULL,
    rsvp_status TEXT NOT NULL DEFAULT 'none' CHECK (rsvp_status IN ('going', 'tentative', 'none')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (event_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_ytec_event_rsvps_user
    ON public.ytec_event_rsvps (user_id);

-- =============================================================================
-- Privileges & Row-Level Security
-- =============================================================================
REVOKE ALL ON TABLE
    public.ytec_squadron_initiatives,
    public.ytec_initiative_contributions,
    public.ytec_flight_logs,
    public.ytec_squadron_events,
    public.ytec_event_rsvps
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.ytec_squadron_initiatives,
    public.ytec_initiative_contributions,
    public.ytec_flight_logs,
    public.ytec_squadron_events,
    public.ytec_event_rsvps
TO authenticated;

ALTER TABLE public.ytec_squadron_initiatives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_initiative_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_flight_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_squadron_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_event_rsvps ENABLE ROW LEVEL SECURITY;

-- 1. ytec_squadron_initiatives: approved members read; Architects or creator write
DROP POLICY IF EXISTS "initiatives_select_approved" ON public.ytec_squadron_initiatives;
CREATE POLICY "initiatives_select_approved"
    ON public.ytec_squadron_initiatives FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "initiatives_insert_approved" ON public.ytec_squadron_initiatives;
CREATE POLICY "initiatives_insert_approved"
    ON public.ytec_squadron_initiatives FOR INSERT TO authenticated
    WITH CHECK (
        public.is_approved_ytec_member()
        AND (created_by_user_id IS NULL OR created_by_user_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "initiatives_update_owner_or_architect" ON public.ytec_squadron_initiatives;
CREATE POLICY "initiatives_update_owner_or_architect"
    ON public.ytec_squadron_initiatives FOR UPDATE TO authenticated
    USING (public.is_ytec_architect() OR created_by_user_id = (SELECT auth.uid()))
    WITH CHECK (public.is_ytec_architect() OR created_by_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "initiatives_delete_owner_or_architect" ON public.ytec_squadron_initiatives;
CREATE POLICY "initiatives_delete_owner_or_architect"
    ON public.ytec_squadron_initiatives FOR DELETE TO authenticated
    USING (public.is_ytec_architect() OR created_by_user_id = (SELECT auth.uid()));

-- 2. ytec_initiative_contributions: approved members read all; each pilot writes only own row
DROP POLICY IF EXISTS "init_contrib_select_approved" ON public.ytec_initiative_contributions;
CREATE POLICY "init_contrib_select_approved"
    ON public.ytec_initiative_contributions FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "init_contrib_insert_self" ON public.ytec_initiative_contributions;
CREATE POLICY "init_contrib_insert_self"
    ON public.ytec_initiative_contributions FOR INSERT TO authenticated
    WITH CHECK (public.is_approved_ytec_member() AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "init_contrib_update_self" ON public.ytec_initiative_contributions;
CREATE POLICY "init_contrib_update_self"
    ON public.ytec_initiative_contributions FOR UPDATE TO authenticated
    USING (public.is_approved_ytec_member() AND user_id = (SELECT auth.uid()))
    WITH CHECK (public.is_approved_ytec_member() AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "init_contrib_delete_self" ON public.ytec_initiative_contributions;
CREATE POLICY "init_contrib_delete_self"
    ON public.ytec_initiative_contributions FOR DELETE TO authenticated
    USING (public.is_ytec_architect() OR user_id = (SELECT auth.uid()));

-- 3. ytec_flight_logs: approved members read shared logs; author or Architect updates/deletes
DROP POLICY IF EXISTS "flight_logs_select_approved" ON public.ytec_flight_logs;
CREATE POLICY "flight_logs_select_approved"
    ON public.ytec_flight_logs FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "flight_logs_insert_self" ON public.ytec_flight_logs;
CREATE POLICY "flight_logs_insert_self"
    ON public.ytec_flight_logs FOR INSERT TO authenticated
    WITH CHECK (public.is_approved_ytec_member() AND author_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "flight_logs_update_self_or_architect" ON public.ytec_flight_logs;
CREATE POLICY "flight_logs_update_self_or_architect"
    ON public.ytec_flight_logs FOR UPDATE TO authenticated
    USING (public.is_ytec_architect() OR author_user_id = (SELECT auth.uid()))
    WITH CHECK (public.is_ytec_architect() OR author_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "flight_logs_delete_self_or_architect" ON public.ytec_flight_logs;
CREATE POLICY "flight_logs_delete_self_or_architect"
    ON public.ytec_flight_logs FOR DELETE TO authenticated
    USING (public.is_ytec_architect() OR author_user_id = (SELECT auth.uid()));

-- 4. ytec_squadron_events: approved members read & create; host or Architect updates/deletes
DROP POLICY IF EXISTS "events_select_approved" ON public.ytec_squadron_events;
CREATE POLICY "events_select_approved"
    ON public.ytec_squadron_events FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "events_insert_self" ON public.ytec_squadron_events;
CREATE POLICY "events_insert_self"
    ON public.ytec_squadron_events FOR INSERT TO authenticated
    WITH CHECK (public.is_approved_ytec_member() AND host_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "events_update_host_or_architect" ON public.ytec_squadron_events;
CREATE POLICY "events_update_host_or_architect"
    ON public.ytec_squadron_events FOR UPDATE TO authenticated
    USING (public.is_ytec_architect() OR host_user_id = (SELECT auth.uid()))
    WITH CHECK (public.is_ytec_architect() OR host_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "events_delete_host_or_architect" ON public.ytec_squadron_events;
CREATE POLICY "events_delete_host_or_architect"
    ON public.ytec_squadron_events FOR DELETE TO authenticated
    USING (public.is_ytec_architect() OR host_user_id = (SELECT auth.uid()));

-- 5. ytec_event_rsvps: approved members read all RSVPs; each pilot manages own RSVP
DROP POLICY IF EXISTS "event_rsvps_select_approved" ON public.ytec_event_rsvps;
CREATE POLICY "event_rsvps_select_approved"
    ON public.ytec_event_rsvps FOR SELECT TO authenticated
    USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "event_rsvps_insert_self" ON public.ytec_event_rsvps;
CREATE POLICY "event_rsvps_insert_self"
    ON public.ytec_event_rsvps FOR INSERT TO authenticated
    WITH CHECK (public.is_approved_ytec_member() AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "event_rsvps_update_self" ON public.ytec_event_rsvps;
CREATE POLICY "event_rsvps_update_self"
    ON public.ytec_event_rsvps FOR UPDATE TO authenticated
    USING (public.is_approved_ytec_member() AND user_id = (SELECT auth.uid()))
    WITH CHECK (public.is_approved_ytec_member() AND user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "event_rsvps_delete_self" ON public.ytec_event_rsvps;
CREATE POLICY "event_rsvps_delete_self"
    ON public.ytec_event_rsvps FOR DELETE TO authenticated
    USING (public.is_ytec_architect() OR user_id = (SELECT auth.uid()));
