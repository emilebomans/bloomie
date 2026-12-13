-- Sprint 15: workouts added by hand from the Calendar.
-- A manual activity has a negative garmin_id (never a Garmin id, so the sync
-- never touches it) and source = 'manual'. Its RPE, feel and notes go in
-- workout_logs like any other activity's.
alter table public.activities
  add column if not exists source text not null default 'garmin' check (source in ('garmin', 'manual'));

create index if not exists activities_manual on public.activities (user_id, local_date) where source = 'manual';

-- Data export (Settings → System → Export): a private bucket, one folder per
-- user. Each export is a zip served through a signed link that expires.
insert into storage.buckets (id, name, public)
values ('exports', 'exports', false)
on conflict (id) do nothing;

create policy "read own exports" on storage.objects
  for select to authenticated
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "write own exports" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'exports' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "delete own exports" on storage.objects
  for delete to authenticated
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = auth.uid()::text);
