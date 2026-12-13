import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeIntervals, detectEfforts, gradeRep, isStructured, type LapIn, type Rep } from "./intervals.ts";
import { decoupling } from "./decoupling.ts";
import { flatFactor, gradeAdjusted, minettiCost } from "./gap.ts";
import { wPrimeBalance } from "./wbal.ts";
import { epley1rm, liftSummaries, progression, progressPct, volumeLoad, categoryLabel, type StrengthSet } from "./strength.ts";
import { buildFactSheet, inventedNumbers, numbersIn, templateSummary, type FactInput } from "./facts.ts";
import { plannedReps, plannedSplit } from "./zones.ts";
import { analyzeActivity } from "./analyze.ts";
import { workoutByKey, type PlanZones } from "../plan/library.ts";
import type { Sample } from "./samples.ts";

const Z: PlanZones = { lt1: 160, lthr: 182, thresholdPace: 290 };

// ---------- real laps (from the database, Dec 2026) ----------

const lap = (i: number, d: number, m: number, hr: number, max: number, intensity: string): LapIn => ({ lap_index: i, start_time: null, duration_s: d, distance_m: m, avg_hr: hr, max_hr: max, avg_speed_mps: m / d, intensity });

/** "Ghent - VO2 Max", 20 Jan 2026: 8 × 2 min with 1 min recoveries. */
const VO2: LapIn[] = [
  lap(0, 332, 1000, 144, 153, "warmup"), lap(1, 268, 812, 152, 156, "warmup"),
  lap(2, 120, 486, 171, 177, "interval"), lap(3, 60, 174, 164, 177, "recovery"),
  lap(4, 120, 503, 175, 183, "interval"), lap(5, 60, 158, 168, 182, "recovery"),
  lap(6, 120, 506, 173, 182, "interval"), lap(7, 60, 164, 170, 182, "recovery"),
  lap(8, 120, 482, 173, 178, "interval"), lap(9, 60, 159, 167, 178, "recovery"),
  lap(10, 120, 502, 176, 185, "interval"), lap(11, 60, 169, 171, 182, "recovery"),
  lap(12, 120, 489, 176, 183, "interval"), lap(13, 60, 160, 169, 182, "recovery"),
  lap(14, 120, 488, 174, 182, "interval"), lap(15, 60, 162, 169, 182, "recovery"),
  lap(16, 120, 487, 177, 181, "interval"), lap(17, 357, 1000, 159, 182, "cooldown"),
  lap(18, 243, 678, 156, 160, "cooldown"), lap(19, 15, 41, 154, 155, "cooldown"),
];

/** "Ghent - Threshold", 13 Jan 2026: one block cut into 1 km auto-laps. */
const THRESHOLD: LapIn[] = [
  lap(0, 349, 1000, 142, 152, "warmup"), lap(1, 251, 715, 149, 154, "warmup"),
  lap(2, 266, 1000, 170, 179, "interval"), lap(3, 271, 1000, 176, 180, "interval"), lap(4, 281, 1000, 172, 180, "interval"),
  lap(5, 277, 1000, 174, 178, "interval"), lap(6, 164, 622, 177, 181, "interval"),
  lap(7, 350, 1000, 159, 178, "cooldown"), lap(8, 250, 716, 158, 164, "cooldown"), lap(9, 4, 10, 154, 154, "cooldown"),
];

/** An unstructured hour, 5 Dec 2026: every auto-lap marked "interval". */
const EASY_HOUR: LapIn[] = Array.from({ length: 10 }, (_, i) => lap(i, 360, 1000, 165, 172, "interval"));

test("structured laps give the reps; an unstructured run doesn't count as intervals", () => {
  assert.equal(isStructured(VO2), true);
  assert.equal(isStructured(EASY_HOUR), false);
  assert.equal(analyzeIntervals({ samples: [], laps: EASY_HOUR, planned: null }), null);
});

