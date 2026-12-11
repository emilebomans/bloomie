import { test } from "node:test";
import assert from "node:assert/strict";
import { mapActivity, mapHrv, mapSleep, mapDailySummaries, mergeHealth, records, toIsoUtc } from "./map.ts";

test("maps a Garmin activity summary", () => {
  const row = mapActivity({
    activityId: 123,
    activityName: "Luxembourg Running",
    startTimeLocal: "2026-12-10 07:30:00",
    startTimeGMT: "2026-12-10 06:30:00",
    activityType: { typeKey: "running" },
    duration: 3000.5,
    distance: 10000,
    averageHR: 152,
    averageSpeed: 3.33,
  });
  if (!row) throw new Error("expected a mapped row");
  assert.equal(row.start_time, "2026-12-10T06:30:00.000Z");
  assert.equal(row.local_date, "2026-12-10");
  assert.equal(row.sport, "running");
  assert.equal(row.avg_hr, 152);
  assert.equal(row.gap_speed_mps, null);
});

test("rejects activities without id or start time", () => {
  assert.equal(mapActivity({ activityName: "x" }), null);
});

test("finds records in wrapped or bare responses", () => {
  assert.equal(records({ hrvSummaries: [{ calendarDate: "2026-12-10" }] }).length, 1);
  assert.equal(records([{ a: 1 }, 2]).length, 1);
  assert.equal(records(null).length, 0);
});

test("merges HRV, sleep and summaries by date", () => {
  const merged = mergeHealth(
    mapHrv({ hrvSummaries: [{ calendarDate: "2026-12-10", lastNightAvg: 61, weeklyAvg: 58 }] }),
    mapSleep([{ dailySleepDTO: { calendarDate: "2026-12-10", sleepTimeSeconds: 27000, sleepScores: { overall: { value: 82 } } } }]),
    mapDailySummaries([{ calendarDate: "2026-12-10", restingHeartRate: 47 }]),
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].hrv_ms, 61);
  assert.equal(merged[0].sleep_h, 7.5);
  assert.equal(merged[0].sleep_score, 82);
  assert.equal(merged[0].resting_hr, 47);
  assert.deepEqual(Object.keys(merged[0].raw).sort(), ["hrv", "sleep", "summary"]);
});

test("timestamps with an offset are respected", () => {
  assert.equal(toIsoUtc("2026-12-10T07:30:00+01:00"), "2026-12-10T06:30:00.000Z");
});

test("reads the personal API's nested resting HR and stress", () => {
  const [row] = mapDailySummaries([
    { calendarDate: "2026-12-11", heartRate: { maxValue: 106, minValue: 56, restingValue: 58 }, stress: { avgLevel: 27 } },
  ]);
  assert.equal(row.resting_hr, 58);
  assert.equal(row.stress_avg, 27);
});
