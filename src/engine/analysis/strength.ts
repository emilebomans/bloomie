// Strength sessions: sets, volume load, estimated 1RM and progress per lift.
//
// Volume load = Σ reps × kg over working sets (Haff 2010, the usual measure of
// resistance-training volume). Estimated 1RM uses Epley (1985):
// 1RM = kg × (1 + reps/30), trusted up to 12 reps; beyond that the estimate
// drifts, so those sets count for volume only. Bodyweight sets (no kg) count
// reps but no load.

export type SetKind = "active" | "rest";

export type StrengthSet = {
  order: number;
  exercise: string;
  /** Garmin exercise category, e.g. "squat", when known. */
  category: string | null;
  reps: number | null;
  kg: number | null;
  seconds: number | null;
  kind: SetKind;
};

export type Muscle = "legs" | "posterior chain" | "push" | "pull" | "core" | "full body" | "other";

/** Garmin categories (camelCase from the file, UPPER_SNAKE from the API) → a readable name. */
export function categoryLabel(c: string | null | undefined): string {
  if (!c) return "Exercise";
  const words = c.includes("_") ? c.toLowerCase().split("_") : c.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(" ");
  const s = words.join(" ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const normCategory = (c: string | null | undefined): string | null => (c ? categoryLabel(c).toLowerCase().replace(/ /g, "_") : null);

const MUSCLE: Record<string, Muscle> = {
  squat: "legs", lunge: "legs", calf_raise: "legs", leg_curl: "posterior chain", plyo: "legs", sled: "legs",
  deadlift: "posterior chain", hip_raise: "posterior chain", hip_swing: "posterior chain", hyperextension: "posterior chain", hip_stability: "posterior chain",
  bench_press: "push", push_up: "push", shoulder_press: "push", triceps_extension: "push", flye: "push", lateral_raise: "push",
  row: "pull", pull_up: "pull", curl: "pull", shrug: "pull", shoulder_stability: "pull",
  core: "core", crunch: "core", plank: "core", sit_up: "core", leg_raise: "core", chop: "core",
  olympic_lift: "full body", total_body: "full body", carry: "full body", sandbag: "full body",
};

export function muscleFor(category: string | null): Muscle {
  return (category && MUSCLE[normCategory(category)!]) || "other";
}

/** Lifts offered in the set editor, with their Garmin category. */
export const COMMON_EXERCISES: { name: string; category: string }[] = [
  { name: "Back squat", category: "squat" },
  { name: "Goblet squat", category: "squat" },
  { name: "Bulgarian split squat", category: "lunge" },
  { name: "Walking lunge", category: "lunge" },
  { name: "Step-up", category: "lunge" },
  { name: "Deadlift", category: "deadlift" },
  { name: "Romanian deadlift", category: "deadlift" },
  { name: "Single-leg RDL", category: "deadlift" },
  { name: "Hip thrust", category: "hip_raise" },
  { name: "Calf raise", category: "calf_raise" },
  { name: "Single-leg calf raise", category: "calf_raise" },
  { name: "Nordic curl", category: "leg_curl" },
  { name: "Box jump", category: "plyo" },
  { name: "Bench press", category: "bench_press" },
  { name: "Push-up", category: "push_up" },
  { name: "Overhead press", category: "shoulder_press" },
  { name: "Triceps extension", category: "triceps_extension" },
  { name: "Pull-up", category: "pull_up" },
  { name: "Bent-over row", category: "row" },
  { name: "Seated row", category: "row" },
  { name: "Biceps curl", category: "curl" },
  { name: "Plank", category: "plank" },
  { name: "Side plank", category: "plank" },
  { name: "Dead bug", category: "core" },
  { name: "Pallof press", category: "chop" },
  { name: "Hanging leg raise", category: "leg_raise" },
  { name: "Farmer's carry", category: "carry" },
];

export function epley1rm(kg: number | null, reps: number | null): number | null {
  if (!kg || kg <= 0 || !reps || reps <= 0 || reps > 12) return null;
  return reps === 1 ? kg : kg * (1 + reps / 30);
}

export type LiftSummary = {
  exercise: string;
  category: string | null;
  muscle: Muscle;
  sets: number;
  reps: number;
  volumeKg: number;
  heaviest: { kg: number; reps: number } | null;
  e1rm: number | null;
};

const working = (sets: StrengthSet[]) => sets.filter((s) => s.kind === "active" && (s.reps ?? 0) > 0);

export function volumeLoad(sets: StrengthSet[]): number {
  return working(sets).reduce((p, s) => p + (s.reps ?? 0) * (s.kg ?? 0), 0);
}

/** One line per lift, in the order first done. */
export function liftSummaries(sets: StrengthSet[]): LiftSummary[] {
  const by = new Map<string, LiftSummary>();
  for (const s of working([...sets].sort((a, b) => a.order - b.order))) {
    const key = s.exercise.trim().toLowerCase();
    const cur = by.get(key) ?? { exercise: s.exercise.trim(), category: s.category, muscle: muscleFor(s.category), sets: 0, reps: 0, volumeKg: 0, heaviest: null, e1rm: null };
    cur.sets++;
    cur.reps += s.reps ?? 0;
    cur.volumeKg += (s.reps ?? 0) * (s.kg ?? 0);
    if (s.kg && (!cur.heaviest || s.kg > cur.heaviest.kg || (s.kg === cur.heaviest.kg && (s.reps ?? 0) > cur.heaviest.reps))) cur.heaviest = { kg: s.kg, reps: s.reps ?? 0 };
    const e = epley1rm(s.kg, s.reps);
    if (e !== null && (cur.e1rm === null || e > cur.e1rm)) cur.e1rm = e;
    by.set(key, cur);
  }
  return [...by.values()];
}

export type ProgressPoint = { date: string; activityId: number; e1rm: number | null; topKg: number | null; volumeKg: number; reps: number };

/** A series per lift across sessions, oldest first. */
export function progression(sessions: { date: string; activityId: number; sets: StrengthSet[] }[]): Map<string, { exercise: string; muscle: Muscle; points: ProgressPoint[] }> {
  const out = new Map<string, { exercise: string; muscle: Muscle; points: ProgressPoint[] }>();
  for (const sess of [...sessions].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const l of liftSummaries(sess.sets)) {
      const key = l.exercise.toLowerCase();
      const cur = out.get(key) ?? { exercise: l.exercise, muscle: l.muscle, points: [] };
      cur.points.push({ date: sess.date, activityId: sess.activityId, e1rm: l.e1rm, topKg: l.heaviest?.kg ?? null, volumeKg: l.volumeKg, reps: l.reps });
      out.set(key, cur);
    }
  }
  return out;
}

/** Change in estimated 1RM (or top kg, or reps for bodyweight lifts) from the first to the last point, %. */
export function progressPct(points: ProgressPoint[]): number | null {
  const pick = (p: ProgressPoint) => p.e1rm ?? p.topKg ?? (p.reps || null);
  const vals = points.map(pick).filter((v): v is number => v !== null);
  if (vals.length < 2 || !vals[0]) return null;
  return ((vals[vals.length - 1] - vals[0]) / vals[0]) * 100;
}
