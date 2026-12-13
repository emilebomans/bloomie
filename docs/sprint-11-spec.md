# Sprint 11: activity analysis and strength

Status: built Dec 13, 2026 on branch `sprint-11-analysis`, on top of Sprints 8, 9 and 10. Migration 0010.

## Goal

Understand what happened in each session, rep by rep and set by set, and describe it in plain words.

**Gaps closed:** planned against actual zones; strength as an afterthought.

## What you'll notice

- **A summary card on every activity:** a short title, two sentences and a note. A template writes one at once; the free coach models (Gemini, then Groq) write a better one in the background, and every number they use is checked against the activity's facts.
- **Intervals:** each rep with time, distance, pace (or power), HR and HR drift. With a planned session, each rep is marked Hit, Close or Missed against its target, with the reason ("4:31/km, target 4:45–4:55 (too fast)").
- **Planned against actual time** in the easy, threshold and hard bands, side by side.
- **Session analysis:** aerobic decoupling on sessions of 45 min or more, Bloomie's grade-adjusted pace, and W′ balance (how deep into your reserve above critical speed or power you went, with a chart).
- **Strength sessions:** a one-tap RPE prompt, every lift with sets, reps, heaviest set, estimated 1RM and the change since last time, and a set editor (Same again, Copy my last session). A new **Strength** page shows sessions a week, progress per lift and sessions waiting for an RPE.
- **Settings → System:** how many activities have a model summary, and a button to write the next 12.

## How it works

| Part | Where |
| --- | --- |
| Intervals | `src/engine/analysis/intervals.ts`. Reps come from the watch's laps when the file has both work laps (interval, active) and others (warm-up, recovery, rest, cool-down); back-to-back work laps (auto-laps in one block) can merge into one rep. Otherwise efforts are found in speed or power smoothed over 10 s, split into on and off by two-means clustering; steady sessions (on/off under 15% apart) give none. With a plan, the list whose length matches the planned reps wins. |
| Grading | HR targets: average HR after the first minute; hit inside the range, close within 3 bpm, missed beyond. Pace targets: hit inside, close within 3%. Under 85% of the planned time or distance is missed (cut short); 85–95% turns a hit into close. Reps under 4 min with an HR target are graded by pace instead (zone pace ±4%), because HR can't settle in 2 minutes. |
| Decoupling | `decoupling.ts`: efficiency factor (grade-adjusted speed or power ÷ HR) in each half after a 10-min warm-up; (EF₁ − EF₂) ÷ EF₁. Under 5% steady, 5–8% some drift, over 8% drifted (Friel). Needs 45 min and HR on 80% of samples. |
| Grade-adjusted pace | `gap.ts`: Minetti et al. 2002 energy-cost curve, gradient from smoothed altitude over ±25 m, clamped to ±30%. Minetti gives more credit for climbs than runners get in practice (10% is worth 1.66× flat), so it reads a little generous on hilly runs; Garmin's own figure stays on the stats card. |
| W′ balance | `wbal.ts`: Skiba 2015 differential model. Runs use critical speed and D′ from the threshold estimate (D′ 200 m if the estimate's is missing); rides use FTP as CP with W′ 20 kJ. Hidden when the balance never dropped below 97%. |
| Bands | `zones.ts`: actual from second-by-second HR; planned from the workout's steps (easy, recovery, open → easy; subthreshold, threshold, marathon pace → threshold; hard, strides → hard). |
| Strength | `strength.ts`: volume load Σ reps × kg; Epley 1RM up to 12 reps; progress per lift. `lib/garmin/fit.ts` now reads the file's `set` messages, named from its exercise titles. |
| Facts and summaries | `facts.ts`: `buildFactSheet` (short lines, about 600 tokens at most), `templateSummary`, and `inventedNumbers`, which rejects any number in a model's answer that isn't in the facts (rounding allowed; counts up to 2 pass). `lib/summaries.ts` calls the coach's providers with JSON output. |
| When summaries are written | The page writes a template summary at once and asks for a model one after it loads (`SummaryRefresher`). The 05:30 sync writes up to 6 for new activities. A rejected answer is kept in `activity_summaries.rejected` and not retried for the same facts. |

## Data (migration 0010)

- `activity_analysis`: one row per activity, the whole analysis as JSON with its version and planned session.
- `strength_sets`: activity, order, exercise, category, reps, kg, duration, active or rest, and whether it came from the watch or you.
- `exercises`: names you've used, with a Garmin category and muscle group.
- `activity_summaries`: title, summary, note, model, the fact sheet's hash, and any rejected answer.

## What the data showed

- **Your interval sessions are structured on the watch**, so their reps come straight from the laps. Example: 20 Jan, 8 × 2 min at about 4:05/km, HR rising 6 bpm across the set.
- **Your 1 km threshold reps on 13 Jan ran 4:26–4:41**, faster than the 4:45–4:55 target your zones give. Either the zones (threshold 4:50) are out of date, or those reps were above threshold. With a plan, those reps would show as too fast.
- **Your strength sessions come through as one long set without weights** (for example 65 "row" reps over 22 min on 10 Dec). Those aren't imported; the set editor is the way in.

## Differences from the backlog

- **Summaries come from Gemini's free tier (Groq as fallback), not Gemini Nano in Chrome.** They work on the phone, need no laptop open, cost nothing, and use the keys already set for the coach. The number check is the same.
- **Intervals are stored as JSON in `activity_analysis`**, not one row per rep in `activity_intervals`, so the analysis can grow without migrations.
- **The analysis runs on page view** (and is stored), not in a batch, because the file is already loaded for the charts.

## Done when

- [ ] Your last threshold session shows each rep as hit or missed, and matches what you remember. (Needs a planned session; without one the reps are listed but not graded.)
- [ ] A gym session shows every exercise and set, and corrections save.
- [ ] Every activity has a summary on your phone.

## Tests

151 pass (17 new: rep finding and grading on your real VO2 and threshold laps, effort detection, decoupling against a hand calculation, Minetti, W′ balance, strength maths, set parsing from a .FIT written with Garmin's SDK, the fact sheet, and the number check rejecting an invented figure). 3 replay tests skip without the fixture.
