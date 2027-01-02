-- =============================================================================
-- Migration 0026: Plan 102 — 4-Tier RBAC, Global Lore Media & Codex Portraits
-- =============================================================================
-- 1. Expands `public.ytec_members.role` to ('admin', 'moderator', 'architect', 'hauler')
--    and bootstraps the earliest approved architect as 'admin' if none exists yet.
-- 2. Adds hardened SECURITY DEFINER RLS helpers (`is_ytec_admin`,
--    `is_ytec_moderator_or_above`, `is_ytec_staff`) and upgrades `is_ytec_architect`
--    so admins retain every architect permission across all existing policies.
-- 3. Tightens `ytec_members` write policies so only `admin` can promote/demote roles
--    while `moderator`/`architect` can still approve standard `hauler` signups.
-- 4. Adds `public.ytec_lore_media` + `lore-media` Supabase Storage bucket for
--    Admin/Moderator-curated global Codex Individual portraits and lore emblems.
-- =============================================================================

-- 1. Upgrade ytec_members role taxonomy
ALTER TABLE public.ytec_members
  DROP CONSTRAINT IF EXISTS ytec_members_role_check;

ALTER TABLE public.ytec_members
  ADD CONSTRAINT ytec_members_role_check
  CHECK (role IN ('admin', 'moderator', 'architect', 'hauler'));

-- Bootstrap founder (earliest approved architect) to 'admin' once if no admin exists
UPDATE public.ytec_members
SET role = 'admin'
WHERE user_id = (
  SELECT user_id
  FROM public.ytec_members
  WHERE approved = true AND role = 'architect'
  ORDER BY created_at ASC
  LIMIT 1
)
AND NOT EXISTS (
  SELECT 1 FROM public.ytec_members WHERE role = 'admin'
);

-- 2. Role hierarchy helper functions (locked down from PUBLIC/anon)
CREATE OR REPLACE FUNCTION public.is_ytec_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ytec_members
    WHERE user_id = (SELECT auth.uid())
      AND approved = true
      AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_ytec_moderator_or_above()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ytec_members
    WHERE user_id = (SELECT auth.uid())
      AND approved = true
      AND role IN ('admin', 'moderator')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_ytec_architect()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ytec_members
    WHERE user_id = (SELECT auth.uid())
      AND approved = true
      AND role IN ('admin', 'architect')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_ytec_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.ytec_members
    WHERE user_id = (SELECT auth.uid())
      AND approved = true
      AND role IN ('admin', 'moderator', 'architect')
  );
$$;

REVOKE ALL ON FUNCTION public.is_ytec_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_ytec_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_ytec_moderator_or_above() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_ytec_moderator_or_above() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_ytec_architect() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_ytec_architect() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_ytec_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_ytec_staff() TO authenticated, service_role;

-- 3. Update ytec_members write policies to prevent privilege escalation
DROP POLICY IF EXISTS "ytec_members_architect_insert" ON public.ytec_members;
DROP POLICY IF EXISTS "ytec_members_staff_insert" ON public.ytec_members;
CREATE POLICY "ytec_members_staff_insert"
  ON public.ytec_members FOR INSERT TO authenticated
  WITH CHECK (
    public.is_ytec_admin()
    OR (public.is_ytec_staff() AND role = 'hauler')
  );

DROP POLICY IF EXISTS "ytec_members_architect_update" ON public.ytec_members;
DROP POLICY IF EXISTS "ytec_members_staff_update" ON public.ytec_members;
CREATE POLICY "ytec_members_staff_update"
  ON public.ytec_members FOR UPDATE TO authenticated
  USING (
    public.is_ytec_admin()
    OR (public.is_ytec_staff() AND role = 'hauler')
  )
  WITH CHECK (
    public.is_ytec_admin()
    OR (public.is_ytec_staff() AND role = 'hauler')
  );

