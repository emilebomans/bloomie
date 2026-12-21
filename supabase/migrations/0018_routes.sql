-- Sprint 19: Routes. Generated loops (kept for a day unless saved), imported
-- GPX files, and the route picked for a planned session. The line is stored
-- simplified (~8 m tolerance) as [lon, lat, elevation] points.

create table public.routes (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  sport text not null check (sport in ('road', 'gravel', 'mtb', 'run')),
  source text not null check (source in ('generated', 'gpx')),
  saved boolean not null default false,
  batch text,
  seed int,
  start_lat numeric,
  start_lon numeric,
  distance_m numeric not null,
  ascent_m numeric,
  descent_m numeric,
  nodes text[] not null default '{}',
  geometry jsonb not null,
  provider text,
  plan_session_id bigint references public.plan_sessions (id) on delete set null,
  created_at timestamptz not null default now()
);
create index routes_user on public.routes (user_id, saved, created_at desc);
create index routes_session on public.routes (plan_session_id) where plan_session_id is not null;

alter table public.routes enable row level security;
create policy "own rows" on public.routes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
