// The workout library: structured sessions with targets tied to your zones,
// so a workout keeps working when the zones change. Norwegian threshold
// sessions stay just under LT2 (HR a few beats under LTHR), easy running stays
// under LT1. Resolve a workout with your zones to get numbers, minutes and TSS.

export type SessionType = "easy" | "threshold" | "hard" | "long" | "strides" | "rest" | "cross" | "strength" | "core" | "race";
export type StepKind = "warmup" | "active" | "recovery" | "rest" | "cooldown";
/** Symbolic intensity; resolved against your zones. */
export type Zone = "easy" | "recovery" | "subthreshold" | "threshold" | "hard" | "stride" | "race" | "open";

export type Step = {
  kind: StepKind;
  label: string;
  /** Seconds, or metres when `distance` is set. */
  seconds?: number;
  metres?: number;
  zone: Zone;
};
export type Block = Step | { repeat: number; steps: Step[] };
export const isRepeat = (b: Block): b is { repeat: number; steps: Step[] } => "repeat" in b;

export type Workout = {
  key: string;
  name: string;
  type: SessionType;
  sport: "running" | "training" | "cycling" | "rowing";
  summary: string;
  /** Library group for the page. */
  group: "Easy and long" | "Norwegian threshold" | "Hard" | "Strength and core" | "Other";
  blocks: Block[];
  /** Exercises for strength and core, shown as a list and exported as notes. */
  exercises?: string[];
};

export type PlanZones = { lt1: number; lthr: number; thresholdPace: number /* s/km */ };

// ---------- builders ----------

const wu = (min = 15): Step => ({ kind: "warmup", label: "Warm-up, easy", seconds: min * 60, zone: "easy" });
const cd = (min = 10): Step => ({ kind: "cooldown", label: "Cool-down, easy", seconds: min * 60, zone: "easy" });
const run = (min: number, zone: Zone = "easy", label = "Easy running"): Step => ({ kind: "active", label, seconds: min * 60, zone });

/** An easy run of any length, optionally with strides. */
export function easyRun(minutes: number, strides = 0): Workout {
  const blocks: Block[] = [run(minutes - (strides ? 4 : 0))];
  if (strides) blocks.push({ repeat: strides, steps: [{ kind: "active", label: "Stride, fast and relaxed", seconds: 20, zone: "stride" }, { kind: "recovery", label: "Walk or jog back", seconds: 40, zone: "recovery" }] });
  return {
    key: strides ? `easy_strides_${minutes}` : `easy_${minutes}`,
    name: strides ? `Easy ${minutes} min with ${strides} strides` : `Easy ${minutes} min`,
    type: strides ? "strides" : "easy",
    sport: "running",
    group: "Easy and long",
    summary: `Conversational pace, HR under LT1 the whole way${strides ? `, then ${strides} × 20 s strides` : ""}.`,
    blocks,
  };
}

export function longRun(minutes: number): Workout {
  return { key: `long_${minutes}`, name: `Long run ${minutes} min`, type: "long", sport: "running", group: "Easy and long", summary: "Steady and easy, HR under LT1. Walk hills if needed to stay under.", blocks: [run(minutes, "easy", "Long easy running")] };
}

// ---------- the fixed library ----------

