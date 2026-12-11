-- Sprint 5: planning. Events, goals, the annual training plan, and the plan
-- sessions (table from 0001) filled by plan templates and adjusted each
-- morning by the rules.

create table public.events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  date date not null,
  priority text not null default 'A' check (priority in ('A', 'B', 'C')),
  sport text not null default 'running',
  distance_m numeric check (distance_m > 0),
  goal_time_s int check (goal_time_s > 0),
  notes text,
  created_at timestamptz not null default now()
);
create index events_user_date on public.events (user_id, date);

-- A goal tracks one Insights measure (e.g. 'strength.frequency') against a
-- target, or is manual (measure_key null) and ticked off by hand.
create table public.goals (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  measure_key text,
  target numeric,
  direction text check (direction in ('higher', 'lower')),
  due_date date,
  status text not null default 'active' check (status in ('active', 'done', 'dropped')),
  notes text,
  created_at timestamptz not null default now()
);
create index goals_user on public.goals (user_id, status);

-- The annual training plan. weeks: [{ week_start, phase, hours, tss, focus }].
create table public.plans (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  template text not null,
  event_id bigint references public.events (id) on delete set null,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  settings jsonb not null default '{}'::jsonb,
  weeks jsonb not null default '[]'::jsonb,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now()
);
create index plans_user on public.plans (user_id, status);

alter table public.plan_sessions
  add column plan_id bigint references public.plans (id) on delete cascade,
  add column workout_key text,
  add column phase text,
  add column planned_duration_s int,
  add column planned_distance_m numeric,
  add column planned_tss numeric,
  add column original jsonb,          -- the session before the morning rules changed it
  add column adjusted_on date,        -- the day the rules last looked at it
  add column rule text;               -- which rule changed it
alter table public.plan_sessions drop constraint plan_sessions_session_type_check;
alter table public.plan_sessions add constraint plan_sessions_session_type_check
  check (session_type in ('easy', 'threshold', 'hard', 'long', 'strides', 'rest', 'cross', 'strength', 'core', 'race'));
create index plan_sessions_plan on public.plan_sessions (plan_id);

alter table public.events enable row level security;
alter table public.goals enable row level security;
alter table public.plans enable row level security;
create policy "own rows" on public.events for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.goals for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.plans for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
