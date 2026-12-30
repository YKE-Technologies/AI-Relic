-- =============================================================================
-- Migration 0018: Zero-Knowledge Multi-Device E2EE Identity Key Backup Vault
-- =============================================================================
-- Stores a client-side PBKDF2-HMAC-SHA256 + AES-256-GCM encrypted copy of a
-- commander's X25519 private key so the same account can decrypt historical DMs
-- and Squadron Channel dispatches seamlessly across Desktop + Laptop.
--
-- Security model:
--   * Strictly owner-only RLS: `(select auth.uid()) = user_id` on every verb.
--   * Even YTEC Architects cannot read another commander's encrypted backup.
--   * Neither the recovery passphrase nor the plaintext X25519 secret ever
--     leaves the local Rust process.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ytec_e2ee_key_backups (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  version integer NOT NULL DEFAULT 1,
  kdf_algo text NOT NULL DEFAULT 'pbkdf2-hmac-sha256',
  kdf_iterations integer NOT NULL DEFAULT 600000 CHECK (kdf_iterations >= 100000),
  salt_b64 text NOT NULL,
  nonce_b64 text NOT NULL,
  ciphertext_b64 text NOT NULL,
  pubkey_b64 text NOT NULL,
  fingerprint text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.ytec_e2ee_key_backups ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ytec_e2ee_key_backups FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ytec_e2ee_key_backups TO authenticated;

DROP POLICY IF EXISTS "e2ee_backup_select_self" ON public.ytec_e2ee_key_backups;
CREATE POLICY "e2ee_backup_select_self"
ON public.ytec_e2ee_key_backups FOR SELECT TO authenticated
USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "e2ee_backup_insert_self" ON public.ytec_e2ee_key_backups;
CREATE POLICY "e2ee_backup_insert_self"
ON public.ytec_e2ee_key_backups FOR INSERT TO authenticated
WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "e2ee_backup_update_self" ON public.ytec_e2ee_key_backups;
CREATE POLICY "e2ee_backup_update_self"
ON public.ytec_e2ee_key_backups FOR UPDATE TO authenticated
USING ((select auth.uid()) = user_id)
WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "e2ee_backup_delete_self" ON public.ytec_e2ee_key_backups;
CREATE POLICY "e2ee_backup_delete_self"
ON public.ytec_e2ee_key_backups FOR DELETE TO authenticated
USING ((select auth.uid()) = user_id);