export const LIBRARY: Workout[] = [
  easyRun(30),
  easyRun(45),
  easyRun(40, 6),
  longRun(75),
  longRun(90),
  {
    key: "thr_5x6",
    name: "Threshold 5 × 6 min",
    type: "threshold",
    sport: "running",
    group: "Norwegian threshold",
    summary: "The classic Norwegian session: 5 × 6 min just under threshold, 1 min easy jog between. Should feel controlled, about 2 to 3 mmol.",
    blocks: [wu(), { repeat: 5, steps: [run(6, "subthreshold", "6 min just under threshold"), { kind: "recovery", label: "Easy jog", seconds: 60, zone: "recovery" }] }, cd()],
  },
  {
    key: "thr_10x1k",
    name: "Threshold 10 × 1 km",
    type: "threshold",
    sport: "running",
    group: "Norwegian threshold",
    summary: "10 × 1 km at threshold pace, 1 min standing or walking rest. Even splits; stop a rep early if HR goes over LTHR.",
    blocks: [wu(), { repeat: 10, steps: [{ kind: "active", label: "1 km at threshold", metres: 1000, zone: "threshold" }, { kind: "rest", label: "Rest", seconds: 60, zone: "recovery" }] }, cd()],
  },
  {
    key: "thr_25x400",
    name: "Threshold 25 × 400 m",
    type: "threshold",
    sport: "running",
    group: "Norwegian threshold",
    summary: "25 × 400 m a touch quicker than threshold pace, 30 s rest. Short reps keep lactate controlled at a faster speed.",
    blocks: [wu(), { repeat: 25, steps: [{ kind: "active", label: "400 m", metres: 400, zone: "threshold" }, { kind: "rest", label: "Rest", seconds: 30, zone: "recovery" }] }, cd()],
  },
  {
    key: "thr_4x10",
    name: "Threshold 4 × 10 min",
    type: "threshold",
    sport: "running",
    group: "Norwegian threshold",
    summary: "Longer reps for half and full marathon: 4 × 10 min just under threshold, 2 min jog.",
    blocks: [wu(), { repeat: 4, steps: [run(10, "subthreshold", "10 min just under threshold"), { kind: "recovery", label: "Easy jog", seconds: 120, zone: "recovery" }] }, cd()],
  },
  {
    key: "thr_3x10_short",
    name: "Threshold 3 × 8 min",
    type: "threshold",
    sport: "running",
    group: "Norwegian threshold",
    summary: "A first threshold session for a low base: 3 × 8 min just under threshold, 2 min jog.",
    blocks: [wu(12), { repeat: 3, steps: [run(8, "subthreshold", "8 min just under threshold"), { kind: "recovery", label: "Easy jog", seconds: 120, zone: "recovery" }] }, cd(8)],
  },
  {
    key: "hills_10x60",
    name: "Hills 10 × 60 s",
    type: "hard",
    sport: "running",
    group: "Hard",
    summary: "10 × 60 s uphill, hard but even, jog back down. The Saturday hill session of the Norwegian week.",
    blocks: [wu(20), { repeat: 10, steps: [{ kind: "active", label: "60 s uphill, hard", seconds: 60, zone: "hard" }, { kind: "recovery", label: "Jog down", seconds: 90, zone: "recovery" }] }, cd()],
  },
  {
    key: "vo2_5x3",
    name: "5 × 3 min hard",
    type: "hard",
    sport: "running",
    group: "Hard",
    summary: "5 × 3 min at about 5K effort, 2 min jog. For the last weeks before a 10K.",
    blocks: [wu(20), { repeat: 5, steps: [run(3, "hard", "3 min hard"), { kind: "recovery", label: "Easy jog", seconds: 120, zone: "recovery" }] }, cd()],
  },
  {
    key: "vo2_4x4",
    name: "4 × 4 min hard",
    type: "hard",
    sport: "running",
    group: "Hard",
    summary: "The classic VO2max session: 4 × 4 min at about 3K–5K effort, 3 min easy jog between.",
    blocks: [wu(20), { repeat: 4, steps: [run(4, "hard", "4 min hard"), { kind: "recovery", label: "Easy jog", seconds: 180, zone: "recovery" }] }, cd()],
  },
  {
    key: "vo2_5x4",
    name: "5 × 4 min hard",
    type: "hard",
    sport: "running",
    group: "Hard",
    summary: "5 × 4 min at about 5K effort, 2.5 min jog. A step up from 4 × 4.",
    blocks: [wu(20), { repeat: 5, steps: [run(4, "hard", "4 min hard"), { kind: "recovery", label: "Easy jog", seconds: 150, zone: "recovery" }] }, cd()],
  },
  {
    key: "vo2_6x3",
    name: "6 × 3 min hard",
    type: "hard",
    sport: "running",
    group: "Hard",
    summary: "6 × 3 min at about 5K effort, 2 min jog.",
    blocks: [wu(20), { repeat: 6, steps: [run(3, "hard", "3 min hard"), { kind: "recovery", label: "Easy jog", seconds: 120, zone: "recovery" }] }, cd()],
  },
  {
    key: "mp_long",
    name: "Long run with 3 × 15 min at marathon pace",
    type: "long",
    sport: "running",
    group: "Hard",
    summary: "Long run with three 15-minute blocks at marathon pace, the rest easy.",
    blocks: [run(30, "easy", "Easy running"), { repeat: 3, steps: [run(15, "race", "15 min at marathon pace"), run(5, "easy", "Easy")] }, run(15, "easy", "Easy running")],
  },
  {
    key: "race_openers",
    name: "Openers: easy 25 min with 4 × 1 min",
    type: "strides",
    sport: "running",
    group: "Hard",
    summary: "Two days before a race: easy running with 4 × 1 min at race pace to stay sharp.",
    blocks: [run(15), { repeat: 4, steps: [run(1, "race", "1 min at race pace"), { kind: "recovery", label: "Easy jog", seconds: 60, zone: "recovery" }] }, run(5)],
  },
  {
    key: "strength_gym",
    name: "Strength for runners, gym",
    type: "strength",
    sport: "training",
    group: "Strength and core",
    summary: "Heavy and short: 3 sets of 6 to 8 hard reps. Leave 1 to 2 reps in the tank.",
    exercises: ["Back squat or trap-bar deadlift, 3 × 6", "Bulgarian split squat, 3 × 8 each leg", "Single-leg calf raise with weight, 3 × 10 each", "Romanian deadlift, 3 × 8", "Step-ups, 2 × 8 each leg"],
    blocks: [{ kind: "active", label: "Strength circuit", seconds: 35 * 60, zone: "open" }],
  },
  {
    key: "strength_home",
    name: "Strength for runners, at home",
    type: "strength",
    sport: "training",
    group: "Strength and core",
    summary: "No equipment: single-leg work, slow on the way down.",
    exercises: ["Single-leg squat to a box, 3 × 8 each", "Single-leg calf raise off a step, 3 × 12 each", "Hip thrust, single leg, 3 × 10 each", "Reverse lunge, 3 × 10 each", "Side plank, 3 × 30 s each"],
    blocks: [{ kind: "active", label: "Strength circuit", seconds: 25 * 60, zone: "open" }],
  },
  {
    key: "core_15",
    name: "Core 15 min",
    type: "core",
    sport: "training",
    group: "Strength and core",
    summary: "Short and done after an easy run.",
    exercises: ["Front plank, 3 × 45 s", "Side plank, 3 × 30 s each", "Dead bug, 3 × 10 each", "Glute bridge march, 3 × 10 each", "Copenhagen plank, 2 × 20 s each"],
    blocks: [{ kind: "active", label: "Core circuit", seconds: 15 * 60, zone: "open" }],
  },
  {
    key: "cross_45",
    name: "Easy cross-training 45 min",
    type: "cross",
    sport: "cycling",
    group: "Other",
    summary: "Bike, row or elliptical, HR under LT1. Aerobic work without the impact.",
    blocks: [{ kind: "active", label: "Easy, under LT1", seconds: 45 * 60, zone: "easy" }],
  },
];