test("VO2 session: 8 reps of 2 min from the laps, about 4:05/km", () => {
  const x = analyzeIntervals({ samples: [], laps: VO2, planned: null })!;
  assert.equal(x.method, "laps");
  assert.equal(x.reps.length, 8);
  assert.ok(x.reps.every((r) => r.seconds === 120));
  const pace = 1000 / (x.reps.reduce((p, r) => p + r.speedMps!, 0) / 8);
  assert.ok(pace > 238 && pace < 250, `pace ${pace}`);
  assert.ok(x.hrRise! >= 5); // 171 → 177
  assert.match(x.headline, /8 reps found/);
});

test("threshold session without a plan: the 1 km auto-laps form one 20-min block", () => {
  const x = analyzeIntervals({ samples: [], laps: THRESHOLD, planned: null })!;
  assert.equal(x.reps.length, 1);
  assert.equal(x.reps[0].laps.length, 5);
  assert.equal(Math.round(x.reps[0].seconds), 1259);
});

test("with a 5 × 1 km plan the same laps are graded one by one, against pace", () => {
  const w = { ...workoutByKey("thr_10x1k")!, blocks: [{ repeat: 5, steps: [{ kind: "active" as const, label: "1 km", metres: 1000, zone: "threshold" as const }] }] };
  const x = analyzeIntervals({ samples: [], laps: THRESHOLD, planned: plannedReps(w, Z) })!;
  assert.equal(x.method, "plan-laps");
  assert.equal(x.reps.length, 5);
  // Target 4:45–4:55; the real reps ran 4:26–4:41, so they're too fast (zones out of date).
  assert.equal(x.reps[0].grade, "missed");
  assert.match(x.reps[0].note!, /too fast/);
  // The last lap is 622 m of a planned 1000: cut short.
  assert.equal(x.reps[4].grade, "missed");
  assert.match(x.reps[4].note!, /Cut short/);
});

test("short reps with an HR target are graded by pace, since HR lags", () => {
  const hard = plannedReps({ key: "t", name: "t", type: "hard", sport: "running", group: "Hard", summary: "", blocks: [{ repeat: 8, steps: [{ kind: "active", label: "2 min hard", seconds: 120, zone: "hard" }] }] }, { ...Z, thresholdPace: 262 });
  const x = analyzeIntervals({ samples: [], laps: VO2, planned: hard })!;
  assert.equal(x.reps.length, 8);
  // Hard pace = 0.93 × 4:22 = 4:04, range ±4%: 3:54–4:14. The reps ran 3:57–4:07.
  assert.equal(x.hit, 8, x.reps.map((r) => r.note).join(" | "));
  assert.match(x.reps[0].note!, /graded by pace/);
});

test("HR grading: inside is hit, 3 bpm out is close, further is missed", () => {
  const base: Rep = { n: 1, startS: 0, seconds: 360, metres: 1500, speedMps: 4.2, powerW: null, hr: 172, hrSettled: 172, hrMax: 176, hrDrift: 2, laps: [], planned: null, grade: null, note: null };
  const p = { label: "6 min", seconds: 360, zone: "subthreshold" as const, target: { kind: "hr" as const, low: 170, high: 179 } };
  assert.equal(gradeRep(base, p).grade, "hit");
  assert.equal(gradeRep({ ...base, hrSettled: 181 }, p).grade, "close");
  assert.equal(gradeRep({ ...base, hrSettled: 184 }, p).grade, "missed");
  assert.equal(gradeRep({ ...base, seconds: 200 }, p).grade, "missed");
  assert.equal(gradeRep({ ...base, seconds: 330 }, p).grade, "close");
});

// ---------- synthetic files ----------

/** A run built from pieces: [seconds, m/s, HR], with optional gradient. */
function build(parts: [number, number, number, number?][], t0 = 1_700_000_000): Sample[] {
  const out: Sample[] = [];
  let t = t0;
  let d = 0;
  let alt = 50;
  for (const [sec, v, hr, grade = 0] of parts) {
    for (let i = 0; i < sec; i++) {
      out.push({ t, distanceM: d, speedMps: v, hr, altitudeM: alt });
      t++;
      d += v;
      alt += v * grade;
    }
  }
  return out;
}

