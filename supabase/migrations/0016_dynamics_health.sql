-- Sprint 17: more Garmin data.
-- 1. daily_health gets the rest of Garmin's daily summary and sleep as columns
--    (steps, calories, intensity minutes, Body Battery, respiration, pulse ox,
--    min/max HR, sleep stages, naps, breathing rate and stress in sleep), plus
--    room for body composition and skin temperature. Backfilled from the JSON
--    already stored; src/engine/metrics/health-ext.ts reads the same paths.
-- 2. activity_dynamics: running, cycling and swim dynamics per activity, from
--    Garmin's summary for every activity and from the .FIT file where there is
--    one (lap by lap, drift, balance). Summary values backfilled here; the
--    .FIT part by the sync and `npm run dynamics`.

alter table public.daily_health
  add column steps int,
  add column floors int,
  add column active_kcal int,
  add column resting_kcal int,
  add column total_kcal int,
  add column im_moderate int,
  add column im_vigorous int,
  add column bb_charged int,
  add column bb_drained int,
  add column bb_max int,
  add column bb_min int,
  add column resp_avg numeric,
  add column spo2_avg numeric,
  add column hr_min int,
  add column hr_max int,
  add column deep_s int,
  add column light_s int,
  add column rem_s int,
  add column awake_s int,
  add column nap_s int,
  add column resp_sleep numeric,
  add column resp_sleep_low numeric,
  add column sleep_stress numeric,
  add column weight_kg numeric,
  add column body_fat_pct numeric,
  add column skin_temp_delta numeric;

create or replace function pg_temp.jnum(v jsonb) returns numeric language sql immutable as $$
  select case when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric end
$$;

