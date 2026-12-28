-- Plan 41: Global NPC Ship Encounter Registry (shared, approved YTEC members only).
-- Apply after 0012_audit_hardening.sql in the private YTEC Supabase SQL Editor.
-- Written only; NOT applied to the live project without Dylan's explicit go-ahead.
-- Real player CMDRs are rejected server-side by CHECK constraints even if a client misbehaves.

CREATE TABLE IF NOT EXISTS public.npc_encounters (
    encounter_id TEXT PRIMARY KEY,
    observer_user_id UUID NOT NULL DEFAULT auth.uid(),
    observer_cmdr TEXT NOT NULL,
    npc_kind TEXT NOT NULL CHECK (npc_kind IN ('named_npc', 'role_npc')),
    npc_key TEXT NOT NULL,
    pilot_name_token TEXT NOT NULL CHECK (pilot_name_token NOT ILIKE '%cmdr_decorate%'),
    npc_name TEXT NOT NULL CHECK (npc_name !~* '^(crew )?cmdr '),
    pilot_rank TEXT,
    ship TEXT,
    ship_localised TEXT,
    faction TEXT,
    legal_status TEXT,
    bounty BIGINT NOT NULL DEFAULT 0,
    max_scan_stage INTEGER NOT NULL DEFAULT 3,
    system_name TEXT,
    system_address BIGINT,
    body_name TEXT,
    station_name TEXT,
    first_seen_at TIMESTAMPTZ NOT NULL,
    last_seen_at TIMESTAMPTZ NOT NULL,
    scan_count INTEGER NOT NULL DEFAULT 1,
    outcome TEXT,
    bounty_reward BIGINT,
    comms_lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_npc_encounters_name ON public.npc_encounters (lower(npc_name));
CREATE INDEX IF NOT EXISTS idx_npc_encounters_seen ON public.npc_encounters (first_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_npc_encounters_system ON public.npc_encounters (system_address, first_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_npc_encounters_updated ON public.npc_encounters (updated_at ASC);

ALTER TABLE public.npc_encounters ENABLE ROW LEVEL SECURITY;

-- Approved members read everything (D7).
DROP POLICY IF EXISTS "npc_encounters_select_approved" ON public.npc_encounters;
CREATE POLICY "npc_encounters_select_approved" ON public.npc_encounters FOR SELECT TO authenticated
USING (public.is_approved_ytec_member());

-- Members write only their own sightings.
DROP POLICY IF EXISTS "npc_encounters_insert_own" ON public.npc_encounters;
CREATE POLICY "npc_encounters_insert_own" ON public.npc_encounters FOR INSERT TO authenticated
WITH CHECK (public.is_approved_ytec_member() AND observer_user_id = auth.uid());

DROP POLICY IF EXISTS "npc_encounters_update_own" ON public.npc_encounters;
CREATE POLICY "npc_encounters_update_own" ON public.npc_encounters FOR UPDATE TO authenticated
USING (public.is_approved_ytec_member() AND observer_user_id = auth.uid())
WITH CHECK (public.is_approved_ytec_member() AND observer_user_id = auth.uid());

DROP POLICY IF EXISTS "npc_encounters_delete_own_or_architect" ON public.npc_encounters;
CREATE POLICY "npc_encounters_delete_own_or_architect" ON public.npc_encounters FOR DELETE TO authenticated
USING (public.is_approved_ytec_member() AND (observer_user_id = auth.uid() OR public.is_ytec_architect()));

-- Keep updated_at fresh on upserts so incremental pulls see merged re-sightings.
CREATE OR REPLACE FUNCTION public.npc_encounters_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_npc_encounters_touch ON public.npc_encounters;
CREATE TRIGGER trg_npc_encounters_touch
BEFORE UPDATE ON public.npc_encounters
FOR EACH ROW EXECUTE FUNCTION public.npc_encounters_touch_updated_at();
