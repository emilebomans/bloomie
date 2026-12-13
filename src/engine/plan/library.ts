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
  sport: "running" | "training" | "cycling" | "rowing" | "swimming";
  summary: string;
  /** Library group for the page. */
  group: "Easy and long" | "Norwegian threshold" | "Hard" | "Strength and core" | "Swim" | "Bike" | "Other";
  blocks: Block[];
  /** Exercises for strength and core, shown as a list and exported as notes. */
  exercises?: string[];
  /** Strength sets as structured steps for the watch (Sprint 14): name, Garmin category, sets, reps. */
  lifts?: { name: string; category: string; sets: number; reps: number; restS: number }[];
  /** Two sessions done back to back (bike then run). */
  brick?: boolean;
};

export type PlanZones = {
  lt1: number;
  lthr: number;
  thresholdPace: number /* s/km */;
  /** Swim critical swim speed, s per 100 m (Sprint 14). */
  css?: number | null;
  /** Bike FTP in W, or null to use heart rate. */
  ftpW?: number | null;
  /** Bike threshold HR; defaults to run LTHR − 7. */
  bikeLthr?: number | null;
};

/** CSS used until you set yours: 2:00 per 100 m. */
export const DEFAULT_CSS = 120;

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
  const ms = multisportByKey(key);
  if (ms) return ms;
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
  | { kind: "power"; low: number; high: number } // W
  | { kind: "swim"; slow: number; fast: number } // s per 100 m
  | { kind: "pace"; slow: number; fast: number } // s/km
  | { kind: "open" };

/** HR or pace range for a zone. Pace targets for distance reps, HR caps for everything else. */
/** Power (% of FTP) and HR offsets (bpm from bike LTHR) per zone for the bike; pace factors of CSS for the swim. */
const BIKE_PCT: Partial<Record<Zone, [number, number]>> = { easy: [0.56, 0.75], recovery: [0.4, 0.55], subthreshold: [0.88, 0.94], threshold: [0.95, 1.02], hard: [1.06, 1.2], race: [0.75, 0.85] };
const BIKE_HR: Partial<Record<Zone, [number, number]>> = { easy: [-35, -18], recovery: [-50, -35], subthreshold: [-10, -3], threshold: [-4, 1], hard: [0, 8], race: [-16, -8] };
const SWIM_PACE: Partial<Record<Zone, [number, number]>> = { easy: [1.12, 1.2], recovery: [1.2, 1.3], subthreshold: [1.03, 1.07], threshold: [0.99, 1.02], hard: [0.94, 0.98], race: [1.02, 1.06] };

export function targetForSport(zone: Zone, z: PlanZones, sport: Workout["sport"], byDistance = false): Target {
  if (sport === "cycling") {
    const pct = BIKE_PCT[zone];
    if (z.ftpW && pct) return { kind: "power", low: Math.round(z.ftpW * pct[0]), high: Math.round(z.ftpW * pct[1]) };
    const off = BIKE_HR[zone];
    const lthr = z.bikeLthr ?? z.lthr - 7;
    return off ? { kind: "hr", low: lthr + off[0], high: lthr + off[1] } : { kind: "open" };
  }
  if (sport === "swimming") {
    const f = SWIM_PACE[zone];
    const css = z.css ?? DEFAULT_CSS;
    return f ? { kind: "swim", slow: Math.round(css * f[1]), fast: Math.round(css * f[0]) } : { kind: "open" };
  }
  return targetFor(zone, z, byDistance);
}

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
export function paceFor(zone: Zone, z: PlanZones, sport: Workout["sport"] = "running"): number {
  if (sport === "swimming") {
    const f = SWIM_PACE[zone];
    return (z.css ?? DEFAULT_CSS) * 10 * (f ? (f[0] + f[1]) / 2 : 1.15); // s per km
  }
  const p = z.thresholdPace;
  const by: Record<Zone, number> = { easy: p * 1.25, recovery: p * 1.45, subthreshold: p * 1.04, threshold: p, hard: p * 0.93, stride: p * 0.8, race: p * 1.06, open: p * 1.25 };
  return by[zone];
}

/** Intensity factor for TSS: TSS = hours × IF² × 100. */
const IF: Record<Zone, number> = { easy: 0.72, recovery: 0.6, subthreshold: 0.88, threshold: 0.93, hard: 1.0, stride: 0.85, race: 0.9, open: 0.6 };

export function stepSeconds(s: Step, z: PlanZones, sport: Workout["sport"] = "running"): number {
  if (s.seconds !== undefined) return s.seconds;
  if (s.metres !== undefined) return (s.metres / 1000) * paceFor(s.zone, z, sport);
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
    const sec = stepSeconds(s, z, w.sport);
    seconds += sec;
    if (w.sport === "running" || w.sport === "swimming") metres += s.metres ?? (sec / paceFor(s.zone, z, w.sport)) * 1000;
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


// ---------- swim, bike, brick and strength (Sprint 14) ----------
// Parametric workouts; the key holds the size, so a stored key always rebuilds
// the same session. Swim steps are in metres (25 m pool), bike steps in minutes.

const swimStep = (metres: number, zone: Zone, label: string, kind: StepKind = "active"): Step => ({ kind, label, metres, zone });
const restS = (sec: number): Step => ({ kind: "rest", label: `Rest ${sec} s`, seconds: sec, zone: "recovery" });
const min = (m: number, zone: Zone, label: string, kind: StepKind = "active"): Step => ({ kind, label, seconds: m * 60, zone });
const clampN = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));

