-- YKE Technologies (YTEC) — Multi-System Managed Colonies Schema (0009)
-- Extends existing HIP 88323 cloud colony tables with `system_address` (backwards-compatible
-- default 560182888811) and adds `public.managed_systems` so all approved Squadron members
-- receive newly adopted systems (such as HIP 88536) automatically on sync.

CREATE TABLE IF NOT EXISTS public.managed_systems (
    system_address BIGINT PRIMARY KEY,
    squadron_id TEXT NOT NULL DEFAULT 'ytec' REFERENCES public.squadrons(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    x DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    y DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    z DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    overseen_faction TEXT NOT NULL DEFAULT '',
    is_home BOOLEAN NOT NULL DEFAULT false,
    body_count INTEGER NOT NULL DEFAULT 0,
    adopted_by TEXT,
    adopted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed Primary Home HIP 88323
INSERT INTO public.managed_systems (
    system_address, squadron_id, name, x, y, z, overseen_faction, is_home, body_count
)
VALUES (
    560182888811,
    'ytec',
    'HIP 88323',
    -253.4375,
    138.15625,
    47.375,
    'YKE Technologies',
    true,
    38
)
ON CONFLICT (system_address) DO NOTHING;

-- Backwards-compatible system_address scoping on existing colony tables
ALTER TABLE public.hip88323_plans
    ADD COLUMN IF NOT EXISTS system_address BIGINT NOT NULL DEFAULT 560182888811;

ALTER TABLE public.hip88323_depots
    ADD COLUMN IF NOT EXISTS system_address BIGINT NOT NULL DEFAULT 560182888811;

ALTER TABLE public.hip88323_notes
    ADD COLUMN IF NOT EXISTS system_address BIGINT NOT NULL DEFAULT 560182888811;

ALTER TABLE public.hip88323_bodies
    ADD COLUMN IF NOT EXISTS system_address BIGINT NOT NULL DEFAULT 560182888811;

CREATE INDEX IF NOT EXISTS idx_hip88323_plans_sys
    ON public.hip88323_plans (system_address);

CREATE INDEX IF NOT EXISTS idx_hip88323_depots_sys
    ON public.hip88323_depots (system_address);

CREATE INDEX IF NOT EXISTS idx_hip88323_notes_sys
    ON public.hip88323_notes (system_address);

-- Enable Row-Level Security on managed_systems
ALTER TABLE public.managed_systems ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "managed_systems_select_approved" ON public.managed_systems;
CREATE POLICY "managed_systems_select_approved"
ON public.managed_systems FOR SELECT
TO authenticated
USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "managed_systems_write_architect" ON public.managed_systems;
CREATE POLICY "managed_systems_write_architect"
ON public.managed_systems FOR ALL
TO authenticated
USING (public.is_ytec_architect())
WITH CHECK (public.is_ytec_architect());
