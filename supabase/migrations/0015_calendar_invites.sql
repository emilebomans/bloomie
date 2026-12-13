-- Work calendar by meeting invites. Each planned session gets one invite
-- (one UID) sent to your work address; updates go out with a higher sequence,
-- removals as cancellations. Answers from Outlook (accept, decline, propose a
-- new time) come back by email and are logged in calendar_messages.

-- A session's clock time, local. Null = the default time for its slot.
alter table public.plan_sessions add column if not exists start_time time;

create table public.calendar_invites (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id bigint references public.plan_sessions (id) on delete set null,
  uid text not null unique,
  sequence integer not null default 0,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  start_at timestamptz not null,
  end_at timestamptz not null,
  parts jsonb not null default '{}'::jsonb,
  hash text not null,
  partstat text,
  last_sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index calendar_invites_session on public.calendar_invites (user_id, session_id) where session_id is not null;
create index calendar_invites_active on public.calendar_invites (user_id, status, start_at);

create table public.calendar_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider_id text unique,
  received_at timestamptz not null default now(),
  from_addr text,
  method text,
  uid text,
  partstat text,
  proposed_start timestamptz,
  proposed_end timestamptz,
  outcome text not null,
  detail jsonb not null default '{}'::jsonb
);
create index calendar_messages_user on public.calendar_messages (user_id, received_at desc);

alter table public.calendar_invites enable row level security;
alter table public.calendar_messages enable row level security;
create policy "own rows" on public.calendar_invites for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.calendar_messages for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
