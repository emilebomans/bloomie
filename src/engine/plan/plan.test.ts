import { test } from "node:test";
import assert from "node:assert/strict";
import { Decoder, Stream } from "@garmin/fitsdk";
import { addDays } from "../metrics/dates.ts";
import type { Readiness } from "../metrics/readiness.ts";
import { LIBRARY, scaled, totals, workoutByKey, type Workout } from "./library.ts";
import { MAX_RAMP, generatePlan, hoursFor, phasesFor, type PlanSettings } from "./generator.ts";
import { morningRules, type DaySession } from "./rules.ts";
import { matchPlan } from "./compliance.ts";
import { goalProgress, type GoalRow } from "./goals.ts";
import { workoutFit } from "./fit.ts";

const Z = { lt1: 160, lthr: 182, thresholdPace: 290 };
const base: PlanSettings = { template: "norwegian_base", startDate: "2026-12-14", weeks: 12, runDays: 5, longDay: 6, strengthPerWeek: 2, startHours: 3, maxHours: 6, doubleThreshold: false };

test("every library workout resolves to sensible minutes and TSS", () => {
  for (const w of LIBRARY) {
    const t = totals(w, Z);
    assert.ok(t.seconds >= 15 * 60 && t.seconds <= 150 * 60, `${w.key} ${t.seconds}`);
    assert.ok(t.tss > 0 && t.tss < 200, `${w.key} ${t.tss}`);
  }
  const thr = totals(workoutByKey("thr_5x6") as Workout, Z);
  assert.ok(thr.tss > totals(workoutByKey("easy_45") as Workout, Z).tss);
});

test("generated easy and long runs parse from their keys", () => {
  assert.equal(totals(workoutByKey("easy_40") as Workout, Z).seconds, 2400);
  assert.equal(totals(workoutByKey("long_95") as Workout, Z).seconds, 5700);
  assert.equal(workoutByKey("nope"), null);
});

test("scaling trims reps but keeps warm-up and cool-down", () => {
  const w = scaled(workoutByKey("thr_10x1k") as Workout, 0.8);
  const rep = w.blocks.find((b) => "repeat" in b) as { repeat: number };
  assert.equal(rep.repeat, 8);
  assert.equal(scaled(workoutByKey("thr_3x10_short") as Workout, 0.5).blocks.filter((b) => "repeat" in b).map((b) => (b as { repeat: number }).repeat)[0], 3);
});

test("race templates count phases back from race day", () => {
  const p = phasesFor({ ...base, template: "10k", eventDate: "2027-03-14" });
  assert.equal(p.length, 13);
  assert.equal(p.at(-1), "race");
  assert.deepEqual(p.slice(-3, -1), ["peak", "peak"]);
  assert.ok(p.includes("build") && p.includes("base"));
  const m = phasesFor({ ...base, template: "marathon", eventDate: "2027-05-02" });
  assert.deepEqual(m.slice(-4, -1), ["peak", "peak", "peak"]);
});

test("volume rises at most 8% a week, with lighter weeks every 4th week", () => {
  const p = phasesFor(base);
  const h = hoursFor(p, base);
  assert.ok(p.includes("recovery"));
  for (let i = 1; i < h.length; i++) if (p[i] !== "recovery" && p[i - 1] !== "recovery") assert.ok(h[i] <= h[i - 1] * (1 + MAX_RAMP) + 0.11, `week ${i}: ${h[i - 1]} -> ${h[i]}`);
  assert.ok(Math.max(...h) <= base.maxHours);
});

test("each week's running fits its target, within 5% or the 20-minute floor", () => {
  for (const sh of [1, 2.5, 4, 6]) {
    const s = { ...base, template: "10k" as const, eventDate: "2027-03-21", startHours: sh, maxHours: sh * 2 };
    const p = generatePlan(s, Z);
    const targets = hoursFor(phasesFor(s), s);
    p.weeks.forEach((w, i) => {
      if (w.phase === "race") return;
      const floor = (2 * 25) / 60; // two short runs
      assert.ok(w.hours <= Math.max(targets[i] * 1.05 + 0.05, floor), `start ${sh} h, week ${i} ${w.phase}: ${w.hours} h against ${targets[i]} h`);
    });
  }
});

