-- =============================================================================
-- Migration 0024: Plan 97 — Faction Support & Donation Mission Ledger
-- =============================================================================
-- Owner-partitioned collective aggregation for credit and commodity donation
-- missions (`Mission_AltruismCredits*` and `Mission_Altruism*`).
-- Pilots with `corp_share_payouts = false` push `total_credits_donated = 0`
-- so private credit totals never leak globally.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ytec_pilot_faction_donations (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  window_key TEXT NOT NULL CHECK (window_key IN ('24h', '7d', '30d', 'all')),
  faction TEXT NOT NULL CHECK (char_length(faction) BETWEEN 1 AND 160),
  cmdr_name TEXT NOT NULL DEFAULT 'Commander',
  credit_donation_count INTEGER NOT NULL DEFAULT 0 CHECK (credit_donation_count >= 0),
  total_credits_donated BIGINT NOT NULL DEFAULT 0 CHECK (total_credits_donated >= 0),
  commodity_donation_count INTEGER NOT NULL DEFAULT 0 CHECK (commodity_donation_count >= 0),
  total_commodity_tons BIGINT NOT NULL DEFAULT 0 CHECK (total_commodity_tons >= 0),
  last_donated_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, window_key, faction)
);

CREATE INDEX IF NOT EXISTS idx_ytec_faction_donations_window_faction
  ON public.ytec_pilot_faction_donations (window_key, faction);

ALTER TABLE public.ytec_pilot_faction_donations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ytec_pilot_faction_donations FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ytec_pilot_faction_donations TO authenticated;

DROP POLICY IF EXISTS "faction_donations_select_approved" ON public.ytec_pilot_faction_donations;
CREATE POLICY "faction_donations_select_approved"
  ON public.ytec_pilot_faction_donations FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "faction_donations_insert_own" ON public.ytec_pilot_faction_donations;
CREATE POLICY "faction_donations_insert_own"
  ON public.ytec_pilot_faction_donations FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "faction_donations_update_own" ON public.ytec_pilot_faction_donations;
CREATE POLICY "faction_donations_update_own"
  ON public.ytec_pilot_faction_donations FOR UPDATE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
  )
  WITH CHECK (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS "faction_donations_delete_own" ON public.ytec_pilot_faction_donations;
CREATE POLICY "faction_donations_delete_own"
  ON public.ytec_pilot_faction_donations FOR DELETE TO authenticated
  USING (
    public.is_approved_ytec_member()
    AND user_id = (SELECT auth.uid())
  );
