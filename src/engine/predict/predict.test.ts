import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays } from "../metrics/dates.ts";
import { MARATHON_M, bestEffortFor, csTime, predictRace, riegel, fmtRaceTime } from "./race.ts";
import { loadForecast, raceDayVerdict, trend } from "./forecast.ts";
import { auc, buildRows, fitLogistic, riskReport, type RiskInputs } from "./risk.ts";
import { calibrate } from "./lactate.ts";
import type { Effort } from "../shared/analytics.ts";

const TODAY = "2026-12-12";

test("critical speed: the CS model up to 5 km, about 85% of CS for the marathon", () => {
  const cs = 4.0; // 4:10/km
  const dp = 200;
  assert.equal(Math.round(csTime(5000, cs, dp)), 1200); // (5000 - 200) / 4
  const m = csTime(MARATHON_M, cs, dp);
  assert.ok(Math.abs(MARATHON_M / m / cs - 0.85) < 0.001);
  const t10 = csTime(10000, cs, dp);
  const th = csTime(21097.5, cs, dp);
  assert.ok(t10 > 2 * 1200 && th > 2 * t10 && m > 2 * th, "longer is slower per km");
});

test("Riegel scales with exponent 1.06", () => {
  assert.equal(Math.round(riegel(1200, 5000, 10000)), Math.round(1200 * 2 ** 1.06));
  assert.equal(fmtRaceTime(3725), "1:02:05");
  assert.equal(fmtRaceTime(1199.6), "20:00");
});

test("the nearest recent effort is used, old ones are not", () => {
  const efforts = new Map<string, Effort[]>([
    ["fastestSplit_5000", [{ activityId: 1, date: addDays(TODAY, -10), name: null, seconds: 1300, metres: 5000 }]],
    ["fastestSplit_10000", [{ activityId: 2, date: addDays(TODAY, -200), name: null, seconds: 2500, metres: 10000 }]],
    ["fastestSplit_1000", [{ activityId: 3, date: addDays(TODAY, -5), name: null, seconds: 220, metres: 1000 }]],
  ]);
  assert.equal(bestEffortFor(10000, efforts, TODAY)?.metres, 5000);
  const p = predictRace(10000, { date: TODAY, csMps: 3.8, dPrimeM: 180, seCsPct: 2 }, efforts, TODAY);
  assert.ok(p);
  assert.equal(p.methods.length, 2);
  assert.ok(p.low < p.seconds && p.seconds < p.high);
  assert.equal(predictRace(10000, null, new Map(), TODAY), null);
});

test("load forecast follows the plan and race-day form is judged", () => {
  const planned: Record<string, number> = {};
  for (let i = 1; i <= 21; i++) planned[addDays(TODAY, i)] = i <= 14 ? 80 : 20; // two hard weeks, then taper
  const f = loadForecast({ date: TODAY, ctl: 40, atl: 40, tsb: 0 }, planned, addDays(TODAY, 21));
  assert.equal(f.length, 21);
  assert.ok(f[13].ctl > 40 && f[13].tsb < 0);
  const v = raceDayVerdict(f, addDays(TODAY, 21));
  assert.ok(v && v.tsb > f[13].tsb);
  assert.equal(raceDayVerdict(f, addDays(TODAY, 40)), null);
});

test("a falling HRV shows as a negative weekly trend with a band", () => {
  const vals = Array.from({ length: 35 }, (_, i) => ({ date: addDays(TODAY, -34 + i), value: 60 - i * 0.5 + (i % 2 ? 0.8 : -0.8) }));
  const t = trend(vals, TODAY);
  assert.ok(t);
  assert.ok(Math.abs(t.perWeek + 3.5) < 0.2);
  assert.equal(t.projected.length, 14);
  assert.ok(t.projected[13].low < t.projected[13].value);
  assert.equal(trend(vals.slice(-5), TODAY), null);
});

function synthetic(withSignal: boolean): RiskInputs {
  const health = [];
  const load = [];
  const bad = new Set<string>();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 300; i >= 0; i--) {
    const date = addDays(TODAY, -i);
    const short = rnd() < 0.15;
    health.push({ date, hrvMs: 55 + (rnd() - 0.5) * 10 - (short ? 8 : 0), restingHr: 50 + rnd() * 3, sleepH: short ? 5 : 7.5, stress: 30 });
    load.push({ date, tss: 50, tsb: 0 });
    if (withSignal ? short && rnd() < 0.7 : rnd() < 0.08) bad.add(addDays(date, 1));
  }
  return { health, load, badDays: bad };
}

test("the risk model learns that short sleep comes before bad days", () => {
  const r = riskReport(synthetic(true), TODAY);
  assert.equal(r.status, "ready");
  if (r.status !== "ready") return;
  assert.ok(r.model.auc > 0.75, `auc ${r.model.auc}`);
  const sleep = r.signals.find((s) => s.key === "sleepH");
  assert.ok(sleep && sleep.oddsPerSd < 0.6, "more sleep, lower odds");
});

test("without enough bad days the model keeps learning", () => {
  const inp = synthetic(false);
  inp.badDays = new Set([...inp.badDays].slice(0, 3));
  const r = riskReport(inp, TODAY);
  assert.equal(r.status, "learning");
});

test("AUC is 1 for perfect ranking and 0.5 for none", () => {
  assert.equal(auc([0.9, 0.8, 0.1, 0.2], [1, 1, 0, 0]), 1);
  assert.equal(auc([0.5, 0.5], [1, 0]), 0.5);
  const rows = buildRows(synthetic(true), addDays(TODAY, -100), TODAY);
  assert.ok(rows.length > 60);
  assert.ok(fitLogistic(rows).n === rows.length);
});

test("lactate calibration reads LT1 and LT2 at 2 and 4 mmol and gives a personal CS ratio", () => {
  // mmol = 0.2 * e^(1.0 * v): 2 mmol at v = ln 10 ≈ 2.303, 4 mmol at ln 20 ≈ 2.996
  const readings = [2.4, 2.6, 2.8, 3.0, 3.2].map((v) => ({ mmol: 0.2 * Math.exp(v), paceSPerKm: 1000 / v }));
  const c = calibrate(readings, 3.2);
  assert.equal(c.status, "ready");
  if (c.status !== "ready") return;
  assert.ok(Math.abs(c.lt1Mps - Math.log(10)) < 0.01);
  assert.ok(Math.abs(c.lt2Mps - Math.log(20)) < 0.01);
  assert.ok(Math.abs((c.csLt2 as number) - 3.2 / Math.log(20)) < 0.01);
  assert.equal(calibrate(readings.slice(0, 3), 3.2).status, "learning");
});
