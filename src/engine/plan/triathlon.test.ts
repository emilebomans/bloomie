import { test } from "node:test";
import assert from "node:assert/strict";
import { Decoder, Stream } from "@garmin/fitsdk";
import { generateTri, SPLIT, TRI_TEMPLATES } from "./triathlon.ts";
import { generatePlan, type PlanSettings } from "./generator.ts";
import { workoutFit } from "./fit.ts";
import { STRENGTH_HEAVY, swimCss, bikeThreshold, workoutByKey, totals, type PlanZones } from "./library.ts";
import { scheduleProblems, type CSession } from "../compiler/compile.ts";
import { findBricks, offBikeCost, type Act } from "../analysis/bricks.ts";
import { predictTri, speedAtPower } from "../predict/tri.ts";
import { buildSeason, blockStory } from "./season.ts";
import { checkChange, type GuardSession, type GuardState } from "../guard/guard.ts";
import { addDays } from "../metrics/dates.ts";

const Z: PlanZones = { lt1: 160, lthr: 182, thresholdPace: 290, css: 110, ftpW: 230 };
const RACE = "2027-06-27"; // a Sunday
const base = (template: PlanSettings["template"], hours: number): PlanSettings => ({ template, startDate: "2027-01-04", eventDate: RACE, eventDistanceM: null, runDays: 4, longDay: 6, strengthPerWeek: 2, startHours: hours, maxHours: hours * 1.6, doubleThreshold: false, poolDays: 3, bikeOutdoor: true });
const asC = (s: ReturnType<typeof generateTri>["sessions"]): CSession[] => s.map((x, i) => ({ id: i + 1, date: x.date, slot: x.slot, type: x.type, workout: x.workout, status: "planned", locked: false }));

for (const t of TRI_TEMPLATES) {
  for (const hours of [6, 10]) {
    test(`${t} at ${hours} h a week: every week passes the rules, with the right split and bricks from the build`, () => {
      // At 6 h the most is kept at 7 h, so every week stays under the 8 h needed for doubles.
      const p = generateTri(hours < 8 ? { ...base(t, hours), maxHours: 7 } : base(t, hours), Z);
      assert.ok(p.weeks.length >= 12);
      const probs = scheduleProblems(asC(p.sessions), Z);
      assert.deepEqual(probs.map((x) => x.text), []);
      // Split by sport over the base weeks, against the template's shares (the race week aside).
      const baseWeeks = p.weeks.filter((w) => w.phase === "base");
      const sum = (k: "swim" | "bike" | "run" | "strength") => baseWeeks.reduce((a, w) => a + w.bySport![k], 0);
      // Shares of the endurance time (strength is fixed-length and comes off first).
      const total = sum("swim") + sum("bike") + sum("run");
      const raw = SPLIT[t as keyof typeof SPLIT];
      const k = raw.swim + raw.bike + raw.run;
      const sp = { swim: raw.swim / k, bike: raw.bike / k, run: raw.run / k };
      assert.ok(Math.abs(sum("bike") / total - sp.bike) < 0.09, `bike ${(sum("bike") / total).toFixed(2)} vs ${sp.bike}`);
      assert.ok(Math.abs(sum("swim") / total - sp.swim) < 0.09, `swim ${(sum("swim") / total).toFixed(2)} vs ${sp.swim}`);
      assert.ok(Math.abs(sum("run") / total - sp.run) < 0.09, `run ${(sum("run") / total).toFixed(2)} vs ${sp.run}`);
      // Bricks: none in base, every build week has one.
      const bricks = (ph: string) => p.sessions.filter((s) => s.phase === ph && s.workout.brick);
      assert.equal(bricks("base").length, 0);
      assert.equal(bricks("build").length, p.weeks.filter((w) => w.phase === "build").length);
      // Doubles only from 8 h.
      const perDay = new Map<string, number>();
      for (const s of p.sessions) perDay.set(s.date, (perDay.get(s.date) ?? 0) + (s.workout.brick ? 0 : 1));
      if (hours < 8) assert.ok([...perDay.entries()].filter(([d]) => d < addDays(RACE, -7)).every(([, n]) => n <= 1));
      // Race day.
      assert.equal(p.sessions.at(-1)!.date, RACE);
      assert.equal(p.sessions.at(-1)!.type, "race");
    });
  }
}

test("a 70.3 plan with no pool moves the swim time to the bike and run", () => {
  const p = generateTri({ ...base("tri_70_3", 8), poolDays: 0 }, Z);
  assert.equal(p.sessions.filter((s) => s.workout.sport === "swimming" && s.phase !== "race").length, 0);
  assert.equal(scheduleProblems(asC(p.sessions), Z).length, 0);
});

