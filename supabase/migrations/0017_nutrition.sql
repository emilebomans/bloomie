-- Sprint 18: Nutrition. Settings (weight, budgets, locations, foods to
-- avoid) live in public.settings under the key 'nutrition'.

-- One tap per meal: ate the suggestion, something else, or skipped.
create table public.meal_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  slot text not null check (slot in ('breakfast', 'lunch', 'snack', 'dinner', 'during')),
  choice text not null check (choice in ('suggested', 'other', 'skipped')),
  dish_key text,
  place_id text,
  place_name text,
  carbs_g numeric check (carbs_g between 0 and 600),
  note text check (length(note) <= 500),
  created_at timestamptz not null default now()
);
create index meal_logs_date on public.meal_logs (user_id, date);

-- Places you liked, with what you usually order there.
create table public.saved_places (
  place_id text not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  address text,
  lat numeric,
  lon numeric,
  price_level text,
  dishes text[] not null default '{}',
  usual_price numeric,
  times_used int not null default 0,
  last_used date,
  created_at timestamptz not null default now(),
  primary key (user_id, place_id)
);

-- Google Places answers, one per location (~100 m), query and day, so a day's
-- browsing costs a handful of calls. Also the count for the daily cap.
create table public.places_cache (
  key text not null,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
create index places_cache_date on public.places_cache (user_id, date);

alter table public.meal_logs enable row level security;
alter table public.saved_places enable row level security;
alter table public.places_cache enable row level security;
create policy "own rows" on public.meal_logs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.saved_places for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own rows" on public.places_cache for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
