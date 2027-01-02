-- =============================================================================
-- Migration 0027: Plan 103 — Universal Multi-Tab Text Highlights (Local & Global)
-- =============================================================================
-- Generic doc_key-addressed highlight store supporting:
--   - Per-user private Local highlights (scope = 'local', user_id = auth.uid())
--   - Admin & Moderator curated Global highlights (scope = 'global')
-- Enforces strict RLS with anon fully revoked and role checks via Plan 102 helpers.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ytec_text_highlights (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('local', 'global')),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cmdr_name TEXT NOT NULL DEFAULT 'Commander',
  category TEXT NOT NULL DEFAULT 'lore',
  nav_view TEXT NOT NULL DEFAULT 'codex',
  doc_key TEXT NOT NULL,
  doc_title TEXT NOT NULL DEFAULT '',
  exact_text TEXT NOT NULL CHECK (char_length(exact_text) BETWEEN 1 AND 1200),
  prefix TEXT NOT NULL DEFAULT '' CHECK (char_length(prefix) <= 64),
  suffix TEXT NOT NULL DEFAULT '' CHECK (char_length(suffix) <= 64),
  block_index INTEGER,
  color_key TEXT NOT NULL DEFAULT 'amber' CHECK (color_key IN ('amber', 'blue', 'emerald', 'crimson')),
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ytec_text_highlights_user_id ON public.ytec_text_highlights (user_id);
CREATE INDEX IF NOT EXISTS idx_ytec_text_highlights_doc_scope ON public.ytec_text_highlights (doc_key, scope);
CREATE INDEX IF NOT EXISTS idx_ytec_text_highlights_updated_at ON public.ytec_text_highlights (updated_at DESC);

ALTER TABLE public.ytec_text_highlights ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ytec_text_highlights FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ytec_text_highlights TO authenticated;

DROP POLICY IF EXISTS "text_highlights_select_own_or_global" ON public.ytec_text_highlights;
CREATE POLICY "text_highlights_select_own_or_global"
  ON public.ytec_text_highlights FOR SELECT TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (
      scope = 'global'
      OR (scope = 'local' AND user_id = (SELECT auth.uid()))
    )
  );

DROP POLICY IF EXISTS "text_highlights_insert_scoped" ON public.ytec_text_highlights;
CREATE POLICY "text_highlights_insert_scoped"
  ON public.ytec_text_highlights FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
    AND (
      scope = 'local'
      OR (scope = 'global' AND public.is_ytec_moderator_or_above())
    )
  );

DROP POLICY IF EXISTS "text_highlights_update_scoped" ON public.ytec_text_highlights;
CREATE POLICY "text_highlights_update_scoped"
  ON public.ytec_text_highlights FOR UPDATE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (
      (scope = 'local' AND user_id = (SELECT auth.uid()))
      OR (scope = 'global' AND public.is_ytec_moderator_or_above())
    )
  )
  WITH CHECK (
    public.is_approved_ytec_member()
    AND (
      (scope = 'local' AND user_id = (SELECT auth.uid()))
      OR (scope = 'global' AND public.is_ytec_moderator_or_above())
    )
  );

DROP POLICY IF EXISTS "text_highlights_delete_scoped" ON public.ytec_text_highlights;
CREATE POLICY "text_highlights_delete_scoped"
  ON public.ytec_text_highlights FOR DELETE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (
      (scope = 'local' AND user_id = (SELECT auth.uid()))
      OR (scope = 'global' AND public.is_ytec_moderator_or_above())
    )
  );
