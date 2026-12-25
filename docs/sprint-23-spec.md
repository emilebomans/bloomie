# Sprint 23: morning brief, session debrief, easy-run audit

Built Dec 25, 2026. The rule stays: the engine works out the facts, the model only words them, and every number it writes must be one of the facts.

## Morning brief

- Written once a day, at the first sync after last night's HRV or sleep is in, or from 11:00 without it. Top of Overview.
- Facts (`engine/coach/brief.ts`): readiness and what took points off, HRV against the normal band, sleep, load, today's and tomorrow's sessions, yesterday, heat, food (only with a known weight), next race, and the rules' own note of the day.
- Haiku, at most 70 words. It may not add a session or suggest more than planned. A made-up number counts as no answer and the next model tries; if none can, the rules' own note stays.

## Session debrief

- Overview shows the newest session of the last 3 days without an effort rating: its summary, how it compares with the median of up to 5 similar sessions (same sport, length within 30%, last 120 days), and one question.
- The question asks about the sensor when a run averaged over the easy ceiling and the file doesn't say what measured it.
- A plain answer ("6", "7/10, strap") needs no model. Anything longer is read by one into effort, feeling, a sore spot, illness and sensor. Nothing is saved until you press Save.
- A sore spot of 3 or more, or illness, goes in today's log and can ease the next days, as the check-in does, with Undo.

## Easy-run audit (Metrics → Performance)

- Steady runs of 15 min or more in the last 90 days. Left out: planned threshold, hard and race sessions, and runs with 8 min or more of detected work.
- Two witnesses: average heart rate against LT1 (+2 bpm), and hill-adjusted pace against LT1 pace from the latest good threshold estimate of the last 21 days (else from the zones), with 5 s/km slack.
- **Can the reading be trusted?** From the .FIT file: the sensor (`device_info`), and the share of minutes with heart rate within 3 of the step rate for 90% of the minute. From 40% on, without a strap, the run is marked "not trusted". This threshold is a starting value, not from a study.
- The coach reads it through `get_easy_run_audit`.
- Analysis version 2 stores the check in `activity_analysis.result.hrCheck`; the nightly catch-up redoes older runs.

No database changes.

## Not tested

The brief and the longer debrief answers have not run on a live model yet. The sensor check was tested on made-up files, not on one from the watch.
