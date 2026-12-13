// Plan templates: turn a few settings into an annual-training-plan block
// (weeks with a phase and targets) and the sessions that fill the calendar.
// Safety first: volume starts from what you do now and rises at most 8% a
// week, every 4th week is lighter, and threshold work is only added once the
// weekly volume can carry it.
import { addDays, daysBetween } from "../metrics/dates.ts";
import { LIBRARY, RACE, easyRun, longRun, scaled, totals, workoutByKey, type PlanZones, type SessionType, type Workout } from "./library.ts";

export type Phase = "prep" | "base" | "build" | "peak" | "race" | "recovery";
export const PHASES: { key: Phase; label: string; color: string }[] = [
  { key: "prep", label: "Prep", color: "var(--other)" },
  { key: "base", label: "Base", color: "var(--easy)" },
  { key: "build", label: "Build", color: "var(--threshold)" },
  { key: "peak", label: "Peak", color: "var(--hard)" },
  { key: "race", label: "Race", color: "var(--brand)" },
  { key: "recovery", label: "Recovery", color: "var(--fitness)" },
];
export const phaseLabel = (p: string) => PHASES.find((x) => x.key === p)?.label ?? p;

export type TemplateKey = "norwegian_base" | "10k" | "half" | "marathon" | "tri_sprint" | "tri_olympic" | "tri_70_3" | "tri_ironman";
export const isTri = (t: string): t is "tri_sprint" | "tri_olympic" | "tri_70_3" | "tri_ironman" => t.startsWith("tri_");
export const TEMPLATES: { key: TemplateKey; label: string; needsEvent: boolean; defaultWeeks: number; distanceM?: number; summary: string }[] = [
  { key: "norwegian_base", label: "Norwegian base", needsEvent: false, defaultWeeks: 12, summary: "Easy volume plus one or two controlled threshold sessions a week. No race needed." },
  { key: "10k", label: "10K", needsEvent: true, defaultWeeks: 12, distanceM: 10000, summary: "Base, then threshold volume with hills and short hard reps, a 2-week sharpen and race week." },
  { key: "half", label: "Half marathon", needsEvent: true, defaultWeeks: 14, distanceM: 21097.5, summary: "Base, then longer threshold reps and a longer long run, 2-week taper." },
  { key: "marathon", label: "Marathon", needsEvent: true, defaultWeeks: 18, distanceM: 42195, summary: "Base, long threshold reps and marathon-pace long runs, 3-week taper." },
  { key: "tri_sprint", label: "Triathlon: sprint", needsEvent: true, defaultWeeks: 12, distanceM: 25750, summary: "750 m, 20 km, 5 km. Swim, bike and run quality each week, bricks from the build, 1-week taper." },
  { key: "tri_olympic", label: "Triathlon: Olympic", needsEvent: true, defaultWeeks: 16, distanceM: 51500, summary: "1.5 km, 40 km, 10 km. Threshold work in all three sports, weekly bricks from the build, 2-week taper." },
  { key: "tri_70_3", label: "Triathlon: 70.3", needsEvent: true, defaultWeeks: 20, distanceM: 113000, summary: "1.9 km, 90 km, 21.1 km. Half the time on the bike, long rides with brick runs, 2-week taper." },
  { key: "tri_ironman", label: "Triathlon: Ironman", needsEvent: true, defaultWeeks: 24, distanceM: 226000, summary: "3.8 km, 180 km, 42.2 km. Long aerobic volume, rides to 5 h 30, a 3-week taper." },
];

export type PlanSettings = {
  template: TemplateKey;
  startDate: string;
  /** Race date; required for race templates. */
  eventDate?: string | null;
  eventDistanceM?: number | null;
  /** Length for the base template. */
  weeks?: number;
  runDays: number; // 3 to 7
  longDay: number; // 0 Monday .. 6 Sunday
  strengthPerWeek: number; // 0 to 3
  startHours: number; // weekly running hours in week 1
  maxHours: number;
  doubleThreshold: boolean;
  /** Triathlon: pool days a week (0 to 3) and whether long rides can be outdoors. */
  poolDays?: number;
  bikeOutdoor?: boolean;
};

