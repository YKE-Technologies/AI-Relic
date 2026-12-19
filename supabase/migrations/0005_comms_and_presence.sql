-- Phase 8 (Social Stage 2): Private YTEC Squadron Comms, Per-Depot Threads & E2EE Direct Messages
-- Apply after 0004_timezone_and_depot_build_type.sql in your private YTEC Supabase SQL Editor.

create table if not exists public.hip88323_comms_messages (
  id text primary key,
  room_id text not null,
  room_kind text not null check (room_kind in ('channel', 'depot', 'dm')),
  sender_id uuid not null references auth.users (id) on delete cascade,
  sender_cmdr text not null,
  sender_handle text,
  recipient_id uuid references auth.users (id) on delete cascade,
  body_text text,
  ciphertext_b64 text,
  nonce_b64 text,
  sender_pubkey_b64 text,
  recipient_pubkey_b64 text,
  attachment_json jsonb,
  created_at timestamptz not null default now(),
  constraint hip88323_comms_dm_requires_ciphertext check (
    (room_kind = 'dm' and recipient_id is not null and ciphertext_b64 is not null and nonce_b64 is not null and body_text is null)
    or
    (room_kind in ('channel', 'depot') and body_text is not null)
  )
);

create index if not exists idx_hip88323_comms_room_created
  on public.hip88323_comms_messages (room_id, created_at desc);

alter table public.hip88323_comms_messages enable row level security;

-- Approved YTEC members can read squadron channels & depot threads;
-- E2EE DMs are strictly visible only to the sender and recipient.
drop policy if exists "comms_select_approved_or_dm_participant" on public.hip88323_comms_messages;
create policy "comms_select_approved_or_dm_participant"
on public.hip88323_comms_messages
for select
using (
  public.is_approved_ytec_member()
  and (
    room_kind in ('channel', 'depot')
    or (room_kind = 'dm' and (auth.uid() = sender_id or auth.uid() = recipient_id))
  )
);

-- Approved YTEC members can post under their own auth.uid()
drop policy if exists "comms_insert_own_approved" on public.hip88323_comms_messages;
create policy "comms_insert_own_approved"
on public.hip88323_comms_messages
for insert
with check (
  public.is_approved_ytec_member()
  and auth.uid() = sender_id
);

-- Senders or Architects can remove messages (Architects can moderate channels/depots; only sender deletes own DM)
drop policy if exists "comms_delete_own_or_architect" on public.hip88323_comms_messages;
create policy "comms_delete_own_or_architect"
on public.hip88323_comms_messages
for delete
using (
  public.is_approved_ytec_member()
  and (
    auth.uid() = sender_id
    or (room_kind in ('channel', 'depot') and public.is_ytec_architect())
  )
);
