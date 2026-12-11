// Goals tied to Insights measures, so progress is tracked from data and a goal
// can be made straight from a gap card. Manual goals (no measure) are ticked off by hand.
import type { Measure } from "../insights/types.ts";

/** Default targets when a goal is made from a measure. Measures without one can't be a goal. */
export const GOAL_DEFAULTS: Record<string, { target: number; title: string; direction: "higher" | "lower" }> = {
  "sleep.duration": { target: 7.5, title: "Sleep 7 h 30 a night", direction: "higher" },
  "sleep.regularity": { target: 45, title: "Steady sleep times (mid-sleep spread under 45 min)", direction: "lower" },
  "intensity.easy": { target: 80, title: "80% of run time easy", direction: "higher" },
  "consistency.frequency": { target: 4, title: "4 runs a week", direction: "higher" },
  "consistency.long": { target: 75, title: "A 75-minute long run", direction: "higher" },
  "strength.frequency": { target: 2, title: "Strength twice a week", direction: "higher" },
  "recovery.rhr": { target: 52, title: "Resting HR back to 52", direction: "lower" },
  "stress.garmin": { target: 30, title: "Garmin stress under 30", direction: "lower" },
  "inputs.wellness": { target: 10, title: "Log wellness 10 days in 14", direction: "higher" },
};

export type GoalRow = {
  id: number;
  title: string;
  measure_key: string | null;
  target: number | null;
  direction: "higher" | "lower" | null;
  due_date: string | null;
  status: "active" | "done" | "dropped";
  notes: string | null;
  created_at: string;
};

export type GoalProgress = { value: number | null; met: boolean | null; pct: number | null };

/** Where a goal stands now. pct is how far from the starting value to the target, when a start is given. */
export function goalProgress(g: GoalRow, measures: Measure[], start: number | null = null): GoalProgress {
  if (!g.measure_key || g.target === null) return { value: null, met: null, pct: null };
  const m = measures.find((x) => x.key === g.measure_key);
  const value = m?.value ?? null;
  if (value === null) return { value: null, met: null, pct: null };
  const dir = g.direction ?? m?.better ?? "higher";
  const met = dir === "higher" ? value >= g.target : value <= g.target;
  let pct: number | null = null;
  if (start !== null && start !== g.target) pct = Math.max(0, Math.min(100, Math.round(((value - start) / (g.target - start)) * 100)));
  if (met) pct = 100;
  return { value, met, pct };
}
