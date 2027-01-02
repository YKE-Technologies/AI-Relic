-- =============================================================================
-- Migration 0023: Plan 96 — Squadron Astrometric Bookmarks (Global Layer Only)
-- =============================================================================
-- Mirrors `layer = 'global'` multi-scale bookmarks (system/body/station/surface).
-- Personal `local` bookmarks remain strictly in local SQLite and never sync here.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ytec_squadron_bookmarks (
  id TEXT PRIMARY KEY,
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_cmdr TEXT NOT NULL DEFAULT 'Commander',
  scope TEXT NOT NULL CHECK (scope IN ('system', 'body', 'station', 'surface')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  category TEXT NOT NULL DEFAULT 'colony' CHECK (
    category IN ('colony', 'mining', 'trade', 'exploration', 'scenic', 'hazard', 'personal')
  ),
  system_address BIGINT NOT NULL,
  system_name TEXT NOT NULL,
  star_pos_x DOUBLE PRECISION,
  star_pos_y DOUBLE PRECISION,
  star_pos_z DOUBLE PRECISION,
  body_id INTEGER,
  body_name TEXT,
  station_name TEXT,
  latitude_deg DOUBLE PRECISION,
  longitude_deg DOUBLE PRECISION,
  notes TEXT,
  pinned BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ytec_bookmarks_sys
  ON public.ytec_squadron_bookmarks (system_address, scope);

CREATE INDEX IF NOT EXISTS idx_ytec_bookmarks_owner
  ON public.ytec_squadron_bookmarks (owner_user_id);

ALTER TABLE public.ytec_squadron_bookmarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ytec_squadron_bookmarks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ytec_squadron_bookmarks TO authenticated;

DROP POLICY IF EXISTS "squadron_bookmarks_select_approved" ON public.ytec_squadron_bookmarks;
CREATE POLICY "squadron_bookmarks_select_approved"
  ON public.ytec_squadron_bookmarks FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "squadron_bookmarks_insert_own" ON public.ytec_squadron_bookmarks;
CREATE POLICY "squadron_bookmarks_insert_own"
  ON public.ytec_squadron_bookmarks FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_ytec_member()
    AND owner_user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "squadron_bookmarks_update_own_or_architect" ON public.ytec_squadron_bookmarks;
CREATE POLICY "squadron_bookmarks_update_own_or_architect"
  ON public.ytec_squadron_bookmarks FOR UPDATE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (owner_user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
  )
  WITH CHECK (
    public.is_approved_ytec_member()
    AND (owner_user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
  );

DROP POLICY IF EXISTS "squadron_bookmarks_delete_own_or_architect" ON public.ytec_squadron_bookmarks;
CREATE POLICY "squadron_bookmarks_delete_own_or_architect"
  ON public.ytec_squadron_bookmarks FOR DELETE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (owner_user_id = (SELECT auth.uid()) OR public.is_ytec_architect())
  );
