-- YKE Technologies (YTEC) — Code Audit Track A Hardening (0012)
-- 1. Upgrades public.hip88323_bodies from single-column PRIMARY KEY (body_id) to composite
--    PRIMARY KEY (system_address, body_id) so multi-system body writes never collide.
-- 2. Adds system_address to public.hip88323_pilot_presence for multi-system pilot tracking.
-- 3. Allows approved members rotating their X25519 identity to re-wrap their own
--    public.ytec_channel_keys envelopes without losing historical channel decryption.

ALTER TABLE public.hip88323_bodies
    ADD COLUMN IF NOT EXISTS system_address BIGINT NOT NULL DEFAULT 560182888811;

DO $$
DECLARE
    pk_cols TEXT;
BEGIN
    SELECT string_agg(a.attname, ',' ORDER BY u.ord)
    INTO pk_cols
    FROM pg_constraint c
    JOIN unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord) ON true
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = u.attnum
    WHERE c.conrelid = 'public.hip88323_bodies'::regclass
      AND c.contype = 'p';

    IF pk_cols IS DISTINCT FROM 'system_address,body_id' THEN
        ALTER TABLE public.hip88323_bodies
            DROP CONSTRAINT IF EXISTS hip88323_bodies_pkey;
        ALTER TABLE public.hip88323_bodies
            ADD CONSTRAINT hip88323_bodies_pkey PRIMARY KEY (system_address, body_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_hip88323_bodies_sys
    ON public.hip88323_bodies (system_address);

ALTER TABLE public.hip88323_pilot_presence
    ADD COLUMN IF NOT EXISTS system_address BIGINT NOT NULL DEFAULT 560182888811;

CREATE INDEX IF NOT EXISTS idx_hip88323_pilot_presence_sys
    ON public.hip88323_pilot_presence (system_address, updated_at DESC);

DROP POLICY IF EXISTS "channel_keys_update_own_approved" ON public.ytec_channel_keys;
CREATE POLICY "channel_keys_update_own_approved"
ON public.ytec_channel_keys
FOR UPDATE
TO authenticated
USING (
    public.is_approved_ytec_member()
    AND auth.uid() = recipient_user_id
)
WITH CHECK (
    public.is_approved_ytec_member()
    AND auth.uid() = recipient_user_id
);
