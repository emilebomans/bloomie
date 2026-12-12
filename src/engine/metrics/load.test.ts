import { test } from "node:test";
import assert from "node:assert/strict";
import { loadSeries, sessionTss, type Thresholds } from "./load.ts";
import { addDays } from "./dates.ts";

const t: Thresholds = { lthr: 170, restingHr: 45, thresholdSpeedMps: 1000 / 225 }; // 3:45/km

test("one hour at threshold pace is 100 rTSS", () => {
  const r = sessionTss({ sport: "running", durationS: 3600, distanceM: 3600 * (1000 / 225), avgHr: 170 }, t);
  assert.equal(r.method, "rTSS");
  assert.equal(r.tss, 100);
});

test("one hour at threshold heart rate is 100 hrTSS for non-runs", () => {
  const r = sessionTss({ sport: "cycling", durationS: 3600, distanceM: 30000, avgHr: 170 }, t);
  assert.equal(r.method, "hrTSS");
  assert.equal(r.tss, 100);
});

test("laps are summed, so intervals score above their average", () => {
  const thr = 1000 / 225;
  const laps = [
    { durationS: 360, distanceM: 360 * thr, avgHr: 168 },
    { durationS: 60, distanceM: 60 * thr * 0.5, avgHr: 140 },
    { durationS: 360, distanceM: 360 * thr, avgHr: 170 },
  ];
  const r = sessionTss({ sport: "running", durationS: 780, distanceM: null, avgHr: 160, laps }, t);
  // 2 x 6 min at IF 1.0 = 20, plus 1 min at IF 0.5 = 0.4
  assert.equal(r.method, "rTSS");
  assert.equal(r.tss, 20.4);
});

test("grade-adjusted speed wins over raw lap speed", () => {
  const r = sessionTss(
    { sport: "trail_running", durationS: 3600, distanceM: 8000, avgHr: 150, gradeAdjustedSpeedMps: 1000 / 225 },
    t,
  );
  assert.equal(r.tss, 100);
});

test("no pace threshold and no HR means no TSS", () => {
  const r = sessionTss({ sport: "running", durationS: 3600, distanceM: 10000, avgHr: null }, { ...t, thresholdSpeedMps: null });
  assert.deepEqual(r, { tss: 0, method: "none" });
});

test("CTL after one 100-TSS day is 100/42, and TSB uses yesterday", () => {
  const s = loadSeries({ "2026-01-01": 100 }, "2026-01-01", "2026-01-02");
  assert.equal(s[0].ctl, 2.4);
  assert.equal(s[0].atl, 14.3);
  assert.equal(s[0].tsb, 0);
  assert.equal(s[1].tsb, Math.round((100 / 42 - 100 / 7) * 10) / 10);
});

test("steady 60 TSS a day converges on CTL 60 and TSB near 0", () => {
  const daily: Record<string, number> = {};
  const from = "2026-01-01";
  for (let i = 0; i < 400; i++) daily[addDays(from, i)] = 60;
  const s = loadSeries(daily, from, addDays(from, 399));
  const last = s[s.length - 1];
  assert.equal(last.ctl, 60);
  assert.equal(last.atl, 60);
  assert.equal(last.tsb, 0);
  assert.equal(last.ramp7, 0);
});

test("ramp is null for the first 7 days and gaps count as rest", () => {
  const s = loadSeries({ "2026-03-01": 80 }, "2026-03-01", "2026-03-10");
  assert.equal(s.length, 10);
  assert.equal(s[6].ramp7, null);
  assert.notEqual(s[7].ramp7, null);
  assert.equal(s[9].tss, 0);
});
