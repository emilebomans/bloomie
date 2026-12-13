# Sprint 14: triathlon

Status: built Dec 13, 2026 on branch `sprint-14-triathlon`, on top of Sprint 13. Migration 0013 applied.

## Goal

One plan for swim, bike, run and strength, from race goal to watch.

**Gap closed:** too many apps.

## What you'll notice

- **Events:** a race can now be a sprint, Olympic, 70.3 or Ironman triathlon. Its card shows a predicted finish range with each leg and transitions, and how each was worked out.
- **Plan → Start a plan:** four triathlon templates, with weekly hours (all sports), pool days a week (0–3) and whether long rides can be outdoors. The plan fills every week up to race day.
- **Plan → By sport:** hours per week for swim, bike, run and strength, planned against done.
- **Plan → Season:** tick your A races and build the whole season. You get a build to each race, a recovery block after it, and the next build starting from the fitness you carried over. **Season replay** shows each block's start and end markers, a short story, sessions done, the race-day time and the coach's forecasts for that block.
- **Library:**
  - **Swim:** CSS sets, steady swims, pull, technique and open-water pacing.
  - **Bike:** endurance, sweet spot, threshold and 30/15 VO2max.
  - **Other:** brick runs, heavy leg strength and mobility.

  Each has a level and a .FIT download. Pool swims go to the watch as 25 m lap-swim workouts, bike steps carry power targets from your FTP (or heart rate without one), and heavy strength has rep steps with exercise names.
- **Bricks:** a planned ride and its brick run show as one card in the Calendar, and so does a ride followed by a run within 15 min. **Performance → Running off the bike** lists each brick run against your fresh runs at the same heart rate.
- **Rules for every plan:**
  - Heavy leg strength never goes the day before a run or bike quality session, nor within 2 days of a race.
  - Swims don't count toward the run and bike quality rules.
  - Run plans now place gym strength to match. A clash already in a plan becomes strength at home.

## How it works

| Part | Where |
| --- | --- |
| Templates | `src/engine/plan/triathlon.ts`. The same phases and ramp as the run plans (+8% a week at most, every 4th week lighter). Tapers: 1 week (sprint), 2 (Olympic, 70.3), 3 (Ironman). Strength comes off the week first, then the rest is split. Swim, bike, run shares: sprint 25 / 40 / 30, Olympic 22 / 45 / 28, 70.3 18 / 50 / 27, Ironman 15 / 55 / 25. |
| The week | Under 8 h, one session a day (a brick counts as one): Mon swim CSS, Tue run quality, Wed swim, Thu bike quality, Fri strength (base) or a third swim, Sat long ride + brick run (from the build), Sun long run. From 8 h, doubles: heavy strength after Tuesday's run, an endurance ride after Wednesday's swim, an easy run after Thursday's bike, mobility with Friday's swim. No pool moves the swim time to the bike (60%) and run (40%). |
| Sessions | Base: run threshold, sweet spot, CSS 100s. Build: longer run threshold, bike threshold, pull sets, bricks. Peak: run VO2max and 30/15 (sprint, Olympic) or threshold (70.3, Ironman), open-water pacing. Long rides are capped at 2 h (sprint), 3 h, 4 h, 5 h 30, or 2 h indoors. Long runs at 70 min, 90, 110, 150. |
| Library | `library.ts`: parametric keys (`swim_css_10`, `bike_thr_4`, `brick_run_20` …). Targets per sport: swim pace from CSS, bike power from FTP (or HR from bike LTHR), run as before. `levels.ts` `anyLevel` scales bike work × 0.75 and swim × 0.6 onto the run scales for the library; only run levels move with sessions. |
| .FIT | `fit.ts`: power targets as W + 1000; pool workouts as swimming / lap swimming, 25 m, distance steps (the pace goes in the notes, as pool watches take no pace targets). Strength sets as rep steps with a category, plus `exercise_title` messages. |
| Bricks | `analysis/bricks.ts`: a ride and a run within 15 min (or one multisport file). Off-the-bike cost = 1 − (brick run speed per beat ÷ fresh runs' at an HR within 8 bpm, within 90 days). The race prediction uses it from 2 bricks. Stored nightly in `brick_groups`. |
| Predictions | `predict/tri.ts`. Each leg gives a time and a half-width: swim from CSS, bike from FTP or recent ride speed, run off the bike, plus transitions. The range is their root sum of squares. Saved each Monday to the track record as `tri:<race>`, scored against everything swum, ridden and run on race day. |
| Season | `plan/season.ts`. A build needs 42 days; a race too close to the previous block is left out with the reason. Recovery is 1, 2 or 3 weeks at half the peak hours, easy only. The next build starts at 80% of the last peak, and never below your starting hours. Saved as one plan, with its blocks in the plan's settings. |

## Data (migration 0013)

`events.kind` (run, tri_sprint, tri_olympic, tri_70_3, tri_ironman); `brick_groups` (run, bike, date, gap, cost); `season_queue` (the races in the season). Swim CSS and bike FTP and LTHR come from `sport_profiles` (Settings → Sports).

## What the data showed

- **3 bricks in your history:** 7 Feb 2023 (virtual ride, then a treadmill run 6 min later), 22 Apr 2023 (15 min) and 14 May 2026 (indoor ride, then a treadmill run 9 min later). Performance shows each against your fresh runs. Two of the three runs were on a treadmill, where pace depends on the treadmill's calibration.
- **No FTP or CSS set yet.** Bike targets use heart rate (bike LTHR 175 by default), swim targets the 2:00/100 m default, and predictions say so and widen. Your last swim was in 2023, so a CSS test (400 m and 200 m time trials) is worth doing before a triathlon plan; Settings → Sports turns the two times into CSS.
- **No outdoor rides of 45 min or more in the last 120 days** (the last was 28 May), so bike predictions fall back to 28 km/h until there's an FTP or recent rides.

## Differences from the backlog

- **The season is one plan with blocks**, not a queue of separate plans. Bloomie has one active plan, so the compiler, the guard caps, the Sunday re-plan and the Calendar all work on it unchanged. The races in it are also kept in `season_queue`.
- **Block stories are template-written** (no model), from start and end markers: fitness, threshold pace, sessions done and the race-day time.
- **Swim and bike levels are for the library only.** Progression levels still move for run threshold, VO2max and long runs. Bike and swim progression would need graded swim and bike sessions first.
- **Pool workouts carry pace in step notes,** not as targets: Garmin pool workouts don't take pace targets.

## Done when

- [ ] A 70.3 plan builds with the right split by sport, and every week passes the guard. (Golden tests pass for all four distances at 6 and 10 h.)
- [ ] A pool workout and a strength workout open correctly on your watch, with names and targets. (Decoded again in tests; needs your watch.)
- [ ] A brick shows as one card, and its run feeds the off-the-bike trend.

## Tests

193 pass (18 new):
- golden plans for every distance at 6 and 10 h a week (rules, split by sport, bricks from the build, one session a day under 8 h, race day)
- no-pool plans
- run plans keeping strength away from quality
- the heavy-legs guard
- pool, bike and strength .FIT files decoded again step by step
- brick detection and cost on your 14 May 2026 brick's shape
- flat-road speed from power
- an Olympic prediction leg by leg
- a season with recovery blocks, carried fitness and a race left out
