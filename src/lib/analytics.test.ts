import { test } from "node:test";
import assert from "node:assert/strict";
import { medalsFor, rampRates, top3, weekly, type Effort } from "./analytics.ts";

test("ramp rates compare CTL now with n days ago", () => {
  const load = Array.from({ length: 400 }, (_, i) => {
    const d = new Date(Date.UTC(2025, 10, 1) + i * 86400000).toISOString().slice(0, 10);
    return { date: d, tss: 0, ctl: i * 0.1, atl: 0, tsb: 0 };
  });
  const today = load[load.length - 1].date;
  const r = rampRates(load, today);
  assert.ok(Math.abs((r[0].change as number) - 0.7) < 1e-9);
  assert.ok(Math.abs((r[3].change as number) - 36.5) < 1e-9);
});

test("weekly totals bucket by Monday and fall back to average HR", () => {
  const acts = [
    { id: 1, local_date: "2026-12-08", sport: "running", duration_s: 3600, distance_m: 10000, tss: 60, avg_hr: 150 },
    { id: 2, local_date: "2026-12-10", sport: "indoor_cycling", duration_s: 1800, distance_m: 0, tss: 20, avg_hr: 175 },
    { id: 3, local_date: "2026-12-15", sport: "running", duration_s: 1200, distance_m: 4000, tss: 30, avg_hr: null },
  ];
  const laps = [{ activity_id: 1, duration_s: 3000, avg_hr: 150 }, { activity_id: 1, duration_s: 600, avg_hr: 185 }];
  const w = weekly(acts, laps, "2026-12-07", "2026-12-20", { lthr: 182, lt1: 160 });
  assert.equal(w.length, 2);
  assert.equal(w[0].hours.run, 1);
  assert.equal(w[0].hours.bike, 0.5);
  assert.equal(w[0].tss, 80);
  assert.deepEqual(w[0].split, { easy: 3000, threshold: 1800, hard: 600 });
  assert.equal(w[1].km.run, 4);
});

test("top 3 and medals by window", () => {
  const e = (id: number, date: string, seconds: number): Effort => ({ activityId: id, date, name: null, seconds, metres: 5000 });
  const efforts = [e(1, "2025-06-01", 1300), e(2, "2026-11-01", 1400), e(3, "2026-12-01", 1350), e(4, "2026-12-05", 1500), e(5, "2026-12-06", 1600)];
  const r = top3(efforts, "2026-12-11", 90);
  assert.deepEqual(r.map((x) => x.effort.activityId), [3, 2, 4]);
  const medals = medalsFor(3, new Map([["fastestSplit_5000", efforts]]), [{ key: "fastestSplit_5000", label: "5 km", kind: "distance", value: 5000 }], "2026-12-11");
  assert.deepEqual(medals, [{ category: "5 km", window: "All time", rank: 2 }]);
});
