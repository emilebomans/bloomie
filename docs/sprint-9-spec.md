# Sprint 9: multi-sport metrics

Status: built Dec 12, 2026 on branch `sprint-9-multisport`, on top of Sprint 8. Migration 0008 applied.

## Goal

Score every activity with the right load for its sport, and track fitness and thresholds per sport, including VO2max.

**Gap closed:** load method per activity.

## What the data showed (Dec 12)

- 590 runs (162 with running power), 134 outdoor rides with **no power** (so no power meter), 13 virtual and 2 indoor rides with trainer power, 18 swims (last in 2023, no .FIT files), 14 strength sessions, 6 indoor rows.
- Every ride was scored with hrTSS against the **run** LTHR (182). That under-scores rides, because heart rate at threshold is lower on the bike.
- No RPE has been logged yet, so sRPE applies once you rate sessions.

## How load is scored now

| Sport | Methods, in order |
| --- | --- |
| Run | rTSS (unchanged), hrTSS against run LTHR, sRPE |
| Bike | TSS from normalized power and FTP, hrTSS against **bike** LTHR, sRPE |
| Swim | sTSS from pace and CSS, hrTSS against swim LTHR, sRPE |
| Strength | sRPE, hrTSS |
| Row, other | TSS (row with power), hrTSS, sRPE |

- **sRPE** = minutes × RPE ÷ 6, so 60 min at RPE 7 = 70.
- **sTSS** = hours × (speed ÷ CSS)³ × 100.
- **Defaults until you set them:** bike LTHR = run LTHR − 7, swim LTHR = run LTHR − 12. FTP and CSS have no default; without them rides and swims use heart rate.
- **Override:** the activity page shows the method, its basis and the methods the data allows; picking one re-scores that activity and fitness.
- **Weights:** strength counts 30% toward fitness and fully toward fatigue. All else counts fully. The per-sport fitness lines, weighted, add up to the combined line (tested).

## Estimates

- **Bike eFTP:** critical power from the best 2, 5, 10, 20 and 30 min powers of the last 90 days (work against time, slope = CP). Falls back to 95% of the best 20 min. Your one recent trainer ride (Nov 15) gives a low-confidence floor.
- **Swim CSS:** entered as m:ss per 100 m (200 ÷ (t400 − t200)); no swim laps to estimate from.
- **Speed at VO2max:** best 6-minute average speed in the last 120 days, from run profiles.
- **Garmin VO2max:** stored per day from each activity (runs and walks as run, rides as bike).

## Data (migration 0008)

`activities` gains `load_override`, `intensity_factor`, `normalized_power`, and `tss_method` allows TSS, sTSS and sRPE. New tables: `sport_profiles` (bike and swim LTHR, FTP, CSS, one row per change), `daily_load_by_sport`, `vo2max_readings`. Running thresholds stay in `zones` (unchanged), rather than becoming a view as the backlog suggested: every page reads zones today, and a view can't take the upsert Settings uses.

## Pages

- **Settings → Sports:** run summary, bike LTHR and FTP with the eFTP estimate and a "Use" button, swim CSS and LTHR, a table of methods and weights with your activity counts per method, and "Score every activity again".
- **Performance:** a sport filter on fitness, fatigue and form; a VO2max section with Garmin's readings and speed at VO2max.
- **Activity:** load, method, IF and what it's based on, with the override menu.

## After merging

Press **Settings → Sports → Score every activity again** once. It re-scores all 960 activities with the new methods, fills fitness per sport and stores the VO2max readings. Rides will score higher than before (bike LTHR 175 instead of 182), so fitness from 2020 to May 2026 rises a little; runs don't change. Then re-run `npm run fixture` so the replay tests match.

## Done when

- [ ] Every activity since 2020 has a load method that fits its sport, and none uses the run LTHR for a ride or swim.
- [x] The per-sport fitness lines add up to the combined line, after weights (test).
- [ ] Changing an activity's load method updates fitness within a minute.
- [ ] Garmin's VO2max shows for the last 2 years.

## Tests

124 pass (13 new: worked examples for each method, running unchanged, rides using power or the bike LTHR, overrides, thresholds per date, weighted series, CP fit, CSS, speed at VO2max). 3 replay tests skip without the fixture.