DROP POLICY IF EXISTS "ytec_members_architect_delete" ON public.ytec_members;
DROP POLICY IF EXISTS "ytec_members_staff_delete" ON public.ytec_members;
CREATE POLICY "ytec_members_staff_delete"
  ON public.ytec_members FOR DELETE TO authenticated
  USING (
    public.is_ytec_admin()
    OR (public.is_ytec_staff() AND role = 'hauler')
  );

-- Allow moderators to also moderate squadron comms channels
DROP POLICY IF EXISTS "comms_delete_own_or_architect" ON public.hip88323_comms_messages;
CREATE POLICY "comms_delete_own_or_architect"
  ON public.hip88323_comms_messages FOR DELETE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND (
      (SELECT auth.uid()) = sender_id
      OR (room_kind IN ('channel', 'depot') AND public.is_ytec_staff())
    )
  );

-- 4. Global Lore / Codex Media Table
CREATE TABLE IF NOT EXISTS public.ytec_lore_media (
  target_key TEXT PRIMARY KEY,
  media_url TEXT NOT NULL,
  storage_path TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  credit TEXT NOT NULL DEFAULT '',
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ytec_lore_media_uploaded_by
  ON public.ytec_lore_media (uploaded_by);

ALTER TABLE public.ytec_lore_media REPLICA IDENTITY FULL;
ALTER TABLE public.ytec_lore_media ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ytec_lore_media FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ytec_lore_media TO authenticated;

DROP POLICY IF EXISTS "lore_media_select_approved" ON public.ytec_lore_media;
CREATE POLICY "lore_media_select_approved"
  ON public.ytec_lore_media FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "lore_media_insert_mod_or_admin" ON public.ytec_lore_media;
CREATE POLICY "lore_media_insert_mod_or_admin"
  ON public.ytec_lore_media FOR INSERT TO authenticated
  WITH CHECK (public.is_ytec_moderator_or_above());

DROP POLICY IF EXISTS "lore_media_update_mod_or_admin" ON public.ytec_lore_media;
CREATE POLICY "lore_media_update_mod_or_admin"
  ON public.ytec_lore_media FOR UPDATE TO authenticated
  USING (public.is_ytec_moderator_or_above())
  WITH CHECK (public.is_ytec_moderator_or_above());

DROP POLICY IF EXISTS "lore_media_delete_mod_or_admin" ON public.ytec_lore_media;
CREATE POLICY "lore_media_delete_mod_or_admin"
  ON public.ytec_lore_media FOR DELETE TO authenticated
  USING (public.is_ytec_moderator_or_above());

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'ytec_lore_media'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ytec_lore_media;
  END IF;
END $$;

-- 5. Global Lore Media Storage Bucket (public read for cached portrait <img>, mod/admin writes)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'lore-media',
  'lore-media',
  true,
  524288, -- 512 KB max per 256x256 WebP/PNG/JPEG portrait
  ARRAY['image/webp', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "lore_media_storage_select" ON storage.objects;
CREATE POLICY "lore_media_storage_select"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'lore-media');

DROP POLICY IF EXISTS "lore_media_storage_insert_mod_or_admin" ON storage.objects;
CREATE POLICY "lore_media_storage_insert_mod_or_admin"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'lore-media'
    AND public.is_ytec_moderator_or_above()
  );

DROP POLICY IF EXISTS "lore_media_storage_update_mod_or_admin" ON storage.objects;
CREATE POLICY "lore_media_storage_update_mod_or_admin"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'lore-media'
    AND public.is_ytec_moderator_or_above()
  )
  WITH CHECK (
    bucket_id = 'lore-media'
    AND public.is_ytec_moderator_or_above()
  );

DROP POLICY IF EXISTS "lore_media_storage_delete_mod_or_admin" ON storage.objects;
CREATE POLICY "lore_media_storage_delete_mod_or_admin"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'lore-media'
    AND public.is_ytec_moderator_or_above()
  );