export const RACE: Workout = { key: "race", name: "Race", type: "race", sport: "running", group: "Other", summary: "Race day.", blocks: [{ kind: "active", label: "Race", seconds: 0, zone: "race" }] };

/** A library workout by key, including generated easy and long runs ("easy_40", "easy_strides_40_6", "long_95"). */
export function workoutByKey(key: string): Workout | null {
  const fixed = LIBRARY.find((w) => w.key === key);
  if (fixed) return fixed;
  let m = /^easy_(\d{2,3})$/.exec(key);
  if (m) return easyRun(Number(m[1]));
  m = /^easy_strides_(\d{2,3})(?:_(\d))?$/.exec(key);
  if (m) return easyRun(Number(m[1]), Number(m[2] ?? 6));
  m = /^long_(\d{2,3})$/.exec(key);
  if (m) return longRun(Number(m[1]));
  if (key === "race") return RACE;
  // A library workout with a different number of reps, e.g. "thr_5x6@7" (Sprint 12 levels).
  m = /^([a-z0-9_]+)@(\d{1,2})$/.exec(key);
  if (m) {
    const base = LIBRARY.find((w) => w.key === m![1]);
    return base ? withReps(base, Number(m[2])) : null;
  }
  return null;
}

/** The main repeat block set to `n` reps, the name's leading count updated ("5 × 6 min" → "7 × 6 min"). */
export function withReps(w: Workout, n: number): Workout | null {
  const i = w.blocks.findIndex(isRepeat);
  if (i < 0 || n < 1) return null;
  const base = w.key.split("@")[0];
  const blocks = w.blocks.map((b, j) => (j === i && isRepeat(b) ? { ...b, repeat: n } : b));
  const name = /\b\d+ × /.test(w.name) ? w.name.replace(/\b\d+ × /, `${n} × `) : `${w.name} (${n} reps)`;
  const orig = (LIBRARY.find((x) => x.key === base)?.blocks.find(isRepeat) as { repeat: number } | undefined)?.repeat;
  return { ...w, key: n === orig ? base : `${base}@${n}`, name, blocks };
}