test("efforts are detected from speed when there are no laps", () => {
  const parts: [number, number, number][] = [[600, 3.0, 140]];
  for (let i = 0; i < 6; i++) parts.push([180, 4.3, 172], [90, 2.6, 150]);
  parts.push([600, 3.0, 145]);
  const segs = detectEfforts(build(parts));
  assert.equal(segs.length, 6);
  for (const g of segs) assert.ok(Math.abs(g.end - g.start - 180) <= 10, `${g.end - g.start}`);
  assert.deepEqual(detectEfforts(build([[3600, 3.1, 150]])), []);
});

test("decoupling matches a hand calculation", () => {
  // After the 10-min cut: 25 min at 3.0 m/s and 150 bpm, then 25 min at 3.0 m/s and 160 bpm.
  const s = build([[600, 3.0, 140], [1500, 3.0, 150], [1500, 3.0, 160]]);
  const d = decoupling(s)!;
  const ef1 = 3 / 150;
  const ef2 = 3 / 160;
  assert.ok(Math.abs(d.pct - ((ef1 - ef2) / ef1) * 100) < 0.3, `${d.pct}`); // 6.25%
  assert.equal(d.verdict, "some drift");
  assert.equal(decoupling(build([[1800, 3, 150]])), null); // too short
});

test("grade-adjusted pace: Minetti curve, uphill counts for more", () => {
  assert.equal(minettiCost(0), 3.6);
  assert.ok(flatFactor(0.1) > 1.6 && flatFactor(0.1) < 1.7); // Minetti: 5.97 ÷ 3.6
  assert.ok(flatFactor(-0.1) < 1);
  const flat = gradeAdjusted(build([[1200, 3.0, 150]]))!;
  assert.ok(Math.abs(flat.gapSpeedMps - 3.0) < 0.02);
  const hill = gradeAdjusted(build([[1200, 3.0, 150, 0.06]]))!;
  assert.ok(hill.gapSpeedMps > 3.6, `${hill.gapSpeedMps}`);
});

test("W′ balance drains above CS and comes back below it", () => {
  // CS 4 m/s, D′ 200 m: 60 s at 5 m/s uses 60 m (30%), then 5 min easy recovers most of it.
  const w = wPrimeBalance(build([[300, 3, 140], [60, 5, 175], [300, 3, 150]]), 4, 200, "speed")!;
  assert.ok(Math.abs(w.minFraction - 0.7) < 0.04, `${w.minFraction}`);
  assert.ok(w.series[w.series.length - 1].f > 0.9);
  assert.ok(Math.abs(w.secondsAbove - 60) <= 8);
});

test("a full run analysis: planned and actual time by band", () => {
  const s = build([[600, 3.0, 140], [1800, 4.0, 175], [600, 3.0, 150]]);
  const w = workoutByKey("easy_40")!;
  const a = analyzeActivity({ family: "run", samples: s, laps: [], workout: w, zones: Z, cs: { csMps: 3.8, dPrimeM: 180 } });
  assert.equal(a.split.planned!.easy, 2400);
  assert.ok(a.split.actual!.threshold > 1700);
  assert.ok(a.wbal !== null && a.wbal.minFraction < 0.5); // 30 min above CS
  assert.deepEqual(plannedSplit(w, Z), { easy: 2400, threshold: 0, hard: 0 });
});

// ---------- strength ----------

const SETS: StrengthSet[] = [
  { order: 1, exercise: "Back squat", category: "squat", reps: 5, kg: 80, seconds: 40, kind: "active" },
  { order: 2, exercise: "rest", category: null, reps: null, kg: null, seconds: 90, kind: "rest" },
  { order: 3, exercise: "Back squat", category: "squat", reps: 5, kg: 85, seconds: 40, kind: "active" },
  { order: 4, exercise: "Pull-up", category: "pull_up", reps: 8, kg: null, seconds: 30, kind: "active" },
  { order: 5, exercise: "Calf raise", category: "calf_raise", reps: 15, kg: 40, seconds: 45, kind: "active" },
];

