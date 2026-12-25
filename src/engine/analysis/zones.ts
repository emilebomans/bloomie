// Planned against actual time in the three Norwegian-method bands, and the
// planned reps of a workout with their targets.
//
// Actual time comes from second-by-second HR (each sample counts for the
// seconds since the one before, at most 5). Planned time comes from the
// workout's steps: easy, recovery and open steps are easy; subthreshold,
// threshold and marathon-pace steps are threshold; hard steps and strides are
// hard. HR lags the effort by a minute or so, so short reps always show less
// actual threshold or hard time than planned.
import { flatten, paceFor, stepSeconds, targetFor, type PlanZones, type Workout, type Zone } from "../plan/library.ts";
import type { Split } from "../shared/intensity.ts";
import type { PlannedRep } from "./intervals.ts";
import { clean, weights, type Sample } from "./samples.ts";

const BAND: Record<Zone, keyof Split> = { easy: "easy", recovery: "easy", open: "easy", subthreshold: "threshold", threshold: "threshold", race: "threshold", hard: "hard", stride: "hard" };

export function plannedSplit(w: Workout, z: PlanZones): Split {
  const out: Split = { easy: 0, threshold: 0, hard: 0 };
  for (const s of flatten(w.blocks)) out[BAND[s.zone]] += stepSeconds(s, z);
  return out;
}

export function actualSplit(samples: Sample[], lthr: number, lt1: number): Split | null {
  const s = clean(samples);
  const w = weights(s);
  const out: Split = { easy: 0, threshold: 0, hard: 0 };
  let n = 0;
  s.forEach((r, i) => {
    if (r.hr === null || r.hr < 40) return;
    n += w[i];
    if (r.hr < lt1) out.easy += w[i];
    else if (r.hr <= lthr) out.threshold += w[i];
    else out.hard += w[i];
  });
  return n >= 60 ? out : null;
}

/** The reps of a workout worth grading: every active step that isn't easy running. */
export function plannedReps(w: Workout, z: PlanZones): PlannedRep[] {
  return flatten(w.blocks)
    .filter((s) => s.kind === "active" && !["easy", "recovery", "open"].includes(s.zone))
    .map((s) => {
      const p = paceFor(s.zone, z);
      return { label: s.label, seconds: s.seconds, metres: s.metres, zone: s.zone, target: targetFor(s.zone, z, s.metres !== undefined), shortPace: { slow: Math.round(p * 1.04), fast: Math.round(p * 0.96) } };
    });
}
