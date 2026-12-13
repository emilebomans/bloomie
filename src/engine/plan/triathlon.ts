// Triathlon plans: sprint, Olympic, 70.3 and Ironman. Same phases and weekly
// ramp as the run plans (base, build, peak counted back from race day; at
// most +8% a week; every 4th week lighter), with the week's time split by sport:
//
//                 swim   bike   run   strength
//   sprint        25%    40%    30%   5%
//   Olympic       22%    45%    28%   5%
//   70.3          18%    50%    27%   5%
//   Ironman       15%    55%    25%   5%
//
// Under 8 h a week, one session a day (a brick counts as one):
//   Mon swim CSS · Tue run quality · Wed swim · Thu bike quality ·
//   Fri strength (base) or a third swim · Sat long ride (+ brick run from the
//   build) · Sun long run
// From 8 h, doubles: heavy strength after Tuesday's run, an endurance ride
// after Wednesday's swim, an easy run after Thursday's bike, mobility with
// Friday's swim.
// The rules hold for every week: no run or bike quality on back-to-back days,
// at most 2 hard days in a row, no VO2max next to the long run, heavy legs never
// the day before a quality session or within 2 days of the race.
import { addDays } from "../metrics/dates.ts";
import { RACE, STRENGTH_HEAVY, bikeEndurance, bikeSweetSpot, bikeThreshold, bikeVo2, brickRun, easyRun, longRun, swimCss, swimEndurance, swimPull, totals, withReps, workoutByKey, DEFAULT_CSS, type PlanZones, type Workout } from "./library.ts";
import { hoursFor, mondayOf, phasesFor, type GeneratedPlan, type Phase, type PlannedSession, type PlanSettings, type PlanWeek, type TemplateKey } from "./generator.ts";

type Tri = "tri_sprint" | "tri_olympic" | "tri_70_3" | "tri_ironman";
export const SPLIT: Record<Tri, { swim: number; bike: number; run: number; strength: number }> = {
  tri_sprint: { swim: 0.25, bike: 0.4, run: 0.3, strength: 0.05 },
  tri_olympic: { swim: 0.22, bike: 0.45, run: 0.28, strength: 0.05 },
  tri_70_3: { swim: 0.18, bike: 0.5, run: 0.27, strength: 0.05 },
  tri_ironman: { swim: 0.15, bike: 0.55, run: 0.25, strength: 0.05 },
};
const RIDE_CAP: Record<Tri, number> = { tri_sprint: 120, tri_olympic: 180, tri_70_3: 240, tri_ironman: 330 };
const RUN_CAP: Record<Tri, number> = { tri_sprint: 70, tri_olympic: 90, tri_70_3: 110, tri_ironman: 150 };
const BRICK_CAP: Record<Tri, number> = { tri_sprint: 20, tri_olympic: 25, tri_70_3: 30, tri_ironman: 40 };
/** Rough race duration (min) and TSS, for planning; the per-leg prediction is in predict/tri.ts. */
export const RACE_EST: Record<Tri, { min: number; tss: number; label: string; legs: { swimM: number; bikeKm: number; runKm: number } }> = {
  tri_sprint: { min: 80, tss: 95, label: "sprint triathlon", legs: { swimM: 750, bikeKm: 20, runKm: 5 } },
  tri_olympic: { min: 155, tss: 165, label: "Olympic triathlon", legs: { swimM: 1500, bikeKm: 40, runKm: 10 } },
  tri_70_3: { min: 330, tss: 290, label: "70.3", legs: { swimM: 1900, bikeKm: 90, runKm: 21.1 } },
  tri_ironman: { min: 720, tss: 650, label: "Ironman", legs: { swimM: 3800, bikeKm: 180, runKm: 42.2 } },
};

const r5 = (m: number) => Math.round(m / 5) * 5;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** The library workout with the rep count whose total time is closest to `minutes`. */
function fitReps(w: Workout, minutes: number, z: PlanZones): Workout {
  let best = w;
  let gap = Infinity;
  for (let n = 2; n <= 12; n++) {
    const c = withReps(w, n);
    if (!c) continue;
    const g = Math.abs(totals(c, z).seconds / 60 - minutes);
    if (g < gap) {
      gap = g;
      best = c;
    }
  }
  return best;
}

type Item = { day: number; slot: PlannedSession["slot"]; w: Workout };

