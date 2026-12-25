import { test } from "node:test";
import assert from "node:assert/strict";
import { compile, scheduleProblems, type AvailabilityBlock, type CSession } from "./compile.ts";
import { generatePlan, type PlanSettings } from "../plan/generator.ts";
import { easyRun, longRun, totals, workoutByKey, type PlanZones, type Workout } from "../plan/library.ts";
import { atLevel, workoutLevel } from "../plan/levels.ts";
import { applyOutcome, decay, defaultLevels, seedLevels, type Levels } from "../plan/progression.ts";
import { variantsFor } from "../plan/variants.ts";
import { checkChange, type GuardSession, type GuardState } from "../guard/guard.ts";
import { addDays } from "../metrics/dates.ts";
import { mondayOf } from "../shared/format.ts";

const Z: PlanZones = { lt1: 160, lthr: 182, thresholdPace: 290 };
const MON = "2027-01-04"; // a Monday
const W = (k: string) => workoutByKey(k) as Workout;
let nextId = 1;
const ses = (day: number, w: Workout, extra: Partial<CSession> = {}): CSession => ({ id: nextId++, date: addDays(MON, day), slot: "single", type: w.type, workout: w, status: "planned", locked: false, ...extra });

/** A Norwegian week: Tue and Thu threshold, Sat long, easy runs, Mon strength. */
function week(): CSession[] {
  return [
    ses(0, easyRun(40)),
    ses(0, W("strength_gym"), { slot: "pm" }),
    ses(1, W("thr_5x6")),
    ses(2, easyRun(45)),
    ses(3, W("thr_10x1k")),
    ses(4, easyRun(40)),
    ses(5, longRun(90)),
    ses(6, easyRun(30)),
  ];
}
const levels = (t: number, v = 2, l = 5): Levels => {
  const x = defaultLevels(MON);
  x.threshold.level = t;
  x.vo2.level = v;
  x.long.level = l;
  return x;
};
const input = (sessions: CSession[], over: Partial<Parameters<typeof compile>[0]> = {}) => ({ today: MON, from: MON, to: addDays(MON, 6), sessions, blocks: [], levels: null, zones: Z, weekCaps: {}, ...over });
const after = (s: CSession[], r: ReturnType<typeof compile>) => s.map((x) => r.edits.find((e) => e.id === x.id)?.after ?? x);
const runHours = (s: CSession[]) => s.filter((x) => x.status === "planned" && x.workout.sport === "running").reduce((a, x) => a + totals(x.workout, Z).seconds, 0) / 3600;

test("levels: the staple sessions sit where the scale says", () => {
  assert.equal(workoutLevel(W("thr_5x6"), Z)!.level, 4.3);
  assert.equal(workoutLevel(W("vo2_4x4"), Z)!.level, 6);
  assert.equal(workoutLevel(longRun(120), Z)!.level, 7.3);
  assert.equal(workoutLevel(easyRun(40), Z), null);
  assert.equal(atLevel(W("thr_5x6"), 5, Z).name, "Threshold 6 × 6 min");
  assert.equal(workoutByKey("thr_5x6@6")!.name, "Threshold 6 × 6 min");
});

test("missing two reps lowers the threshold level, and the next threshold session gets easier, with the reason", () => {
  const start = levels(4.3);
  const r = applyOutcome(start.threshold, { date: MON, zone: "threshold", plannedLevel: 4.3, reps: { total: 5, hit: 3, close: 0, missed: 2 }, rpe: 7, label: "Mon 5 × 6 min" });
  assert.equal(r.state.level, 4);
  assert.match(r.change.reason, /2 of 5 reps missed/);
  const lv = { ...start, threshold: r.state };
  const s = [ses(3, W("thr_5x6"))];
  const c = compile(input(s, { levels: lv, from: addDays(MON, 1) }));
  // 5 × 6 min (4.3) → 4 × 6 min (3.2)? The closest to 4.0 is 5 reps at 4.3, so the level must fall further first.
  const lower = applyOutcome(r.state, { date: addDays(MON, 1), zone: "threshold", plannedLevel: 4.3, reps: { total: 5, hit: 2, close: 1, missed: 2 }, rpe: 8, label: "Tue 5 × 6 min" });
  assert.equal(lower.state.level, 3.7);
  const c2 = compile(input(s, { levels: { ...start, threshold: lower.state }, from: addDays(MON, 1) }));
  assert.equal(c.edits.length, 0);
  assert.equal(c2.edits.length, 1);
  assert.equal(c2.edits[0].after.workout.name, "Threshold 4 × 6 min");
  assert.match(c2.lines[0], /Matched to your threshold level 3\.7/);
});

