-- YKE Technologies (YTEC) — Squadron Charter & Associated Minor Factions Registry (0008)
-- Enables a single registered Squadron to oversee 2-4+ minor factions (primary, secondary,
-- allied, watch) integrated directly with public.ytec_members accounts and RLS.

CREATE TABLE IF NOT EXISTS public.squadrons (
    id TEXT PRIMARY KEY,
    tag TEXT NOT NULL,
    name TEXT NOT NULL,
    home_system_address BIGINT NOT NULL DEFAULT 560182888811,
    home_system_name TEXT NOT NULL DEFAULT 'HIP 88323',
    allegiance TEXT NOT NULL DEFAULT 'Independent',
    description TEXT NOT NULL DEFAULT '',
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.squadron_factions (
    id TEXT PRIMARY KEY,
    squadron_id TEXT NOT NULL REFERENCES public.squadrons(id) ON DELETE CASCADE,
    faction_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'secondary'
        CHECK (role IN ('primary', 'secondary', 'allied', 'watch')),
    accent_hex TEXT NOT NULL DEFAULT '#4FB39A',
    notes TEXT NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT true,
    sort_order INTEGER NOT NULL DEFAULT 10,
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (squadron_id, faction_name)
);

-- Link user accounts in ytec_members to their registered Squadron
ALTER TABLE public.ytec_members
    ADD COLUMN IF NOT EXISTS squadron_id TEXT NOT NULL DEFAULT 'ytec';

-- Seed YKE Technologies [YTEC] and its primary + secondary minor factions
INSERT INTO public.squadrons (
    id, tag, name, home_system_address, home_system_name, allegiance, description
)
VALUES (
    'ytec',
    'YTEC',
    'YKE Technologies',
    560182888811,
    'HIP 88323',
    'Independent',
    'Independent, Alliance-leaning Cooperative Corporate squadron stewarding HIP 88323 and allied Trailblazers colonies.'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.squadron_factions (
    id, squadron_id, faction_name, role, accent_hex, notes, is_active, sort_order
)
VALUES
    (
        'ytec-primary',
        'ytec',
        'YKE Technologies',
        'primary',
        '#3B9EFF',
        'Primary squadron-affiliated minor faction anchored in HIP 88323.',
        true,
        0
    ),
    (
        'ytec-xpa',
        'ytec',
        'Xenological Protection Agency',
        'secondary',
        '#4FB39A',
        'Secondary overseen corporate faction; colonized neighboring HIP 88536 for xenological operations and regional roleplay.',
        true,
        1
    )
ON CONFLICT (id) DO NOTHING;

-- Enable Row-Level Security
ALTER TABLE public.squadrons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squadron_factions ENABLE ROW LEVEL SECURITY;

-- Read: any approved squadron member
DROP POLICY IF EXISTS "squadrons_select_approved" ON public.squadrons;
CREATE POLICY "squadrons_select_approved"
ON public.squadrons FOR SELECT
TO authenticated
USING (public.is_approved_ytec_member());

DROP POLICY IF EXISTS "squadron_factions_select_approved" ON public.squadron_factions;
CREATE POLICY "squadron_factions_select_approved"
ON public.squadron_factions FOR SELECT
TO authenticated
USING (public.is_approved_ytec_member());

-- Write: Architects only
DROP POLICY IF EXISTS "squadrons_write_architect" ON public.squadrons;
CREATE POLICY "squadrons_write_architect"
ON public.squadrons FOR ALL
TO authenticated
USING (public.is_ytec_architect())
WITH CHECK (public.is_ytec_architect());

DROP POLICY IF EXISTS "squadron_factions_write_architect" ON public.squadron_factions;
CREATE POLICY "squadron_factions_write_architect"
ON public.squadron_factions FOR ALL
TO authenticated
USING (public.is_ytec_architect())
WITH CHECK (public.is_ytec_architect());