export function triWeek(t: Tri, phase: Phase, hours: number, s: PlanSettings, z: PlanZones): Item[] {
  const sp = { ...SPLIT[t] };
  const pool = Math.max(0, Math.min(3, s.poolDays ?? 3));
  if (pool === 0) {
    sp.bike += sp.swim * 0.6;
    sp.run += sp.swim * 0.4;
    sp.swim = 0;
  }
  const doubles = hours >= 8;
  // Strength sessions are fixed in length, so they come off the week first and the rest is split.
  const strengthMin = s.strengthPerWeek > 0 && phase !== "race" ? (doubles ? (phase === "peak" ? 15 : 45) + (s.strengthPerWeek >= 2 && phase === "base" ? 45 : 20) : (phase === "base" || phase === "prep" || phase === "recovery") ? 45 : 0) : 0;
  const H = Math.max(hours * 60 - strengthMin, hours * 60 * 0.8);
  const k = sp.swim + sp.bike + sp.run;
  const swimMin = (H * sp.swim) / k;
  const bikeMin = (H * sp.bike) / k;
  const runMin = (H * sp.run) / k;
  const easyWeek = phase === "recovery" || phase === "prep";
  const short = t === "tri_sprint" || t === "tri_olympic";
  const css = z.css ?? DEFAULT_CSS;
  const swimMetres = (m: number) => Math.round(((m * 60) / (css * 1.15)) * 100);
  const items: Item[] = [];
  const add = (day: number, w: Workout, slot: Item["slot"] = "single") => items.push({ day, slot, w });

  // Swims
  const strengthFri = s.strengthPerWeek > 0 && (phase === "base" || phase === "prep" || phase === "recovery") && !doubles;
  const nSwim = Math.min(pool, doubles ? 3 : strengthFri ? 2 : 3);
  const perSwim = nSwim ? swimMin / nSwim : 0;
  const swimDays = [0, 2, 4].slice(0, nSwim);
  swimDays.forEach((d, i) => {
    const m = swimMetres(perSwim);
    let w: Workout;
    if (i === 0) w = easyWeek ? swimEndurance(m) : swimCss((m - 900) / 100);
    else if (i === 1) w = phase === "build" ? swimPull((m - 500) / 300) : swimEndurance(m);
    else w = phase === "peak" ? (workoutByKey("swim_ow") as Workout) : phase === "base" ? (workoutByKey("swim_drills") as Workout) : swimPull((m - 500) / 300);
    add(d, w, doubles ? "am" : "single");
  });

  // Run
  const brickMin = phase === "build" || phase === "peak" ? clamp(r5(runMin * 0.12), 10, BRICK_CAP[t]) : 0;
  const runQMin = runMin * (doubles ? 0.35 : 0.4);
  let runQ: Workout;
  if (easyWeek) runQ = easyRun(clamp(r5(runQMin), 25, 50));
  else if (phase === "peak" && short) runQ = fitReps(workoutByKey("vo2_4x4") as Workout, runQMin, z);
  else if (phase === "build") runQ = fitReps(workoutByKey(short ? "thr_10x1k" : "thr_4x10") as Workout, runQMin, z);
  else runQ = runQMin < 45 ? (workoutByKey("thr_3x10_short") as Workout) : fitReps(workoutByKey("thr_5x6") as Workout, runQMin, z);
  add(1, runQ, doubles ? "am" : "single");
  // Without doubles there's no easy run, so the long run takes the rest of the run time.
  const longRunMin = clamp(r5(doubles ? runMin * 0.45 : runMin - brickMin - totals(runQ, z).seconds / 60), 30, RUN_CAP[t]);
  add(6, longRun(longRunMin));

  // Bike
  const indoorCap = s.bikeOutdoor === false ? 120 : RIDE_CAP[t];
  const qMin = bikeMin * (doubles ? 0.3 : 0.4);
  let bikeQ: Workout;
  if (easyWeek) bikeQ = bikeEndurance(clamp(r5(qMin), 30, 75));
  else if (phase === "peak" && short) bikeQ = bikeVo2(qMin >= 70 ? 3 : 2);
  else if (phase === "build" || phase === "peak") bikeQ = bikeThreshold((qMin - 25) / 15);
  else bikeQ = bikeSweetSpot((qMin - 25) / 16);
  add(3, bikeQ, doubles ? "am" : "single");
  const longRide = clamp(r5(doubles ? bikeMin * 0.5 : bikeMin - totals(bikeQ, z).seconds / 60), 45, Math.min(RIDE_CAP[t], indoorCap));
  add(5, bikeEndurance(longRide), brickMin ? "am" : "single");
  if (brickMin) add(5, brickRun(brickMin), "pm");

  // Strength and doubles
  if (doubles) {
    if (s.strengthPerWeek > 0 && phase !== "peak") add(1, STRENGTH_HEAVY, "pm");
    else add(1, workoutByKey("core_15") as Workout, "pm");
    const restBike = bikeMin - longRide - totals(bikeQ, z).seconds / 60;
    if (restBike >= 30) add(2, bikeEndurance(clamp(r5(restBike), 30, 90)), "pm");
    const restRun = runMin - longRunMin - brickMin - totals(runQ, z).seconds / 60;
    if (restRun >= 20) add(3, easyRun(clamp(r5(restRun), 20, 50)), "pm");
    add(4, workoutByKey(s.strengthPerWeek >= 2 && phase === "base" ? "strength_heavy" : "mobility_20") as Workout, nSwim >= 3 ? "pm" : "single");
  } else if (strengthFri) {
    add(4, STRENGTH_HEAVY);
  }
  return items;
}