test("all reps on target at a session above your level raises it, by at most 0.5", () => {
  const r = applyOutcome({ level: 4, updatedOn: MON, lastSessionOn: null, reason: "" }, { date: MON, zone: "threshold", plannedLevel: 5, reps: { total: 6, hit: 6, close: 0, missed: 0 }, rpe: 6, label: "x" });
  assert.equal(r.state.level, 4.5);
  const hard = applyOutcome({ level: 4, updatedOn: MON, lastSessionOn: null, reason: "" }, { date: MON, zone: "threshold", plannedLevel: 5, reps: { total: 6, hit: 6, close: 0, missed: 0 }, rpe: 9, label: "x" });
  assert.equal(hard.state.level, 4);
  assert.match(hard.change.reason, /harder than expected/);
});

test("levels fade after 14 days without the zone, and seed from history", () => {
  const lv = levels(5);
  lv.threshold.lastSessionOn = "2026-12-01";
  lv.threshold.updatedOn = "2026-12-01";
  const ch = decay(lv, "2026-12-29"); // 28 days: 2 weeks past the grace period
  assert.equal(ch.length, 1);
  assert.equal(lv.threshold.level, 4.8);
  assert.equal(decay(lv, "2026-12-29").length, 0); // not applied twice
  const seeded = seedLevels([{ date: "2026-12-20", zone: "vo2", level: 6 }, { date: "2026-09-01", zone: "threshold", level: 9 }], "2027-01-04");
  assert.equal(seeded.vo2.level, 5.5);
  assert.equal(seeded.threshold.level, 3); // older than 12 weeks: default
});

test("variants: productive at your level, stretch one up, recovery on a red morning", () => {
  const v = variantsFor(W("thr_5x6"), levels(5.4), Z, "green");
  assert.deepEqual(v.map((x) => x.kind), ["productive", "stretch", "maintenance"]);
  assert.equal(v[0].workout.name, "Threshold 6 × 6 min");
  assert.ok(v[1].level! > v[0].level!);
  const red = variantsFor(W("thr_5x6"), levels(5.4), Z, "red");
  assert.deepEqual(red.map((x) => x.kind), ["productive", "recovery"]);
  assert.equal(red[1].workout.type, "easy");
  assert.equal(variantsFor(easyRun(40), levels(5), Z, "green").length, 0);
});

test("a Mon–Wed trip with no running moves the threshold session out and keeps most of the load", () => {
  const s = week();
  const trip: AvailabilityBlock = { id: 1, start: MON, end: addDays(MON, 2), kind: "travel", missing: ["run", "gym"], note: "London" };
  const r = compile(input(s, { blocks: [trip] }));
  const a = after(s, r);
  const tue = a.find((x) => x.workout.key === "thr_5x6")!;
  assert.ok(tue.date > addDays(MON, 2), `threshold now on ${tue.date}`);
  assert.equal(scheduleProblems(a, Z).length, 0, scheduleProblems(a, Z).map((p) => p.text).join(" "));
  // No running stays inside the trip; strength at home becomes cross-training or is dropped.
  assert.ok(a.filter((x) => x.date <= trip.end && x.status === "planned").every((x) => x.workout.sport !== "running"));
  assert.ok(runHours(a) >= runHours(s) * 0.7, `${runHours(a).toFixed(1)} of ${runHours(s).toFixed(1)} h`);
  assert.ok(r.lines.some((l) => /London/.test(l)));
});

