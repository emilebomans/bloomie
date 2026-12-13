// Structured workout as a .FIT workout file, for copying onto the watch
// (Garmin's personal API can't push workouts). Encoded with Garmin's own FIT
// SDK. Conventions from the FIT workout profile:
//   duration_time in ms, duration_distance in cm (raw values below),
//   custom HR targets as bpm + 100, custom speed targets in mm/s,
//   a repeat step points back to its first step and carries the count,
//   custom power targets as W + 1000 (Sprint 14),
//   pool swims as sport swimming / lapSwimming with a 25 m pool,
//   strength sets as rep steps with an exercise category, named by
//   exercise_title messages so the watch shows the exercise.
import { Encoder, Profile } from "@garmin/fitsdk";
import { isRepeat, targetForSport, type PlanZones, type Step, type Workout } from "./library.ts";

const INTENSITY: Record<Step["kind"], string> = { warmup: "warmup", active: "active", recovery: "recovery", rest: "rest", cooldown: "cooldown" };
const SPORT: Record<Workout["sport"], string> = { running: "running", training: "training", cycling: "cycling", rowing: "rowing", swimming: "swimming" };
const camel = (snake: string) => snake.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const pace100 = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

type StepMesg = Record<string, unknown>;

function stepMesg(s: Step, index: number, z: PlanZones, name?: string, sport: Workout["sport"] = "running"): StepMesg {
  const m: StepMesg = { mesgNum: Profile.MesgNum.WORKOUT_STEP, messageIndex: index, wktStepName: (name ?? s.label).slice(0, 15), notes: s.label.slice(0, 50), intensity: INTENSITY[s.kind] };
  if (s.metres !== undefined) {
    m.durationType = "distance";
    m.durationValue = Math.round(s.metres * 100);
  } else if (s.seconds !== undefined && s.seconds > 0) {
    m.durationType = "time";
    m.durationValue = Math.round(s.seconds * 1000);
  } else {
    m.durationType = "open";
    m.durationValue = 0;
  }
  const t = targetForSport(s.zone, z, sport, s.metres !== undefined);
  if (t.kind === "power") {
    m.targetType = "power";
    m.targetValue = 0;
    m.customTargetValueLow = t.low + 1000;
    m.customTargetValueHigh = t.high + 1000;
  } else if (t.kind === "swim") {
    // Pool watches don't take pace targets; the pace goes in the step's notes.
    m.targetType = "open";
    m.targetValue = 0;
    m.notes = `${s.label}, ${pace100(t.fast)}–${pace100(t.slow)} per 100 m`.slice(0, 50);
  } else if (t.kind === "hr") {
    m.targetType = "heartRate";
    m.targetValue = 0;
    m.customTargetValueLow = t.low + 100;
    m.customTargetValueHigh = t.high + 100;
  } else if (t.kind === "pace") {
    // Speed in mm/s; the slow pace is the low speed.
    m.targetType = "speed";
    m.targetValue = 0;
    m.customTargetValueLow = Math.round((1000 / t.slow) * 1000);
    m.customTargetValueHigh = Math.round((1000 / t.fast) * 1000);
  } else {
    m.targetType = "open";
    m.targetValue = 0;
  }
  return m;
}

export function workoutSteps(w: Workout, z: PlanZones): StepMesg[] {
  const out: StepMesg[] = [];
  if (w.lifts?.length) return strengthSteps(w);
  for (const b of w.blocks) {
    if (isRepeat(b)) {
      const first = out.length;
      for (const s of b.steps) out.push(stepMesg(s, out.length, z, undefined, w.sport));
      out.push({
        mesgNum: Profile.MesgNum.WORKOUT_STEP,
        messageIndex: out.length,
        durationType: "repeatUntilStepsCmplt",
        durationValue: first,
        targetType: "open",
        targetValue: b.repeat,
      });
    } else out.push(stepMesg(b, out.length, z, undefined, w.sport));
  }
  if (!out.length) out.push({ mesgNum: Profile.MesgNum.WORKOUT_STEP, messageIndex: 0, wktStepName: "Open", durationType: "open", durationValue: 0, targetType: "open", targetValue: 0, intensity: "active" });
  // Strength and core: exercises go in the first step's notes.
  if (w.exercises?.length) out[0].notes = w.exercises.join("; ").slice(0, 200);
  return out;
}

/** Strength: each lift is a repeat of (reps step, rest step), sets times. */
function strengthSteps(w: Workout): StepMesg[] {
  const out: StepMesg[] = [];
  for (const l of w.lifts ?? []) {
    const first = out.length;
    out.push({ mesgNum: Profile.MesgNum.WORKOUT_STEP, messageIndex: out.length, wktStepName: l.name.slice(0, 15), notes: `${l.sets} × ${l.reps} ${l.name}`.slice(0, 50), intensity: "active", durationType: "reps", durationValue: l.reps, targetType: "open", targetValue: 0, exerciseCategory: camel(l.category), exerciseName: 0 });
    out.push({ mesgNum: Profile.MesgNum.WORKOUT_STEP, messageIndex: out.length, wktStepName: "Rest", intensity: "rest", durationType: "time", durationValue: l.restS * 1000, targetType: "open", targetValue: 0 });
    out.push({ mesgNum: Profile.MesgNum.WORKOUT_STEP, messageIndex: out.length, durationType: "repeatUntilStepsCmplt", durationValue: first, targetType: "open", targetValue: l.sets });
  }
  return out;
}

export function workoutFit(w: Workout, z: PlanZones, now = new Date()): Uint8Array {
  const steps = workoutSteps(w, z);
  const enc = new Encoder();
  enc.onMesg(Profile.MesgNum.FILE_ID, { type: "workout", manufacturer: "development", product: 0, serialNumber: 0x0b100e, timeCreated: now });
  const pool = w.sport === "swimming" && w.blocks.every((b) => (isRepeat(b) ? b.steps : [b]).every((s) => s.metres !== undefined || s.kind === "rest"));
  enc.onMesg(Profile.MesgNum.WORKOUT, { sport: SPORT[w.sport], ...(w.lifts?.length ? { subSport: "strengthTraining" } : {}), ...(pool ? { subSport: "lapSwimming", poolLength: 25, poolLengthUnit: "metric" } : {}), numValidSteps: steps.length, wktName: w.name.slice(0, 40) });
  for (const s of steps) {
    const { mesgNum, ...fields } = s;
    enc.onMesg(mesgNum as number, fields);
  }
  // Exercise names for the watch, one per category used.
  const seen = new Set<string>();
  let i = 0;
  for (const l of w.lifts ?? []) {
    const cat = camel(l.category);
    if (seen.has(cat)) continue;
    seen.add(cat);
    enc.onMesg(Profile.MesgNum.EXERCISE_TITLE, { messageIndex: i++, exerciseCategory: cat, exerciseName: 0, wktStepName: l.name.slice(0, 15) });
  }
  return enc.close();
}

/** A safe file name, letters, digits and dashes only. */
export const fitFileName = (w: Workout, date?: string) => `${date ? `${date}-` : ""}${w.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)}.fit`;
