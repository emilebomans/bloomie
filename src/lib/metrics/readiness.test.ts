import { test } from "node:test";
import assert from "node:assert/strict";
import { readinessFor, type HealthDay } from "./readiness.ts";
import { addDays } from "./dates.ts";

function history(days: number, hrv: (i: number) => number): HealthDay[] {
  const end = "2026-12-10";
  return Array.from({ length: days }, (_, i) => ({
    date: addDays(end, -(days - 1 - i)),
    hrvMs: hrv(i),
    restingHr: 48,
    sleepH: 7.5,
  }));
}

test("a normal night is normal and raises no flags", () => {
  const h = history(61, (i) => (i % 2 ? 62 : 58));
  const r = readinessFor("2026-12-10", h);
  assert.equal(r.hrv.status, "normal");
  assert.deepEqual(r.flags, []);
});

test("HRV far under the 60-day band flags hrv_low", () => {
  const h = history(61, (i) => (i % 2 ? 62 : 58));
  h[h.length - 1].hrvMs = 40;
  const r = readinessFor("2026-12-10", h);
  assert.equal(r.hrv.status, "below");
  assert.ok(r.flags.includes("hrv_low"));
});

test("too little history gives no HRV verdict", () => {
  const r = readinessFor("2026-12-10", history(10, () => 60));
  assert.equal(r.hrv.status, "unknown");
});

test("resting HR 6 bpm above baseline and a short night are flagged", () => {
  const h = history(31, () => 60);
  h[h.length - 1].restingHr = 54;
  h[h.length - 1].sleepH = 5.2;
  const r = readinessFor("2026-12-10", h);
  assert.equal(r.restingHr.delta, 6);
  assert.deepEqual(r.flags.sort(), ["rhr_elevated", "short_sleep"]);
});
