// Sprint 15: hand-added workouts, the race-day sheet, the personal response
// model and the data export.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Decoder, Stream } from "@garmin/fitsdk";
import { customWorkout, manualActivityRow, validateDoneInput, validatePlanInput, zonedInstant } from "./plan/custom.ts";
import { totals, workoutByKey, type PlanZones } from "./plan/library.ts";
import { checkChange, type GuardSession, type GuardState } from "./guard/guard.ts";
import { scoreSession } from "./load/score.ts";
import { sportFamily } from "./shared/sports.ts";
import { workoutFit } from "./plan/fit.ts";
import { fuelPlan, hrGuide, pickTarget, runSheet, runSplits, triSheet } from "./predict/raceday.ts";
import { predictTri } from "./predict/tri.ts";
import { crossoverDay, efficiency, impulses, ols3, peakDay, responseReport, type Marker } from "./predict/response.ts";
import { exportFiles, toCsv } from "./shared/export.ts";
import { addDays } from "./metrics/dates.ts";

const Z: PlanZones = { lt1: 160, lthr: 182, thresholdPace: 290 };

// ---------- planned by hand ----------

test("a hand-added planned session is a one-block workout with sensible totals", () => {
  const w = customWorkout({ sport: "running", type: "easy", minutes: 45, title: "Club run" });
  assert.equal(w.name, "Club run");
  assert.equal(w.sport, "running");
  assert.equal(w.type, "easy");
  const t = totals(w, Z);
  assert.equal(t.seconds, 2700);
  assert.ok(t.tss > 30 && t.tss < 45, `easy 45 min ≈ 39 TSS, got ${t.tss}`);
  const thr = totals(customWorkout({ sport: "cycling", type: "threshold", minutes: 60 }), Z);
  assert.ok(thr.tss > t.tss, "threshold scores higher than easy");
  assert.equal(customWorkout({ sport: "running", type: "rest", minutes: 0 }).blocks.length, 0);
  assert.equal(customWorkout({ sport: "strength", type: "easy", minutes: 40 }).type, "strength");
  assert.equal(customWorkout({ sport: "swimming", type: "easy", minutes: 40 }).name, "Easy swim 40 min");
});

test("planned input is validated", () => {
  assert.deepEqual(validatePlanInput({ sport: "running", type: "easy", minutes: 45 }), []);
  assert.ok(validatePlanInput({ sport: "running", type: "easy", minutes: 2 }).length);
  assert.ok(validatePlanInput({ sport: "kayak" as never, type: "easy", minutes: 45 }).length);
  assert.deepEqual(validatePlanInput({ sport: "running", type: "rest", minutes: 0 }), []);
});

test("the guard checks a hand-added session like any other: no hard days back to back, fine on an easy day", () => {
  const thr = workoutByKey("thr_5x6")!;
  const gs = (id: number, date: string): GuardSession => ({ id, date, slot: "single", type: thr.type, title: thr.name, seconds: totals(thr, Z).seconds, tss: totals(thr, Z).tss, running: true, status: "planned", sport: "running", key: thr.key });
  const st: GuardState = { today: "2027-01-04", sessions: [gs(1, "2027-01-05")], signals: { strong: false, flags: [] }, illnessOrPain: false, weekTargets: {}, recentRunHours: 5, zones: Z };
  const hard = customWorkout({ sport: "running", type: "hard", minutes: 50 });
  const bad = checkChange({ kind: "add", date: "2027-01-06", workout_key: "custom", workout: hard, reason: "Added by you" }, st);
  assert.equal(bad.ok, false, "hard the day after threshold is refused");
  const easy = customWorkout({ sport: "running", type: "easy", minutes: 40 });
  assert.equal(checkChange({ kind: "add", date: "2027-01-06", workout_key: "custom", workout: easy, reason: "Added by you" }, st).ok, true);
  const ill = checkChange({ kind: "add", date: "2027-01-08", workout_key: "custom", workout: easy, reason: "Added by you" }, { ...st, illnessOrPain: true });
  assert.equal(ill.ok, false, "nothing harder while ill");
});

