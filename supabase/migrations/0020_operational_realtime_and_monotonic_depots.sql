-- =============================================================================
-- Migration 0020: Operational Realtime Publications + Monotonic Depot Merge Guard
-- =============================================================================
-- 1. Publishes shared operational tables to `supabase_realtime` so plans,
--    depots, carriers, hauler claims, managed systems, regions, and roleplay
--    records propagate live across desktop and laptop clients.
-- 2. Installs a server-side BEFORE UPDATE trigger on `public.hip88323_depots`
--    that merges `complete`, `progress`, and per-commodity `provided` counts
--    monotonically so clock skew or concurrent haulers can never roll depot
--    progress backward.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.merge_depot_resources_monotonic(
  old_resources jsonb,
  new_resources jsonb
) RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  res_map jsonb := '{}'::jsonb;
  item jsonb;
  k text;
  existing jsonb;
  old_prov bigint;
  new_prov bigint;
  old_req bigint;
  new_req bigint;
  merged jsonb := '[]'::jsonb;
BEGIN
  IF old_resources IS NULL OR jsonb_typeof(old_resources) <> 'array' THEN
    RETURN COALESCE(new_resources, '[]'::jsonb);
  END IF;
  IF new_resources IS NULL OR jsonb_typeof(new_resources) <> 'array' THEN
    RETURN old_resources;
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(old_resources)
  LOOP
    k := lower(coalesce(item->>'name', item->>'symbol', ''));
    IF k <> '' THEN
      res_map := jsonb_set(res_map, ARRAY[k], item, true);
    END IF;
  END LOOP;

  FOR item IN SELECT value FROM jsonb_array_elements(new_resources)
  LOOP
    k := lower(coalesce(item->>'name', item->>'symbol', ''));
    IF k = '' THEN
      CONTINUE;
    END IF;
    existing := res_map->k;
    IF existing IS NULL THEN
      res_map := jsonb_set(res_map, ARRAY[k], item, true);
    ELSE
      old_prov := coalesce((existing->>'provided')::bigint, 0);
      new_prov := coalesce((item->>'provided')::bigint, 0);
      old_req := coalesce((existing->>'required')::bigint, 0);
      new_req := coalesce((item->>'required')::bigint, 0);
      res_map := jsonb_set(
        res_map,
        ARRAY[k],
        item
          || jsonb_build_object(
               'provided', GREATEST(old_prov, new_prov),
               'required', GREATEST(old_req, new_req)
             ),
        true
      );
    END IF;
  END LOOP;

  SELECT coalesce(jsonb_agg(value ORDER BY key), '[]'::jsonb)
  INTO merged
  FROM jsonb_each(res_map);

  RETURN merged;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_hip88323_depots_monotonic()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.complete := COALESCE(OLD.complete, false) OR COALESCE(NEW.complete, false);
  NEW.failed := COALESCE(OLD.failed, false) OR COALESCE(NEW.failed, false);
  NEW.progress := GREATEST(COALESCE(OLD.progress, 0.0), COALESCE(NEW.progress, 0.0));
  IF NEW.complete THEN
    NEW.progress := GREATEST(NEW.progress, 1.0);
  END IF;
  NEW.resources_json := public.merge_depot_resources_monotonic(OLD.resources_json, NEW.resources_json);
  NEW.updated_at := GREATEST(OLD.updated_at, COALESCE(NEW.updated_at, now()));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_hip88323_depots_monotonic ON public.hip88323_depots;
CREATE TRIGGER trg_hip88323_depots_monotonic
BEFORE UPDATE ON public.hip88323_depots
FOR EACH ROW
EXECUTE FUNCTION public.guard_hip88323_depots_monotonic();

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'hip88323_depots',
    'hip88323_plans',
    'hip88323_carriers',
    'hip88323_hauler_claims',
    'managed_systems',
    'colony_regions',
    'ytec_squadron_initiatives',
    'ytec_flight_logs',
    'ytec_squadron_events'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;