/** CSS set: N × 100 m at CSS with 15 s rest, after a warm-up with drills. About 900 m besides the main set. */
export function swimCss(n: number): Workout {
  n = clampN(n, 4, 24);
  return {
    key: `swim_css_${n}`,
    name: `Swim: ${n} × 100 m at CSS`,
    type: "threshold",
    sport: "swimming",
    group: "Swim",
    summary: "Critical-swim-speed set: even 100s at your CSS pace, 15 s rest. Hold the pace; stop the set if it slips more than 3 s.",
    blocks: [swimStep(300, "easy", "Warm-up, easy freestyle", "warmup"), { repeat: 4, steps: [swimStep(50, "easy", "Drill: catch-up or fingertip drag"), restS(10)] }, { repeat: n, steps: [swimStep(100, "threshold", "100 m at CSS"), restS(15)] }, swimStep(200, "easy", "Cool-down, easy", "cooldown")],
  };
}
/** Steady aerobic swim. */
export function swimEndurance(metres: number): Workout {
  const m = clampN(metres / 100, 6, 40) * 100;
  return { key: `swim_end_${m}`, name: `Swim: ${m} m steady`, type: "easy", sport: "swimming", group: "Swim", summary: "Continuous or in 400s with 20 s rest, relaxed and long. Breathe every 3 strokes.", blocks: [swimStep(200, "easy", "Warm-up", "warmup"), swimStep(m, "easy", "Steady, relaxed"), swimStep(100, "easy", "Cool-down", "cooldown")] };
}
/** Pull set: N × 300 m with a pull buoy, just under CSS. */
export function swimPull(n: number): Workout {
  n = clampN(n, 2, 8);
  return { key: `swim_pull_${n}`, name: `Swim: ${n} × 300 m pull`, type: "easy", sport: "swimming", group: "Swim", summary: "Pull buoy (and paddles if you use them), a little slower than CSS, 20 s rest. Strength for the catch.", blocks: [swimStep(300, "easy", "Warm-up", "warmup"), { repeat: n, steps: [swimStep(300, "subthreshold", "300 m pull, just under CSS"), restS(20)] }, swimStep(200, "easy", "Cool-down", "cooldown")] };
}
const SWIM_DRILLS: Workout = { key: "swim_drills", name: "Swim: technique 1500 m", type: "easy", sport: "swimming", group: "Swim", summary: "Drills for body position and catch, all easy.", blocks: [swimStep(300, "easy", "Warm-up", "warmup"), { repeat: 6, steps: [swimStep(50, "easy", "Drill: 6-kick switch"), swimStep(50, "easy", "Swim, long strokes"), restS(15)] }, { repeat: 4, steps: [swimStep(100, "easy", "Build to CSS"), restS(20)] }, swimStep(200, "easy", "Cool-down", "cooldown")] };
const SWIM_OW: Workout = { key: "swim_ow", name: "Swim: open-water pacing 3 × 10 min", type: "threshold", sport: "swimming", group: "Swim", summary: "Race pace with sighting every 6–8 strokes; in the pool, sight on the wall. Practise starting fast for 100 m, then settling.", blocks: [min(10, "easy", "Warm-up", "warmup"), { repeat: 3, steps: [min(10, "race", "Race pace, sight every 6–8 strokes"), min(2, "recovery", "Easy", "recovery")] }, min(5, "easy", "Cool-down", "cooldown")] };

