// Sprint 16: the menu, Plan → Progress and the Activities list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planProgress, overall, fmtGap, type ProgressSession } from "./plan/progress.ts";
import type { Match } from "./plan/compliance.ts";
import { badgesByActivity, filterActivities, pageOf, PAGE_SIZE, rangeStart, totals, type ListActivity } from "./shared/activity-list.ts";
import type { Effort, PeakCategory } from "./shared/analytics.ts";
import { addDays } from "./metrics/dates.ts";
import { LEGACY_REDIRECTS, METRICS_TABS, MOBILE_PRIMARY, PLAN_TABS, TABS, tabFor } from "../lib/nav.ts";

const TODAY = "2026-12-21";

// ---------- menu ----------

test("every page belongs to one main tab", () => {
  assert.equal(tabFor("/"), "overview");
  assert.equal(tabFor("/activities?sport=run"), "activities");
  assert.equal(tabFor("/activity/123"), "activities");
  assert.equal(tabFor("/calendar/add"), "calendar");
  assert.equal(tabFor("/plan/session/5"), "plan");
  assert.equal(tabFor("/plan/insights"), "plan");
  assert.equal(tabFor("/metrics/2026-12-01"), "metrics");
  assert.equal(tabFor("/metrics/strength/"), "metrics");
  assert.equal(tabFor("/coach/record"), "coach");
  assert.equal(tabFor("/settings/memory"), "coach");
  assert.equal(tabFor("/settings/system"), "settings");
});

test("the phone bar holds 4 tabs plus More, all real pages", () => {
  assert.equal(MOBILE_PRIMARY.length, 4);
  for (const k of MOBILE_PRIMARY) assert.ok(TABS.find((t) => t.key === k && !t.soon));
});

test("sub-tabs light up exactly one tab per page", () => {
  const one = (tabs: typeof PLAN_TABS, p: string) => tabs.filter((t) => t.match(p)).map((t) => t.label);
  assert.deepEqual(one(PLAN_TABS, "/plan"), ["To do"]);
  assert.deepEqual(one(PLAN_TABS, "/plan/insights"), ["Progress"]);
  assert.deepEqual(one(PLAN_TABS, "/plan/season/replay"), ["Season"]);
  assert.deepEqual(one(PLAN_TABS, "/plan/race/4"), ["Events"]);
  assert.deepEqual(one(METRICS_TABS, "/metrics/2026-12-21"), ["Health"]);
  assert.deepEqual(one(METRICS_TABS, "/metrics/fitness"), ["Fitness"]);
  assert.deepEqual(one(METRICS_TABS, "/metrics/peaks"), ["Peaks"]);
});

test("old addresses point at pages under the new tabs", () => {
  for (const r of LEGACY_REDIRECTS) assert.ok(tabFor(r.destination) === "plan" || tabFor(r.destination) === "metrics", r.source);
});

// ---------- Plan → Progress ----------

const done = (id: number): Match => ({ compliance: "done", activityId: 100 + id, planId: id, ratio: 1 });
const missed = (id: number): Match => ({ compliance: "missed", activityId: null, planId: id, ratio: null });

function week(start: string, startId: number): ProgressSession[] {
  return [
    { id: startId, date: start, type: "easy", tss: 40, status: "planned" },
    { id: startId + 1, date: addDays(start, 1), type: "threshold", tss: 70, status: "planned" },
    { id: startId + 2, date: addDays(start, 3), type: "easy", tss: 40, status: "planned" },
    { id: startId + 3, date: addDays(start, 5), type: "long", tss: 90, status: "planned" },
    { id: startId + 4, date: addDays(start, 6), type: "rest", tss: 0, status: "planned" },
  ];
}

test("all sessions done and fitness where the plan put it: on track", () => {
  const from = addDays(TODAY, -14);
  const sessions = [...week(from, 1), ...week(addDays(from, 7), 10)];
  const byPlan = new Map(sessions.map((s) => [s.id, done(s.id)]));
  // Simulate the same fitness as the plan builds.
  const p0 = planProgress({ today: TODAY, planStart: from, sessions, byPlan, seed: { ctl: 30, atl: 30 }, actualCtl: null });
  const p = planProgress({ today: TODAY, planStart: from, sessions, byPlan, seed: { ctl: 30, atl: 30 }, actualCtl: p0.fitness.planned });
  assert.equal(p.sessions.due, 8);
  assert.equal(p.sessions.done, 8);
  assert.equal(p.key.due, 4);
  assert.equal(p.fitness.gap, 0);
  assert.equal(p.verdict, "on_track");
});

