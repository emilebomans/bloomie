-- Sprint 12: plan compiler and adaptive engine. Progression levels per zone
-- (with every change and why), availability blocks the plan is rebuilt
-- around, the weekly re-plan with its diff, and the variant and level of each
-- planned session.

create table public.progression_levels (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  zone text not null check (zone in ('threshold', 'vo2', 'long')),
  level numeric not null check (level between 1 and 10),
  updated_on date not null,
  last_session_on date,
  reason text,
  primary key (user_id, zone)
);

create table public.level_history (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  zone text not null,
  from_level numeric,
  to_level numeric not null,
  reason text not null,
  activity_id bigint references public.activities (id) on delete set null,
  created_at timestamptz not null default now()
);
create index level_history_user on public.level_history (user_id, date desc);

create table public.availability_blocks (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  kind text not null check (kind in ('travel', 'illness', 'work')),
  missing text[] not null default '{}',   -- pool, bike, gym, run
  note text,
  version_id bigint references public.plan_versions (id) on delete set null,  -- the plan change it caused
  created_at timestamptz not null default now()
);

create table public.weekly_replans (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  week_start date not null,
  version_id bigint references public.plan_versions (id) on delete set null,
  lines jsonb not null default '[]'::jsonb,
  problems jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, week_start)
);

alter table public.plan_sessions
  add column variant text check (variant in ('productive', 'stretch', 'recovery', 'maintenance')),
  add column level numeric;

alter table public.progression_levels enable row level security;
alter table public.level_history enable row level security;
alter table public.availability_blocks enable row level security;
alter table public.weekly_replans enable row level security;
create policy "own rows" on public.progression_levels for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.level_history for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.availability_blocks for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.weekly_replans for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
