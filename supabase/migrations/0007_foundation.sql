-- Sprint 8: foundation. An append-only event log, plan versions with diff and
-- undo, a daily snapshot of the athlete, and feature flags. See
-- docs/sprint-8-spec.md.

-- Every action from every part of the app. Never updated or deleted.
-- (The table called `events` holds races; this one is the activity log.)
create table public.athlete_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  type text not null,                 -- e.g. 'plan.changed', 'workout.logged', 'sync.run'
  source text not null check (source in ('you', 'rule', 'coach', 'sync')),
  entity text,                        -- e.g. 'plan_version', 'activity', 'insight'
  entity_id text,
  payload jsonb not null default '{}'::jsonb
);
create index athlete_events_user_at on public.athlete_events (user_id, at desc);
create index athlete_events_user_type on public.athlete_events (user_id, type, at desc);

-- One row per change to the plan. before/after hold the full rows of every
-- touched plan_sessions and plans row: { plan_sessions: [...], plans: [...] }.
create table public.plan_versions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  plan_id bigint references public.plans (id) on delete set null,
  at timestamptz not null default now(),
  source text not null check (source in ('you', 'rule', 'coach', 'sync')),
  summary text not null,
  reason text,
  diff jsonb not null,
  before jsonb not null,
  after jsonb not null,
  undoes bigint references public.plan_versions (id) on delete set null,
  undone_by bigint references public.plan_versions (id) on delete set null
);
create index plan_versions_user_at on public.plan_versions (user_id, at desc);

-- The daily snapshot every page, the coach and the summaries read.
create table public.athlete_state (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  state jsonb not null,
  engine_version int not null,
  built_at timestamptz not null default now(),
  primary key (user_id, date)
);

-- Feature flags and small settings.
create table public.settings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.athlete_events enable row level security;
alter table public.plan_versions enable row level security;
alter table public.athlete_state enable row level security;
alter table public.settings enable row level security;
-- The event log is append-only: read and add, no update or delete policy.
create policy "own rows read" on public.athlete_events for select to authenticated using (user_id = auth.uid());
create policy "own rows add" on public.athlete_events for insert to authenticated with check (user_id = auth.uid());
-- Versions: read, add, and mark as undone. No delete.
create policy "own rows read" on public.plan_versions for select to authenticated using (user_id = auth.uid());
create policy "own rows add" on public.plan_versions for insert to authenticated with check (user_id = auth.uid());
create policy "own rows mark" on public.plan_versions for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.athlete_state for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.settings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
