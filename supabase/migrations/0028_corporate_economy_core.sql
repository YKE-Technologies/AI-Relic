-- =============================================================================
-- Migration 0028: Plan 107 — Zaonce-Scale Corporate Economy & Double-Entry Core
-- =============================================================================
-- Implements a normalized double-entry corporate chart of accounts, balanced
-- journal entries/lines, and Net Asset Value (NAV) / YTEC Share Index snapshots.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ytec_corp_accounts (
  code TEXT PRIMARY KEY CHECK (char_length(code) BETWEEN 3 AND 16),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  account_type TEXT NOT NULL CHECK (
    account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')
  ),
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ytec_corp_journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_ref TEXT UNIQUE,
  memo TEXT NOT NULL CHECK (char_length(memo) BETWEEN 1 AND 300),
  source_kind TEXT NOT NULL DEFAULT 'manual' CHECK (
    source_kind IN ('manual', 'hauling', 'trade', 'carrier_upkeep', 'donation', 'dividend')
  ),
  posted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ytec_corp_journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id UUID NOT NULL REFERENCES public.ytec_corp_journal_entries(id) ON DELETE CASCADE,
  account_code TEXT NOT NULL REFERENCES public.ytec_corp_accounts(code) ON DELETE RESTRICT,
  debit_cr BIGINT NOT NULL DEFAULT 0 CHECK (debit_cr >= 0),
  credit_cr BIGINT NOT NULL DEFAULT 0 CHECK (credit_cr >= 0),
  commodity_symbol TEXT,
  commodity_tons INTEGER,
  CONSTRAINT ytec_corp_line_one_sided CHECK (
    (debit_cr > 0 AND credit_cr = 0) OR (credit_cr > 0 AND debit_cr = 0)
  )
);

CREATE TABLE IF NOT EXISTS public.ytec_corp_nav_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_date DATE NOT NULL UNIQUE,
  liquid_credits BIGINT NOT NULL DEFAULT 0,
  carrier_treasury_cr BIGINT NOT NULL DEFAULT 0,
  cargo_mtm_cr BIGINT NOT NULL DEFAULT 0,
  fleet_hull_nav_cr BIGINT NOT NULL DEFAULT 0,
  upkeep_liabilities_cr BIGINT NOT NULL DEFAULT 0,
  net_asset_value_cr BIGINT NOT NULL DEFAULT 0,
  outstanding_shares BIGINT NOT NULL DEFAULT 10000 CHECK (outstanding_shares > 0),
  share_price_cr BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_corp_lines_entry ON public.ytec_corp_journal_lines (entry_id);
CREATE INDEX IF NOT EXISTS idx_corp_lines_account ON public.ytec_corp_journal_lines (account_code);
CREATE INDEX IF NOT EXISTS idx_corp_entries_posted_at ON public.ytec_corp_journal_entries (posted_at DESC);

ALTER TABLE public.ytec_corp_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_corp_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_corp_journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ytec_corp_nav_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ytec_corp_accounts FROM anon;
REVOKE ALL ON TABLE public.ytec_corp_journal_entries FROM anon;
REVOKE ALL ON TABLE public.ytec_corp_journal_lines FROM anon;
REVOKE ALL ON TABLE public.ytec_corp_nav_snapshots FROM anon;

GRANT SELECT ON TABLE public.ytec_corp_accounts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ytec_corp_journal_entries TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ytec_corp_journal_lines TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.ytec_corp_nav_snapshots TO authenticated;

DROP POLICY IF EXISTS "corp_accounts_select_approved" ON public.ytec_corp_accounts;
CREATE POLICY "corp_accounts_select_approved"
  ON public.ytec_corp_accounts FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "corp_entries_select_approved" ON public.ytec_corp_journal_entries;
CREATE POLICY "corp_entries_select_approved"
  ON public.ytec_corp_journal_entries FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "corp_entries_write_architect" ON public.ytec_corp_journal_entries;
CREATE POLICY "corp_entries_write_architect"
  ON public.ytec_corp_journal_entries FOR ALL TO authenticated
  USING (public.is_ytec_architect())
  WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "corp_lines_select_approved" ON public.ytec_corp_journal_lines;
CREATE POLICY "corp_lines_select_approved"
  ON public.ytec_corp_journal_lines FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "corp_lines_write_architect" ON public.ytec_corp_journal_lines;
CREATE POLICY "corp_lines_write_architect"
  ON public.ytec_corp_journal_lines FOR ALL TO authenticated
  USING (public.is_ytec_architect())
  WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "corp_nav_select_approved" ON public.ytec_corp_nav_snapshots;
CREATE POLICY "corp_nav_select_approved"
  ON public.ytec_corp_nav_snapshots FOR SELECT TO authenticated
  USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "corp_nav_write_architect" ON public.ytec_corp_nav_snapshots;
CREATE POLICY "corp_nav_write_architect"
  ON public.ytec_corp_nav_snapshots FOR ALL TO authenticated
  USING (public.is_ytec_architect())
  WITH CHECK (public.is_ytec_architect());

INSERT INTO public.ytec_corp_accounts (code, name, account_type, description)
VALUES
  ('1000', 'Liquid Credits & Carrier Treasury', 'asset', 'Squadron bank and Fleet Carrier credit balances'),
  ('1100', 'Marked-to-Market Commodity Inventory', 'asset', 'Tracked construction and trade cargo valued at market price'),
  ('1200', 'Fleet Hull & Module Assets', 'asset', 'Capital value of squadron hulls and engineered modules'),
  ('2000', 'Carrier Upkeep Obligations', 'liability', '4-week rolling Fleet Carrier upkeep reserve'),
  ('3000', 'Squadron Equity & Share Capital', 'equity', 'Residual Net Asset Value attributable to YTEC shareholders'),
  ('4000', 'Trade, Hauling & BGS Revenue', 'revenue', 'Realized market profits, mission payouts, and colony dividends'),
  ('5000', 'Construction CapEx & Faction Donations', 'expense', 'Trailblazers depot outlays, carrier tritium burn, and BGS donations')
ON CONFLICT (code) DO NOTHING;
