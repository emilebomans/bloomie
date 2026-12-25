# Sprint 15: polish and depth (final MVP sprint)

Status: built Dec 13, 2026 on branch `sprint-15-polish`, on top of Sprint 14. Migration 0014 applied.

## Goal

Close the last gaps before the 4-week MVP test: add anything by hand, use Bloomie as a phone app, own your data, and race from it.

## What you'll notice

- **Calendar → Add workout** (button at the top, or the **+** on any day):
  - **Plan it:** sport, type (easy, long, threshold, hard, strength, core, cross, race, rest), duration, optional distance, time of day, title, TSS (estimated if empty) and notes. It goes through the same guard as library adds and coach proposals (from today on), lands in the plan log with Undo, shows on Today, matches against what you then do, and downloads as a .FIT workout. The compiler treats it as yours (locked).
  - **Already done:** a session the watch didn't record. Date, start time, sport, duration, distance, average HR, climb, title, RPE (1–10), feel and notes. It's scored like any other activity (pace for a run with a distance, else heart rate, else time × RPE), counted in fitness, fatigue and form, and marked ✎ in the Calendar. Its page has **Added by hand · edit or delete**.
- **Today → How hard was it?** One tap (1–10) for each of the last 3 days' sessions without an RPE. Saving re-scores the session.
- **Install as an app:** PNG and maskable icons, shortcuts (Today, Calendar, Add a workout, Check in), and a service worker. Today, Plan, Calendar and session pages you've opened are readable offline, with an "Offline" note; anything that changes data needs a connection.
- **Settings → System → Export all my data:** every table as JSON, the main ones as CSV, and a README in one zip, stored in a private bucket and opened through a link that expires after an hour. The last 3 exports are kept.
- **Plan → event → Race-day sheet:** target (your goal when it's realistic, else the prediction), pacing per leg with splits and HR guides, and fueling before and during, in grams for your weight when one is logged. Print-friendly.
- **Performance → How you respond to training:** a Banister model fitted to your own runs, shown only when it predicts your later runs at least 5% better than the standard 42/7-day model.

## How it works

| Part | Where |
| --- | --- |
| Hand-added sessions | `src/engine/plan/custom.ts` (workout builder, validation, manual activity row). Planned ones are a one-block library-style workout stored in `structure.workout`; the guard's `add` change takes an inline `workout`. Done ones are `activities` rows with a negative `garmin_id` and `source = 'manual'`. Actions in `src/app/calendar/actions.ts`, page `/calendar/add`. |
| One-tap RPE | `RpeTap` on Today, posting to the existing `saveRpe` action (now returns to Today). |
| PWA | `public/manifest.webmanifest`, `public/sw.js` (network first for pages, cache first for built assets, nothing for API, sign-in or posts), `public/offline.html`, `src/components/Pwa.tsx`. |
| Export | `src/engine/shared/export.ts` (CSV, README, file list), `src/lib/export.ts` (fetch with RLS, zip, store), `GET /api/export` (redirect to a 1-hour signed link). |
| Race sheet | `src/engine/predict/raceday.ts`, page `/plan/race/[id]`. Sources: Jeukendrup 2014; Thomas, Erdman & Burke 2016; Sawka et al. 2007; Guest et al. 2021. |
| Response model | `src/engine/predict/response.ts`, `src/lib/data/response.ts`, `ResponsePanel`. Performance marker: metres a minute per beat above resting HR on steady outdoor runs (20 min+, 3 km+, HR between rest + 40 and 95% LTHR). Fit on the first 70% of runs, scored on the last 30%. |

## Data (migration 0014)

`activities.source` ('garmin' or 'manual', default 'garmin'); a private `exports` storage bucket with per-user folder policies.

## What the data showed

- **Response model:** 525 of your 646 runs qualify as steady markers (Mar 2020 to Dec 2026). No τ pair gives positive fitness and fatigue gains, and even the standard model predicts your last 30% of runs worse than a flat average (R² about −1.8). So the panel says no personal model yet and the standard 42/7 days stay. Likely causes: wrist HR on easy runs (the Dec runs at 169–170 bpm), long gaps, and mixed terrain. A chest strap and steady easy runs would make this marker usable.

## Differences from the backlog

- **Export** streams nothing from the browser: the zip is stored privately and opened by a signed link. Original .FIT files aren't in the zip (paths are), to stay inside the function's size and time limits.
- **Offline** covers reading. Check-ins and RPE taps made offline aren't queued; the page says a connection is needed.

## Done when

- A planned and a done workout can be added from the Calendar on the phone, and Undo removes the planned one.
- Bloomie installs to the home screen and opens Today in airplane mode.
- An export downloads and opens.
- The race sheet prints for a run and a triathlon event.
- 213 tests pass (3 replay tests need the local fixture).
- The MVP: 4 weeks trained from the plan.
