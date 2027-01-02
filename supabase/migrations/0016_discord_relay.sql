-- =============================================================================
-- Migration 0016: Plan 89 — YTEC Discord Relay (GalNet, Live Boards & Digests)
-- =============================================================================
-- Replaces legacy third-party GalNet Discord bots with a server-side,
-- rack-portable Discord relay with:
--   1. Audience isolation (`public_partner` restricted to `galnet` & `public_press`)
--   2. Three delivery modes (`event`, `live_board`, `digest`)
--   3. Idempotent dispatch ledger (`discord_dispatches`) & cooldown/cap metadata
--   4. Zero webhook URLs stored in client-readable columns (secret names only)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.discord_routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL CHECK (char_length(slug) BETWEEN 2 AND 64),
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  audience TEXT NOT NULL CHECK (audience IN ('public_partner', 'ytec_internal')),
  feed_kind TEXT NOT NULL CHECK (
    feed_kind IN (
      'galnet',
      'public_press',
      'hauling_board',
      'hauling_milestones',
      'trade_digest',
      'engineering_mining',
      'carrier_board',
      'initiatives_board',
      'bgs_digest',
      'manual_ops'
    )
  ),
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('event', 'live_board', 'digest')),
  language TEXT NOT NULL DEFAULT 'en-GB' CHECK (language IN ('en-GB', 'de-DE', 'fr-FR', 'es-ES', 'ru-RU', 'pt-BR', 'pl-PL')),
  webhook_secret_name TEXT NOT NULL CHECK (char_length(webhook_secret_name) BETWEEN 3 AND 64),
  anchor_message_id TEXT,
  mention_role_id TEXT,
  min_interval_seconds INTEGER NOT NULL DEFAULT 900 CHECK (min_interval_seconds >= 0 AND min_interval_seconds <= 86400),
  max_posts_per_24h INTEGER NOT NULL DEFAULT 6 CHECK (max_posts_per_24h >= 1 AND max_posts_per_24h <= 100),
  quiet_hours_utc TEXT,
  last_payload_hash TEXT,
  last_dispatched_at TIMESTAMPTZ,
  enabled BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT discord_routes_audience_isolation CHECK (
    audience = 'ytec_internal' OR feed_kind IN ('galnet', 'public_press')
  )
);

CREATE TABLE IF NOT EXISTS public.discord_dispatches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES public.discord_routes(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL CHECK (char_length(dedupe_key) BETWEEN 1 AND 180),
  feed_kind TEXT NOT NULL,
  delivery_action TEXT NOT NULL CHECK (
    delivery_action IN ('post', 'edit', 'skipped_unchanged', 'skipped_cooldown', 'failed')
  ),
  discord_message_id TEXT,
  http_status INTEGER,
  error_summary TEXT,
  triggered_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes for FK scans, daily cap counting, and strict event deduplication
CREATE INDEX IF NOT EXISTS idx_discord_routes_enabled_mode
  ON public.discord_routes (enabled, delivery_mode);

CREATE INDEX IF NOT EXISTS idx_discord_dispatches_route_created
  ON public.discord_dispatches (route_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_discord_dispatches_triggered_by
  ON public.discord_dispatches (triggered_by)
  WHERE triggered_by IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_discord_dispatches_dedupe_post
  ON public.discord_dispatches (route_id, dedupe_key)
  WHERE delivery_action = 'post';

-- RLS: Strictly Architect / Admin only; zero access for anon or unapproved members
ALTER TABLE public.discord_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discord_dispatches ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.discord_routes FROM anon;
REVOKE ALL ON TABLE public.discord_dispatches FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.discord_routes TO authenticated;
GRANT SELECT ON public.discord_dispatches TO authenticated;

DROP POLICY IF EXISTS "discord_routes_architect_select" ON public.discord_routes;
CREATE POLICY "discord_routes_architect_select"
  ON public.discord_routes FOR SELECT TO authenticated
  USING (public.is_ytec_architect());

DROP POLICY IF EXISTS "discord_routes_architect_insert" ON public.discord_routes;
CREATE POLICY "discord_routes_architect_insert"
  ON public.discord_routes FOR INSERT TO authenticated
  WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "discord_routes_architect_update" ON public.discord_routes;
CREATE POLICY "discord_routes_architect_update"
  ON public.discord_routes FOR UPDATE TO authenticated
  USING (public.is_ytec_architect())
  WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "discord_routes_architect_delete" ON public.discord_routes;
CREATE POLICY "discord_routes_architect_delete"
  ON public.discord_routes FOR DELETE TO authenticated
  USING (public.is_ytec_architect());

DROP POLICY IF EXISTS "discord_dispatches_architect_select" ON public.discord_dispatches;
CREATE POLICY "discord_dispatches_architect_select"
  ON public.discord_dispatches FOR SELECT TO authenticated
  USING (public.is_ytec_architect());

-- Seed 3 disabled-by-default canonical YTEC route templates (secrets configured server-side)
INSERT INTO public.discord_routes (
  slug, label, audience, feed_kind, delivery_mode, language, webhook_secret_name,
  min_interval_seconds, max_posts_per_24h, enabled
)
VALUES
  ('ytec-galnet', 'GalNet News Feed (#galnet-news)', 'public_partner', 'galnet', 'event', 'en-GB', 'DISCORD_WEBHOOK_GALNET', 0, 12, false),
  ('ytec-hauling-board', 'Trailblazers Live Hauling Board (#trailblazers-ops)', 'ytec_internal', 'hauling_board', 'live_board', 'en-GB', 'DISCORD_WEBHOOK_HAULING', 900, 48, false),
  ('ytec-ops-digest', 'YTEC Daily Ops Digest (#ytec-daily-brief)', 'ytec_internal', 'bgs_digest', 'digest', 'en-GB', 'DISCORD_WEBHOOK_OPS_DIGEST', 3600, 4, false)
ON CONFLICT (slug) DO NOTHING;
