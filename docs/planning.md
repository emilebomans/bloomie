# Planning: templates, the annual training plan and the morning rules

Code: `src/engine/plan/`. Everything here is a pure function with tests in `plan.test.ts`.

## Templates

| Template | Needs a race | Phases, counted back from race week |
| --- | --- | --- |
| Norwegian base | No | Prep (2 weeks, only when week 1 is under 3 h), then base |
| 10K | Yes | Base, build 4, peak 2, race week |
| Half marathon | Yes | Base, build 5, peak 2, race week |
| Marathon | Yes | Base, build 6, peak 3, race week |

Every 4th week of base and build is a recovery week at 70% of the volume. At least 2 base weeks always stay before build.

## Volume

- **Week 1** is the running time you enter. The Plan page suggests your last 4 weeks' average, or 60% of all endurance time if that's higher.
- **Ramp:** at most 8% more a week, capped at your maximum. Weekly increases of more than 30% in running distance went with more injuries in novice runners (Nielsen et al., 2014).
- **Peak weeks** taper to 85% then 65% (or 85, 70, 55% for the marathon); race week is about 45%.
- **Run days** grow with volume: about one run per 30 planned minutes, at least 2, never more than the days you allow.
- **Every week fits its target** within 5%. When fixed-length sessions overshoot, the week drops its extra quality session first, then shortens the remaining one, then shortens the long run.

## Sessions

- **Quality.** No threshold work under 2 h a week or in prep and recovery weeks. One threshold session from 2 h, two from 3.5 h (with 4+ run days) if they fit the week's target.
- **Rotation.** Base alternates 5 × 6 min and 10 × 1 km (3 × 8 min on a low base). Build uses 10 × 1 km or 4 × 10 min (half, marathon) and 25 × 400 m. 10K peak adds 5 × 3 min, and hills when volume allows.
- **Double threshold** (morning and afternoon on one day) only when you tick it and the week is 6 h or more.
- **Long run:** at least 30% of the week, capped at 90 to 150 min by template. Easy runs are at least 20 min and never longer than the long run.
- **Strength:** as many sessions as you ask for, one in peak weeks, none in race week.
- **Targets come from your zones.** Easy is under LT1. Sub-threshold reps run at LTHR −12 to −3 bpm, the controlled "2 to 3 mmol" intensity of the Norwegian model (Casado et al., 2023). Kilometre reps use threshold pace ±5 s/km.
- **TSS estimate:** hours × IF² × 100, with IF 0.72 easy, 0.88 sub-threshold, 0.93 threshold and 1.0 hard.

## Morning rules

They run in the 05:30 sync, and again when Today opens if last night's data arrived late. They look at each of today's planned sessions once. They only ever make a day easier, and each change is stored with its reason and the original session ("Keep the original" puts it back).

| Rule | When | What changes |
| --- | --- | --- |
| Illness | Sickness logged today or yesterday | Everything becomes rest |
| Pain | Pain logged today or yesterday | Runs become easy cross-training; strength is dropped |
| Recover | HRV under the band today and as a 7-day mean, or any two of: HRV low today, resting HR +5 bpm, sleep under 6 h, form under −30 | Quality becomes an easy run, the long run is cut 30%, the second session of a double day is dropped |
| Trim | One of those signals | Quality loses about 20% of its reps, a double day keeps only its morning session, the long run is cut 15% after a short night |

The signal thresholds are the readiness defaults in `src/engine/metrics/readiness.ts`.

## Planned against completed

A planned session matches a completed activity of the same kind (run, strength, or other endurance) on the same day, the closest in duration. The ratio uses TSS when both sides have it, otherwise duration:

| Colour | Ratio |
| --- | --- |
| Green | 80 to 120% |
| Yellow | 50 to 80%, or 120 to 150% |
| Orange | under 50%, or over 150% |
| Red, dashed | Missed: past, no match |

## Watch delivery

`/api/workout?session=ID` or `?key=thr_5x6` returns a .FIT workout file made with Garmin's FIT SDK. Copy it to the watch's `GARMIN/NewFiles` folder over USB.
HR targets are written as custom ranges in bpm, kilometre reps as pace ranges, and repeats as repeat steps. The test suite decodes every file back with the SDK.