test("a hand-added session exports to a valid .FIT workout", () => {
  const bytes = workoutFit(customWorkout({ sport: "running", type: "easy", minutes: 30 }), Z);
  const { errors, messages } = new Decoder(Stream.fromByteArray(Array.from(bytes))).read();
  assert.equal(errors.length, 0);
  assert.ok((messages as Record<string, unknown[]>).workoutStepMesgs?.length >= 1);
});

// ---------- done by hand ----------

test("Brussels local time becomes the right UTC instant in winter and summer", () => {
  assert.equal(zonedInstant("2026-12-13", "07:30", "Europe/Brussels").toISOString(), "2026-12-13T06:30:00.000Z");
  assert.equal(zonedInstant("2026-07-01", "07:30", "Europe/Brussels").toISOString(), "2026-07-01T05:30:00.000Z");
});

test("a done workout becomes an activity the sync never touches, scored like any other", () => {
  const input = { sport: "strength" as const, date: "2026-12-12", time: "18:00", minutes: 50, rpe: 7 };
  assert.deepEqual(validateDoneInput(input, "2026-12-13"), []);
  const row = manualActivityRow(input, "Europe/Brussels", 1765000000000);
  assert.ok(row.garmin_id < 0);
  assert.equal(row.source, "manual");
  assert.equal(sportFamily(row.sport), "strength");
  const s = scoreSession({ sport: row.sport, durationS: row.duration_s, distanceM: null, avgHr: null, laps: [], rpe: 7 }, { run: { lthr: 182, restingHr: 52, thresholdSpeedMps: 1000 / 290 }, bike: { lthr: 175, restingHr: 52, ftpW: null }, swim: { lthr: 170, restingHr: 52, cssMps: null } }, null);
  assert.equal(s.method, "sRPE");
  assert.equal(s.tss, Math.round(((50 * 7) / 6) * 10) / 10);
  // A run with a distance is scored by pace.
  const run = manualActivityRow({ sport: "running", date: "2026-12-12", time: "07:00", minutes: 50, distanceKm: 10 }, "Europe/Brussels", 1765000000001);
  assert.equal(run.avg_speed_mps, 3.333);
  const r = scoreSession({ sport: run.sport, durationS: run.duration_s, distanceM: run.distance_m, avgHr: null, laps: [] }, { run: { lthr: 182, restingHr: 52, thresholdSpeedMps: 1000 / 290 }, bike: { lthr: 175, restingHr: 52, ftpW: null }, swim: { lthr: 170, restingHr: 52, cssMps: null } }, null);
  assert.equal(r.method, "rTSS");
});

test("done input is validated: no future dates, and something to score it by", () => {
  const ok = { sport: "running" as const, date: "2026-12-13", time: "07:00", minutes: 40, rpe: 4 };
  assert.deepEqual(validateDoneInput(ok, "2026-12-13"), []);
  assert.match(validateDoneInput({ ...ok, date: "2026-12-14" }, "2026-12-13").join(" "), /future/);
  assert.match(validateDoneInput({ ...ok, rpe: null }, "2026-12-13").join(" "), /RPE/);
  assert.deepEqual(validateDoneInput({ ...ok, rpe: null, distanceKm: 8 }, "2026-12-13"), [], "a run with a distance scores by pace");
  assert.match(validateDoneInput({ ...ok, time: "7am" }, "2026-12-13").join(" "), /Start time/);
});

// ---------- race-day sheet ----------

test("splits are even after an easier first km and end on the target", () => {
  const s = runSplits(10000, 2700);
  assert.equal(s.length, 10);
  assert.equal(s.at(-1)!.at, 2700);
  assert.equal(s.at(-1)!.label, "Finish");
  assert.ok(s[0].pace > s[1].pace, "first km slower");
  const m = runSplits(42195, 4 * 3600);
  assert.ok(m.some((x) => x.label === "Half"));
  assert.equal(m.at(-1)!.at, 4 * 3600);
});

