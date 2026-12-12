# Sprint 8 spec: Foundation

Status: approved and built Dec 12, 2026 (PRs 1 to 5 on `sprint-8-foundation`). See "As built" at the end. Branch: `sprint-8-foundation`. Size: about 12 h (smaller than the backlog's 14 h, see "What's already there").

## Goal

Restructure Bloomie so later sprints are faster to build and safe to change, with no loss of any current feature.

**Gaps closed:** undo and history; first step on data in silos.

## What's already there (found Dec 12 at commit 22fcfd7)

- `src/lib/metrics`, `insights`, `plan`, `predict` and `coach/guard.ts` already import nothing from Supabase and call no `fetch`. The move to `src/engine/` is file moves and import paths only.
- `.github/workflows/ci.yml` already runs test, typecheck and build on every pull request and push to main. Missing: branch protection on main, so a red check actually blocks a merge.
- `sync_runs` already exists, so the health card reads it instead of a new table.
- 95 tests pass.

## What you'll notice

1. **Undo** on every plan change in Calendar, Today and the session page, with what changed, who changed it (you, a rule or the coach) and why.
2. **A red card on Today** when the last sync failed, is older than 26 h, or a required key is missing.
3. **Settings → System:** last sync, the last 14 job runs, which keys are set (yes or no only), and the feature flags with on/off switches.

Nothing else on any page changes.

## Work, in pull requests

| PR | Contents | Logic change |
| --- | --- | --- |
| 1. Move (done) | `src/lib/{metrics,insights,plan,predict}` move to `src/engine/<name>/`, `coach/guard.ts` to `src/engine/guard/`, and the pure helpers `format`, `intensity`, `sports` and `analytics` to `src/engine/shared/`. 35 files moved, imports rewritten in 54. `src/engine/purity.test.ts` fails if engine code imports anything outside `src/engine` (type-only imports, `node:` and `@garmin/fitsdk` are allowed), calls `fetch` or reads `process.env`. No ESLint: the repo has none, and the test does the job without a new dependency | None. 96 tests pass |
| 2. Events and plan versions | Migration 0007. `emitEvent(type, source, payload)` in `src/data/events.ts`. `applyPlanChange(change, source, reason)` in `src/data/plan-changes.ts`, used by all 9 places that write `plan_sessions` today (`app/plan/actions.ts` ×6, `coach/state.ts` ×2, `data/plan.ts` ×1). Each call saves a `plan_versions` row with the diff and emits an event. `undoPlanChange(versionId)` restores. The morning rules' "Keep the original" uses undo | Write path only |
| 3. Events everywhere else | `emitEvent` in workout log, insight answers, experiments, zone accepts, coach accept and decline, and each sync run | None |
| 4. Snapshot and rebuild | `buildAthleteState(date)` in `src/engine/state/` (fitness, fatigue, form, readiness, today's plan, top 3 insights, next race), written at the end of the 05:30 sync and read by Today. `npm run rebuild` clears `daily_load`, `threshold_estimates`, `activity_profiles` and `athlete_state`, then recomputes them from raw data | Today reads the snapshot, falling back to live if today's row is missing |
| 5. Replay tests, flags and health | `npm run fixture` exports your history to `test/fixtures/` (git-ignored, on your Mac only). Replay tests compare daily load, fitness on 10 fixed dates and the threshold estimates with stored values. `settings` table with `getFlag(name)`. `/api/health` and the red card. Settings → System | None |

Each PR gets a Vercel preview. Production only changes when you approve the merge.

## Data (migration 0007)

- `athlete_events`: id, at, type, source (`you`, `rule`, `coach`, `sync`), entity, entity_id, payload JSON. Append-only; no update or delete policy.
- `plan_versions`: id, plan_id, at, source, reason, diff JSON, before JSON, undone_by.
- `athlete_state`: date (primary key), state JSON, engine_version, built_at.
- `settings`: key (primary key), value JSON, updated_at.

All four get row-level security for your user id, like the existing tables. The migration is tried on a Supabase branch before it touches the live project.

## Tests

- `applyPlanChange` and undo: skip, remove, add, move, and a regenerated plan (many rows), each undone back to the same rows.
- Replay tests on the fixture (run on your Mac; CI skips them when the fixture is missing).
- Engine purity test.
- The 95 existing tests still pass.

## Done when

- [ ] `npm run rebuild` gives the same daily load and fitness numbers as before, with zero differences.
- [ ] Skipping a session and pressing undo restores it, and both show in `athlete_events`.
- [ ] A pull request with a failing test can't be merged (needs branch protection, see below).
- [ ] Removing a key in a preview shows the red card.
- [ ] You've used it for one training week.

## Risks

- **The move touches many imports.** PR 1 contains moves only and is merged before any logic changes.
- **Undo of a regenerated plan** can involve hundreds of rows. The `before` snapshot stores only the sessions that changed, from today forward.
- **Snapshot drift:** if Today reads a stale snapshot, numbers could disagree with other pages. The snapshot stores `built_at`, and Today rebuilds it when it's older than the latest sync.

## Needs you

1. **Approve this spec** (or comment on it).
2. **Vercel keys:** `SUPABASE_SERVICE_ROLE_KEY`, `GARMIN_PERSONAL_API_KEY` and `CRON_SECRET` are not set in the Vercel project, so the 05:30 sync can't run in production. Copy them from `.env.local` into Vercel → bloomie → Settings → Environment Variables (Production and Preview), then redeploy.
3. **Branch protection:** GitHub → bloomie → Settings → Branches → add a rule for `main` requiring the `check` status. About 1 minute.
4. **The coach fix** in `src/lib/coach/run.ts` is still uncommitted on main. It shortens tool results sent to Groq and shows clearer errors. It needs committing and pushing to main.

## As built (Dec 12, 2026)

- **PR 1, move:** as planned. A purity test in place of ESLint (the repo has no linter).
- **PR 2, versions and undo:** `applyPlanChange(db, ops, meta)` in `src/lib/data/plan-changes.ts` takes insert, update and delete operations on `plan_sessions` and `plans`. The diff, the one-line summary ("Skipped Easy 40 min on Mon 14 Dec") and the undo operations are pure code in `src/engine/changes/`, with 7 tests, including a 120-session plan regeneration undone back to the old plan. A new plan is saved archived and made active inside the change, so an undo restores the previous plan too. An undo never restores `adjusted_on`, so the morning rules don't redo an undone change the same day. Changes that alter only bookkeeping fields leave no version. "Keep the original" stays its own action but goes through `applyPlanChange`, so it can be undone too. Undo shows on Today, Calendar and the session page, and `/plan/history` lists every change.
- **PR 3, events:** 17 event types, from workout and wellness logs to coach decisions and sync runs. A failed event write never breaks the action.
- **PR 4, snapshot and rebuild:** Today reads readiness, load and the insight line from `athlete_state`, rebuilt on the spot if it's missing, from an older engine version, or older than the last sync or action. **`npm run rebuild` compares by default and writes nothing**; `npm run rebuild -- --write` replaces the stored values. Clearing production tables before checking them seemed the wrong way round.
- **PR 5:** `npm run fixture` and three replay tests (TSS for every activity, daily load for every day plus 10 fixed dates, threshold estimates), skipped when the fixture is missing, as in CI. Two flags (`undo_bar`, `health_card`), both on. `/api/health` answers a signed-in user or the cron secret. Settings → System shows health, keys (set or not), the last 14 syncs, flags and the activity log.
- **Tests:** 111 pass, 3 replay tests skip without the fixture.