test("a low base gets prep weeks and no threshold work until it can carry it", () => {
  const s = { ...base, startHours: 1.2, runDays: 3 };
  const plan = generatePlan(s, Z);
  assert.equal(plan.weeks[0].phase, "prep");
  const firstWeek = plan.sessions.filter((x) => x.date < addDays("2026-12-14", 7));
  assert.ok(firstWeek.every((x) => x.type !== "threshold" && x.type !== "hard"));
});

test("a Norwegian base week has threshold days, a long run on the long day and strength", () => {
  const plan = generatePlan(base, Z);
  const wk = plan.sessions.filter((x) => x.date >= "2026-12-14" && x.date < "2026-12-21");
  assert.equal(wk.filter((x) => x.type === "threshold").length, 1); // 3 h is under the 3.5 h needed for two
  const big = generatePlan({ ...base, startHours: 5.5, maxHours: 7 }, Z);
  const bigWeek = big.sessions.filter((x) => x.date >= "2026-12-14" && x.date < "2026-12-21");
  assert.equal(bigWeek.filter((x) => x.type === "threshold").length, 2); // room for two at 5.5 h
  assert.equal(wk.filter((x) => x.type === "long").length, 1);
  assert.equal(wk.find((x) => x.type === "long")?.date, "2026-12-20"); // Sunday
  assert.equal(wk.filter((x) => x.type === "strength").length, 2);
  const runDays = new Set(wk.filter((x) => x.workout.sport === "running").map((x) => x.date));
  assert.equal(runDays.size, 5);
});

test("double threshold days appear only with enough volume, as am and pm", () => {
  const plan = generatePlan({ ...base, startHours: 6.5, maxHours: 8, doubleThreshold: true }, Z);
  const doubles = plan.sessions.filter((x) => x.slot === "am" && x.type === "threshold");
  assert.ok(doubles.length > 0);
  for (const d of doubles) assert.ok(plan.sessions.some((x) => x.date === d.date && x.slot === "pm" && x.type === "threshold"));
});

test("race week ends with the race and openers two days before", () => {
  const plan = generatePlan({ ...base, template: "10k", eventDate: "2027-03-14", eventDistanceM: 10000 }, Z);
  const race = plan.sessions.find((x) => x.type === "race");
  assert.equal(race?.date, "2027-03-14");
  assert.equal(plan.sessions.find((x) => x.date === "2027-03-12")?.workout.key, "race_openers");
  assert.ok(!plan.sessions.some((x) => x.date > "2027-03-14"));
});

const readiness = (p: Partial<{ hrv: number; status: "below" | "normal"; mean7: number; bandLow: number; rhrDelta: number; sleep: number }>): Readiness => ({
  date: "2026-12-14",
  hrv: { value: p.hrv ?? 50, mean7: p.mean7 ?? 50, mean60: 50, bandLow: p.bandLow ?? 44, bandHigh: 56, status: p.status ?? "normal" },
  restingHr: { value: 52, baseline30: 52, delta: p.rhrDelta ?? 0 },
  sleepH: p.sleep ?? 7.5,
  flags: [],
});
const day: DaySession[] = [
  { id: 1, slot: "am", type: "threshold", workout: workoutByKey("thr_5x6") as Workout },
  { id: 2, slot: "pm", type: "threshold", workout: workoutByKey("thr_25x400") as Workout },
];
const longDay: DaySession[] = [{ id: 3, slot: "single", type: "long", workout: workoutByKey("long_90") as Workout }];

test("rules leave a good morning alone", () => {
  assert.ok(morningRules(day, { readiness: readiness({}), tsb: -5, illness: false, pain: false }, Z).every((a) => !a.changed));
});

test("one signal trims quality and makes a double day single", () => {
  const out = morningRules(day, { readiness: readiness({ sleep: 5.5 }), tsb: 0, illness: false, pain: false }, Z);
  assert.equal(out[0].rule, "trim");
  assert.ok(totals(out[0].workout, Z).seconds < totals(day[0].workout, Z).seconds);
  assert.equal(out[1].type, "easy");
  assert.match(out[0].reason ?? "", /^5 h 30 of sleep/);
  assert.equal(morningRules(longDay, { readiness: readiness({ sleep: 5.5 }), tsb: 0, illness: false, pain: false }, Z)[0].workout.key, "long_75");
});

