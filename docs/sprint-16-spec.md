# Sprint 16: the new menu

Built Dec 21, 2026. Step 1 of the navigation plan (claude/bloomie-navigation-plan.md): the same features, grouped so each has one obvious home. Mostly moving pages; the new logic is the Activities list and Plan → To do and Progress. The Apple / iOS look is still the last sprint.

## Menu

- **Computer:** a left sidebar (Overview, Activities, Calendar, Plan, Metrics, Nutrition, Routes, Coach; Settings at the bottom). The arrow collapses it to icons; the choice is kept in the browser.
- **Phone (760 px and narrower):** a bottom bar with Overview, Calendar, Plan, Activities and More. More opens a sheet with Metrics, Nutrition, Routes, Coach and Settings.
- **Coach button** on every page except the Coach itself (bottom right; above the bar on the phone).
- Nutrition and Routes show as "soon" until their sprints (17: more Garmin data, 18: Nutrition, 19: Routes).
- The menu lives in `src/lib/nav.ts` (tabs, sub-tabs, which tab a path belongs to, old addresses). The frame is `src/components/shell/AppShell.tsx`; it replaces the old top bar.

## Where pages went

| Tab | Sub-tabs | Address | Was |
| --- | --- | --- | --- |
| Overview | | `/` | Today (unchanged) |
| Activities | | `/activities` (new), `/activity/[id]` | Calendar only |
| Calendar | | `/calendar`, `/calendar/add` | unchanged |
| Plan | To do | `/plan` (new) | "This week" on Plan |
| | Progress | `/plan/progress` (new), `/plan/insights` | Goals on Plan; `/insights` |
| | Season | `/plan/season`, `/plan/season/replay` | ATP, new plan and season on Plan; block replays at `/plan/season` |
| | Events | `/plan/events`, `/plan/race/[id]` | Events on Plan |
| | Library, History | `/plan/library`, `/plan/history` | unchanged |
| Metrics | Health | `/metrics` → `/metrics/[date]` | unchanged |
| | Fitness | `/metrics/fitness` (new) | PMC and ramp rates on Performance |
| | Performance | `/metrics/performance` | `/performance` (levels, VO2max, thresholds, lactate, response model) |
| | Peaks | `/metrics/peaks` | `/peaks` |
| | Load | `/metrics/load` | `/dashboard` |
| | Strength | `/metrics/strength` | `/strength` |
| Coach | | `/coach`, `/coach/record`, `/settings/memory` | unchanged |

**Old addresses** (`/insights`, `/performance`, `/peaks`, `/dashboard`, `/strength`, with anything after them) redirect with 308 in the middleware, query string kept, before the sign-in check. Coach notes already stored with old links keep working. All links and server-action redirects in the code point at the new addresses. The service worker cache is bumped to v2 so the phone app drops pages cached under old addresses. The manifest's broken "Check in" shortcut (`/checkin` never existed) is now "To do".

## Activities

- Every activity, newest first, 50 a page. Search by name or sport (case- and accent-insensitive, all words must match), sport filter (only sports you have), range 30 days / 90 days (default) / 12 months / all.
- Totals for what's shown: sessions, time, distance, TSS, climb.
- PR badges: each activity's medals per peak category (best of all time beats 12 months beats 90 days), computed once for the list.
- ✎ marks activities added by hand. "Add one the watch missed" opens Calendar → Add workout in *Already done* mode.
- Logic: `src/engine/shared/activity-list.ts` (pure, tested).

## Plan → To do

- This week's sessions (the active plan's, plus ones added by hand or through the coach) as a checklist: ✓ done, ◐ partly or far off, ✕ missed, – skipped, → moved, ○ to do. Matching is the Calendar's (`matchPlan`).
- Each row shows the reason: "Changed this morning: …" for the morning rules, "Why: …" otherwise. Done rows open the activity; others open the session page.
- Open sessions have .FIT and Skip; skipped future sessions have Put back (both through `setSessionStatus`, which now accepts `back=todo`).
- Header: plan, this week's phase and focus, A race countdown. Next week is listed below.

## Plan → Progress

**On track** (`src/engine/plan/progress.ts`, pure, tested). The window is the plan's start or the last 28 days, whichever is later; today is not counted.

| Signal | How | On track / ahead / behind |
| --- | --- | --- |
| Sessions done | Done, partly or far off ÷ due (rest days out; skipped and missed count against) | ≥ 75% on track, below behind; unknown under 3 due |
| Key sessions | Same, for threshold, hard, long and race days | ≥ 80% on track; unknown under 2 |
| Fitness vs plan | Fitness today against the fitness the plan's own planned TSS would have built from the real fitness and fatigue the day before the window | ≥ +2 ahead, −3 to +2 on track, below behind |
| Race vs goal | Today's prediction for the A race against its goal time (only with a goal time) | ≥ 1% faster ahead, up to 2% slower on track, else behind |

Overall: behind if any known signal is behind, ahead if any is ahead and none behind, otherwise on track.

**To stay ahead:** the top 3 open or in-progress Insights cards in their usual priority order (severity, how long the gap has lasted, your responses), each with its action and "Make it a goal". "All insights" opens the full Insights page (Now, Weekly review, Monthly, Experiments, Forecast) at `/plan/insights`. Ranking by effect on the race goal is left for the AI-native work (Insights v3).

**Goals** moved here from Plan, unchanged.

## Not changed

No database changes. Overview is still the Today page. The Coach, Calendar, Settings and session pages are untouched apart from links.

## Tests

`src/engine/sprint16.test.ts`: menu (every path maps to one tab, one sub-tab lit per page, old addresses land under Plan or Metrics), progress (on track, behind, window, race ahead, overall), list (filters, search, totals, pages, badges). 240 tests, 237 pass and 3 replay tests skip without the local fixture.

## To try

1. Sidebar: every tab, collapse and reload (stays collapsed), Settings at the bottom.
2. Phone or a narrow window: bottom bar, More sheet, Coach button.
3. Old bookmarks: `/insights?view=week`, `/performance`, `/dashboard` land on the new pages.
4. Activities: search "tempo", filter Run, 12 months, page 2, a PR badge.
5. Plan → To do: Skip a session, Put it back. Plan → Progress with a plan running; add a goal time to the A race.
6. Metrics: each sub-tab; Fitness and Performance sport filters.
