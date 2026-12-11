import { test } from "node:test";
import assert from "node:assert/strict";
import { intensitySplit, lt1HrOrDefault } from "./intensity.ts";
import { sportFamily } from "./sports.ts";
import { fmtDuration, fmtPace, mondayOf } from "./format.ts";

test("laps fall into easy, threshold and hard by HR", () => {
  const s = intensitySplit(
    [
      { duration_s: 600, avg_hr: 140 },
      { duration_s: 360, avg_hr: 172 },
      { duration_s: 120, avg_hr: 188 },
      { duration_s: 60, avg_hr: null },
    ],
    182,
    lt1HrOrDefault(182, null),
  );
  assert.deepEqual(s, { easy: 600, threshold: 360, hard: 120 });
});

test("sport families and formatting", () => {
  assert.equal(sportFamily("treadmill_running"), "run");
  assert.equal(sportFamily("road_biking"), "bike");
  assert.equal(sportFamily("indoor_rowing"), "row");
  assert.equal(sportFamily("strength_training"), "strength");
  assert.equal(fmtDuration(2013), "33:33");
  assert.equal(fmtDuration(3725), "1:02:05");
  assert.equal(fmtPace(1000 / 290), "4:50");
  assert.equal(mondayOf("2026-12-11"), "2026-12-07");
  assert.equal(mondayOf("2026-12-07"), "2026-12-07");
});
