import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays } from "../metrics/dates.ts";
import { evaluate, type Data } from "./rules.ts";
import { buildInsights, lastFullWeek, periodStats } from "./engine.ts";

const today = "2026-12-11";
function baseData(over: Partial<Data> = {}): Data {
  const health = Array.from({ length: 90 }, (_, i) => ({ date: addDays(today, -89 + i), hrv_ms: 50 + (i % 5), resting_hr: 52, sleep_h: 7.6 }));
  return { health, acts: [], laps: [], logs: [], estimates: [], bands: { lthr: 182, lt1: 160 }, ...over };
}

test("healthy data gives no findings", () => {
  assert.deepEqual(evaluate(baseData(), today), []);
});

test("short sleep is found and rated", () => {
  const d = baseData();
  for (const h of d.health.slice(-14)) h.sleep_h = 5.8;
  const f = evaluate(d, today).find((x) => x.key === "sleep_short")!;
  assert.equal(f.severity, "high");
  assert.equal(f.metric.value, 5.8);
});

test("low HRV for 3+ days of the 7-day average is found, worse with raised resting HR", () => {
  const d = baseData();
  for (const h of d.health.slice(-7)) h.hrv_ms = 30;
  for (const h of d.health.slice(-3)) h.resting_hr = 58;
  const f = evaluate(d, today).find((x) => x.key === "hrv_low")!;
  assert.ok(f);
  assert.equal(f.source, "buchheit2014");
});

test("threshold-heavy month flags the easy share", () => {
  const acts = Array.from({ length: 10 }, (_, i) => ({ id: i, local_date: addDays(today, -i * 2), sport: "running", duration_s: 2400, distance_m: 7000, avg_hr: 170 }));
  const f = evaluate(baseData({ acts }), today).find((x) => x.key === "intensity_easy_share")!;
  assert.equal(f.metric.value, 0);
  assert.equal(f.severity, "high");
});

test("a 30%+ rise in weekly running is flagged", () => {
  const acts = [
    { id: 1, local_date: addDays(today, -10), sport: "running", duration_s: 3000, distance_m: 8000, avg_hr: 150 },
    { id: 2, local_date: addDays(today, -2), sport: "running", duration_s: 3000, distance_m: 9000, avg_hr: 150 },
    { id: 3, local_date: today, sport: "running", duration_s: 3000, distance_m: 9000, avg_hr: 150 },
  ];
  const f = evaluate(baseData({ acts }), today).find((x) => x.key === "load_spike")!;
  assert.equal(f.metric.value, 18);
});

test("responses snooze, adapt the action, and report outcomes", () => {
  const d = baseData();
  for (const h of d.health.slice(-21)) h.sleep_h = 6.0;
  const snoozed = buildInsights(d, today, [{ insight_key: "sleep_short", response: "not_now", constraint_key: null, note: null, baseline: null, created_at: `${addDays(today, -2)}T08:00:00Z` }]);
  assert.equal(snoozed.cards.length, 0);
  assert.equal(snoozed.hidden[0].key, "sleep_short");

  const adapted = buildInsights(d, today, [{ insight_key: "sleep_short", response: "will_do", constraint_key: "work_days", note: null, baseline: 5.5, created_at: `${addDays(today, -15)}T08:00:00Z` }]);
  const c = adapted.cards[0];
  assert.equal(c.status, "in_progress");
  assert.match(c.action, /nap/);
  assert.match(c.outcome ?? "", /from 5.5 h to 6 h, moving the right way/);
  assert.ok(c.weeksOpen >= 2);
});

test("a committed gap that is gone counts as a win", () => {
  const r = buildInsights(baseData(), today, [{ insight_key: "strength", response: "will_do", constraint_key: null, note: null, baseline: 0.5, created_at: "2026-11-20T08:00:00Z" }]);
  assert.equal(r.wins[0].key, "strength");
});

test("weekly window and period stats", () => {
  assert.deepEqual(lastFullWeek(today), { from: "2026-11-30", to: "2026-12-06", prevFrom: "2026-11-23", prevTo: "2026-11-29" });
  const s = periodStats(baseData(), addDays(today, -6), today);
  assert.equal(s.sleepH, 7.6);
  assert.equal(s.sessions, 0);
});