update public.daily_health h set
  steps        = round(pg_temp.jnum(raw #> '{summary,movement,steps,value}')),
  floors       = round(pg_temp.jnum(raw #> '{summary,movement,floorsAscended,value}')),
  active_kcal  = round(pg_temp.jnum(raw #> '{summary,calories,burnedActive}')),
  resting_kcal = round(pg_temp.jnum(raw #> '{summary,calories,burnedResting}')),
  total_kcal   = round(pg_temp.jnum(raw #> '{summary,calories,burnedTotal}')),
  im_moderate  = round(pg_temp.jnum(raw #> '{summary,intensityMinutes,moderate}')),
  im_vigorous  = round(pg_temp.jnum(raw #> '{summary,intensityMinutes,vigorous}')),
  bb_charged   = round(pg_temp.jnum(raw #> '{summary,bodyBattery,chargedValue}')),
  bb_drained   = round(pg_temp.jnum(raw #> '{summary,bodyBattery,drainedValue}')),
  bb_max       = round(pg_temp.jnum(raw #> '{summary,bodyBattery,maxValue}')),
  bb_min       = round(pg_temp.jnum(raw #> '{summary,bodyBattery,minValue}')),
  resp_avg     = pg_temp.jnum(raw #> '{summary,respiration,avgValue}'),
  spo2_avg     = pg_temp.jnum(raw #> '{summary,pulseOx,avgValue}'),
  hr_min       = round(pg_temp.jnum(raw #> '{summary,heartRate,minValue}')),
  hr_max       = round(pg_temp.jnum(raw #> '{summary,heartRate,maxValue}')),
  deep_s       = round(pg_temp.jnum(coalesce(raw #> '{sleep,dailySleepDTO,deepSleepSeconds}', raw #> '{sleep,deepSleepSeconds}'))),
  light_s      = round(pg_temp.jnum(coalesce(raw #> '{sleep,dailySleepDTO,lightSleepSeconds}', raw #> '{sleep,lightSleepSeconds}'))),
  rem_s        = round(pg_temp.jnum(coalesce(raw #> '{sleep,dailySleepDTO,remSleepSeconds}', raw #> '{sleep,remSleepSeconds}'))),
  awake_s      = round(pg_temp.jnum(coalesce(raw #> '{sleep,dailySleepDTO,awakeSleepSeconds}', raw #> '{sleep,awakeSleepSeconds}'))),
  nap_s        = round(pg_temp.jnum(coalesce(raw #> '{sleep,dailySleepDTO,napTimeSeconds}', raw #> '{sleep,napTimeSeconds}'))),
  resp_sleep   = pg_temp.jnum(coalesce(raw #> '{sleep,dailySleepDTO,averageRespirationValue}', raw #> '{sleep,averageRespirationValue}')),
  resp_sleep_low = pg_temp.jnum(coalesce(raw #> '{sleep,dailySleepDTO,lowestRespirationValue}', raw #> '{sleep,lowestRespirationValue}')),
  sleep_stress = pg_temp.jnum(coalesce(raw #> '{sleep,dailySleepDTO,avgSleepStress}', raw #> '{sleep,avgSleepStress}'));

create table public.activity_dynamics (
  activity_id bigint primary key references public.activities (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null check (source in ('summary', 'fit')),
  cadence_spm numeric,
  gct_ms numeric,
  gct_balance_pct numeric,
  vo_cm numeric,
  vratio_pct numeric,
  stride_m numeric,
  power_w numeric,
  np_w numeric,
  bike_cadence_rpm numeric,
  lr_balance_pct numeric,
  te_aerobic numeric,
  te_anaerobic numeric,
  te_label text,
  resp_avg numeric,
  temp_avg_c numeric,
  swolf numeric,
  strokes_per_len numeric,
  pool_m numeric,
  lengths int,
  drift jsonb,
  laps jsonb,
  computed_at timestamptz not null default now()
);
create index activity_dynamics_user on public.activity_dynamics (user_id);
alter table public.activity_dynamics enable row level security;
create policy "own rows" on public.activity_dynamics for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Zero means "not measured" in Garmin's summaries, as in dynamicsFromSummary.
create or replace function pg_temp.jpos(v jsonb) returns numeric language sql immutable as $$
  select nullif(pg_temp.jnum(v), 0)
$$;

insert into public.activity_dynamics (activity_id, user_id, source, cadence_spm, gct_ms, vo_cm, vratio_pct, stride_m, power_w, np_w, bike_cadence_rpm,
  te_aerobic, te_anaerobic, te_label, resp_avg, swolf, strokes_per_len, pool_m, lengths)
select a.id, a.user_id, 'summary',
  round(pg_temp.jpos(a.raw -> 'averageRunningCadenceInStepsPerMinute'), 1),
  round(pg_temp.jpos(a.raw -> 'avgGroundContactTime'), 1),
  round(pg_temp.jpos(a.raw -> 'avgVerticalOscillation'), 2),
  round(pg_temp.jpos(a.raw -> 'avgVerticalRatio'), 2),
  round(pg_temp.jpos(a.raw -> 'avgStrideLength') / 100, 2),
  round(pg_temp.jpos(a.raw -> 'avgPower'), 1),
  round(pg_temp.jpos(a.raw -> 'normPower'), 1),
  round(pg_temp.jpos(a.raw -> 'averageBikingCadenceInRevPerMinute'), 1),
  round(pg_temp.jpos(a.raw -> 'aerobicTrainingEffect'), 1),
  round(pg_temp.jpos(a.raw -> 'anaerobicTrainingEffect'), 1),
  case when jsonb_typeof(a.raw -> 'trainingEffectLabel') = 'string' then a.raw ->> 'trainingEffectLabel' end,
  round(pg_temp.jpos(a.raw -> 'avgRespirationRate'), 1),
  round(pg_temp.jpos(a.raw -> 'averageSwolf'), 1),
  round(pg_temp.jpos(a.raw -> 'avgStrokes'), 1),
  round(pg_temp.jpos(a.raw -> 'poolLength') / 100, 1),
  pg_temp.jpos(a.raw -> 'activeLengths')::int
from public.activities a
where a.raw is not null and a.raw <> '{}'::jsonb
on conflict (activity_id) do nothing;
