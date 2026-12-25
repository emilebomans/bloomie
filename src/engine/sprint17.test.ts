// Sprint 17: more Garmin data — daily health columns, activity dynamics,
// drift, form trends and the new readiness signals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { healthFromSleep, healthFromSummary, intensityMinutes, sleepRespDelta } from "./metrics/health-ext.ts";
import { driftFromRecords, dynamicsFromFit, dynamicsFromSummary, fitLine, formByMonth, imbalance, rightShare, type DynRecord, type FormPoint } from "./analysis/dynamics.ts";
import { readiness2 } from "./metrics/readiness2.ts";
import { readinessFor } from "./metrics/readiness.ts";
import { addDays } from "./metrics/dates.ts";

// Shapes as stored for Dec 20, 2026 (trimmed).
const SUMMARY = {
  calendarDate: "2026-12-20",
  movement: { steps: { goal: 12000, value: 3172 }, floorsAscended: { value: 7 } },
  calories: { burnedTotal: 3013, burnedActive: 717, burnedResting: 2296 },
  intensityMinutes: { goal: 350, moderate: 7, vigorous: 54 },
  bodyBattery: { maxValue: 86, minValue: 5, chargedValue: 82, drainedValue: 66 },
  respiration: { avgValue: 16 },
  pulseOx: { avgAltitudeInMeters: 52 },
  heartRate: { maxValue: 155, minValue: 53, restingValue: 54 },
};
const SLEEP = { deepSleepSeconds: 5400, lightSleepSeconds: 15000, remSleepSeconds: 6000, awakeSleepSeconds: 900, napTimeSeconds: 0, averageRespirationValue: 14.5, lowestRespirationValue: 11, avgSleepStress: 12 };

test("daily summary fields come out as columns; missing ones stay empty", () => {
  const h = healthFromSummary(SUMMARY);
  assert.equal(h.steps, 3172);
  assert.equal(h.floors, 7);
  assert.equal(h.active_kcal, 717);
  assert.equal(h.bb_charged, 82);
  assert.equal(h.resp_avg, 16);
  assert.equal(h.spo2_avg, null, "only altitude recorded");
  assert.equal(h.hr_min, 53);
  assert.equal(intensityMinutes(h), 7 + 2 * 54);
  assert.equal(healthFromSummary(null).steps, null);
});

test("sleep stages read flat or nested under dailySleepDTO", () => {
  const a = healthFromSleep(SLEEP);
  const b = healthFromSleep({ dailySleepDTO: SLEEP });
  assert.deepEqual(a, b);
  assert.equal(a.deep_s, 5400);
  assert.equal(a.resp_sleep, 14.5);
  assert.equal(a.nap_s, 0);
});

test("breathing in sleep against a 30-night median", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ date: addDays("2026-12-20", i - 30), resp_sleep: 14 + (i % 3) * 0.2 }));
  rows.push({ date: "2026-12-20", resp_sleep: 15.6 });
  const d = sleepRespDelta(rows, "2026-12-20");
  assert.equal(d.baseline, 14.2);
  assert.equal(d.delta, 1.4);
  assert.equal(sleepRespDelta(rows.slice(-5), "2026-12-20").delta, null, "under 10 nights: no baseline");
});

test("readiness takes points for raised breathing and a poor recharge, and nothing without them", () => {
  const r = readinessFor("2026-12-20", []);
  const calm = readiness2(r, { acwr: null, tsb: null }, null, null);
  const cold = readiness2(r, { acwr: null, tsb: null }, null, { respDelta: 2.1, respBaseline: 14.2, bbCharged: 22 });
  assert.equal(cold.score, calm.score - 15 - 6);
  assert.ok(cold.parts.some((p) => p.key === "resp"));
  assert.ok(cold.parts.some((p) => p.key === "bb"));
  const mild = readiness2(r, { acwr: null, tsb: null }, null, { respDelta: 1.0, respBaseline: 14, bbCharged: 60 });
  assert.equal(mild.score, calm.score - 8);
});

const RUN_RAW = { averageRunningCadenceInStepsPerMinute: 157.09375, avgGroundContactTime: 298.1000061035156, avgVerticalOscillation: 9.05999984741211, avgStrideLength: 101.59000244140626, avgVerticalRatio: 8.92, avgPower: 337, aerobicTrainingEffect: 3.2, anaerobicTrainingEffect: 0, trainingEffectLabel: "AEROBIC_BASE", avgRespirationRate: 31.05 };

