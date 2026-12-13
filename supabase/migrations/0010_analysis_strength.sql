-- Sprint 11: activity analysis and strength. Each activity's analysis
-- (intervals graded rep by rep, decoupling, grade-adjusted pace, W′ balance,
-- planned against actual time by band) is stored as one JSON object; strength
-- sets get their own rows so progress per lift can be queried; every activity
-- gets a title, a short summary and a note.

create table public.activity_analysis (
  activity_id bigint primary key references public.activities (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  version int not null,
  plan_session_id bigint references public.plan_sessions (id) on delete set null,
  result jsonb not null,
  computed_at timestamptz not null default now()
);

-- Exercises you've used, with the Garmin category they map to.
create table public.exercises (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  category text,
  muscle text,
  custom boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index exercises_name on public.exercises (user_id, lower(name));

create table public.strength_sets (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  activity_id bigint not null references public.activities (id) on delete cascade,
  set_order int not null,
  exercise text not null,
  category text,
  reps int check (reps between 0 and 500),
  kg numeric check (kg between 0 and 600),
  duration_s numeric,
  kind text not null default 'active' check (kind in ('active', 'rest')),
  source text not null default 'you' check (source in ('watch', 'you')),
  created_at timestamptz not null default now(),
  unique (activity_id, set_order)
);
create index strength_sets_user on public.strength_sets (user_id, activity_id);

create table public.activity_summaries (
  activity_id bigint primary key references public.activities (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  summary text not null,
  note text,
  model text not null,             -- 'template', or the model that wrote it
  fact_hash text not null,         -- the fact sheet it was written from
  rejected jsonb,                  -- a model answer that failed the number check, kept for tuning
  created_at timestamptz not null default now()
);

alter table public.activity_analysis enable row level security;
alter table public.exercises enable row level security;
alter table public.strength_sets enable row level security;
alter table public.activity_summaries enable row level security;
create policy "own rows" on public.activity_analysis for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.exercises for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.strength_sets for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.activity_summaries for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
