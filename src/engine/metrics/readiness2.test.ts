import { test } from "node:test";
import assert from "node:assert/strict";
import { readiness2, checkinFlags } from "./readiness2.ts";
import type { Readiness } from "./readiness.ts";

const base: Readiness = { date: "2026-12-12", hrv: { value: 45, mean7: 44, mean60: 46, bandLow: 38, bandHigh: 54, status: "normal" }, restingHr: { value: 52, baseline30: 52, delta: 0 }, sleepH: 7.6, flags: [] };
const fine = { sleepQuality: 4, fatigue: 2, soreness: 1, stress: 2, mood: 4, illness: false, pain: false };

test("a normal morning is green at 100", () => {
  const r = readiness2(base, { acwr: 1.0, tsb: -5 }, fine);
  assert.deepEqual([r.score, r.color, r.parts.length], [100, "green", 0]);
});

test("low HRV all week plus short sleep and feeling exhausted is red, with each part shown", () => {
  const r = readiness2({ ...base, hrv: { ...base.hrv, value: 33, mean7: 36, status: "below" }, sleepH: 5.5 }, { acwr: 1.0, tsb: -5 }, { ...fine, fatigue: 5 });
  assert.equal(r.color, "red");
  assert.deepEqual(r.parts.map((p) => p.key), ["hrv", "sleep", "fatigue"]);
  assert.match(r.summary, /HRV/);
});

test("sickness caps the day at red, pain at amber; check-in flags feed the morning rules", () => {
  assert.equal(readiness2(base, { acwr: 1, tsb: 0 }, { ...fine, illness: true }).color, "red");
  assert.equal(readiness2(base, { acwr: 1, tsb: 0 }, { ...fine, pain: true }).color, "amber");
  assert.deepEqual(checkinFlags({ ...fine, fatigue: 4, soreness: 5 }), ["you feel tired", "you're very sore"]);
  assert.equal(readiness2(base, { acwr: 1, tsb: 0 }, null).checkedIn, false);
});
