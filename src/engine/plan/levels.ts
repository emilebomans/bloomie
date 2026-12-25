// Workout levels (1–10): how much a session asks of you, from its stress.
//
// Three progressions, each with its own ladder:
//   threshold  subthreshold and threshold reps (Norwegian sessions)
//   vo2        hard reps: 5K effort and faster, hills
//   long       the long run
// A level comes from the minutes of work at intensity, adjusted for rep
// length and the rest between reps (longer reps and shorter rests are harder),
// or from the minutes of the long run. The scale is set so the library's
// staple sessions spread across it: 3 × 8 min sits at 3.7, 5 × 6 min at 4.3,
// 4 × 10 min at 6.6, 10 × 1 km at 7.6; 10 × 60 s hills at 1.8, 5 × 3 min at 5.4, 4 × 4 min at 6,
// 5 × 4 min at 8.5; a 75-min long run at 3.5, 2 h at 7.3.
import { flatten, isRepeat, longRun, paceFor, stepSeconds, withReps, type PlanZones, type Workout } from "./library.ts";

export type ProgZone = "threshold" | "vo2" | "long";
export const PROG_ZONES: ProgZone[] = ["threshold", "vo2", "long"];
export const ZONE_LABEL: Record<ProgZone, string> = { threshold: "Threshold", vo2: "VO2max", long: "Long run" };

const clamp = (x: number) => Math.round(Math.min(10, Math.max(1, x)) * 10) / 10;

/** Level from work minutes, average rep length (min) and rest ÷ work. */
export function sessionLevel(zone: ProgZone, workMin: number, repMin: number, restRatio: number): number {
  if (zone === "long") return clamp((workMin - 45) / 12 + 1);
  if (zone === "threshold") {
    let l = 1 + (workMin - 12) / 5.5;
    if (repMin >= 8) l += 0.5;
    else if (repMin <= 2) l -= 0.3;
    if (restRatio <= 0.15) l += 0.4;
    else if (restRatio >= 0.5) l -= 0.3;
    return clamp(l);
  }
  let l = 1 + (workMin - 8) / 1.6;
  if (restRatio <= 0.5) l += 0.5;
  else if (restRatio >= 1) l -= 0.5;
  return clamp(l);
}

export type WorkoutLevel = { zone: ProgZone; level: number; workMin: number };

/** The progression a workout belongs to and its level, or null for easy, strength and other sessions. */
export function workoutLevel(w: Workout, z: PlanZones): WorkoutLevel | null {
  if (w.sport !== "running") return null;
  if (w.type === "long") {
    const steps = flatten(w.blocks);
    const min = steps.reduce((a, s) => a + stepSeconds(s, z), 0) / 60;
    const mp = steps.filter((s) => s.zone === "race").reduce((a, s) => a + stepSeconds(s, z), 0) / 60;
    return { zone: "long", level: clamp(sessionLevel("long", min, 0, 0) + mp / 30), workMin: min };
  }
  if (w.type !== "threshold" && w.type !== "hard") return null;
  const zone: ProgZone = w.type === "hard" ? "vo2" : "threshold";
  const steps = flatten(w.blocks);
  const work = steps.filter((s) => s.kind === "active" && ["subthreshold", "threshold", "hard"].includes(s.zone));
  if (!work.length) return null;
  const workSec = work.reduce((a, s) => a + stepSeconds(s, z), 0);
  const restSec = steps.filter((s) => s.kind === "recovery" || s.kind === "rest").reduce((a, s) => a + stepSeconds(s, z), 0);
  const repMin = workSec / 60 / work.length;
  return { zone, level: sessionLevel(zone, workSec / 60, repMin, work.length > 1 ? restSec / workSec : 0), workMin: workSec / 60 };
}

/**
 * The same session at a target level: more or fewer reps (2 to 40), or a
 * longer or shorter long run (in 5-min steps, 40 to 180 min). Returns the
 * closest it can get.
 */
export function atLevel(w: Workout, target: number, z: PlanZones): Workout {
  const cur = workoutLevel(w, z);
  if (!cur) return w;
  if (cur.zone === "long") {
    if (w.key.startsWith("mp_")) return w; // marathon-pace long runs keep their shape
    let best = w;
    let gap = Infinity;
    for (let min = 40; min <= 180; min += 5) {
      const c = longRun(min);
      const l = workoutLevel(c, z)!.level;
      if (Math.abs(l - target) < gap - 1e-9) {
        gap = Math.abs(l - target);
        best = c;
      }
    }
    return best;
  }
  const rep = w.blocks.find(isRepeat);
  if (!rep) return w;
  let best = w;
  let gap = Math.abs(cur.level - target);
  for (let n = 2; n <= 40; n++) {
    const c = withReps(w, n);
    if (!c) continue;
    const l = workoutLevel(c, z)?.level ?? 0;
    if (Math.abs(l - target) < gap - 1e-9) {
      gap = Math.abs(l - target);
      best = c;
    }
  }
  return best;
}

/** Roughly how hard a session at this level should feel (RPE 1–10), for checking how a session went. */
export function expectedRpe(zone: ProgZone): number {
  return zone === "vo2" ? 8 : zone === "threshold" ? 6 : 5;
}

/** A structured session from the watch, judged as a level (for starting levels from history). */
export function achievedLevel(reps: { seconds: number; speedMps: number | null }[], restSec: number, z: PlanZones): WorkoutLevel | null {
  if (!reps.length) return null;
  const work = reps.reduce((a, r) => a + r.seconds, 0);
  const repMin = work / 60 / reps.length;
  const sp = reps.map((r) => r.speedMps).filter((v): v is number => v !== null && v > 0);
  const pace = sp.length ? 1000 / (sp.reduce((a, b) => a + b, 0) / sp.length) : null;
  // Short reps clearly faster than threshold are VO2max work.
  const zone: ProgZone = pace !== null && repMin <= 5 && pace < paceFor("threshold", z) * 0.96 ? "vo2" : "threshold";
  return { zone, level: sessionLevel(zone, work / 60, repMin, reps.length > 1 ? restSec / work : 0), workMin: work / 60 };
}

/**
 * A level for any workout, for the library (Sprint 14). Runs use the run
 * scales above. Bike and swim use the same scales with their work minutes
 * weighted for how much less they load you per minute than running: bike work
 * × 0.75 and endurance rides × 0.6; swim work × 0.6. These levels compare
 * workouts within a sport; only run levels move with your sessions.
 */
export function anyLevel(w: Workout, z: PlanZones): number | null {
  if (w.sport === "running") return workoutLevel(w, z)?.level ?? null;
  if (w.sport !== "cycling" && w.sport !== "swimming") return null;
  const steps = flatten(w.blocks);
  const sec = (s: (typeof steps)[number]) => stepSeconds(s, z, w.sport);
  const work = steps.filter((s) => s.kind === "active" && ["subthreshold", "threshold", "hard", "race"].includes(s.zone));
  const f = w.sport === "cycling" ? 0.75 : 0.6;
  if (!work.length) {
    const min = steps.reduce((a, s) => a + sec(s), 0) / 60;
    return sessionLevel("long", min * (w.sport === "cycling" ? 0.6 : 0.5) + 30, 0, 0);
  }
  const workSec = work.reduce((a, s) => a + sec(s), 0);
  const restSec = steps.filter((s) => s.kind === "recovery" || s.kind === "rest").reduce((a, s) => a + sec(s), 0);
  const zone: ProgZone = work.some((s) => s.zone === "hard") ? "vo2" : "threshold";
  return sessionLevel(zone, (workSec / 60) * f, workSec / 60 / work.length, restSec / workSec);
}
