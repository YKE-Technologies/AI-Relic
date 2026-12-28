-- YKE Technologies (YTEC) — Private Squadron Gallery Object Storage Bucket (0007)
-- Moves large F10 screenshots out of Postgres JSONB rows into Supabase Storage (1 GB free tier)
-- protected by strict public.ytec_members (approved = true) RLS policies.
-- Apply in Supabase SQL Editor when scaling Gallery beyond a few dozen screenshots.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'ytec-gallery',
    'ytec-gallery',
    false,
    4194304, -- 4 MB max per compressed WebP/PNG capture
    ARRAY['image/webp', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO NOTHING;

-- Read: any approved YTEC member can download/sign Gallery images
DROP POLICY IF EXISTS "ytec_gallery_select_approved" ON storage.objects;
CREATE POLICY "ytec_gallery_select_approved"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'ytec-gallery'
    AND EXISTS (
        SELECT 1 FROM public.ytec_members m
        WHERE m.user_id = (SELECT auth.uid()) AND m.approved = true
    )
);

-- Insert: approved YTEC members can upload only into their own <user_id>/ prefix
DROP POLICY IF EXISTS "ytec_gallery_insert_own" ON storage.objects;
CREATE POLICY "ytec_gallery_insert_own"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'ytec-gallery'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND EXISTS (
        SELECT 1 FROM public.ytec_members m
        WHERE m.user_id = (SELECT auth.uid()) AND m.approved = true
    )
);

-- Update (required for upsert): own folder only
DROP POLICY IF EXISTS "ytec_gallery_update_own" ON storage.objects;
CREATE POLICY "ytec_gallery_update_own"
ON storage.objects FOR UPDATE
TO authenticated
USING (
    bucket_id = 'ytec-gallery'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
)
WITH CHECK (
    bucket_id = 'ytec-gallery'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

-- Delete: own uploads or any approved Architect
DROP POLICY IF EXISTS "ytec_gallery_delete_own_or_architect" ON storage.objects;
CREATE POLICY "ytec_gallery_delete_own_or_architect"
ON storage.objects FOR DELETE
TO authenticated
USING (
    bucket_id = 'ytec-gallery'
    AND (
        (storage.foldername(name))[1] = (SELECT auth.uid())::text
        OR EXISTS (
            SELECT 1 FROM public.ytec_members m
            WHERE m.user_id = (SELECT auth.uid())
              AND m.approved = true
              AND m.role = 'architect'
        )
    )
);
