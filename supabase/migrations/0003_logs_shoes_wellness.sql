-- Sprint 2: post-workout log, shoes, and the manual wellness fields.

create table public.shoes (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  start_km numeric not null default 0,      -- distance already on the shoe when added
  retired boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.workout_logs (
  activity_id bigint primary key references public.activities (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  feel int check (feel between 1 and 5),     -- 1 very weak .. 5 very strong
  rpe int check (rpe between 1 and 10),
  comments text,
  private_notes text,
  tags text[] not null default '{}',
  shoe_id bigint references public.shoes (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Manual wellness on 1-5 scales, labelled at both ends in the app: sleep_quality and mood 5 = best; fatigue, soreness and stress 5 = worst.
alter table public.daily_log
  add column sleep_quality int check (sleep_quality between 1 and 5),
  add column fatigue int check (fatigue between 1 and 5),
  add column soreness int check (soreness between 1 and 5),
  add column stress int check (stress between 1 and 5),
  add column mood int check (mood between 1 and 5),
  add column weight_kg numeric check (weight_kg between 30 and 200);

alter table public.shoes enable row level security;
alter table public.workout_logs enable row level security;
create policy "own rows" on public.shoes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.workout_logs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