test("strength: volume load, Epley 1RM and per-lift summaries", () => {
  assert.equal(volumeLoad(SETS), 5 * 80 + 5 * 85 + 15 * 40);
  assert.equal(Math.round(epley1rm(85, 5)!), 99);
  assert.equal(epley1rm(40, 15), null); // past 12 reps the estimate isn't trusted
  const l = liftSummaries(SETS);
  assert.deepEqual(l.map((x) => x.exercise), ["Back squat", "Pull-up", "Calf raise"]);
  assert.equal(l[0].sets, 2);
  assert.deepEqual(l[0].heaviest, { kg: 85, reps: 5 });
  assert.equal(l[0].muscle, "legs");
  assert.equal(categoryLabel("TRICEPS_EXTENSION"), "Triceps extension");
  assert.equal(categoryLabel("tricepsExtension"), "Triceps extension");
});

test("strength progression per lift", () => {
  const p = progression([
    { date: "2026-12-01", activityId: 1, sets: SETS },
    { date: "2026-12-08", activityId: 2, sets: SETS.map((s) => (s.kg ? { ...s, kg: s.kg + 5 } : s)) },
  ]);
  const squat = p.get("back squat")!;
  assert.equal(squat.points.length, 2);
  assert.ok(progressPct(squat.points)! > 5);
  assert.ok(progressPct(p.get("pull-up")!.points) === 0);
});

// ---------- facts and summaries ----------

const FACTS: FactInput = {
  activity: { date: "2026-01-20", sportLabel: "Running", family: "run", name: "Ghent - VO2 Max", durationS: 2595, distanceM: 8700, avgSpeedMps: 3.35, avgHr: 163, maxHr: 185, tss: 62, climbM: 12, avgPowerW: null },
  intervals: analyzeIntervals({ samples: [], laps: VO2, planned: null }),
  log: { feel: 4, rpe: 7 },
  similar: { date: "2026-01-02", durationS: 2786, avgSpeedMps: 3.3, avgHr: 161 },
};

test("the fact sheet is short and holds the numbers", () => {
  const f = buildFactSheet(FACTS);
  assert.ok(f.text.length < 2400, `${f.text.length} chars`);
  assert.match(f.text, /Duration: 43:15 \(43 min\)/);
  assert.match(f.text, /rep 1: 2:00, 486 m, 4:07\/km, 171 bpm/);
  assert.equal(buildFactSheet(FACTS).hash, f.hash);
});

test("the number check passes real numbers and rejects an invented one", () => {
  const f = buildFactSheet(FACTS).text;
  assert.deepEqual(numbersIn("8 × 2 min at 4:07/km"), [247, 8, 2]);
  assert.deepEqual(inventedNumbers("Eight reps, 8.7 km in 43 min, HR up to 185 bpm, RPE 7.", f), []);
  assert.deepEqual(inventedNumbers("8 reps at 3:52/km, 12 km in all.", f), [232, 12]);
});

test("template summary for intervals, an easy run and strength", () => {
  const t = templateSummary(FACTS);
  assert.match(t.title, /^8 × 2 min at 4:0\d\/km$/);
  assert.deepEqual(inventedNumbers(`${t.title} ${t.summary} ${t.note}`, buildFactSheet(FACTS).text), []);
  const easy = templateSummary({ activity: { ...FACTS.activity, durationS: 2400, distanceM: 6500, avgSpeedMps: 2.7, avgHr: 150 }, split: { easy: 2300, threshold: 100, hard: 0 } });
  assert.equal(easy.title, "Run 40 min, 6.5 km");
  assert.match(easy.summary, /96% of the time was in the easy band/);
  const st = templateSummary({ activity: { ...FACTS.activity, sportLabel: "Strength", family: "strength" }, strength: { lifts: liftSummaries(SETS), volumeKg: volumeLoad(SETS) } });
  assert.equal(st.title, "Strength: 3 exercises");
  assert.match(st.summary, /Heaviest: Back squat at 85 kg × 5/);
});
