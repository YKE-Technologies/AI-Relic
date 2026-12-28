-- YKE Technologies (YTEC) — Operational Colony Regions & Controlled Empire Metadata (0011)
-- Stores 15 LY spatial region clusters (with Architect-customizable names/colors) and enriches
-- public.managed_systems with control status, population, economy, region link, and hydration state.

CREATE TABLE IF NOT EXISTS public.colony_regions (
    id TEXT PRIMARY KEY,
    squadron_id TEXT NOT NULL DEFAULT 'ytec' REFERENCES public.squadrons(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color_hex TEXT NOT NULL DEFAULT '#3B9EFF',
    anchor_system_name TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    is_custom BOOLEAN NOT NULL DEFAULT false,
    sort_order INTEGER NOT NULL DEFAULT 10,
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.colony_regions (
    id, squadron_id, name, color_hex, anchor_system_name, description, is_custom, sort_order
)
VALUES (
    'hip-88323-frontier',
    'ytec',
    'HIP 88323 Frontier',
    '#3B9EFF',
    'HIP 88323',
    'Primary YKE Technologies Trailblazers colony cluster anchored on HIP 88323 and neighboring XPA operations.',
    false,
    0
)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.managed_systems
    ADD COLUMN IF NOT EXISTS region_id TEXT,
    ADD COLUMN IF NOT EXISTS control_status TEXT NOT NULL DEFAULT 'controlled',
    ADD COLUMN IF NOT EXISTS population BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS primary_economy TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS hydrated BOOLEAN NOT NULL DEFAULT false;

UPDATE public.managed_systems
SET region_id = 'hip-88323-frontier', hydrated = true
WHERE system_address = 560182888811 AND region_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_managed_systems_region
    ON public.managed_systems (region_id);

ALTER TABLE public.colony_regions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "colony_regions_select_approved" ON public.colony_regions;
CREATE POLICY "colony_regions_select_approved"
ON public.colony_regions FOR SELECT
TO authenticated
USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "colony_regions_write_architect" ON public.colony_regions;
CREATE POLICY "colony_regions_write_architect"
ON public.colony_regions FOR ALL
TO authenticated
USING (public.is_ytec_architect())
WITH CHECK (public.is_ytec_architect());