test("run summary: units as Garmin stores them (stride in cm, zero means not measured)", () => {
  const d = dynamicsFromSummary(RUN_RAW);
  assert.equal(d.cadence_spm, 157.1);
  assert.equal(d.gct_ms, 298.1);
  assert.equal(d.vo_cm, 9.06);
  assert.equal(d.stride_m, 1.02);
  assert.equal(d.power_w, 337);
  assert.equal(d.te_anaerobic, null);
  assert.equal(d.te_label, "AEROBIC_BASE");
  assert.equal(d.swolf, null);
});

test("swim summary: pool length in centimetres", () => {
  const d = dynamicsFromSummary({ averageSwolf: 22, avgStrokes: 6.3, poolLength: 1400, activeLengths: 108 });
  assert.equal(d.pool_m, 14);
  assert.equal(d.lengths, 108);
  assert.equal(d.strokes_per_len, 6.3);
});

function run(minutes: number, tire: boolean): DynRecord[] {
  return Array.from({ length: minutes * 60 }, (_, t) => {
    const late = t / (minutes * 60);
    return { t, speedMps: 3, hr: 150 + late * 10, cadenceSpm: 170 - (tire ? late * 6 : 0), gctMs: 250 * (1 + (tire ? late * 0.08 : 0)), gctBalance: 50.6, voMm: 90, powerW: 300 };
  });
}

test("drift: a tiring run shows rising ground contact at the same pace", () => {
  const d = driftFromRecords(run(60, true));
  assert.ok(d);
  assert.ok((d!.pct.gct ?? 0) >= 4);
  assert.ok((d!.pct.cadence ?? 0) < 0);
  assert.equal(d!.fatigue, true);
  assert.equal(driftFromRecords(run(60, false))!.fatigue, false);
  assert.equal(driftFromRecords(run(20, true)), null, "too short");
});

test("the file adds balance, drift and laps to Garmin's averages", () => {
  const base = dynamicsFromSummary(RUN_RAW);
  const recs = run(45, false).map((r) => ({ ...r, tempC: 8 }));
  const full = dynamicsFromFit(base, recs, [{ lap: 0, durationS: 300, speedMps: 3, cadenceSpm: 170, gctMs: 250, voCm: 9, strideM: 1.06, vratioPct: 8.5, powerW: 300 }], null);
  assert.equal(full.source, "fit");
  assert.equal(full.cadence_spm, 157.1, "Garmin's average kept");
  assert.equal(full.gct_balance_pct, 50.6);
  assert.equal(full.temp_avg_c, 8);
  assert.ok(full.drift);
  assert.equal(full.laps?.length, 1);
});

test("FIT pedal balance: only values flagged as the right leg count", () => {
  assert.equal(rightShare(0x80 | 52), 52);
  assert.equal(rightShare(52), null);
  assert.equal(rightShare(undefined), null);
});

test("cadence at 5:00/km from the month's cadence–speed line", () => {
  const pts: FormPoint[] = [2.8, 3.0, 3.2, 3.4, 3.6, 3.8].map((s, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, speedMps: s, cadence: 150 + 10 * s, gct: 260, vo: 9, vratio: 8.5, stride: 1.05, power: 100 * s, gctBalance: 50.2 }));
  const m = formByMonth(pts);
  assert.equal(m.length, 1);
  assert.equal(m[0].cadenceAt5, Math.round((150 + 10 * (1000 / 300)) * 10) / 10);
  assert.equal(m[0].wattsPerMps, 100);
  assert.equal(fitLine(pts.slice(0, 3).map((p) => ({ x: p.speedMps!, y: p.cadence! }))), null, "under 5 runs");
});

test("ground-contact balance flagged when off by more than 1.5 points", () => {
  const p = (b: number): FormPoint => ({ date: "2026-12-01", speedMps: 3, cadence: 170, gct: 250, vo: 9, vratio: 8, stride: 1, power: 300, gctBalance: b });
  assert.equal(imbalance([p(52), p(51.8), p(52.1)])?.flag, true);
  assert.equal(imbalance([p(50.4), p(49.8), p(50.2)])?.flag, false);
  assert.equal(imbalance([p(52)]), null);
});