test("run plans now keep gym strength off the day before a quality session", () => {
  const p = generatePlan({ template: "10k", startDate: "2027-01-04", eventDate: "2027-04-25", eventDistanceM: 10000, runDays: 5, longDay: 6, strengthPerWeek: 2, startHours: 4, maxHours: 6, doubleThreshold: false }, Z);
  assert.equal(scheduleProblems(asC(p.sessions), Z).filter((x) => x.key.startsWith("heavy")).length, 0);
});

test("guard: heavy legs the day before a bike threshold session is refused; a CSS swim next to run quality is fine", () => {
  const gs = (id: number, day: number, w = STRENGTH_HEAVY): GuardSession => ({ id, date: addDays("2027-01-04", day), slot: "single", type: w.type, title: w.name, seconds: totals(w, Z).seconds, tss: totals(w, Z).tss, running: w.sport === "running", status: "planned", sport: w.sport, key: w.key });
  const st: GuardState = { today: "2027-01-04", sessions: [gs(1, 2, bikeThreshold(3)), gs(2, 3, workoutByKey("thr_5x6")!), gs(3, 4, swimCss(10))], signals: { strong: false, flags: [] }, illnessOrPain: false, weekTargets: {}, recentRunHours: 5, zones: Z };
  const heavy = checkChange({ kind: "add", date: addDays("2027-01-04", 1), workout_key: "strength_heavy", reason: "x" }, st);
  assert.equal(heavy.ok, false);
  assert.match(heavy.problems.join(" "), /day before/);
  // Bike threshold Wed then run threshold Thu: back to back.
  assert.match(checkChange({ kind: "add", date: addDays("2027-01-04", 5), workout_key: "swim_css_10", reason: "x" }, st).problems.join(" ") || "ok", /ok/);
});

// ---------- watch files ----------

function decode(bytes: Uint8Array) {
  const { messages, errors } = new Decoder(Stream.fromByteArray(Array.from(bytes))).read();
  assert.equal(errors.length, 0);
  return messages as Record<string, Record<string, unknown>[]>;
}

test("a pool workout decodes as a 25 m lap swim, step by step in metres", () => {
  const w = swimCss(10);
  const m = decode(workoutFit(w, Z, new Date("2027-01-04T06:00:00Z")));
  const wk = m.workoutMesgs[0];
  assert.equal(wk.sport, "swimming");
  assert.equal(wk.subSport, "lapSwimming");
  assert.equal(wk.poolLength, 25);
  const steps = m.workoutStepMesgs;
  assert.equal(steps[0].durationType, "distance");
  assert.equal(steps[0].durationValue, 30000); // raw: centimetres, so 300 m
  const main = steps.find((s) => s.wktStepName === "100 m at CSS")!;
  assert.match(String(main.notes), /1:49–1:52 per 100 m/);
  const rep = steps.filter((s) => s.durationType === "repeatUntilStepsCmplt").map((s) => s.targetValue);
  assert.deepEqual(rep, [4, 10]);
});

test("a bike workout carries power targets from FTP", () => {
  const m = decode(workoutFit(bikeThreshold(3), Z));
  const thr = m.workoutStepMesgs.find((s) => s.wktStepName === "Threshold")!;
  assert.equal(thr.targetType, "power");
  assert.equal(thr.customTargetValueLow, 219 + 1000); // 95% of 230 W, with the +1000 offset
  assert.equal(thr.customTargetValueHigh, 235 + 1000);
});

test("a strength workout has rep steps with categories and exercise names for the watch", () => {
  const m = decode(workoutFit(STRENGTH_HEAVY, Z));
  assert.equal(m.workoutMesgs[0].subSport, "strengthTraining");
  const squat = m.workoutStepMesgs[0];
  assert.equal(squat.durationType, "reps");
  assert.equal(squat.durationValue, 5);
  assert.equal(squat.exerciseCategory, "squat");
  assert.deepEqual(m.exerciseTitleMesgs.map((t) => t.wktStepName), ["Back squat", "Romanian deadli", "Bulgarian split", "Single-leg calf", "Pallof press"]);
  assert.equal(m.workoutStepMesgs.filter((s) => s.durationType === "repeatUntilStepsCmplt").length, 5);
});

// ---------- bricks ----------

const act = (id: number, sport: string, start: string, min: number, km: number | null, hr: number | null): Act => ({ id, date: start.slice(0, 10), sport, startTime: start, durationS: min * 60, distanceM: km === null ? null : km * 1000, avgHr: hr });

