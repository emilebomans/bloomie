-- Sprint 21: Claude API spending and workouts pushed to the watch.

-- What the calls cost, so the monthly cap can hold. Free models stay at 0.
alter table public.provider_usage add column if not exists cost_usd numeric(12, 6) not null default 0;

-- Adds to the day's counts in one statement: two calls at once can't lose one.
create or replace function public.add_provider_usage(p_user uuid, p_day date, p_provider text, p_tokens int, p_cost numeric)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.provider_usage as u (user_id, day, provider, requests, tokens, cost_usd)
  values (coalesce(p_user, auth.uid()), p_day, p_provider, 1, p_tokens, p_cost)
  on conflict (user_id, day, provider)
  do update set requests = u.requests + 1, tokens = u.tokens + excluded.tokens, cost_usd = u.cost_usd + excluded.cost_usd;
$$;
revoke execute on function public.add_provider_usage(uuid, date, text, int, numeric) from public, anon;
grant execute on function public.add_provider_usage(uuid, date, text, int, numeric) to authenticated, service_role;

-- One row per planned session sent to intervals.icu (and from there to Garmin).
create table public.workout_pushes (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id bigint references public.plan_sessions (id) on delete set null,
  external_id text not null,
  date date not null,
  title text,
  hash text not null,
  status text not null default 'active' check (status in ('active', 'removed')),
  warnings text[] not null default '{}',
  pushed_at timestamptz not null default now(),
  unique (user_id, external_id)
);
create index workout_pushes_session on public.workout_pushes (session_id);
alter table public.workout_pushes enable row level security;
create policy "own rows" on public.workout_pushes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
