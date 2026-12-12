import { test } from "node:test";
import assert from "node:assert/strict";
import { notFeeling, soreSpot, type PlanDay } from "./adapt.ts";
import { easyRun, longRun, workoutByKey, type Workout } from "./library.ts";
import { heatSlowdown, heatZones } from "./heat.ts";

const z = { lt1: 160, lthr: 182, thresholdPace: 290 };
const thr = workoutByKey("thr_5x6") as Workout;
const gym = { key: "gym", name: "Strength, gym", type: "strength" as const, sport: "training" as const, group: "Strength and core" as const, summary: "", blocks: [] };
// Mon 14 Dec 2026 onward: a normal week.
const week: PlanDay[] = [
  { id: 1, date: "2026-12-14", slot: "single", type: "easy", workout: easyRun(40), status: "planned" },
  { id: 2, date: "2026-12-15", slot: "single", type: "threshold", workout: thr, status: "planned" },
  { id: 3, date: "2026-12-16", slot: "single", type: "strength", workout: gym, status: "planned" },
  { id: 4, date: "2026-12-17", slot: "single", type: "threshold", workout: thr, status: "planned" },
  { id: 5, date: "2026-12-18", slot: "single", type: "easy", workout: easyRun(45), status: "planned" },
  { id: 6, date: "2026-12-19", slot: "single", type: "easy", workout: easyRun(30), status: "planned" },
  { id: 7, date: "2026-12-20", slot: "single", type: "long", workout: longRun(90), status: "planned" },
];

test("ill for 4 days: rest for 4 days, then a 3-day ramp with no full quality", () => {
  const e = notFeeling("ill", 4, "2026-12-14", week, z);
  const by = new Map(e.map((x) => [x.id, x]));
  for (const id of [1, 2, 3, 4]) assert.equal(by.get(id)?.type, "rest", `session ${id}`);
  assert.equal(by.get(5)?.rule, "ill_ramp");
  assert.ok((by.get(5)?.workout.name ?? "").startsWith("Easy"));
  assert.equal(by.get(7)?.rule, "ill_ramp", "the long run on day 3 after is part of the ramp");
  assert.ok(e.every((x) => x.type !== "threshold" || x.workout.name.includes("trimmed")));
});

test("tired for 3 days: quality becomes easy, nothing gets harder", () => {
  const e = notFeeling("tired", 3, "2026-12-14", week, z);
  assert.deepEqual(e.map((x) => [x.id, x.type]), [[2, "easy"]]);
});

test("no time: the week's first key session stays, the rest gets short", () => {
  const e = notFeeling("no_time", 7, "2026-12-14", week, z);
  const ids = e.map((x) => x.id);
  assert.ok(!ids.includes(2), "first threshold session kept");
  assert.ok(ids.includes(4) && ids.includes(5) && ids.includes(7));
});

test("sore left calf at 3: the next runs become cross-training for 3 days, then the plan resumes", () => {
  const e = soreSpot([{ part: "calf", side: "left", severity: 3, trend: "same" }], "2026-12-14", week, z);
  assert.deepEqual(e.map((x) => [x.id, x.type]), [[1, "cross"], [2, "cross"], [3, "rest"]]);
  assert.match(e[0].reason, /Sore left calf \(3\/5/);
  assert.deepEqual(soreSpot([{ part: "shoulder", side: "right", severity: 4, trend: "same" }], "2026-12-14", week, z), []);
  assert.equal(soreSpot([{ part: "knee", side: "both", severity: 5, trend: "worse" }], "2026-12-14", week, z)[0].type, "rest");
});

test("heat: a cool morning changes nothing; 28 °C with a 17 °C dew point slows pace about 3.5%", () => {
  assert.equal(heatSlowdown(12, 8).slowdownPct, 0);
  const h = heatSlowdown(28, 17);
  assert.ok(h.slowdownPct > 3 && h.slowdownPct < 4.5, String(h.slowdownPct));
  assert.match(h.note ?? "", /HR|heart-rate/);
  const hz = heatZones(z, h.slowdownPct);
  assert.ok(hz.thresholdPace > z.thresholdPace);
  assert.equal(hz.lthr, z.lthr, "heart-rate targets don't move");
});
