-- Sprint 9: multi-sport metrics. A load method per activity (with an
-- override), thresholds for bike and swim, fitness per sport, and Garmin's
-- VO2max readings. Running thresholds stay in `zones`.

-- The load method can now be power TSS, swim sTSS or session RPE.
alter table public.activities drop constraint if exists activities_tss_method_check;
alter table public.activities add constraint activities_tss_method_check
  check (tss_method in ('rTSS', 'TSS', 'sTSS', 'hrTSS', 'sRPE', 'none'));
alter table public.activities
  add column load_override text check (load_override in ('rTSS', 'TSS', 'sTSS', 'hrTSS', 'sRPE', 'none')),
  add column intensity_factor numeric,
  add column normalized_power numeric;

-- Bike and swim thresholds, one row per change, like zones.
create table public.sport_profiles (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  sport text not null check (sport in ('bike', 'swim')),
  valid_from date not null,
  lthr int check (lthr between 80 and 220),
  ftp_w int check (ftp_w between 50 and 600),
  css_s_per_100m numeric check (css_s_per_100m between 50 and 300),
  source text not null default 'you' check (source in ('you', 'estimate')),
  notes text,
  created_at timestamptz not null default now(),
  unique (user_id, sport, valid_from)
);

-- Fitness, fatigue and form per sport family. daily_load stays the combined line.
create table public.daily_load_by_sport (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  family text not null,
  date date not null,
  tss numeric not null default 0,
  ctl numeric not null,
  atl numeric not null,
  tsb numeric not null,
  ramp7 numeric,
  primary key (user_id, family, date)
);

-- Garmin's VO2max estimate, one reading per day and sport.
create table public.vo2max_readings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  sport text not null check (sport in ('run', 'bike')),
  value numeric not null check (value between 10 and 100),
  source text not null default 'garmin',
  primary key (user_id, date, sport, source)
);

alter table public.sport_profiles enable row level security;
alter table public.daily_load_by_sport enable row level security;
alter table public.vo2max_readings enable row level security;
create policy "own rows" on public.sport_profiles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.daily_load_by_sport for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.vo2max_readings for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