export type PlanWeek = { week_start: string; phase: Phase; hours: number; tss: number; focus: string; bySport?: { swim: number; bike: number; run: number; strength: number } };
export type PlannedSession = {
  date: string;
  slot: "am" | "pm" | "single";
  type: SessionType;
  phase: Phase;
  workout: Workout;
  seconds: number;
  metres: number;
  tss: number;
};

export const MAX_RAMP = 0.08;
const RECOVERY_FACTOR = 0.7;
const FOCUS: Record<Phase, string> = {
  prep: "Easy running and strides: build the habit and the legs",
  base: "Aerobic base: easy volume and controlled threshold",
  build: "Race-specific work on top of threshold volume",
  peak: "Sharpen and freshen: less volume, keep the quality",
  race: "Race week: short and sharp, rest up",
  recovery: "Lighter week to absorb the training",
};

export const mondayOf = (iso: string) => {
  const dow = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(iso, -dow);
};

/** Phase for each week, counted back from race week. */
export function phasesFor(s: PlanSettings): Phase[] {
  const start = mondayOf(s.startDate);
  const n = s.eventDate ? Math.floor(daysBetween(start, mondayOf(s.eventDate)) / 7) + 1 : Math.max(4, Math.min(52, s.weeks ?? 12));
  const out: Phase[] = new Array(n).fill("base");
  let end = n;
  const take = (phase: Phase, want: number) => {
    const k = Math.min(want, Math.max(0, end - 2)); // keep at least 2 weeks of base before
    for (let i = end - k; i < end; i++) out[i] = phase;
    end -= k;
  };
  if (s.eventDate) {
    out[n - 1] = "race";
    end = n - 1;
    const spec = { "10k": [2, 4], half: [2, 5], marathon: [3, 6], norwegian_base: [0, 0], tri_sprint: [1, 4], tri_olympic: [2, 5], tri_70_3: [2, 6], tri_ironman: [3, 7] }[s.template];
    take("peak", spec[0]);
    take("build", spec[1]);
  }
  // Prep for a low starting base, at the very start.
  const prep = s.startHours < 3 ? Math.min(2, Math.max(0, end - 2)) : 0;
  for (let i = 0; i < prep; i++) out[i] = "prep";
  // Every 4th week of base and build is lighter (not the week right before peak or race).
  let run = 0;
  for (let i = 0; i < n; i++) {
    if (out[i] === "base" || out[i] === "build") {
      run++;
      const next = out[i + 1];
      if (run % 4 === 0 && (next === "base" || next === "build")) out[i] = "recovery";
    } else run = 0;
  }
  return out;
}

/** Weekly running hours: +8% a week at most, lighter recovery weeks, tapering peak weeks. */
export function hoursFor(phases: Phase[], s: PlanSettings): number[] {
  let normal = Math.max(1, s.startHours);
  const peakFactors = phases.filter((p) => p === "peak").length >= 3 ? [0.85, 0.7, 0.55] : [0.85, 0.65];
  let peakI = 0;
  return phases.map((p, i) => {
    if (i > 0 && (p === "base" || p === "build" || p === "prep") && phases[i - 1] !== "recovery") normal = Math.min(s.maxHours, normal * (1 + MAX_RAMP));
    if (p === "recovery") return round1(normal * RECOVERY_FACTOR);
    if (p === "peak") return round1(normal * peakFactors[Math.min(peakI++, peakFactors.length - 1)]);
    if (p === "race") return round1(normal * 0.45);
    return round1(normal);
  });
}
const round1 = (x: number) => Math.round(x * 10) / 10;
const r5 = (min: number) => Math.round(min / 5) * 5;

const DAY_PREF = [1, 3, 5, 2, 4, 0, 6];

/** Run days for a week: about one run per 30 planned minutes, at least 2, at most the days you have. */
export function runDaysFor(s: PlanSettings, hours = Infinity): number[] {
  const order = [s.longDay, ...DAY_PREF.filter((d) => d !== s.longDay)];
  const most = Math.max(2, Math.min(7, s.runDays));
  const n = Math.max(2, Math.min(most, Math.floor((hours * 60) / 30)));
  return order.slice(0, n).sort((a, b) => a - b);
}

