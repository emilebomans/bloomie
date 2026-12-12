-- Sprint 10: readiness and check-in. The morning check-in writes daily_log
-- (now with a body map); the weather forecast and each day's readiness score
-- are stored.

alter table public.daily_log
  add column body_map jsonb not null default '[]'::jsonb,   -- [{ part, side, severity 1-5, trend }]
  add column checked_in_at timestamptz;

-- The forecast for your usual training hour, and the pace slowdown it gives.
create table public.weather_daily (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  hour int not null check (hour between 0 and 23),
  temp_c numeric not null,
  dew_point_c numeric not null,
  slowdown_pct numeric not null default 0,
  place text,
  fetched_at timestamptz not null default now(),
  primary key (user_id, date)
);

-- Readiness v2, one row a day, with each part's contribution.
create table public.readiness_daily (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  score int not null check (score between 0 and 100),
  color text not null check (color in ('green', 'amber', 'red')),
  parts jsonb not null default '[]'::jsonb,
  checked_in boolean not null default false,
  built_at timestamptz not null default now(),
  primary key (user_id, date)
);

alter table public.weather_daily enable row level security;
alter table public.readiness_daily enable row level security;
create policy "own rows" on public.weather_daily for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.readiness_daily for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
