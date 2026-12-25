# Sprint 12: plan compiler and adaptive engine

Status: built Dec 13, 2026 on branch `sprint-12-compiler`, on top of Sprint 11. Migration 0011 applied.

## Goal

One engine that changes the plan, and adapts each key session to how you've been performing.

**Gaps closed:** rigid plans; travel and availability; weak sequencing.

## What you'll notice

- **Today: three versions of each key session** (threshold, VO2max, long run). These are Productive (your level), Stretch (one level up, not offered on a red morning) and Maintenance (two down). On a red morning the third is Recovery instead (easy running). Each version shows its level, minutes, TSS and why. "Use this" is checked by the rules and can be undone.
- **Performance: progression levels** (1–10) for threshold, VO2max and long run. Each shows the last reason it moved, the history of what moved it, and a "Re-plan next week now" button.
- **Calendar: drag a planned session to another day.** The move is checked by the rules, or refused with the one that stopped it. On a phone, use "Move to" on the session's page.
- **Calendar: "Away, ill or busy?"** Add travel (with what's missing: running, gym, bike, pool), illness or a heavy work week, and the affected days are rebuilt. Removing the block undoes its changes. Blocked days are shaded.
- **Sunday re-plan:** at the 05:30 sync each Sunday, next week is compiled. Today shows "N changes, here's why" on Sunday and Monday, with one Undo for all.
- **Suggested zones:** when the rolling threshold estimate has held 14 days and differs from your zones (LTHR by 3 bpm or threshold pace by 3%), Today offers to update them. You can take heart rate only, or heart rate and pace, or dismiss it.
- **A new rule everywhere:** no VO2max session the day after a long run, and no long run the day after one.

## How it works

| Part | Where |
| --- | --- |
| Levels | `src/engine/plan/levels.ts`. Threshold: 1 + (work min − 12) ÷ 5.5, +0.5 for reps of 8 min or more, −0.3 for 2 min or less, +0.4 for rest ≤ 15% of work, −0.3 for ≥ 50%. VO2max: 1 + (work min − 8) ÷ 1.6, ±0.5 for rest ratio. Long: (min − 45) ÷ 12 + 1, plus marathon-pace minutes ÷ 30. Library examples: 3 × 8 min 3.7, 5 × 6 min 4.3, 4 × 10 min 6.6, 10 × 1 km 7.6; 5 × 3 min 5.4, 4 × 4 min 6, 6 × 3 min 7.3, 5 × 4 min 8.5; 75-min long run 3.5, 2 h 7.3. `atLevel` changes the rep count (or long-run length) to reach a level. |
| Library | New VO2max sessions: 4 × 4, 5 × 4 and 6 × 3 min. Rep variants are keys like `thr_5x6@7` (7 × 6 min). |
| Progression | `progression.ts`. After a graded session: 2+ reps missed or under 70% on or near target → −0.3. All on target (one close allowed) at no more than the expected RPE (threshold 6, VO2max 8, long 5) → up to +0.5, more when the session was above your level, nothing when it was 1+ below. RPE 2+ above expected → no rise (−0.2 if a rep was missed). Long runs: finished with drift under 5% → +0.3; under 80% done or drift over 8% → −0.3. 14 days without the zone → −0.1 a week after that. Starting levels: your best structured or long session of the last 12 weeks, minus 0.5, older ones counting less; defaults 3 / 2 / 3. |
| Compiler | `src/engine/compiler/compile.ts`: `compile(input)` in four passes. **Layout** handles blocks: illness → rest, then 3 easier days; travel → gym strength to home strength, bike to an easy run, no running → cross-training, and a key run moves to a free day of the same week if the rules allow; heavy work → one key session, the rest 45 min at most, no second sessions. **Pick** sets key sessions to your level (long runs only shortened). **Check** enforces the rules: no back-to-back quality, ≤ 2 hard days in a row, no VO2max next to the long run, the weekly running cap. A compiler change that breaks a rule is undone; a clash already in the plan is repaired by making the later session easy. **Emit** produces updates only, each with a reason. Locked sessions are never touched: ones you kept, made yourself, or accepted from the coach, plus done, skipped and past ones. |
| Variants | `variants.ts`, computed on Today from the session's original workout, your levels and this morning's readiness colour. |
| Zones | `zone-suggest.ts`: 14 good-quality daily estimates in a row, within 2 bpm and 2% of each other. |
| Jobs (05:30 sync) | Levels from newly analysed activities that completed a planned key session (once per activity), then the coming 7 days re-picked if a level moved. Then the slow fade. On Sundays, next week compiled and kept in `weekly_replans`. |
| Database side | `src/lib/data/compiler.ts` (levels, blocks, `compileRange` → one `applyPlanChange`, jobs); actions in `src/app/plan/compiler-actions.ts`. |

## Data (migration 0011)

`progression_levels` (zone, level, updated, last session, reason); `level_history` (each change, why, and the activity); `availability_blocks` (from, to, kind, missing, note, the plan change it made); `weekly_replans` (week, plan change, lines, problems); `plan_sessions` gains `variant` and `level`.

## What the data showed

- **No structured interval sessions in the last 12 weeks, and no run of 60 min or more.** Levels start at the defaults (threshold 3, VO2max 2, long run 3) and will move once planned key sessions are done and graded.
- **Your current plan has no threshold or VO2max sessions:** long runs of 35–45 min, easy runs with strides, and strength. The base template adds threshold work only from 2 h of running a week. Today's versions will appear for long runs now, and for quality sessions once the plan has them.
- **A dry run on your next two weeks:**
  - A plain re-plan changes nothing.
  - A London trip on 21–23 Dec with no gym and no running swaps Monday's gym session for strength at home, and Tuesday's strides run for easy cross-training.
  - Being ill on 14–15 Dec turns both days into rest.

## Differences from the backlog

- **The generator still builds new plans** (phases and weekly hours from race day, then the first layout). The compiler takes over every change after that. The backlog said to remove the generator once replay tests match. Those tests need the local fixture, and the Risks note said to keep the old path until the compiler has run your plan for 2 weeks.
- **The workout library stays in code**, with levels computed, not a database table. Nothing needed to edit it at runtime, and it keeps the engine pure.
- **Today's versions are worked out when Today opens**, not picked in a job, so they always use this morning's readiness.
- **Drag and drop works with a mouse.** On a phone, "Move to" on the session page does the same with the same checks. Touch dragging inside a month grid is fiddly, and a date picker is quicker.
- **"No pool" is recorded but changes nothing yet:** there are no swim sessions until Sprint 14.

## Done when

- [ ] Missing two reps of a threshold session lowers that level, and the next threshold session is easier, with the reason shown. (Engine test passes; needs a planned threshold session in the app.)
- [ ] A Mon–Wed travel block rebuilds the week around what's missing, with the weekly load roughly kept. (Engine test passes with no running and no gym; try one in the Calendar.)
- [ ] Dragging a VO2max session to the day after a long run is refused, with the rule named. (Guard test passes.)
- [ ] The Sunday diff matches what changed in the calendar. (They come from the same edits.)

## Tests

164 pass (13 new):
- levels and rep variants
- progression up, down, RPE and fade
- seeding from history
- variants on a red morning
- trip, gym, illness and work-week blocks
- locked sessions left alone
- the new guard rule
- zone suggestions
- a property test: over 1,000 random plans, blocks and levels, the compiler never adds a broken rule, never touches a locked, past or done session, and never moves a session out of its week

3 replay tests skip without the fixture.