export function bikeEndurance(minutes: number): Workout {
  const m = clampN(minutes / 5, 6, 72) * 5;
  return { key: `bike_end_${m}`, name: `Bike: endurance ${m} min`, type: m >= 120 ? "long" : "cross", sport: "cycling", group: "Bike", summary: "Zone 2: conversational, power 56–75% of FTP (or HR well under threshold). Fuel from the first hour on rides over 90 min.", blocks: [min(m, "easy", "Steady endurance")] };
}
/** Sweet spot: N × 12 min at 88–94% FTP, 4 min easy. */
export function bikeSweetSpot(n: number): Workout {
  n = clampN(n, 2, 5);
  return { key: `bike_ss_${n}`, name: `Bike: ${n} × 12 min sweet spot`, type: "threshold", sport: "cycling", group: "Bike", summary: "88–94% of FTP: hard but sustainable. Big aerobic return for the fatigue.", blocks: [min(15, "easy", "Warm-up", "warmup"), { repeat: n, steps: [min(12, "subthreshold", "Sweet spot"), min(4, "recovery", "Easy spin", "recovery")] }, min(10, "easy", "Cool-down", "cooldown")] };
}
/** Threshold: N × 10 min at 95–102% FTP, 5 min easy. */
export function bikeThreshold(n: number): Workout {
  n = clampN(n, 2, 6);
  return { key: `bike_thr_${n}`, name: `Bike: ${n} × 10 min threshold`, type: "threshold", sport: "cycling", group: "Bike", summary: "95–102% of FTP, even power. Two in a row make a classic 2 × 20 later on.", blocks: [min(15, "easy", "Warm-up", "warmup"), { repeat: n, steps: [min(10, "threshold", "Threshold"), min(5, "recovery", "Easy spin", "recovery")] }, min(10, "easy", "Cool-down", "cooldown")] };
}
/** 30/15 VO2max: S sets of 13 × (30 s hard, 15 s easy), 5 min between (Rønnestad et al. 2020). */
export function bikeVo2(sets: number): Workout {
  sets = clampN(sets, 2, 4);
  return { key: `bike_vo2_${sets}`, name: `Bike: ${sets} × 13 × 30/15 VO2max`, type: "hard", sport: "cycling", group: "Bike", summary: "30 s hard (about 120% FTP), 15 s easy, 13 times; 5 min between sets. Rønnestad's short intervals: more time near VO2max than long reps.", blocks: [min(15, "easy", "Warm-up", "warmup"), { repeat: sets, steps: [...Array.from({ length: 13 }, (): Step[] => [{ kind: "active", label: "30 s hard", seconds: 30, zone: "hard" }, { kind: "recovery", label: "15 s easy", seconds: 15, zone: "recovery" }]).flat(), min(5, "recovery", "Easy between sets", "recovery")] }, min(10, "easy", "Cool-down", "cooldown")] };
}
/** The run straight off the bike. */
export function brickRun(minutes: number): Workout {
  const m = clampN(minutes / 5, 2, 12) * 5;
  return { key: `brick_run_${m}`, name: `Brick run ${m} min off the bike`, type: "easy", sport: "running", group: "Bike", brick: true, summary: "Straight off the bike, under 5 min transition. First 5 min settle your cadence, then race effort; HR, not pace, is the guide.", blocks: [min(5, "easy", "Settle, quick cadence"), min(m - 5, "race", "Race effort")] };
}

export const STRENGTH_HEAVY: Workout = {
  key: "strength_heavy",
  name: "Heavy legs: 4 × 4–6",
  type: "strength",
  sport: "training",
  group: "Strength and core",
  summary: "Heavy, few reps, full rest: 3–4 sets of 4–10RM. Improves running economy and cycling efficiency without bulk (Rønnestad & Mujika 2014). Not the day before a key session.",
  exercises: ["Back squat 4 × 5", "Romanian deadlift 4 × 6", "Bulgarian split squat 3 × 6 each", "Single-leg calf raise with weight 3 × 8 each", "Pallof press 3 × 10 each"],
  lifts: [
    { name: "Back squat", category: "squat", sets: 4, reps: 5, restS: 150 },
    { name: "Romanian deadlift", category: "deadlift", sets: 4, reps: 6, restS: 120 },
    { name: "Bulgarian split squat", category: "lunge", sets: 3, reps: 6, restS: 90 },
    { name: "Single-leg calf raise", category: "calf_raise", sets: 3, reps: 8, restS: 60 },
    { name: "Pallof press", category: "chop", sets: 3, reps: 10, restS: 45 },
  ],
  blocks: [{ kind: "active", label: "Heavy strength", seconds: 45 * 60, zone: "open" }],
};
const MOBILITY: Workout = { key: "mobility_20", name: "Mobility 20 min", type: "core", sport: "training", group: "Strength and core", summary: "Hips, ankles and thoracic spine: easy, after a session or on a rest day.", exercises: ["90/90 hip switches, 2 × 10", "Couch stretch, 2 × 60 s each", "Ankle knee-to-wall, 2 × 10 each", "Thoracic rotations, 2 × 10 each", "Downward dog to cobra, 2 × 8"], blocks: [{ kind: "active", label: "Mobility", seconds: 20 * 60, zone: "open" }] };

/** Fixed multisport workouts shown in the library. */
export const MULTISPORT: Workout[] = [swimCss(10), swimEndurance(2000), swimPull(4), SWIM_DRILLS, SWIM_OW, bikeEndurance(90), bikeSweetSpot(3), bikeThreshold(4), bikeVo2(3), brickRun(20), STRENGTH_HEAVY, MOBILITY];

export function multisportByKey(key: string): Workout | null {
  const fixed = [SWIM_DRILLS, SWIM_OW, STRENGTH_HEAVY, MOBILITY].find((w) => w.key === key);
  if (fixed) return fixed;
  const m = /^(swim_css|swim_end|swim_pull|bike_end|bike_ss|bike_thr|bike_vo2|brick_run)_(\d{1,5})$/.exec(key);
  if (!m) return null;
  const n = Number(m[2]);
  const f = { swim_css: swimCss, swim_end: swimEndurance, swim_pull: swimPull, bike_end: bikeEndurance, bike_ss: bikeSweetSpot, bike_thr: bikeThreshold, bike_vo2: bikeVo2, brick_run: brickRun }[m[1] as "swim_css"];
  const w = f(n);
  return w.key === key ? w : null;
}