test("bricks are found from your history (ride then run within 15 min) and priced against fresh runs", () => {
  // Shaped like 14 May 2026: indoor ride, run 9 min later at 6:00/km and 152 bpm.
  const acts = [
    act(1755, "indoor_cycling", "2026-05-14T16:00:00Z", 60, 30, 140),
    act(1754, "running", "2026-05-14T17:09:00Z", 42, 7, 152),
    act(10, "running", "2026-05-10T07:00:00Z", 45, 8.2, 150), // fresh: 5:29/km at 150
    act(11, "running", "2026-05-20T07:00:00Z", 40, 7.4, 155),
    act(12, "road_biking", "2026-05-22T07:00:00Z", 90, 45, 135), // a ride with no run after it
    act(13, "running", "2026-05-22T12:00:00Z", 30, 5.6, 150), // hours later: not a brick
  ];
  const b = findBricks(acts);
  assert.equal(b.length, 1);
  assert.equal(b[0].runId, 1754);
  assert.equal(b[0].gapMin, 9);
  assert.ok(b[0].costPct! > 5 && b[0].costPct! < 15, `${b[0].costPct}`);
  assert.equal(offBikeCost(b), null); // one brick isn't enough
  assert.ok(offBikeCost([b[0], b[0]])! > 0.05);
});

// ---------- predictions ----------

test("flat-road speed from power is in the right range", () => {
  const v = speedAtPower(200) * 3.6;
  assert.ok(v > 33 && v < 37, `${v}`);
});

test("an Olympic prediction adds up its legs, with a range", () => {
  const p = predictTri("tri_olympic", { cssSPer100: 110, ftpW: 230, rideSpeedMps: null, run: { distanceM: 10000, seconds: 48 * 60, low: 46 * 60, high: 50 * 60, methods: [] }, offBikePct: null })!;
  const swim = p.legs.find((l) => l.leg === "swim")!.seconds;
  assert.equal(Math.round(swim), Math.round(15 * 110 * 1.05)); // 1500 m at CSS × 1.05
  const run = p.legs.find((l) => l.leg === "run")!.seconds;
  assert.equal(Math.round(run), Math.round(48 * 60 * 1.06));
  assert.ok(Math.abs(p.seconds - p.legs.reduce((a, l) => a + l.seconds, 0)) < 1);
  assert.ok(p.low < p.seconds && p.high > p.seconds);
  assert.ok(p.seconds > 2.2 * 3600 && p.seconds < 2.7 * 3600, `${p.seconds / 3600}`);
  const noFtp = predictTri("tri_olympic", { cssSPer100: null, ftpW: null, rideSpeedMps: null, run: { distanceM: 10000, seconds: 2880, low: 2760, high: 3000, methods: [] }, offBikePct: 0.1 })!;
  assert.ok(noFtp.high - noFtp.low > p.high - p.low); // defaults are less certain
});

// ---------- season ----------

test("a season: build, recovery, then the next build from carried fitness", () => {
  const races = [
    { eventId: 1, name: "Olympic in May", date: "2027-05-16", template: "tri_olympic" as const, distanceM: 51500 },
    { eventId: 2, name: "70.3 in September", date: "2027-09-12", template: "tri_70_3" as const, distanceM: 113000 },
    { eventId: 3, name: "Too close", date: "2027-10-03", template: "tri_sprint" as const, distanceM: 25750 },
  ];
  const s = buildSeason(races, { runDays: 4, longDay: 6, strengthPerWeek: 2, startHours: 7, maxHours: 11, doubleThreshold: false, poolDays: 3, bikeOutdoor: true }, "2027-01-04", Z);
  assert.deepEqual(s.blocks.map((b) => b.kind), ["build", "recovery", "build", "recovery"]);
  assert.equal(s.blocks[1].start, "2027-05-17");
  assert.equal(s.blocks[1].end, "2027-05-23"); // 1 week after an Olympic
  assert.ok(s.blocks[2].startHours >= 7 && s.blocks[2].startHours > s.blocks[0].startHours * 0.9);
  assert.equal(s.skipped.length, 1);
  assert.equal(scheduleProblems(asC(s.sessions), Z).length, 0);
  assert.ok(s.sessions.filter((x) => x.date > "2027-05-16" && x.date <= "2027-05-23").every((x) => x.type !== "threshold" && x.type !== "hard"));
  assert.match(blockStory(s.blocks[0], [{ label: "Fitness", before: 30, after: 52, unit: "", better: "up" }], { planned: 100, completed: 90 }), /90% of planned sessions done.*Fitness 30 → 52/);
});