export function generateTri(s: PlanSettings, z: PlanZones): GeneratedPlan {
  const t = s.template as Tri;
  const phases = phasesFor(s);
  const hours = hoursFor(phases, s);
  const start = mondayOf(s.startDate);
  const weeks: PlanWeek[] = [];
  const sessions: PlannedSession[] = [];
  const push = (date: string, w: Workout, phase: Phase, slot: PlannedSession["slot"] = "single", over?: { seconds: number; tss: number }) => {
    if (date < s.startDate) return;
    const tt = totals(w, z);
    sessions.push({ date, slot, type: w.type, phase, workout: w, seconds: over?.seconds ?? tt.seconds, metres: tt.metres, tss: over?.tss ?? tt.tss });
  };

  phases.forEach((phase, wi) => {
    const monday = addDays(start, wi * 7);
    const before = sessions.length;
    if (phase === "race" && s.eventDate) {
      const R = s.eventDate;
      const plan: [number, Workout][] = [
        [-6, easyRun(30)],
        [-5, swimCss(6)],
        [-4, bikeEndurance(60)],
        [-3, workoutByKey("race_openers") as Workout],
        [-2, swimEndurance(1000)],
      ];
      for (const [d, w] of plan) {
        const date = addDays(R, d);
        if (date >= monday) push(date, w, phase);
      }
      const est = RACE_EST[t];
      push(R, { ...RACE, sport: "training", name: `Race: ${est.label}`, blocks: [{ kind: "active", label: "Race", seconds: est.min * 60, zone: "race" }] }, phase, "single", { seconds: est.min * 60, tss: est.tss });
    } else {
      for (const it of triWeek(t, phase, hours[wi], s, z)) push(addDays(monday, it.day), it.w, phase, it.slot);
    }
    const mine = sessions.slice(before);
    const by = (f: (w: Workout) => boolean) => Math.round((mine.filter((x) => f(x.workout)).reduce((a, x) => a + x.seconds, 0) / 3600) * 10) / 10;
    const bySport = { swim: by((w) => w.sport === "swimming"), bike: by((w) => w.sport === "cycling"), run: by((w) => w.sport === "running" && w.type !== "race"), strength: by((w) => w.type === "strength" || w.type === "core") };
    weeks.push({ week_start: monday, phase, hours: bySport.run, tss: mine.reduce((a, x) => a + x.tss, 0), focus: FOCUS[phase], bySport });
  });
  sessions.sort((a, b) => a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot));
  return { weeks, sessions };
}

const FOCUS: Record<Phase, string> = {
  prep: "Easy swim, bike and run: build the habit in all three",
  base: "Aerobic base in all three sports, sweet spot on the bike, CSS in the pool",
  build: "Threshold in all three, weekly brick runs off the long ride",
  peak: "Race-specific: race pace, open-water skills, fresh legs",
  race: "Race week: short and sharp, rest up",
  recovery: "Lighter week to absorb the training",
};

/** Every template key, for checking all of them in one place. */
export const TRI_TEMPLATES: TemplateKey[] = ["tri_sprint", "tri_olympic", "tri_70_3", "tri_ironman"];
