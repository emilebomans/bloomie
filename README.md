# Bloomie

Personal training dashboard and auto-coach on Garmin data, built around Norwegian-method threshold training.
This repo is sprint 1 of the MVP spec: the data pipe, the metrics engine and a first Today screen.

## What is in the box

| Path | What it does |
| --- | --- |
| `src/lib/garmin/client.ts` | Garmin Personal API: key to token exchange, activities, .FIT download, HRV, sleep, daily summaries |
| `src/lib/garmin/map.ts` | Turns Garmin JSON into database rows (raw JSON is always kept) |
| `src/lib/garmin/fit.ts` | Unzips the original file and reads laps from the .FIT |
| `src/engine/metrics/load.ts` | TSS (rTSS, hrTSS), fitness (CTL), fatigue (ATL), form (TSB), ramp rate |
| `src/engine/metrics/readiness.ts` | HRV against its 60-day band, resting HR against baseline, short sleep |
| `src/lib/sync.ts` | Pulls a date window from Garmin into Supabase and rebuilds daily load |
| `src/app/api/sync/route.ts` | Sync, called by Vercel Schedules through the day (times in `vercel.json`) |
| `src/app/page.tsx` | Today screen: readiness, load, latest sessions, "Sync now" |
| `src/app/login/` | Magic-link sign-in, limited to your email |
| `supabase/migrations/0001_init.sql` | All tables from the spec, row-level security, private bucket for .FIT files |
| `scripts/backfill.ts` | Loads your Garmin history, run from your own computer |

Stack: Next.js on Vercel, Supabase (Postgres, auth, storage), TypeScript only.

## Setup (about 45 minutes, once)

Use personal accounts for everything below, not work ones.

### 1. Accounts

- **GitHub**: create an empty private repo called `bloomie`.
- **Supabase** (free tier): new project, region Frankfurt (closest to Luxembourg). Save the database password.
- **Vercel** (Hobby, free): sign up with your GitHub account.
- **Garmin**: on the web, open Garmin Connect > Settings > Personal API Key
  (`https://connect.garmin.com/app/settings/personalApiToken`) and create a key with the 365-day expiry.
  It is shown once, so copy it to a password manager straight away and add a calendar reminder to renew it.

### 2. Database

Supabase > SQL Editor > New query > paste `supabase/migrations/0001_init.sql` > Run.

### 3. Your user

Supabase > Authentication > Users > Add user > Create new user: your email, tick "Auto confirm".
Copy the user's UID: that is `BLOOMIE_USER_ID`.
Then go to Authentication > Sign In / Providers and turn off "Allow new users to sign up".

### 4. Sign-in links

Supabase > Authentication > URL Configuration:
- Site URL: `http://localhost:3000` for now (change it to the Vercel URL in step 8)
- Redirect URLs: add `http://localhost:3000/auth/callback` (and later `https://YOUR-APP.vercel.app/auth/callback`)

### 5. Run it locally

Needs Node 22.18 or newer.

```bash
npm install
cp .env.example .env.local    # then fill in every value
npm test                      # 17 tests, all should pass
npm run dev                   # http://localhost:3000
```

Supabase keys are under Project Settings > API (`anon` key, and the `service_role` key, which stays server-side).

### 6. Your thresholds

TSS needs your threshold heart rate and pace. In the SQL Editor, with your own numbers:

```sql
insert into public.zones (user_id, valid_from, lthr, resting_hr, max_hr, threshold_pace_s_per_km, notes)
values ('YOUR-USER-ID', '2025-01-01', 172, 46, 195, 225, 'starting estimate');  -- 225 s/km = 3:45/km
```

Add a new row with a later `valid_from` whenever a test or lactate data moves them, then re-run the backfill with `--no-files` to recompute TSS.

### 7. Load your history

```bash
npm run backfill                          # last 365 days, with .FIT files
npm run backfill -- --from 2024-01-01     # further back
npm run backfill -- --no-files            # summaries only, fast
```

**First sync check.** Garmin does not publish response schemas for the personal API, so `src/lib/garmin/map.ts` reads Garmin Connect's usual field names.
After the first backfill, open Supabase > Table Editor:
- `activities`: are `duration_s`, `distance_m`, `avg_hr` filled?
- `daily_health`: are `hrv_ms`, `sleep_h`, `resting_hr` filled?

If a column is empty while `raw` holds the number under another name, paste one `raw` value into the chat and the picker gets fixed in one line.
Also note how far back activities go: Garmin does not say how much history a personal key reaches.

### 8. Deploy

1. Push this repo to your GitHub repo.
2. Vercel > Add New > Project > import `bloomie`.
3. Add every variable from `.env.example` under Settings > Environment Variables, then deploy.
4. Put the Vercel URL in Supabase's Site URL and add its `/auth/callback` to the redirect URLs (step 4).
5. Test the cron route once:
   `curl -H "Authorization: Bearer YOUR_CRON_SECRET" https://YOUR-APP.vercel.app/api/sync`

From then on the sync runs through the day, every night and on Sunday evening. See docs/sprint-22-spec.md.

### 9. On your phone

Open the Vercel URL in Safari or Chrome > Share > Add to Home Screen. It opens full screen like an app and updates every time you deploy.

## Threshold estimates

Bloomie estimates critical speed, threshold (LT2) pace and HR, and the easy ceiling (LT1) from your own runs, rolling day by day.
Method and sources: `docs/threshold-estimation.md`. It needs .FIT files, so run the backfill without `--no-files` first, then:

```bash
npm run thresholds                         # weekly estimates for the last year
```

Each sync updates today's estimate. Estimates never change your zones on their own.

## Notes

- **Personal use only.** Garmin's personal key is meant for your own data, not for an app serving other people.
- **No workout push.** A personal key cannot send workouts to the watch. Sprint 3 exports sessions as .FIT workout files instead.
- **CI.** Every push runs tests, typecheck and a build on GitHub Actions (`.github/workflows/ci.yml`).
- **Rule thresholds** (HRV band, resting-HR +5 bpm, sleep under 6 h) live in `src/engine/metrics/readiness.ts` and are starting values.

## Next

Sprint 2: performance chart (CTL, ATL, TSB), calendar, lactate and daily log forms, threshold tracker.
