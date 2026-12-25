# Sprint 17: more Garmin data

Built Dec 21, 2026. Step 2 of the navigation plan: running, cycling and swim dynamics, and the rest of Garmin's daily health data. First because Nutrition (Sprint 18) and readiness need it.

## What was already there

Checked against the database on Dec 21:

- **Daily health:** the daily summary and sleep JSON had been stored in full for 2,387 days. Steps, floors, calories and sleep stages go back to 2020; Body Battery, respiration and breathing in sleep to mid-2022. Pulse ox only on 52 days in 2025 (the watch isn't recording it now). So no new Garmin calls are needed for these: migration 0016 turns them into columns and backfills them.
- **Activities:** Garmin's activity summary (stored for all 968 activities) already holds averages for cadence, ground contact, vertical oscillation and ratio, stride, power, training effect, breathing rate, bike cadence and power, and swim SWOLF and strokes. Migration 0016 backfills these too.
- **.FIT files:** 154 activities have one (since Aug 2025). Only the file has lap-by-lap form, drift inside a run, ground-contact and pedal balance, and temperature. These are filled by the sync for new files, when an activity page opens, and by `npm run dynamics` for the rest.

## Data

**Migration 0016** (`supabase/migrations/0016_dynamics_health.sql`):

- `daily_health` gains: steps, floors, active / resting / total kcal, intensity minutes (moderate, vigorous), Body Battery (charged, drained, high, low), respiration (day), pulse ox, min / max HR, sleep stages (deep, light, REM, awake), nap, breathing in sleep (average, lowest), stress in sleep. Plus empty columns for weight, body fat and skin temperature, filled once the probe shows the key can read them.
- `activity_dynamics` (one row per activity, RLS "own rows"): `source` summary or fit; cadence (spm), ground contact (ms) and balance (% left), vertical oscillation (cm) and ratio (%), stride (m), power and normalized power, bike cadence, pedal balance (% right), training effect aerobic / anaerobic and label, breathing rate, temperature, SWOLF, strokes a length, pool (m), lengths, `drift` and `laps` (JSON).
- Both backfilled from the stored JSON in the same migration. Units: Garmin stores stride and pool length in centimetres; zero means "not measured".

**Code:** `src/engine/metrics/health-ext.ts` and `src/engine/analysis/dynamics.ts` (pure, tested) read the same paths the SQL does; `src/lib/garmin/map.ts` fills the new health columns on every sync; `src/lib/garmin/fit.ts` reads the dynamics fields from records, laps and pool lengths (FIT running cadence is per leg, so ×2 plus the fraction; pedal balance only counts when flagged as the right leg); `src/lib/data/dynamics.ts` stores them. A summary-only row never overwrites one that has the file's detail.

## Where it shows

- **Activity page → Form** (runs, rides, swims): cadence, ground contact with left / right balance, vertical oscillation and ratio, stride, power, Garmin's training effect, breathing, temperature; for rides cadence, power and pedal balance; for swims SWOLF, strokes a length, pool and lengths. With a file: *first third against last third* (pace, HR, cadence, ground contact, oscillation, power) for runs of 30 min or more, flagged as tiring when ground contact rises 4% or more while pace holds or slows; and form lap by lap.
- **Metrics → Health:** the day gets Body Battery charged overnight, breathing in sleep against your normal, steps, floors, active calories, intensity minutes (vigorous count double) and naps. New *Last 90 days* panel: steps a day, Body Battery (charged, high, low), sleep stages, breathing in sleep with resting HR.
- **Metrics → Performance → Running form:** month-by-month medians of cadence, ground contact, vertical oscillation and ratio; cadence at 5:00/km from each month's cadence-to-speed line (5 runs or more, only near speeds actually run); running economy as watts per m/s; ground-contact balance over the last 5 runs, flagged when more than 1.5 points off 50/50; how many recent long runs tired late.
- **Readiness on Today** (snapshot version 3): breathing in sleep 1 breath a minute or more above the 30-night median takes 8 points (15 from +2), since a rise often comes before a cold; Body Battery charged under 30 overnight takes 6. Read in a separate query, so readiness keeps working without the new columns.

## Probe

`npm run probe` now also tries: body composition, skin temperature, pulse ox, respiration, all-day HR, VO2max history, fitness age, training readiness, training status, endurance score, hill score and 15-minute activity blocks. Nothing is pulled from these until the probe shows the key can read them (weight and body fat go into the new columns then).

## Not done

- Steps don't count toward training load yet; Nutrition (Sprint 18) uses steps and active calories directly.
- Skin temperature in the illness signals waits on the probe.

## Run

1. Apply migration 0016 (done through the Supabase connector once you approve it; it adds columns, fills them from the stored JSON, and creates `activity_dynamics`). **The branch needs it before its sync runs**, since the sync writes the new columns.
2. On the Mac: `npm run dynamics` (reads the 154 stored .FIT files again, a few minutes). After the .FIT backfill from Aug 2025 (`npm run backfill -- --from 2025-08-01`), run it again.
3. `npm run probe` and send the output.

## Tests

`src/engine/sprint17.test.ts`: health columns from the real Dec 20 shapes, sleep flat or nested, breathing baseline, readiness signals, run and swim summary units, drift (tiring and steady, too short), the file adding to the summary, pedal-balance flag, cadence at 5:00/km, balance flag. Also checked against a run encoded with Garmin's FIT SDK: record fields and lap cadence decode as expected. 251 tests, 248 pass and 3 replay tests skip.
