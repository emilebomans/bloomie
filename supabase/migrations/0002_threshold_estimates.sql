-- Rolling threshold estimates from training data (docs/threshold-estimation.md).

-- Per-run effort profile from the .FIT records: best efforts per duration and
-- steady 5-minute HR-speed segments. Small JSON, computed once per run.
create table public.activity_profiles (
  activity_id bigint primary key references public.activities (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  local_date date not null,
  sport text not null,
  best jsonb not null default '{}'::jsonb,       -- {"300": {"d": metres, "hr": bpm, "g": grade}, ...}
  segments jsonb not null default '[]'::jsonb,   -- [{"t": s, "v": m/s, "hr": bpm, "g": grade}, ...]
  computed_at timestamptz not null default now()
);
create index activity_profiles_user_date on public.activity_profiles (user_id, local_date);

-- One estimate per day it was computed. Never changes zones by itself.
create table public.threshold_estimates (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  quality text not null check (quality in ('good', 'low', 'none')),
  cs_mps numeric,
  d_prime_m numeric,
  cs_se_pct numeric,
  lt2_mps numeric,          -- threshold (MLSS) speed
  lt1_mps numeric,          -- easy ceiling
  lthr numeric,             -- HR at lt2 speed
  lt1_hr numeric,           -- HR at lt1 speed
  hr_at_12kmh numeric,      -- fitness marker
  vo2max numeric,
  vo2max_lt2_mps numeric,   -- cross-check from Garmin VO2max
  details jsonb not null default '{}'::jsonb,
  computed_at timestamptz not null default now(),
  primary key (user_id, date)
);

alter table public.activity_profiles enable row level security;
alter table public.threshold_estimates enable row level security;
create policy "own rows" on public.activity_profiles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.threshold_estimates for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
