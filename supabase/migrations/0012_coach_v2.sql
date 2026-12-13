-- Sprint 13: coach v2 and the feedback loop. What the coach knows about you
-- (confirmed before it's used), its forecasts and how they turned out, the
-- notes it writes on Today, and the daily request count per free model.

create table public.memory_facts (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,                 -- stable, so a fact found again isn't suggested twice
  kind text not null check (kind in ('avoid', 'preference', 'constraint', 'response', 'calibration', 'goal', 'other')),
  text text not null check (length(text) between 1 and 300),
  source text not null check (source in ('you', 'coach', 'behaviour')),
  evidence text,
  data jsonb,                        -- e.g. {"avoid": {"weekday": 2, "slot": "pm"}}
  confirmed boolean not null default false,
  dismissed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (user_id, key)
);

create table public.forecasts (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null,                -- hrv_7d, ctl, ...
  made_on date not null,
  target_date date not null,
  predicted numeric not null,
  low numeric not null,
  high numeric not null,
  unit text,
  actual numeric,
  scored_on date,
  hit boolean,
  unique (user_id, kind, made_on, target_date)
);
create index forecasts_due on public.forecasts (user_id, target_date) where actual is null;

create table public.coach_notes (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  kind text not null check (kind in ('daily', 'weekly')),
  key text not null,
  text text not null,
  link text,
  dismissed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, date, kind)
);

create table public.provider_usage (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  provider text not null,
  requests int not null default 0,
  tokens int not null default 0,
  primary key (user_id, day, provider)
);

alter table public.memory_facts enable row level security;
alter table public.forecasts enable row level security;
alter table public.coach_notes enable row level security;
alter table public.provider_usage enable row level security;
create policy "own rows" on public.memory_facts for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.forecasts for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.coach_notes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.provider_usage for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
