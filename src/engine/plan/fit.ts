// Structured workout as a .FIT workout file, for copying onto the watch
// (Garmin's personal API can't push workouts). Encoded with Garmin's own FIT
// SDK. Conventions from the FIT workout profile:
//   duration_time in ms, duration_distance in cm (raw values below),
//   custom HR targets as bpm + 100, custom speed targets in mm/s,
//   a repeat step points back to its first step and carries the count.
import { Encoder, Profile } from "@garmin/fitsdk";
import { isRepeat, targetFor, type PlanZones, type Step, type Workout } from "./library.ts";

const INTENSITY: Record<Step["kind"], string> = { warmup: "warmup", active: "active", recovery: "recovery", rest: "rest", cooldown: "cooldown" };
const SPORT: Record<Workout["sport"], string> = { running: "running", training: "training", cycling: "cycling", rowing: "rowing" };

type StepMesg = Record<string, unknown>;

function stepMesg(s: Step, index: number, z: PlanZones, name?: string): StepMesg {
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
  const t = targetFor(s.zone, z, s.metres !== undefined);
  if (t.kind === "hr") {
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
  for (const b of w.blocks) {
    if (isRepeat(b)) {
      const first = out.length;
      for (const s of b.steps) out.push(stepMesg(s, out.length, z));
      out.push({
        mesgNum: Profile.MesgNum.WORKOUT_STEP,
        messageIndex: out.length,
        durationType: "repeatUntilStepsCmplt",
        durationValue: first,
        targetType: "open",
        targetValue: b.repeat,
      });
    } else out.push(stepMesg(b, out.length, z));
  }
  if (!out.length) out.push({ mesgNum: Profile.MesgNum.WORKOUT_STEP, messageIndex: 0, wktStepName: "Open", durationType: "open", durationValue: 0, targetType: "open", targetValue: 0, intensity: "active" });
  // Strength and core: exercises go in the first step's notes.
  if (w.exercises?.length) out[0].notes = w.exercises.join("; ").slice(0, 200);
  return out;
}

export function workoutFit(w: Workout, z: PlanZones, now = new Date()): Uint8Array {
  const steps = workoutSteps(w, z);
  const enc = new Encoder();
  enc.onMesg(Profile.MesgNum.FILE_ID, { type: "workout", manufacturer: "development", product: 0, serialNumber: 0x0b100e, timeCreated: now });
  enc.onMesg(Profile.MesgNum.WORKOUT, { sport: SPORT[w.sport], numValidSteps: steps.length, wktName: w.name.slice(0, 40) });
  for (const s of steps) {
    const { mesgNum, ...fields } = s;
    enc.onMesg(mesgNum as number, fields);
  }
  return enc.close();
}

/** A safe file name, letters, digits and dashes only. */
export const fitFileName = (w: Workout, date?: string) => `${date ? `${date}-` : ""}${w.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)}.fit`;
