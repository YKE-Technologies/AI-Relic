-- Phase 10A: Multi-Commander Live System Map Presence (HIP 88323)
-- Apply after 0005_comms_and_presence.sql in your private YTEC Supabase SQL Editor.

create table if not exists public.hip88323_pilot_presence (
  user_id uuid primary key references auth.users (id) on delete cascade,
  cmdr_name text not null,
  handle text,
  ship_type text,
  in_hip88323 boolean not null default true,
  mode text not null default 'offline',
  confidence text not null default 'sector_only',
  origin_body_id integer,
  origin_station_name text,
  dest_body_id integer,
  dest_name text,
  departed_at_utc double precision not null default 0,
  sco_active boolean not null default false,
  lat_lon_alt_json jsonb,
  pace_factor double precision not null default 1.0,
  updated_at timestamptz not null default now()
);

alter table public.hip88323_pilot_presence enable row level security;

drop policy if exists "presence_select_approved_ytec" on public.hip88323_pilot_presence;
create policy "presence_select_approved_ytec"
on public.hip88323_pilot_presence
for select
using (public.is_approved_ytec_member());

drop policy if exists "presence_upsert_own_approved" on public.hip88323_pilot_presence;
create policy "presence_upsert_own_approved"
on public.hip88323_pilot_presence
for all
using (public.is_approved_ytec_member() and auth.uid() = user_id)
with check (public.is_approved_ytec_member() and auth.uid() = user_id);
