-- Sprint 4: Insights. Gap checks are computed on the fly from existing data,
-- so only what you tell Bloomie is stored: responses to cards and experiments.

-- One row per answer. The latest row per insight_key is the current one; older
-- rows stay as history (how often a card was put off, past constraints).
create table public.insight_responses (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  insight_key text not null,                  -- e.g. 'sleep.duration'
  response text not null check (response in ('will_do', 'not_now', 'not_relevant', 'did_it')),
  constraints text[] not null default '{}',   -- constraint keys offered on the card
  note text,
  severity int check (severity between 1 and 3),  -- severity when answered
  metric_value numeric,                       -- the card's metric when answered, for the outcome check
  responded_on date not null,
  created_at timestamptz not null default now()
);
create index insight_responses_user_key on public.insight_responses (user_id, insight_key, created_at desc);

-- Two-week n-of-1 tests: the change against the two weeks before it.
create table public.experiments (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  template text not null,                     -- 'sleep75', 'caffeine', 'easy_cap', 'custom'
  title text not null,
  intervention text,
  start_date date not null,
  end_date date not null check (end_date > start_date),
  metrics text[] not null,                    -- 'sleep_h', 'hrv', 'rhr', 'stress', 'sleep_mid'
  status text not null default 'running' check (status in ('running', 'done', 'stopped')),
  notes text,
  created_at timestamptz not null default now()
);
create index experiments_user_start on public.experiments (user_id, start_date desc);

alter table public.insight_responses enable row level security;
alter table public.experiments enable row level security;
create policy "own rows" on public.insight_responses for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.experiments for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
