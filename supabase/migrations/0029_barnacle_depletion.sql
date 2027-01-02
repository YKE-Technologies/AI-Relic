-- =============================================================================
-- Migration 0029: Plan 115 — Thargoid Barnacle Meta-Alloy Depletion Ledger
-- =============================================================================
-- Private YTEC squadron ledger tracking Barnacle Meta-Alloy overharvesting and
-- 14-day recovery cycles across Pleiades, California, Witch Head, and Coalsack.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ytec_barnacle_depletion_reports (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL CHECK (char_length(site_id) BETWEEN 2 AND 96),
  system_name TEXT NOT NULL,
  body_name TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cmdr_name TEXT NOT NULL DEFAULT 'Commander',
  spikes_harvested INTEGER NOT NULL DEFAULT 0 CHECK (spikes_harvested >= 0),
  meta_alloys_yielded INTEGER NOT NULL DEFAULT 0 CHECK (meta_alloys_yielded >= 0),
  reported_status TEXT NOT NULL DEFAULT 'active' CHECK (
    reported_status IN ('active', 'stressed', 'depleted', 'recovering')
  ),
  notes TEXT NOT NULL DEFAULT '',
  reported_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ytec_barnacle_reports_site_time
  ON public.ytec_barnacle_depletion_reports (site_id, reported_at DESC);

CREATE INDEX IF NOT EXISTS idx_ytec_barnacle_reports_user
  ON public.ytec_barnacle_depletion_reports (user_id);

ALTER TABLE public.ytec_barnacle_depletion_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ytec_barnacle_depletion_reports FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ytec_barnacle_depletion_reports TO authenticated;

DROP POLICY IF EXISTS "barnacle_reports_select_approved" ON public.ytec_barnacle_depletion_reports;
CREATE POLICY "barnacle_reports_select_approved"
  ON public.ytec_barnacle_depletion_reports FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "barnacle_reports_insert_own" ON public.ytec_barnacle_depletion_reports;
CREATE POLICY "barnacle_reports_insert_own"
  ON public.ytec_barnacle_depletion_reports FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "barnacle_reports_delete_own_or_architect" ON public.ytec_barnacle_depletion_reports;
CREATE POLICY "barnacle_reports_delete_own_or_architect"
  ON public.ytec_barnacle_depletion_reports FOR DELETE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
  );
