-- Bloomie initial schema.
-- Run once in Supabase > SQL Editor (or with the Supabase CLI: supabase db push).
-- Every table carries user_id and row-level security, so the app only ever sees
-- the signed-in user's rows. The daily sync uses the service-role key, which
-- bypasses RLS and sets user_id explicitly.

-- ---------------------------------------------------------------------------
-- Zones and thresholds. A new row whenever a test or lactate data moves them.
-- ---------------------------------------------------------------------------
create table public.zones (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  valid_from date not null,
  lthr int not null check (lthr between 100 and 220),               -- LT2 heart rate, bpm
  resting_hr int not null check (resting_hr between 25 and 100),
  max_hr int check (max_hr between 120 and 230),
  lt1_hr int check (lt1_hr between 80 and 220),
  threshold_pace_s_per_km numeric check (threshold_pace_s_per_km between 150 and 600), -- LT2 pace
  ftp_w int check (ftp_w between 50 and 600),
  notes text,
  created_at timestamptz not null default now(),
  unique (user_id, valid_from)
);

-- ---------------------------------------------------------------------------
-- Activities from Garmin. raw keeps the full Garmin JSON so mappings can be
-- fixed later without fetching again.
-- ---------------------------------------------------------------------------
create table public.activities (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  garmin_id bigint not null,
  start_time timestamptz not null,
  local_date date not null,
  name text,
  sport text not null,
  duration_s numeric,
  moving_s numeric,
  distance_m numeric,
  avg_hr numeric,
  max_hr numeric,
  avg_speed_mps numeric,
  gap_speed_mps numeric,          -- grade-adjusted speed
  elevation_gain_m numeric,
  tss numeric,
  tss_method text check (tss_method in ('rTSS', 'hrTSS', 'none')),
  fit_path text,                  -- object path in the fit-files bucket
  raw jsonb not null,
  synced_at timestamptz not null default now(),
  unique (user_id, garmin_id)
);
create index activities_user_date on public.activities (user_id, local_date);

create table public.laps (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  activity_id bigint not null references public.activities (id) on delete cascade,
  lap_index int not null,
  start_time timestamptz,
  duration_s numeric,
  distance_m numeric,
  avg_hr numeric,
  max_hr numeric,
  avg_speed_mps numeric,
  intensity text,                 -- from the FIT file: active, rest, warmup, cooldown
  is_interval boolean,            -- set by Bloomie or by hand
  primary key (activity_id, lap_index)
);

-- ---------------------------------------------------------------------------
-- Daily health and computed load.
-- ---------------------------------------------------------------------------
create table public.daily_health (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  hrv_ms numeric,                 -- last-night average
  hrv_weekly_ms numeric,
  resting_hr numeric,
  sleep_h numeric,
  sleep_score numeric,
  stress_avg numeric,
  raw jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now(),
  primary key (user_id, date)
);

create table public.daily_load (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  tss numeric not null default 0,
  ctl numeric not null,
  atl numeric not null,
  tsb numeric not null,
  ramp7 numeric,
  primary key (user_id, date)
);

-- ---------------------------------------------------------------------------
-- What only you can log.
-- ---------------------------------------------------------------------------
create table public.lactate_readings (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  activity_id bigint references public.activities (id) on delete cascade,
  lap_index int,
  measured_at timestamptz not null default now(),
  mmol numeric not null check (mmol > 0 and mmol < 30),
  pace_s_per_km numeric,
  hr numeric,
  notes text
);
create index lactate_user_time on public.lactate_readings (user_id, measured_at);

create table public.daily_log (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  rpe int check (rpe between 1 and 10),
  work_load int check (work_load between 1 and 5),
  pain boolean not null default false,
  illness boolean not null default false,
  notes text,
  primary key (user_id, date)
);

-- ---------------------------------------------------------------------------
-- Coach: plan and chat (filled from sprint 3).
-- ---------------------------------------------------------------------------
create table public.plan_sessions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  slot text not null default 'single' check (slot in ('am', 'pm', 'single')),
  session_type text not null check (session_type in ('easy', 'threshold', 'hard', 'long', 'strides', 'rest', 'cross')),
  title text,
  structure jsonb not null default '{}'::jsonb,   -- warm-up, reps, targets, caps
  status text not null default 'planned' check (status in ('planned', 'done', 'skipped', 'moved')),
  reason text,                                    -- why the rules changed it
  created_by text not null default 'rules' check (created_by in ('rules', 'chat', 'user')),
  completed_activity_id bigint references public.activities (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index plan_user_date on public.plan_sessions (user_id, date);

create table public.chat_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  proposed_change jsonb
);

create table public.sync_runs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  summary jsonb
);

-- ---------------------------------------------------------------------------
-- Row-level security: each user sees and edits only their own rows.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'zones', 'activities', 'laps', 'daily_health', 'daily_load',
    'lactate_readings', 'daily_log', 'plan_sessions', 'chat_messages', 'sync_runs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      t
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Private storage for original .FIT files, one folder per user.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('fit-files', 'fit-files', false)
on conflict (id) do nothing;

create policy "read own fit files" on storage.objects
  for select to authenticated
  using (bucket_id = 'fit-files' and (storage.foldername(name))[1] = auth.uid()::text);
