import { test } from "node:test";
import assert from "node:assert/strict";
import { availableMethods, powerTss, scoreSession, srpe, swimTss, type SportThresholds } from "./score.ts";
import { sessionTss } from "../metrics/load.ts";

const T: SportThresholds = {
  run: { lthr: 182, restingHr: 52, thresholdSpeedMps: 1000 / 290 },
  bike: { lthr: 175, restingHr: 52, ftpW: 200 },
  swim: { lthr: 170, restingHr: 52, cssMps: 1.0 },
};

test("worked examples: 1 h at FTP = 100, 1 h at CSS = 100, 60 min at RPE 7 = 70", () => {
  assert.equal(powerTss(3600, 200, 200).tss, 100);
  assert.equal(powerTss(3600, 160, 200).tss, 64);
  assert.equal(swimTss(3600, 3600, 1.0).tss, 100);
  // TrainingPeaks' swim example: IF 0.9 for an hour gives 0.9³ × 100 = 72.9
  assert.equal(swimTss(3600, 3240, 1.0).tss, 72.9);
  assert.equal(srpe(3600, 7).tss, 70);
});

test("running scores exactly as before (rTSS, then hrTSS)", () => {
  const run = { sport: "running", durationS: 2400, distanceM: 7000, avgHr: 150, gradeAdjustedSpeedMps: 2.95 };
  const old = sessionTss(run, T.run);
  const now = scoreSession(run, T);
  assert.equal(now.tss, old.tss);
  assert.equal(now.method, "rTSS");
  const noPace = { sport: "running", durationS: 2400, distanceM: null, avgHr: 150 };
  assert.deepEqual([scoreSession(noPace, T).tss, scoreSession(noPace, T).method], [sessionTss(noPace, T.run).tss, "hrTSS"]);
});

test("a ride uses power when there is power, otherwise the bike's own LTHR, never the run LTHR", () => {
  const ride = { sport: "virtual_ride", durationS: 3600, distanceM: 30000, avgHr: 150, normalizedPowerW: 160 };
  assert.deepEqual([scoreSession(ride, T).method, scoreSession(ride, T).tss], ["TSS", 64]);
  const noPower = { sport: "road_biking", durationS: 3600, distanceM: 30000, avgHr: 150 };
  const r = scoreSession(noPower, T);
  assert.equal(r.method, "hrTSS");
  const runLthr = scoreSession({ ...noPower, sport: "other" }, { ...T, bike: T.bike }).tss;
  assert.ok(r.tss > runLthr, "the lower bike LTHR scores the same ride higher");
});

test("strength prefers sRPE, falls back to heart rate; swims without CSS use heart rate", () => {
  assert.equal(scoreSession({ sport: "strength_training", durationS: 2700, distanceM: null, avgHr: 110, rpe: 6 }, T).method, "sRPE");
  assert.equal(scoreSession({ sport: "strength_training", durationS: 2700, distanceM: null, avgHr: 110 }, T).method, "hrTSS");
  assert.equal(scoreSession({ sport: "lap_swimming", durationS: 1800, distanceM: 1500, avgHr: 130 }, { ...T, swim: { ...T.swim, cssMps: null } }).method, "hrTSS");
  assert.equal(scoreSession({ sport: "lap_swimming", durationS: 1800, distanceM: 1500, avgHr: 130, movingS: 1600 }, T).method, "sTSS");
});

test("an override wins when the data allows it, and 'none' zeroes the load", () => {
  const ride = { sport: "road_biking", durationS: 3600, distanceM: 30000, avgHr: 150, normalizedPowerW: 160, rpe: 5 };
  assert.equal(scoreSession(ride, T, "sRPE").method, "sRPE");
  assert.equal(scoreSession(ride, T, "sTSS").method, "TSS", "a swim score on a ride falls back to the priority list");
  assert.equal(scoreSession(ride, T, "none").tss, 0);
  assert.deepEqual(availableMethods(ride, T), ["TSS", "hrTSS", "sRPE"]);
});

import { sportThresholdsOn } from "./profiles.ts";

test("thresholds on a date: bike LTHR defaults to run LTHR − 7 until set; the first row covers older dates", () => {
  const zones = [{ valid_from: "2020-01-01", lthr: 182, resting_hr: 52, threshold_pace_s_per_km: 290 }];
  assert.equal(sportThresholdsOn(zones, [], "2026-12-01").bike.lthr, 175);
  const profiles = [
    { sport: "bike" as const, valid_from: "2026-12-12", lthr: 172, ftp_w: 160, css_s_per_100m: null },
    { sport: "swim" as const, valid_from: "2026-12-12", lthr: null, ftp_w: null, css_s_per_100m: 125 },
  ];
  const t = sportThresholdsOn(zones, profiles, "2024-05-01");
  assert.deepEqual([t.bike.lthr, t.bike.ftpW, t.swim.lthr, t.swim.cssMps], [172, 160, 170, 0.8]);
});
