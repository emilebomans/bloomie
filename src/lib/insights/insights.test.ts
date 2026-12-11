import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays } from "../metrics/dates.ts";
import { asOf, checkConsistency, checkIntensity, checkLoad, checkRisk, checkSleep, checkStrength, clock, midSleep, runChecks } from "./checks.ts";
import { dailyLine, evaluate, experimentResult, monthlyReview, weeklyReview, type ResponseRow } from "./engine.ts";
import type { Act, Ctx, Day } from "./types.ts";

const TODAY = "2026-12-11";
const localMs = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00Z`);

/** A healthy, well-trained baseline: 7.5 h at steady times, steady HRV, 5 runs and 2 strength sessions a week. */
function base(days = 200): Ctx {
  const ds: Day[] = [];
  const acts: Act[] = [];
  let id = 1;
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(TODAY, -i);
    const prev = addDays(date, -1);
    ds.push({ date, hrv: i % 2 ? 62 : 58, rhr: i % 2 ? 49 : 51, sleepH: 7.5, stress: i % 2 ? 28 : 32, sleepStart: localMs(prev, "23:00"), sleepEnd: localMs(date, "06:45") });
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (dow !== 1 && dow !== 5) acts.push({ id: id++, date, sport: "running", durationS: dow === 0 ? 4800 : 2700, distanceM: dow === 0 ? 16000 : 9000, tss: 50, avgHr: 148 });
    if (dow === 2 || dow === 5) acts.push({ id: id++, date, sport: "strength_training", durationS: 1800, distanceM: 0, tss: 20, avgHr: 110 });
  }
  const load = ds.map((d) => {
    const tss = acts.filter((a) => a.date === d.date).reduce((s, a) => s + a.tss, 0);
    return { date: d.date, tss, ctl: 50, atl: 50, tsb: 0 };
  });
  return { today: TODAY, days: ds, acts, laps: [], load, thresholds: [], logs: [], zones: { lthr: 182, lt1: 160 } };
}

const resp = (p: Partial<ResponseRow> & Pick<ResponseRow, "insight_key" | "response" | "responded_on">): ResponseRow => ({
  id: 1,
  constraints: [],
  note: null,
  severity: 2,
  metric_value: null,
  created_at: `${p.responded_on}T08:00:00Z`,
  ...p,
});

test("a healthy, consistent athlete has no training or sleep gaps", () => {
  const out = runChecks(base());
  const keys = out.insights.map((i) => i.key).filter((k) => k !== "inputs.wellness");
  assert.deepEqual(keys, []);
  assert.equal(out.areas.find((a) => a.area === "sleep")?.status, "ok");
});

test("short sleep is a gap, and under 6 h is urgent, with a bedtime from the wake time", () => {
  const ctx = base();
  for (const d of ctx.days.slice(-21)) d.sleepH = 6.4;
  const s = checkSleep(ctx).insights.find((i) => i.key === "sleep.duration");
  assert.ok(s);
  assert.equal(s.severity, 2);
  assert.match(s.action, /Lights out by 23:00/); // 06:45 minus 7 h 45
  for (const d of ctx.days.slice(-21)) d.sleepH = 5.6;
  assert.equal(checkSleep(ctx).insights.find((i) => i.key === "sleep.duration")?.severity, 3);
});

test("too few nights gives no verdict on sleep", () => {
  const ctx = base();
  for (const d of ctx.days.slice(-21)) d.sleepH = null;
  assert.equal(checkSleep(ctx).area.status, "nodata");
});

test("mid-sleep crosses midnight as one number, and weekend shifts are caught", () => {
  assert.equal(clock(23 * 60 + 15), "23:15");
  const d: Day = { date: TODAY, hrv: null, rhr: null, sleepH: 7, stress: null, sleepStart: localMs("2026-12-10", "23:30"), sleepEnd: localMs(TODAY, "07:30") };
  assert.equal(midSleep(d), 930); // 03:30 is 15 h 30 after noon
  const ctx = base();
  for (const day of ctx.days.slice(-21)) {
    const dow = new Date(`${day.date}T00:00:00Z`).getUTCDay();
    if (dow === 0 || dow === 6) {
      day.sleepStart = localMs(day.date, "01:30");
      day.sleepEnd = localMs(day.date, "09:30");
    }
  }
  const r = checkSleep(ctx).insights.find((i) => i.key === "sleep.regularity");
  assert.ok(r);
  assert.match(r.title, /Weekend sleep runs \d+ min later/);
});

test("easy runs above LT1 are an intensity gap", () => {
  const ctx = base();
  for (const a of ctx.acts) if (a.sport === "running") a.avgHr = 168;
  const i = checkIntensity(ctx).insights[0];
  assert.equal(i.key, "intensity.easy");
  assert.equal(i.severity, 2);
  assert.match(i.title, /Only 0% of run time was easy/);
});

test("laps decide the split when the .FIT file is loaded", () => {
  const ctx = base();
  const run = ctx.acts.filter((a) => a.sport === "running").at(-1) as Act;
  run.avgHr = 170;
  ctx.laps = [
    { activityId: run.id, durationS: 2400, avgHr: 150 },
    { activityId: run.id, durationS: 300, avgHr: 186 },
  ];
  const m = checkIntensity(ctx).measures[0];
  assert.ok((m.value as number) > 90);
});

test("a load spike after an easy month is flagged, a steady month is not", () => {
  const ctx = base();
  assert.equal(checkLoad(ctx).insights.length, 0);
  for (const l of ctx.load.slice(-35, -7)) l.tss = 20;
  for (const l of ctx.load.slice(-7)) l.tss = 90;
  const spike = checkLoad(ctx).insights.find((i) => i.key === "load.spike");
  assert.ok(spike);
  assert.ok(spike.severity >= 2);
});

test("one run a week and no long run are consistency gaps; no strength is a strength gap", () => {
  const ctx = base();
  const from = addDays(TODAY, -55);
  ctx.acts = ctx.acts.filter((a) => a.date < from);
  ctx.acts.push(
    ...[0, 7, 14, 21].map((k, j) => ({ id: 9000 + j, date: addDays(TODAY, -k), sport: "running", durationS: 1800, distanceM: 5000, tss: 30, avgHr: 150 })),
  );
  const c = checkConsistency(ctx).insights.map((i) => [i.key, i.severity]);
  assert.deepEqual(c, [
    ["consistency.frequency", 2],
    ["consistency.long", 2],
  ]);
  assert.equal(checkStrength(ctx).insights[0].severity, 2);
});

test("three risk signals at once are urgent", () => {
  const ctx = base();
  for (const d of ctx.days.slice(-7)) d.hrv = 35;
  for (const d of ctx.days.slice(-3)) d.sleepH = 5.5;
  ctx.logs = [{ date: TODAY, workLoad: 4, soreness: 5, fatigue: 4, stress: 4, illness: false, pain: false }];
  const r = checkRisk(ctx).insights[0];
  assert.equal(r.severity, 3);
  assert.match(r.title, /3 risk signals/);
});

test("as-of drops later data", () => {
  const ctx = asOf(base(), addDays(TODAY, -10));
  assert.equal(ctx.days.at(-1)?.date, addDays(TODAY, -10));
  assert.ok(ctx.acts.every((a) => a.date <= ctx.today));
});

function shortSleeper(): Ctx {
  const ctx = base();
  for (const d of ctx.days.slice(-30)) d.sleepH = 6.5;
  return ctx;
}

test("a gap's start date and newness come from re-running the checks on past days", () => {
  const ev = evaluate(shortSleeper(), []);
  const c = ev.cards.find((x) => x.key === "sleep.duration");
  assert.ok(c);
  assert.equal(c.isNew, false);
  assert.ok(c.since < addDays(TODAY, -5));
});

test("not now snoozes for a week, not relevant hides it, will do keeps it as working", () => {
  const ctx = shortSleeper();
  const card = (r: ResponseRow) => evaluate(ctx, [r]).cards.find((c) => c.key === "sleep.duration");
  assert.equal(card(resp({ insight_key: "sleep.duration", response: "not_now", responded_on: addDays(TODAY, -2) }))?.state, "snoozed");
  assert.equal(card(resp({ insight_key: "sleep.duration", response: "not_now", responded_on: addDays(TODAY, -8) }))?.state, "open");
  assert.equal(card(resp({ insight_key: "sleep.duration", response: "not_relevant", responded_on: addDays(TODAY, -20) }))?.state, "dismissed");
  assert.equal(card(resp({ insight_key: "sleep.duration", response: "will_do", responded_on: TODAY }))?.state, "working");
});

test("a dismissed card comes back if it gets worse", () => {
  const ctx = shortSleeper();
  for (const d of ctx.days.slice(-21)) d.sleepH = 5.5;
  const c = evaluate(ctx, [resp({ insight_key: "sleep.duration", response: "not_relevant", responded_on: addDays(TODAY, -3), severity: 2 })]).cards.find((x) => x.key === "sleep.duration");
  assert.equal(c?.state, "open");
});

test("putting a card off lowers its priority", () => {
  const ctx = shortSleeper();
  const plain = evaluate(ctx, []).cards.find((c) => c.key === "sleep.duration")?.score as number;
  const offs = [30, 20, 10].map((k, j) => resp({ id: j, insight_key: "sleep.duration", response: "not_now", responded_on: addDays(TODAY, -k) }));
  const after = evaluate(ctx, offs).cards.find((c) => c.key === "sleep.duration")?.score as number;
  assert.equal(Math.round((plain - after) * 10) / 10, 9);
});

test("a constraint swaps in its own action", () => {
  const ev = evaluate(shortSleeper(), [resp({ insight_key: "sleep.duration", response: "will_do", responded_on: TODAY, constraints: ["work_days"] })]);
  const c = ev.cards.find((x) => x.key === "sleep.duration");
  assert.equal(c?.chosenBy, "Can't sleep more on work days");
  assert.match(c?.chosenAction ?? "", /Friday and Saturday/);
});

test("outcome after 14 days: a closed gap reports how far the metric moved", () => {
  const ctx = base(); // sleep is 7.5 h now
  const ev = evaluate(ctx, [resp({ insight_key: "sleep.duration", response: "will_do", responded_on: addDays(TODAY, -15), metric_value: 6.5 })]);
  assert.equal(ev.closed.length, 1);
  assert.equal(ev.closed[0].verdict, "better");
  assert.equal(ev.closed[0].gapClosed, true);
  const early = evaluate(ctx, [resp({ insight_key: "sleep.duration", response: "will_do", responded_on: addDays(TODAY, -5), metric_value: 6.5 })]);
  assert.equal(early.closed.length, 0);
});

test("daily line shows urgent cards only, and the weekly review names what resolved", () => {
  const ctx = base();
  assert.equal(dailyLine(evaluate(ctx, [])), null);
  for (const d of ctx.days.slice(-21)) d.sleepH = 5.5;
  assert.equal(dailyLine(evaluate(ctx, []))?.key, "sleep.duration");

  const better = base();
  for (const d of better.days.slice(-40, -5)) d.sleepH = 6.2;
  const w = weeklyReview(better, evaluate(better, []));
  assert.ok(w.improved.some((m) => m.key === "sleep.duration"));
});

test("monthly review gives each area four points in time", () => {
  const ctx = shortSleeper();
  const rows = monthlyReview(ctx, evaluate(ctx, []));
  const sleep = rows.find((r) => r.area === "sleep");
  assert.equal(sleep?.measures[0].values.length, 4);
  // The 21-night mean drops under 7 h about 11 nights into the short stretch.
  assert.ok((sleep?.gapDays ?? 0) >= 15 && (sleep?.gapDays ?? 0) <= 22);
});

test("an experiment compares its days with the same span before", () => {
  const ctx = base();
  ctx.days.forEach((d, i) => {
    d.sleepH = d.date >= "2026-11-28" ? 7.6 + (i % 3) * 0.1 : 6.6 + (i % 3) * 0.1;
  });
  const r = experimentResult(ctx.days, { id: 1, template: "sleep75", title: "t", intervention: null, start_date: "2026-11-28", end_date: "2026-12-11", metrics: ["sleep_h", "hrv"], status: "running", notes: null }, TODAY);
  assert.equal(r.daysTotal, 14);
  const sleep = r.metrics.find((m) => m.metric === "sleep_h");
  assert.equal(sleep?.verdict, "better");
  assert.equal(r.metrics.find((m) => m.metric === "hrv")?.verdict, "noise");
});
