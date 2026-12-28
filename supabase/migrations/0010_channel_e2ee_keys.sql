-- YKE Technologies (YTEC) — Universal Channel & Depot E2EE Wrapped Squadron Keys (0010)
-- Upgrades squadron channels and depot threads to client-side AES-256-GCM encryption
-- using per-epoch 256-bit Squadron Channel Keys wrapped per approved member via X25519.
-- Remains 100% backwards-compatible with legacy plaintext channel rows.

CREATE TABLE IF NOT EXISTS public.ytec_channel_keys (
    epoch INTEGER NOT NULL CHECK (epoch >= 1),
    recipient_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    wrapped_key_b64 TEXT NOT NULL,
    nonce_b64 TEXT NOT NULL,
    sender_pubkey_b64 TEXT NOT NULL,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (epoch, recipient_user_id)
);

CREATE INDEX IF NOT EXISTS idx_ytec_channel_keys_recipient
    ON public.ytec_channel_keys (recipient_user_id, epoch DESC);

ALTER TABLE public.ytec_channel_keys ENABLE ROW LEVEL SECURITY;

-- Approved members can only read their own wrapped key envelopes
DROP POLICY IF EXISTS "channel_keys_select_own_approved" ON public.ytec_channel_keys;
CREATE POLICY "channel_keys_select_own_approved"
ON public.ytec_channel_keys
FOR SELECT
TO authenticated
USING (
    public.is_approved_ytec_member()
    AND auth.uid() = recipient_user_id
);

-- Approved members (or Architects on rotation) can distribute wrapped keys for active members
DROP POLICY IF EXISTS "channel_keys_insert_approved" ON public.ytec_channel_keys;
CREATE POLICY "channel_keys_insert_approved"
ON public.ytec_channel_keys
FOR INSERT
TO authenticated
WITH CHECK (
    public.is_approved_ytec_member()
);

-- Architects can update/revoke wrapped key rows during membership changes
DROP POLICY IF EXISTS "channel_keys_manage_architect" ON public.ytec_channel_keys;
CREATE POLICY "channel_keys_manage_architect"
ON public.ytec_channel_keys
FOR ALL
TO authenticated
USING (public.is_ytec_architect())
WITH CHECK (public.is_ytec_architect());

-- Add key_epoch to comms messages and allow E2EE ciphertext on channel/depot rooms
ALTER TABLE public.hip88323_comms_messages
    ADD COLUMN IF NOT EXISTS key_epoch INTEGER;

ALTER TABLE public.hip88323_comms_messages
    DROP CONSTRAINT IF EXISTS hip88323_comms_dm_requires_ciphertext;

ALTER TABLE public.hip88323_comms_messages
    ADD CONSTRAINT hip88323_comms_dm_requires_ciphertext CHECK (
        (
            room_kind = 'dm'
            AND recipient_id IS NOT NULL
            AND ciphertext_b64 IS NOT NULL
            AND nonce_b64 IS NOT NULL
            AND body_text IS NULL
        )
        OR (
            room_kind IN ('channel', 'depot')
            AND (
                body_text IS NOT NULL
                OR (
                    ciphertext_b64 IS NOT NULL
                    AND nonce_b64 IS NOT NULL
                    AND key_epoch IS NOT NULL
                    AND body_text IS NULL
                )
            )
        )
    );