test("the goal is used only when it's realistic", () => {
  assert.deepEqual(pickTarget(2600, 2550, 2850, 2700), { seconds: 2600, source: "goal" });
  assert.equal(pickTarget(2200, 2550, 2850, 2700).source, "prediction");
  assert.equal(pickTarget(null, 2550, 2850, 2700).seconds, 2700);
});

test("fueling scales with race length", () => {
  assert.deepEqual(fuelPlan(25, { weightKg: 70, tri: false }).carbsPerHour, [0, 0]);
  assert.deepEqual(fuelPlan(100, { weightKg: 70, tri: false }).carbsPerHour, [30, 60]);
  const long = fuelPlan(240, { weightKg: 70, tri: false });
  assert.deepEqual(long.carbsPerHour, [60, 90]);
  assert.ok(long.sodiumPerHourMg);
  assert.ok(long.during.length >= 10);
  assert.match(long.before.join(" "), /700 g/, "carb load 10 g/kg");
  assert.match(fuelPlan(240, { weightKg: null, tri: false }).before.join(" "), /per kg/);
  assert.match(hrGuide(42195, 182), /first half under/);
});

test("run and triathlon sheets add up", () => {
  const p = { distanceM: 10000, seconds: 2700, low: 2600, high: 2800, methods: [] };
  const r = runSheet({ name: "10K", date: "2027-04-01", distanceM: 10000, goal: null, p, lthr: 182, weightKg: 70 });
  assert.equal(r.targetSeconds, 2700);
  assert.equal(r.legs[0].splits.at(-1)!.at, 2700);
  const run = { distanceM: 10000, seconds: 2700, low: 2600, high: 2800, methods: [] };
  const tp = predictTri("tri_olympic", { cssSPer100: 110, ftpW: 230, rideSpeedMps: null, run, offBikePct: null })!;
  const t = triSheet({ name: "Olympic", date: "2027-06-27", goal: null, p: tp, legsKm: { swimM: 1500, bikeKm: 40, runKm: 10 }, lthr: 182, bikeLthr: 175, ftpW: 230, weightKg: 70 });
  const sum = t.legs.reduce((a, l) => a + l.seconds, 0);
  assert.ok(Math.abs(sum - t.targetSeconds) < 1, `${sum} vs ${t.targetSeconds}`);
  assert.match(t.legs.find((l) => l.leg === "Bike")!.target, /196 W/);
  assert.match(t.fuel.notes.join(" "), /bike/);
});

// ---------- response model ----------

test("least squares recovers known coefficients", () => {
  const x1 = Array.from({ length: 40 }, (_, i) => i);
  const x2 = Array.from({ length: 40 }, (_, i) => (i * 7) % 11);
  const y = x1.map((v, i) => 3 + 2 * v - 0.5 * x2[i]);
  const c = ols3(x1, x2, y)!;
  assert.ok(Math.abs(c[0] - 3) < 1e-6 && Math.abs(c[1] - 2) < 1e-6 && Math.abs(c[2] + 0.5) < 1e-6);
});

test("impulses decay and count load only up to the day before", () => {
  const imp = impulses([{ date: "2026-01-01", tss: 100 }], ["2026-01-01", "2026-01-02", "2026-01-09"], 42, 7);
  assert.equal(imp[0].g, 0);
  assert.equal(imp[1].g, 100);
  assert.ok(Math.abs(imp[2].h - 100 * Math.exp(-7 / 7)) < 1e-9);
});