test("missed key sessions and lower fitness: behind", () => {
  const from = addDays(TODAY, -14);
  const sessions = [...week(from, 1), ...week(addDays(from, 7), 10)];
  const byPlan = new Map(sessions.map((s) => [s.id, s.type === "threshold" || s.type === "long" ? missed(s.id) : done(s.id)]));
  const p = planProgress({ today: TODAY, planStart: from, sessions, byPlan, seed: { ctl: 30, atl: 30 }, actualCtl: 25 });
  assert.equal(p.key.done, 0);
  assert.equal(p.verdict, "behind");
  assert.equal(p.signals.find((s) => s.key === "key")?.verdict, "behind");
});

test("the window is the plan's start or the last 4 weeks, whichever is later", () => {
  const p = planProgress({ today: TODAY, planStart: "2026-01-01", sessions: [], byPlan: new Map(), seed: null, actualCtl: null });
  assert.equal(p.from, addDays(TODAY, -28));
  const q = planProgress({ today: TODAY, planStart: addDays(TODAY, -3), sessions: [], byPlan: new Map(), seed: null, actualCtl: null });
  assert.equal(q.from, addDays(TODAY, -3));
  assert.equal(q.verdict, "unknown");
});

test("a race prediction faster than the goal counts as ahead", () => {
  const p = planProgress({ today: TODAY, planStart: TODAY, sessions: [], byPlan: new Map(), seed: null, actualCtl: null, race: { predictedS: 2900, goalS: 3000 } });
  assert.equal(p.race?.gapS, -100);
  assert.equal(p.signals.find((s) => s.key === "race")?.value, "−1:40");
  assert.equal(p.verdict, "ahead");
});

test("overall: behind wins, then ahead, unknowns ignored", () => {
  const s = (verdict: "ahead" | "on_track" | "behind" | "unknown") => ({ key: "sessions" as const, label: "", value: "", detail: "", verdict });
  assert.equal(overall([s("ahead"), s("behind")]), "behind");
  assert.equal(overall([s("ahead"), s("on_track"), s("unknown")]), "ahead");
  assert.equal(overall([s("unknown")]), "unknown");
  assert.equal(fmtGap(3725), "1:02:05");
});

// ---------- Activities list ----------

const act = (id: number, date: string, sport: string, name: string | null, s = 3600, m = 10000): ListActivity => ({
  id, local_date: date, start_time: null, name, sport, duration_s: s, distance_m: m, tss: 50, avg_hr: 140, elevation_gain_m: 20, source: "garmin",
});

test("filters by date range, sport and accent-free search, newest first", () => {
  const rows = [
    act(1, "2026-12-20", "running", "Tempo Brussel"),
    act(2, "2026-12-19", "cycling", "Zwift Watopia"),
    act(3, "2026-08-01", "running", "Café run"),
    act(4, "2026-12-18", "lap_swimming", null),
  ];
  assert.deepEqual(filterActivities(rows, { q: "", family: null, range: "30", today: TODAY }).map((a) => a.id), [1, 2, 4]);
  assert.deepEqual(filterActivities(rows, { q: "", family: "run", range: "all", today: TODAY }).map((a) => a.id), [1, 3]);
  assert.deepEqual(filterActivities(rows, { q: "cafe", family: null, range: "all", today: TODAY }).map((a) => a.id), [3]);
  assert.deepEqual(filterActivities(rows, { q: "swimming", family: null, range: "all", today: TODAY }).map((a) => a.id), [4]);
  assert.equal(rangeStart("all", TODAY), null);
  assert.equal(rangeStart("nonsense", TODAY), addDays(TODAY, -89));
});

test("totals and pages", () => {
  const rows = Array.from({ length: 120 }, (_, i) => act(i + 1, TODAY, "running", "Run"));
  const t = totals(rows);
  assert.equal(t.count, 120);
  assert.equal(t.seconds, 120 * 3600);
  assert.equal(t.metres, 1_200_000);
  const p = pageOf(rows, 3);
  assert.equal(p.pages, 3);
  assert.equal(p.rows.length, 120 - 2 * PAGE_SIZE);
  assert.equal(pageOf(rows, 99).page, 3);
  assert.equal(pageOf([], 1).pages, 1);
});

test("PR badges keep each activity's best window per category", () => {
  const cats: PeakCategory[] = [{ key: "5k", label: "5K", kind: "distance", value: 5000 }];
  const e = (id: number, date: string, seconds: number): Effort => ({ activityId: id, date, name: null, seconds, metres: 5000 });
  const efforts = new Map([["5k", [e(1, "2026-12-10", 1300), e(2, "2025-05-01", 1290), e(3, "2026-12-01", 1400), e(4, "2026-11-20", 1500), e(5, "2026-11-01", 1600)]]]);
  const b = badgesByActivity(efforts, cats, TODAY);
  // #2 is the all-time best; #1 is best of the last 90 days and 12 months, 2nd all time.
  assert.deepEqual(b.get(2), [{ category: "5K", rank: 1, window: "All time" }]);
  assert.deepEqual(b.get(1), [{ category: "5K", rank: 2, window: "All time" }]);
  assert.equal(b.get(5), undefined);
});