test("a trip without a gym swaps gym strength for strength at home", () => {
  const s = week();
  const r = compile(input(s, { blocks: [{ id: 2, start: MON, end: MON, kind: "travel", missing: ["gym"], note: null }] }));
  assert.equal(r.edits.length, 1);
  assert.equal(r.edits[0].after.workout.key, "strength_home");
});

test("illness: rest inside the block, then three easier days", () => {
  const s = week();
  const r = compile(input(s, { blocks: [{ id: 3, start: MON, end: addDays(MON, 2), kind: "illness", missing: [], note: null }] }));
  const a = after(s, r);
  assert.ok(a.filter((x) => x.date <= addDays(MON, 2)).every((x) => x.type === "rest"));
  assert.equal(a.find((x) => x.date === addDays(MON, 3))!.type, "easy"); // Thu threshold, day 1 back
  assert.ok(totals(a.find((x) => x.date === addDays(MON, 5))!.workout, Z).seconds <= 65 * 60); // Sat long run, day 3 back: cut 30%
});

test("a heavy work week keeps one key session and caps the rest", () => {
  const s = week();
  const r = compile(input(s, { blocks: [{ id: 4, start: MON, end: addDays(MON, 6), kind: "work", missing: [], note: "deal close" }] }));
  const a = after(s, r).filter((x) => x.status === "planned");
  assert.equal(a.filter((x) => x.type === "threshold" || x.type === "hard").length, 1);
  assert.ok(a.every((x) => x.type === "long" || x.type === "threshold" || totals(x.workout, Z).seconds <= 46 * 60));
  assert.equal(a.filter((x) => x.date === MON).length, 1); // the pm strength is dropped
});

test("locked, past and done sessions are never touched", () => {
  const s = week();
  s[2].locked = true;
  s[4].status = "done";
  const r = compile(input(s, { today: addDays(MON, 1), levels: levels(8), blocks: [{ id: 5, start: MON, end: addDays(MON, 6), kind: "illness", missing: [], note: null }] }));
  for (const e of r.edits) {
    assert.notEqual(e.id, s[2].id);
    assert.notEqual(e.id, s[4].id);
    assert.ok(e.before.date >= addDays(MON, 1));
  }
});

test("guard: a VO2max session can't move to the day after the long run", () => {
  const gs = (id: number, day: number, w: Workout): GuardSession => ({ id, date: addDays(MON, day), slot: "single", type: w.type, title: w.name, seconds: totals(w, Z).seconds, tss: totals(w, Z).tss, running: true, status: "planned" });
  const st: GuardState = { today: MON, sessions: [gs(1, 1, W("vo2_4x4")), gs(2, 5, longRun(90)), gs(3, 3, easyRun(40))], signals: { strong: false, flags: [] }, illnessOrPain: false, weekTargets: {}, recentRunHours: 6, zones: Z };
  const c = checkChange({ kind: "move", session_id: 1, new_date: addDays(MON, 6), reason: "drag" }, st);
  assert.equal(c.ok, false);
  assert.match(c.problems.join(" "), /day after the long run/);
  assert.equal(checkChange({ kind: "move", session_id: 1, new_date: addDays(MON, 2), reason: "drag" }, st).ok, true);
});

// ---------- property test ----------

function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