test("low HRV all week swaps threshold for easy and drops the second session", () => {
  const out = morningRules(day, { readiness: readiness({ hrv: 38, status: "below", mean7: 42 }), tsb: 0, illness: false, pain: false }, Z);
  assert.equal(out[0].type, "easy");
  assert.equal(out[1].type, "rest");
  assert.match(out[0].reason ?? "", /HRV 38 ms, under your normal band today and as a 7-day mean/);
});

test("two signals together count as strong; illness and pain win over everything", () => {
  const two = morningRules(longDay, { readiness: readiness({ rhrDelta: 6 }), tsb: -35, illness: false, pain: false }, Z);
  assert.equal(two[0].rule, "recover");
  assert.equal(two[0].workout.key, "long_65");
  assert.ok(morningRules(day, { readiness: readiness({}), tsb: 0, illness: true, pain: false }, Z).every((a) => a.type === "rest"));
  assert.ok(morningRules(day, { readiness: readiness({}), tsb: 0, illness: false, pain: true }, Z).every((a) => a.type === "cross"));
});

test("rules never make a day harder", () => {
  for (const r of [readiness({ sleep: 5 }), readiness({ rhrDelta: 7, sleep: 5 }), readiness({ hrv: 30, status: "below", mean7: 40 })]) {
    for (const a of morningRules([...day, ...longDay], { readiness: r, tsb: -40, illness: false, pain: false }, Z)) {
      const before = [...day, ...longDay].find((s) => s.id === a.id) as DaySession;
      assert.ok(totals(a.workout, Z).tss <= totals(before.workout, Z).tss);
    }
  }
});

test("planned sessions match completed ones by kind, day and closeness", () => {
  const planned = [
    { id: 1, date: "2026-12-14", type: "threshold" as const, seconds: 3600, tss: 70, status: "planned" },
    { id: 2, date: "2026-12-14", type: "strength" as const, seconds: 2100, tss: 20, status: "planned" },
    { id: 3, date: "2026-12-15", type: "easy" as const, seconds: 2700, tss: 40, status: "planned" },
    { id: 4, date: "2026-12-20", type: "long" as const, seconds: 5400, tss: 80, status: "planned" },
  ];
  const acts = [
    { id: 10, date: "2026-12-14", sport: "running", seconds: 3500, tss: 66 },
    { id: 11, date: "2026-12-14", sport: "strength_training", seconds: 600, tss: 5 },
    { id: 12, date: "2026-12-16", sport: "running", seconds: 2700, tss: 40 },
  ];
  const { byPlan, byAct } = matchPlan(planned, acts, "2026-12-17");
  assert.equal(byPlan.get(1)?.compliance, "done");
  assert.equal(byPlan.get(2)?.compliance, "off");
  assert.equal(byPlan.get(3)?.compliance, "missed");
  assert.equal(byPlan.get(4)?.compliance, "planned");
  assert.equal(byAct.get(10)?.planId, 1);
  assert.equal(byAct.has(12), false);
});

test("goal progress uses the measure's direction", () => {
  const g: GoalRow = { id: 1, title: "t", measure_key: "strength.frequency", target: 2, direction: "higher", due_date: null, status: "active", notes: null, created_at: "" };
  const m = [{ key: "strength.frequency", label: "", value: 1.5, fmt: "dec1" as const, better: "higher" as const, minChange: 0.5 }];
  assert.deepEqual(goalProgress(g, m, 0.5), { value: 1.5, met: false, pct: 67 });
  assert.equal(goalProgress({ ...g, measure_key: null }, m).met, null);
});

test("FIT export decodes with Garmin's SDK, repeats intact", () => {
  const bytes = workoutFit(workoutByKey("thr_10x1k") as Workout, Z, new Date("2026-12-14T06:00:00Z"));
  const d = new Decoder(Stream.fromByteArray(bytes));
  assert.ok(d.checkIntegrity());
  const { messages, errors } = new Decoder(Stream.fromByteArray(bytes)).read();
  assert.deepEqual(errors, []);
  const steps = messages.workoutStepMesgs;
  assert.equal(steps.length, 5);
  assert.equal(steps[3].durationType, "repeatUntilStepsCmplt");
  assert.equal(steps[3].repeatSteps, 10);
  assert.equal(steps[1].durationDistance, 1000);
  assert.equal(steps[0].customTargetHeartRateHigh, 260); // LT1 160 + 100
});