/** Quality sessions for a week: workout keys in order of priority. */
function qualityFor(phase: Phase, hours: number, s: PlanSettings, weekIndex: number): string[] {
  if (phase === "prep" || phase === "recovery" || phase === "race" || hours < 2) return [];
  const two = hours >= 3.5 && s.runDays >= 4;
  const alt = weekIndex % 2 === 0;
  const short = hours < 3;
  const long = s.template === "half" || s.template === "marathon";
  let q: string[];
  if (phase === "base") q = short ? ["thr_3x10_short"] : [alt ? "thr_5x6" : "thr_10x1k", alt ? "thr_10x1k" : "thr_25x400"];
  else if (phase === "build") q = [long ? "thr_4x10" : "thr_10x1k", "thr_25x400"];
  else q = [s.template === "10k" ? "vo2_5x3" : long ? "thr_4x10" : "thr_5x6", "thr_25x400"];
  q = q.slice(0, two ? 2 : 1);
  if (s.template === "10k" && (phase === "build" || phase === "peak") && hours >= 4.5 && s.runDays >= 5 && !q.includes("vo2_5x3")) q.push("hills_10x60");
  return q;
}

const LONG_CAP: Record<TemplateKey, number> = { norwegian_base: 90, "10k": 95, half: 110, marathon: 150, tri_sprint: 70, tri_olympic: 90, tri_70_3: 110, tri_ironman: 150 };
const RACE_SPEED: Record<TemplateKey, number> = { norwegian_base: 1, "10k": 1.0, half: 1.04, marathon: 1.1, tri_sprint: 1, tri_olympic: 1, tri_70_3: 1, tri_ironman: 1 };

type Item = { date: string; w: Workout; slot: PlannedSession["slot"] };

/** One training week: quality on the preferred days, the long run on its day, easy runs fill the rest. */
function layoutWeek(monday: string, days: number[], s: PlanSettings, qWorkouts: Workout[], longW: Workout, target: number, phase: Phase, wi: number, h: number, z: PlanZones) {
  const items: Item[] = [];
  const otherDays = days.filter((d) => d !== s.longDay);
  const qDays = DAY_PREF.filter((d) => otherDays.includes(d)).slice(0, qWorkouts.length);
  const doubleDay = s.doubleThreshold && h >= 6 && (phase === "base" || phase === "build") && qWorkouts.length >= 2 ? qDays[0] : null;
  const placed: number[] = [];
  qWorkouts.forEach((w, i) => {
    const dbl = doubleDay !== null && i < 2;
    const day = dbl ? (doubleDay as number) : qDays[doubleDay !== null ? i - 1 : i];
    placed.push(day);
    items.push({ date: addDays(monday, day), w, slot: dbl ? (i === 0 ? "am" : "pm") : "single" });
  });
  items.push({ date: addDays(monday, s.longDay), w: longW, slot: "single" });
  let used = items.reduce((a, x) => a + totals(x.w, z).seconds, 0);
  const easyDays = otherDays.filter((d) => !placed.includes(d));
  const each = easyDays.length ? Math.max(20, Math.min(70, r5((target - used) / 60 / easyDays.length))) : 0;
  const longRunMin = totals(longW, z).seconds / 60;
  easyDays.forEach((d, i) => {
    const min = Math.min(each, Math.max(20, longRunMin - 5));
    const w = easyRun(min, i === easyDays.length - 1 && phase !== "peak" && min >= 25 ? 6 : 0);
    items.push({ date: addDays(monday, d), w, slot: "single" });
    used += totals(w, z).seconds;
  });
  void wi;
  return { items, seconds: used };
}

export type GeneratedPlan = { weeks: PlanWeek[]; sessions: PlannedSession[] };

