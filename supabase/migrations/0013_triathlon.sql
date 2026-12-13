-- Sprint 14: triathlon. Events know what kind of race they are; bricks found
-- in your history are kept with their off-the-bike cost; the season queue
-- lists the A races a season is built from.

alter table public.events
  add column kind text not null default 'run' check (kind in ('run', 'tri_sprint', 'tri_olympic', 'tri_70_3', 'tri_ironman'));

create table public.brick_groups (
  run_activity_id bigint primary key references public.activities (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bike_activity_id bigint not null references public.activities (id) on delete cascade,
  date date not null,
  gap_min int not null,
  cost_pct numeric,             -- how much slower than fresh runs at the same HR, %
  found_at timestamptz not null default now()
);

create table public.season_queue (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_id bigint not null references public.events (id) on delete cascade,
  template text not null,
  plan_id bigint references public.plans (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, event_id)
);

alter table public.brick_groups enable row level security;
alter table public.season_queue enable row level security;
create policy "own rows" on public.brick_groups for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.season_queue for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
