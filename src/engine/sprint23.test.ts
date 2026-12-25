import { test } from "node:test";
import assert from "node:assert/strict";
import { hrCheck, sensorFrom } from "./analysis/hr-check.ts";
import { easyAudit, type AuditRun } from "./analysis/easy-audit.ts";
import { cleanAnswer, compare, question, readSimple, withSensorTag } from "./coach/debrief.ts";
import { briefFacts } from "./coach/brief.ts";
import { buildAthleteState } from "./state/state.ts";

const recs = (hr: (i: number) => number, n = 1800) => Array.from({ length: n }, (_, i) => ({ t: i, hr: hr(i), cadenceSpm: 158 + Math.sin(i / 9), speedMps: 2.8 }));

test("a heart rate glued to the step rate is caught; one that only passes by isn't", () => {
  assert.ok(hrCheck(recs((i) => 158 + Math.sin(i / 9)), "wrist", 160).lockShare! > 0.95);
  assert.ok(hrCheck(recs((i) => 145 + i / 60), "wrist", 160).lockShare! < 0.3, "a normal rise from 145 to 175 crosses cadence for a few minutes");
  assert.equal(hrCheck(recs(() => 150, 300), "wrist", 160).lockShare, null, "5 minutes is too short");
  assert.equal(hrCheck(recs((i) => (i < 900 ? 150 : 170)), "strap", 160).overShare, 0.5);
});

test("a paired strap wins over the watch's own sensor", () => {
  assert.equal(sensorFrom([{ localDeviceType: "whr" }, { antplusDeviceType: "heartRate" }]), "strap");
  assert.equal(sensorFrom([{ localDeviceType: "whr" }]), "wrist");
  assert.equal(sensorFrom([{ localDeviceType: "gps" }]), "unknown");
});

const run = (id: number, hr: number, pace: number | null, x: Partial<AuditRun> = {}): AuditRun => ({ id, date: `2026-12-${String(id).padStart(2, "0")}`, name: null, minutes: 40, hr, speedMps: pace ? 1000 / pace : null, sensor: "unknown", lockShare: null, overShare: null, ...x });

test("heart rate and pace both over: too hard. Heart rate alone: check the sensor", () => {
  const hard = easyAudit([1, 2, 3, 4, 5].map((i) => run(i, 168, 360)), 160, 391, "estimate");
  assert.equal(hard.verdict, "too_hard");
  assert.match(hard.headline, /5 of 5/);
  assert.match(hard.action, /chest strap/);
  assert.equal(easyAudit([1, 2, 3, 4, 5].map((i) => run(i, 168, 420)), 160, 391, "estimate").verdict, "check_sensor");
  assert.equal(easyAudit([1, 2, 3, 4, 5].map((i) => run(i, 150, 420)), 160, 391, "estimate").verdict, "mostly_easy");
  assert.equal(easyAudit([run(1, 150, 420)], 160, 391, "estimate").verdict, "not_enough");
});

test("a stuck reading isn't used against you, unless a strap recorded it", () => {
  const stuck = { lockShare: 0.8, sensor: "wrist" as const };
  assert.equal(easyAudit([1, 2, 3, 4].map((i) => run(i, 168, 360, stuck)), 160, 391, "estimate").verdict, "check_sensor");
  assert.equal(easyAudit([1, 2, 3, 4].map((i) => run(i, 168, 360, { ...stuck, sensor: "strap" })), 160, 391, "estimate").verdict, "too_hard");
});

test("the debrief compares with similar sessions only", () => {
  const a = { date: "2026-12-24", durationS: 2400, speedMps: 1000 / 322, hr: 169 };
  const past = [10, 12, 14].map((d) => ({ date: `2026-12-${d}`, durationS: 2500, speedMps: 1000 / 370, hr: 164 }));
  assert.equal(compare(a, [...past, { date: "2026-12-01", durationS: 6000, speedMps: 3, hr: 150 }], true), "Against your last 3 similar sessions: 48 s/km faster (5:22/km against 6:10/km), 5 bpm higher (169 against 164).");
  assert.equal(compare(a, past.slice(0, 1), true), null);
  assert.match(question({ isRun: true, hr: 169, lt1: 160, sensorKnown: false }), /wrist sensor or a chest strap/);
  assert.doesNotMatch(question({ isRun: true, hr: 169, lt1: 160, sensorKnown: true }), /strap/);
});

test("answers: simple ones need no model, and a model can't put in anything odd", () => {
  assert.equal(readSimple("6")?.rpe, 6);
  assert.deepEqual([readSimple("7/10, chest strap")?.rpe, readSimple("7/10, chest strap")?.sensor], [7, "strap"]);
  assert.equal(readSimple("rpe 5 wrist")?.sensor, "wrist");
  assert.equal(readSimple("6, left calf tight"), null, "more to read: needs the model");
  assert.equal(readSimple("60 min easy"), null);
  assert.deepEqual(cleanAnswer({ rpe: 14, feel: "3", sore: { part: "soul", severity: 9 }, ill: "yes", sensor: "phone" }), { rpe: null, feel: null, sore: null, ill: false, sensor: null });
  assert.deepEqual(cleanAnswer({ rpe: 6, sore: { part: "calf", side: "left", severity: 2 } }).sore, { part: "calf", side: "left", severity: 2, trend: "same" });
  assert.deepEqual(withSensorTag(["hills", "hr:wrist"], "strap"), ["hills", "hr:strap"]);
});

test("the brief's facts say plainly when nothing is planned", () => {
  const state = buildAthleteState({ date: "2026-12-25", load: { ctl: 12.8, atl: 22.3, tsb: -12.9, ramp7: 2 }, health: [{ date: "2026-12-25", hrvMs: 52, restingHr: 50, sleepH: 8.1 }], sessions: [], evaluation: null, daily: null, nextRace: null, zones: null, threshold: null });
  const f = briefFacts({ state, weekday: "Friday", yesterday: [{ name: "Running", minutes: 40, tss: 58 }], heatNote: null, fuel: null, news: null });
  assert.match(f, /Planned today: nothing\./);
  assert.match(f, /Sleep: 8\.1 hours/);
  assert.match(f, /Yesterday: Running, 40 min, load 58/);
});
