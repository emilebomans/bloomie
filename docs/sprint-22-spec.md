# Sprint 22: the data schedule

Built Dec 25, 2026. Moves from one Vercel cron a day to Vercel Schedules (beta, on every plan), in Brussels time.

## Why

- The one daily sync ran at about 06:56, before last night's sleep and HRV reached Garmin. Readiness and the morning rules worked without them.
- A session showed up the next morning unless you pressed Sync now.
- A gap of more than 3 days never closed.
- Older activities were analysed only when opened: 3 of about 159 .FIT files read for form.

## The jobs (`vercel.json`)

| Job | When (Brussels) | What |
| --- | --- | --- |
| `sync-morning` | every 30 min, 06:00 to 10:30 | New activities and health; then summary, load, thresholds, levels, morning rules, weather, bricks, memory, readiness, coach note, watch |
| `sync-day` | hourly, 11:00 to 22:00 | The same |
| `nightly` | 03:15 | The same over 14 days, forecasts and their scores, then the catch-up |
| `weekly` | Sunday 19:30, again 21:30 | Next week's re-plan and the weekly note |

Vercel may start a run up to 15 minutes late. About 740 runs a month, of the 5,000 on Hobby.

- **Gaps close by themselves:** a sync goes back to the last good one, up to 60 days.
- **Catch-up:** reads the .FIT files not used yet (form, analysis, run profiles) for up to about 3 minutes, then writes up to 40 summaries. Goes on the next night. Summaries stop after three failures in a row.
- **Safe to run again:** one coach note a day and one weekly note a week, and a dismissed note stays away. The coach note waits for the night's data until 11:00. The re-plan moved from Sunday morning to Sunday evening, after the long run.
- **Two at once:** a scheduled run skips when another started in the last 5 minutes and hasn't finished.
- Overview warns after 12 hours without a good sync (was 26).
- A summary that couldn't be written now says why in Settings → System.
