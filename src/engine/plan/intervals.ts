// A planned session as an intervals.icu calendar event, which intervals.icu
// passes on to Garmin Connect and the watch. Written in its own workout text
// rather than as our .FIT: its .FIT importer drops rep steps and misreads
// distances (forum topic 131081, Aug 2026).
//
// Text rules (forum topic 123701): "- cue 10m target intensity=..."; `m` is
// minutes and `mtr` metres; repeats are a "5x" line with blank lines around.
// Heart rate can only be a percentage of threshold HR, so it is worked out from
// the threshold set in intervals.icu and lands on our bpm.
import { isRepeat, targetForSport, type PlanZones, type SessionType, type Step, type Workout } from "./library.ts";

export type IcuEvent = { category: "WORKOUT"; external_id: string; start_date_local: string; name: string; type: string; description: string; moving_time?: number };
export type WorkoutText = { text: string; warnings: string[] };

const INTENSITY: Record<Step["kind"], string> = { warmup: "warmup", active: "active", recovery: "recovery", rest: "rest", cooldown: "cooldown" };
const CUE: Record<Step["zone"], string> = { easy: "Easy", recovery: "Recovery", subthreshold: "Just under threshold", threshold: "Threshold", hard: "Hard", stride: "Stride", race: "Race pace", open: "Free" };

/** Digits in a cue would be read as the step's length, so labels with any fall back to a plain word. */
const cueOf = (s: Step) => (/\d|[%=]/.test(s.label) || !s.label.trim() ? CUE[s.zone] : s.label.replace(/[\r\n]+/g, " ").trim());

function duration(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}h` : ""}${m ? `${m}m` : ""}${s % 60 ? `${s % 60}s` : ""}`;
}
const mmss = (s: number) => {
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`;
};

export function icuType(w: Workout, t: SessionType): string {
  if (w.sport === "running") return "Run";
  if (w.sport === "cycling") return "Ride";
  if (w.sport === "swimming") return "Swim";
  if (w.sport === "rowing") return "Rowing";
  return t === "strength" || t === "core" ? "WeightTraining" : "Workout";
}

/** `icuLthr` is the threshold HR set in intervals.icu for this sport, or null if none is. */
export function workoutText(w: Workout, z: PlanZones, icuLthr: number | null): WorkoutText {
  const warnings = new Set<string>();
  const line = (s: Step): string | null => {
    const len = s.metres !== undefined ? `${Math.round(s.metres)}mtr` : s.seconds ? duration(s.seconds) : "";
    if (!len) return null;
    const t = targetForSport(s.zone, z, w.sport, s.metres !== undefined);
    let target = "";
    if (t.kind === "power") target = `${t.low}-${t.high}w`;
    else if (t.kind === "pace") target = `${mmss(t.fast)}/km-${mmss(t.slow)}/km Pace`;
    else if (t.kind === "swim") target = `${mmss(t.fast)}/100m-${mmss(t.slow)}/100m Pace`;
    else if (t.kind === "hr") {
      if (icuLthr) target = `${Math.round((t.low / icuLthr) * 100)}-${Math.round((t.high / icuLthr) * 100)}% LTHR`;
      else warnings.add("No threshold heart rate set in intervals.icu, so heart-rate targets are left out");
    }
    return ["-", cueOf(s), len, target, `intensity=${INTENSITY[s.kind]}`].filter(Boolean).join(" ");
  };
  const about = [w.summary, ...(w.lifts ?? []).map((l) => `${l.name}: ${l.sets} × ${l.reps}, rest ${l.restS} s`), ...(w.lifts?.length ? [] : (w.exercises ?? []))].filter(Boolean).join("\n");
  const parts: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length) parts.push(run.join("\n"));
    run = [];
  };
  // Strength has no timed steps: the lifts are listed as text.
  for (const b of w.lifts?.length ? [] : w.blocks) {
    const lines = (isRepeat(b) ? b.steps : [b]).map(line);
    if (lines.some((l) => l === null)) warnings.add("A step without a length was left out");
    const ok = lines.filter((l): l is string => l !== null);
    if (!ok.length) continue;
    if (isRepeat(b)) {
      flush();
      parts.push([`${b.repeat}x`, ...ok].join("\n"));
    } else run.push(...ok);
  }
  flush();
  return { text: [about, ...parts].filter(Boolean).join("\n\n"), warnings: [...warnings] };
}

export type PushSession = { id: number; date: string; slot: "am" | "pm" | "single"; startTime: string | null; type: SessionType; title: string | null; seconds: number | null; workout: Workout };
export const externalId = (sessionId: number) => `bloomie-s${sessionId}`;

export function icuEvent(s: PushSession, z: PlanZones, icuLthr: number | null): { event: IcuEvent; warnings: string[] } {
  const { text, warnings } = workoutText(s.workout, z, icuLthr);
  const time = s.startTime?.slice(0, 5) ?? (s.slot === "am" ? "07:00" : "18:30");
  return {
    event: { category: "WORKOUT", external_id: externalId(s.id), start_date_local: `${s.date}T${time}:00`, name: s.title ?? s.workout.name, type: icuType(s.workout, s.type), description: text, ...(s.seconds ? { moving_time: Math.round(s.seconds) } : {}) },
    warnings,
  };
}

/** Rest days and races aren't workouts to follow. */
export const pushable = (t: SessionType) => t !== "rest" && t !== "race";