export function generatePlan(s: PlanSettings, z: PlanZones): GeneratedPlan {
  const phases = phasesFor(s);
  const hours = hoursFor(phases, s);
  const start = mondayOf(s.startDate);
  const weeks: PlanWeek[] = [];
  const sessions: PlannedSession[] = [];
  const push = (date: string, w: Workout, phase: Phase, slot: PlannedSession["slot"] = "single") => {
    if (date < s.startDate) return; // first week can start midweek
    const t = totals(w, z);
    sessions.push({ date, slot, type: w.type, phase, workout: w, ...{ seconds: t.seconds, metres: t.metres, tss: t.tss } });
  };

  phases.forEach((phase, wi) => {
    const monday = addDays(start, wi * 7);
    const h = hours[wi];
    const target = h * 3600;
    const before = sessions.length;
    const longDate = addDays(monday, s.longDay);
    const days = runDaysFor(s, h);

    if (phase === "race" && s.eventDate) {
      const raceDay = s.eventDate;
      const openers = addDays(raceDay, -2);
      // Openers two days out, whatever the usual run days; easy short runs before; nothing the day before.
      push(openers, workoutByKey("race_openers") as Workout, phase);
      for (const d of days) {
        const date = addDays(monday, d);
        if (date < addDays(raceDay, -2) && date !== openers) push(date, easyRun(r5(Math.max(25, Math.min(40, (target / 3600 / days.length) * 60)))), phase);
      }
      const dist = s.eventDistanceM ?? TEMPLATES.find((t) => t.key === s.template)?.distanceM ?? 10000;
      const raceSec = (dist / 1000) * z.thresholdPace * RACE_SPEED[s.template];
      const ifRace = s.template === "marathon" ? 0.85 : s.template === "half" ? 0.92 : 0.98;
      sessions.push({ date: raceDay, slot: "single", type: "race", phase, workout: { ...RACE, name: `Race, ${(dist / 1000).toFixed(dist % 1000 ? 1 : 0)} km` }, seconds: Math.round(raceSec), metres: dist, tss: Math.round((raceSec / 3600) * ifRace ** 2 * 100) });
    } else {
      const mp = s.template === "marathon" && (phase === "build" || phase === "peak") && wi % 2 === 1 && h >= 5;
      // Lay out the week, then make it fit the target: drop extra quality, trim reps, shorten the long run.
      let qWorkouts = qualityFor(phase, h, s, wi)
        .slice(0, Math.max(0, days.length - 2))
        .map((k) => workoutByKey(k) as Workout);
      const longShare = Math.max(0.3, 1 / days.length + 0.1);
      let longMin = Math.min(LONG_CAP[s.template], Math.max(25, r5((target * longShare) / 60)));
      let week = layoutWeek(monday, days, s, qWorkouts, mp ? (workoutByKey("mp_long") as Workout) : longRun(longMin), target, phase, wi, h, z);
      for (let guard = 0; guard < 20 && week.seconds > target * 1.05; guard++) {
        if (qWorkouts.length > 1) qWorkouts = qWorkouts.slice(0, -1);
        else if (qWorkouts.length === 1 && !qWorkouts[0].name.endsWith("(short)")) qWorkouts = [{ ...scaled(qWorkouts[0], 0.6), name: `${qWorkouts[0].name} (short)` }];
        else if (!mp && longMin > 30) longMin -= 5;
        else break;
        week = layoutWeek(monday, days, s, qWorkouts, mp ? (workoutByKey("mp_long") as Workout) : longRun(longMin), target, phase, wi, h, z);
      }
      for (const x of week.items) push(x.date, x.w, phase, x.slot);
    }

    // Strength: fewer near the race.
    const nStrength = phase === "race" ? 0 : phase === "peak" ? Math.min(1, s.strengthPerWeek) : s.strengthPerWeek;
    // Never the day before a quality session (heavy legs), nor in the 2 days before a race.
    const qDays = new Set(sessions.slice(before).filter((x) => ["threshold", "hard", "race"].includes(x.type)).map((x) => x.date));
    const sDays = [0, 3, 5, 2, 4, 1, 6]
      .filter((d) => d !== s.longDay && !qDays.has(addDays(monday, d + 1)) && !(s.eventDate && [1, 2].includes(daysBetween(addDays(monday, d), s.eventDate))))
      .slice(0, nStrength);
    for (const d of sDays) {
      const date = addDays(monday, d);
      const hasRun = sessions.some((x) => x.date === date);
      push(date, LIBRARY.find((w) => w.key === "strength_gym") as Workout, phase, hasRun ? "pm" : "single");
    }

    const mine = sessions.slice(before);
    const runSec = mine.filter((x) => x.workout.sport === "running").reduce((a, x) => a + x.seconds, 0);
    weeks.push({ week_start: monday, phase, hours: round1(runSec / 3600), tss: mine.reduce((a, x) => a + x.tss, 0), focus: FOCUS[phase] });
  });

  sessions.sort((a, b) => a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot));
  return { weeks, sessions };
}
