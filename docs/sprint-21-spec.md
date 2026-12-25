# Sprint 21: Claude and the other connections

Built Dec 25, 2026.

## Claude

- **Coach:** Claude Sonnet 5.6 (`claude-sonnet-5-6`). **Activity summaries:** Claude Haiku 5.5 (`claude-haiku-5-5`). Change with `CLAUDE_COACH_MODEL` and `CLAUDE_FAST_MODEL`.
- **Order:** Claude, Gemini, Cloudflare, Groq, for whichever keys are set. A limit or error hands the reply to the next, even mid-reply; what Claude already looked up goes along as text. `COACH_PROVIDERS=claude` never uses a free tier.
- **Monthly cap:** `CLAUDE_MONTHLY_BUDGET_USD`, default 10. Checked before every call against `provider_usage.cost_usd`; one call can go past it. If spending can't be read or saved, Claude is skipped. Calls that time out count at their highest possible cost. Prices are in `src/engine/coach/claude.ts` and must be updated when a model or price changes; unknown models count high.
- **Caching:** the rules and tools are cached apart from the daily snapshot, so later steps of a reply cost less.
- The guard, the Accept cards and the number check on summaries are unchanged. The model still can't change anything itself.

## Workouts to the watch

- Garmin's personal API can't take workouts. Bloomie writes the next 7 days (1 to 14) as events in intervals.icu, which uploads them to Garmin Connect.
- Runs after every plan change and at the morning sync. Off until switched on in Settings → Connections; switching it off removes the upcoming ones.
- Written as intervals.icu workout text, not as .FIT: its importer has been reported to drop rep steps and misread distances.
- Heart rate can only be a percentage of the threshold set in intervals.icu, so Bloomie reads that threshold and works back from its own bpm. Percentages are whole numbers, so a target can be off by about 1 bpm. Without a threshold there, the workout goes without heart-rate targets and Connections says so.
- Strength goes as a list of exercises. The .FIT download still has the sets and reps as steps.
- Only events with an id Bloomie made (`bloomie-s<session>`) are changed or deleted. If the plan can't be read, nothing is deleted.

## Settings → Connections

Each app, whether its key is set, how to get one, and a Test that changes nothing. Keys stay in the environment.

## Removed: work-calendar invites

The invites by email (PR #9) are out: the employer won't allow them. The code is in git at commit `8216ad8` if a way turns up. The tables from migration 0015 stay, empty. A session's start time stays, for Nutrition and the watch.

## Data

Migration 0019: `provider_usage.cost_usd`, function `add_provider_usage`, table `workout_pushes` (RLS "own rows"). Until it is applied, Claude stays paused and nothing goes to the watch; the rest works.

## Not tested

No live call to Claude or intervals.icu yet: there were no keys. Tests use stand-in answers. To check on the real watch: heart-rate and pace targets, repeats, and steps without a target.
