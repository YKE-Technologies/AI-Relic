-- =============================================================================
-- Migration 0022: Plan 95 M95.4 — Synced Tactical Icon Post Reactions
-- =============================================================================
-- Adds `public.ytec_comms_reactions` with a curated 8-icon monochrome-friendly
-- tactical reaction taxonomy (`ack`, `salute`, `hauling`, `boost`, `alert`,
-- `star`, `thumbs_up`, `caution`), strict approved-member + owner-write RLS,
-- `anon` revoked, and `supabase_realtime` publication for live cross-device updates.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ytec_comms_reactions (
  message_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cmdr_name TEXT NOT NULL DEFAULT 'Commander',
  reaction_key TEXT NOT NULL CHECK (
    reaction_key IN ('ack', 'salute', 'hauling', 'boost', 'alert', 'star', 'thumbs_up', 'caution')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id, reaction_key)
);

CREATE INDEX IF NOT EXISTS idx_ytec_comms_reactions_user_id
  ON public.ytec_comms_reactions (user_id);

ALTER TABLE public.ytec_comms_reactions REPLICA IDENTITY FULL;
ALTER TABLE public.ytec_comms_reactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ytec_comms_reactions FROM anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.ytec_comms_reactions TO authenticated;

DROP POLICY IF EXISTS "comms_reactions_select_approved" ON public.ytec_comms_reactions;
CREATE POLICY "comms_reactions_select_approved"
  ON public.ytec_comms_reactions
  FOR SELECT
  TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "comms_reactions_insert_self" ON public.ytec_comms_reactions;
CREATE POLICY "comms_reactions_insert_self"
  ON public.ytec_comms_reactions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_approved_ytec_member()
    AND user_id = (select auth.uid())
  );

DROP POLICY IF EXISTS "comms_reactions_delete_self" ON public.ytec_comms_reactions;
CREATE POLICY "comms_reactions_delete_self"
  ON public.ytec_comms_reactions
  FOR DELETE
  TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND user_id = (select auth.uid())
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'ytec_comms_reactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ytec_comms_reactions;
  END IF;
END $$;
