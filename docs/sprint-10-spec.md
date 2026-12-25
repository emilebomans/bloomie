# Sprint 10: readiness and check-in

Status: built Dec 12, 2026 on branch `sprint-10-readiness`, on top of Sprints 8 and 9. Migration 0009 applied.

## Goal

Let how you feel change the plan as much as the watch data does, and make the load safety rules impossible to break.

**Gaps closed:** adaptation ignores how you feel; load too aggressive.

## What you'll notice

- **Readiness on Today:** a score out of 100 (green 70+, amber 45–69, red under 45) with the parts that took points off, e.g. "HRV 33 ms, under your band of 38 to 54 (−30)". Overnight HRV, resting HR and sleep sit under it.
- **Morning check-in** on Today, open until you've done it: sleep quality, energy, soreness, stress and overall feeling (1–5), and "Anything sore?" with a severity, side and trend for 13 body parts. Every question can be skipped.
- **A sore spot at 3/5 or more** on the legs or lower back: no running for the next 3 days (2 if it's getting better), easy cross-training instead (rest at 4–5), no strength. Each changed session says why.
- **Not feeling 100%:** ill, sore, tired or no time, for 1 to 14 days.
  - Ill: rest, then 3 days back (short and easy; then quality to easy and long runs cut 30%; then quality trimmed 20% and long runs cut 15%).
  - Sore: no running, cross-training instead; with an upper-body spot, only strength is dropped.
  - Tired: quality becomes easy, long runs cut 30%, second sessions dropped.
  - No time: the week's first key session stays; other runs capped at 30 min, long runs at 60.
- **Hot days:** the forecast at your usual training hour (Settings → System, default Rebecq at 07:00) slows pace targets on Today and in the .FIT file; heart-rate caps don't move. The note says by how much and why.
- **Calendar:** a session you add is now checked like a coach proposal, and refused with the rule that stopped it.

Every change goes through `applyPlanChange`, so it shows under Recent plan changes and can be undone.

## How it works

| Part | Where |
| --- | --- |
| Readiness v2 | `src/engine/metrics/readiness2.ts`: points off 100 for HRV under the band (−20, or −30 when the 7-day mean is too), resting HR +5 (−12) or +8 (−20), sleep under 7 h (−6) or 6 h (−15), check-in answers of 4–5 on fatigue, soreness or stress and 1–2 on sleep or feeling (−4 to −15), load ratio over 1.3 (−8) or 1.5 (−15), form under −25 (−5) or −30 (−10). Sickness caps at 20, pain at 55. Stored in `athlete_state` (engine version 2) and `readiness_daily`. |
| Morning rules | Check-in answers of exhausted, very sore or very poor sleep count as signals, like low HRV. After a check-in the rules look at today again (but never at a session you kept, or one they already changed). |
| Adaptations | `src/engine/plan/adapt.ts`, `notFeeling()` and `soreSpot()`; tests cover "ill for 4 days" and "sore left calf at 3". |
| Heat | `src/engine/plan/heat.ts`: temperature + dew point (°F) → slowdown, 0% up to 100, about 3.5% at 28 °C with a 17 °C dew point, 9% at 180. A coaches' rule of thumb, approximate; HR stays the limit. Forecast from Open-Meteo, stored in `weather_daily` by the 05:30 sync and by Today if missing. |
| Caps (guard) | New: at most 2 hard days in a row (quality or long), no running on a sore spot, and without a plan the weekly running cap is 108% of your last 4 weeks plus 30 min (was 120%). Applied to coach proposals and to sessions you add. |
| Risk model | Logged fatigue and soreness are now features (a day without a check-in counts as 2). |

## Data (migration 0009)

`daily_log` gains `body_map` (`[{ part, side, severity, trend }]`) and `checked_in_at`. New tables `weather_daily` and `readiness_daily`.

## Differences from the backlog

- **The check-in writes `daily_log`** instead of a new `daily_checkin` table. The fields were the same, so there was nothing to migrate, and the full log page keeps working.
- **The body map is a list of 13 body parts** with a severity, side and trend, not a drawn body. A drawn map needs client-side code for little gain. It can come with the installable app in Sprint 15.
- **The morning notification** comes with the installable app (Sprint 15).

## Done when

- [ ] A check-in with a sore left calf at 3 swaps the next runs for cross-training (or rest), with the reason on Today. (Engine test passes; check it in the app.)
- [ ] "Ill, 4 days" removes all quality sessions for 4 days, then adds a 3-day ramp. (Engine test passes.)
- [ ] No plan, however it's made, can exceed the weekly caps: the generator rises at most 8% a week, the rules only make days easier, and the coach and calendar adds go through the guard.
- [ ] A 28 °C morning slows threshold targets and says why. (Engine test passes; needs a warm day.)

## Tests

134 pass (14 new: readiness v2, adaptations, heat, the new guard rules). 3 replay tests skip without the fixture.