// ---------- resolving ----------

export type Target =
  | { kind: "hr"; low: number; high: number }
  | { kind: "pace"; slow: number; fast: number } // s/km
  | { kind: "open" };

/** HR or pace range for a zone. Pace targets for distance reps, HR caps for everything else. */
export function targetFor(zone: Zone, z: PlanZones, byDistance = false): Target {
  const p = z.thresholdPace;
  switch (zone) {
    case "easy":
      return { kind: "hr", low: Math.round(z.lt1 * 0.85), high: z.lt1 };
    case "recovery":
      return { kind: "open" };
    case "subthreshold":
      return { kind: "hr", low: z.lthr - 12, high: z.lthr - 3 };
    case "threshold":
      return byDistance ? { kind: "pace", slow: p + 5, fast: p - 5 } : { kind: "hr", low: z.lthr - 8, high: z.lthr };
    case "hard":
      return { kind: "hr", low: z.lthr, high: z.lthr + 12 };
    case "stride":
      return { kind: "open" };
    case "race":
      return { kind: "open" };
    default:
      return { kind: "open" };
  }
}

/** Typical pace for a zone, to turn distance steps into minutes. */
export function paceFor(zone: Zone, z: PlanZones): number {
  const p = z.thresholdPace;
  const by: Record<Zone, number> = { easy: p * 1.25, recovery: p * 1.45, subthreshold: p * 1.04, threshold: p, hard: p * 0.93, stride: p * 0.8, race: p * 1.06, open: p * 1.25 };
  return by[zone];
}

/** Intensity factor for TSS: TSS = hours × IF² × 100. */
const IF: Record<Zone, number> = { easy: 0.72, recovery: 0.6, subthreshold: 0.88, threshold: 0.93, hard: 1.0, stride: 0.85, race: 0.9, open: 0.6 };

export function stepSeconds(s: Step, z: PlanZones): number {
  if (s.seconds !== undefined) return s.seconds;
  if (s.metres !== undefined) return (s.metres / 1000) * paceFor(s.zone, z);
  return 0;
}

export function flatten(blocks: Block[]): Step[] {
  return blocks.flatMap((b) => (isRepeat(b) ? Array.from({ length: b.repeat }, () => b.steps).flat() : [b]));
}

export type Totals = { seconds: number; metres: number; tss: number };

export function totals(w: Workout, z: PlanZones): Totals {
  let seconds = 0;
  let metres = 0;
  let tss = 0;
  for (const s of flatten(w.blocks)) {
    const sec = stepSeconds(s, z);
    seconds += sec;
    if (w.sport === "running") metres += s.metres ?? (sec / paceFor(s.zone, z)) * 1000;
    tss += (sec / 3600) * IF[s.zone] ** 2 * 100;
  }
  return { seconds: Math.round(seconds), metres: Math.round(metres), tss: Math.round(tss) };
}

/** Scale a workout's main set: repeats and steady blocks shrink by `factor`, warm-up and cool-down stay. */
export function scaled(w: Workout, factor: number, minReps = 3): Workout {
  return {
    ...w,
    blocks: w.blocks.map((b) => {
      if (isRepeat(b)) return { ...b, repeat: Math.max(Math.min(minReps, b.repeat), Math.floor(b.repeat * factor)) };
      if (b.kind === "warmup" || b.kind === "cooldown" || b.seconds === undefined) return b;
      return { ...b, seconds: Math.max(600, Math.round((b.seconds * factor) / 300) * 300) };
    }),
  };
}