/** Synthetic athlete whose true constants are τ1 = 25, τ2 = 4. */
function synthetic(tau1: number, tau2: number, noise: number) {
  const start = "2025-01-01";
  const load: { date: string; tss: number }[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 400; i++) {
    const block = Math.floor(i / 28) % 3; // build, build, recover
    const base = block === 2 ? 25 : 55 + 15 * Math.floor(i / 84);
    load.push({ date: addDays(start, i), tss: i % 7 === 0 ? 0 : base * (0.6 + rnd() * 0.8) });
  }
  const dates = Array.from({ length: 400 }, (_, i) => addDays(start, i)).filter((_, i) => i > 30 && i % 3 === 0);
  const imp = impulses(load, dates, tau1, tau2);
  const markers: Marker[] = dates.map((d, i) => ({ date: d, value: 1.2 + 0.0009 * imp[i].g - 0.0022 * imp[i].h + (rnd() - 0.5) * noise }));
  return { load, markers };
}

test("the personal model finds the athlete's own constants and beats the default out of sample", () => {
  const { load, markers } = synthetic(25, 4, 0.005);
  const r = responseReport(load, markers);
  assert.equal(r.status, "personal", JSON.stringify(r).slice(0, 300));
  if (r.status !== "personal") return;
  assert.ok(Math.abs(r.personal.tau1 - 25) <= 5, `τ1 ${r.personal.tau1}`);
  assert.ok(Math.abs(r.personal.tau2 - 4) <= 2, `τ2 ${r.personal.tau2}`);
  assert.ok(r.improvementPct >= 5);
  assert.ok(r.fatigueClearDays >= 1);
});

test("with the default constants the default model stays", () => {
  const { load, markers } = synthetic(42, 7, 0.005);
  const r = responseReport(load, markers);
  assert.notEqual(r.status, "personal");
});

test("too few runs: still learning", () => {
  const { load, markers } = synthetic(25, 4, 0.005);
  const r = responseReport(load, markers.slice(0, 12));
  assert.equal(r.status, "learning");
});

test("peak and crossover days follow the formulas", () => {
  const f = { tau1: 42, tau2: 7, k1: 1, k2: 2 };
  assert.equal(peakDay(f), Math.round((42 * 7) / 35 * Math.log((2 * 42) / 7)));
  assert.equal(crossoverDay(f), Math.round(Math.log(2) / (1 / 7 - 1 / 42)));
  assert.equal(peakDay({ ...f, k2: -1 }), null);
});

test("efficiency only counts steady outdoor runs", () => {
  const base = { sport: "running", durationS: 2700, distanceM: 9000, avgHr: 150, speedMps: 3.33, gapMps: null };
  assert.ok(efficiency(base, 52, 182)! > 1.5);
  assert.equal(efficiency({ ...base, sport: "treadmill_running" }, 52, 182), null);
  assert.equal(efficiency({ ...base, avgHr: 178 }, 52, 182), null, "too close to threshold");
  assert.equal(efficiency({ ...base, durationS: 900 }, 52, 182), null);
});

// ---------- export ----------

test("CSV quotes what needs quoting and keeps every column", () => {
  const csv = toCsv([{ a: 1, b: 'say "hi", ok' }, { a: 2, c: { x: 1 } }]);
  assert.equal(csv, 'a,b,c\r\n1,"say ""hi"", ok",\r\n2,,"{""x"":1}"\r\n');
  assert.equal(toCsv([{ a: 1, raw: { big: true } }], ["raw"]), "a\r\n1\r\n");
});

test("the export has a README, JSON for every table and CSV for the main ones", () => {
  const f = exportFiles({ exportedAt: "2026-12-13T15:00:00Z", tables: { activities: [{ id: 1, raw: { x: 1 }, fit_path: "u/1.fit" }], goals: [] }, missing: ["weather_daily"], fitFiles: 1 });
  assert.ok(f["README.txt"].includes("activities: 1"));
  assert.ok(f["README.txt"].includes("weather_daily"));
  assert.deepEqual(JSON.parse(f["json/activities.json"]), [{ id: 1, raw: { x: 1 }, fit_path: "u/1.fit" }]);
  assert.equal(f["csv/activities.csv"], "id,fit_path\r\n1,u/1.fit\r\n");
  assert.equal(f["csv/goals.csv"], undefined);
});