test("over 1,000 random plans, blocks and levels the compiler never adds a broken rule or touches what it mustn't", () => {
  const templates = ["norwegian_base", "10k", "half", "marathon"] as const;
  let edits = 0;
  for (let i = 0; i < 1000; i++) {
    const r = rng(i + 7);
    const tpl = templates[Math.floor(r() * 4)];
    const settings: PlanSettings = {
      template: tpl,
      startDate: MON,
      eventDate: tpl === "norwegian_base" ? null : addDays(MON, 7 * (10 + Math.floor(r() * 10)) + 6),
      weeks: 8,
      runDays: 3 + Math.floor(r() * 5),
      longDay: Math.floor(r() * 7),
      strengthPerWeek: Math.floor(r() * 3),
      startHours: 2 + r() * 6,
      maxHours: 9,
      doubleThreshold: r() < 0.3,
    };
    const plan = generatePlan(settings, Z);
    const offset = 7 * Math.floor(r() * 4);
    const today = addDays(MON, offset + Math.floor(r() * 7));
    const sessions: CSession[] = plan.sessions
      .filter((p) => p.date >= addDays(MON, offset) && p.date < addDays(MON, offset + 14))
      .map((p, k) => ({ id: k + 1, date: p.date, slot: p.slot, type: p.type, workout: p.workout, status: r() < 0.05 ? "skipped" : "planned", locked: r() < 0.1 }));
    const blocks: AvailabilityBlock[] = [];
    const nb = Math.floor(r() * 3);
    for (let b = 0; b < nb; b++) {
      const start = addDays(MON, offset + Math.floor(r() * 12));
      const kinds = ["travel", "illness", "work"] as const;
      const all = ["pool", "bike", "gym", "run"] as const;
      blocks.push({ id: b, start, end: addDays(start, Math.floor(r() * 4)), kind: kinds[Math.floor(r() * 3)], missing: all.filter(() => r() < 0.5), note: null });
    }
    const caps: Record<string, number> = {};
    for (const w of plan.weeks) caps[w.week_start] = w.hours * 1.1;
    const lv = levels(1 + r() * 9, 1 + r() * 9, 1 + r() * 9);
    const avoid = r() < 0.3 ? [{ weekday: Math.floor(r() * 7), slot: (r() < 0.5 ? "pm" : "any") as "pm" | "any", text: "Avoid that day" }] : [];
    const res = compile({ today, from: today, to: addDays(today, 13), sessions, blocks, levels: lv, zones: Z, weekCaps: caps, avoid });
    edits += res.edits.length;
    const out = sessions.map((s) => res.edits.find((e) => e.id === s.id)?.after ?? s);
    const before = new Set(scheduleProblems(sessions, Z, caps).map((p) => p.key));
    const newOnes = scheduleProblems(out, Z, caps).filter((p) => !before.has(p.key));
    assert.deepEqual(newOnes.map((p) => p.text), [], `case ${i}`);
    for (const e of res.edits) {
      assert.equal(e.before.locked, false, `case ${i}: locked session changed`);
      assert.equal(e.before.status, "planned", `case ${i}`);
      assert.ok(e.before.date >= today && e.after.date >= today, `case ${i}: past date`);
      assert.equal(mondayOf(e.after.date), mondayOf(e.before.date), `case ${i}: moved out of its week`);
    }
  }
  assert.ok(edits > 1000, `only ${edits} edits in 1,000 cases`);
});

test("zones are suggested only after 14 steady days that differ from yours", async () => {
  const { zoneSuggestion } = await import("../plan/zone-suggest.ts");
  const est = Array.from({ length: 14 }, (_, i) => ({ date: addDays("2026-12-01", i), quality: "good", lthr: 172 + (i % 2), lt1Hr: 150, lt2Mps: 2.963 }));
  const s = zoneSuggestion(est, { lthr: 182, lt1Hr: null, thresholdPace: 290 }, "2026-12-14");
  assert.ok(s);
  assert.deepEqual(s!.changes, ["LTHR 182 → 173 bpm", "threshold pace 4:50 → 5:37/km"]);
  assert.equal(zoneSuggestion(est.slice(1), { lthr: 182, lt1Hr: null, thresholdPace: 290 }, "2026-12-14"), null); // 13 days
  assert.equal(zoneSuggestion(est, { lthr: 173, lt1Hr: null, thresholdPace: 336 }, "2026-12-14"), null); // already close
  const jumpy = est.map((e, i) => ({ ...e, lthr: i < 7 ? 168 : 175 }));
  assert.equal(zoneSuggestion(jumpy, { lthr: 182, lt1Hr: null, thresholdPace: 290 }, "2026-12-14"), null);
});
