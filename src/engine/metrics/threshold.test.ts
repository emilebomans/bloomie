import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateThreshold, fitCriticalSpeed, hrSpeedFit, lt1Fraction, paceText, speedAtVo2 } from "./threshold.ts";
import type { EffortProfile } from "./efforts.ts";

test("critical speed fit recovers CS and D' from exact data", () => {
  const pts = [180, 300, 600, 900].map((t) => ({ t, d: 150 + 4 * t }));
  const f = fitCriticalSpeed(pts)!;
  assert.ok(Math.abs(f.csMps - 4) < 1e-9);
  assert.ok(Math.abs(f.dPrimeM - 150) < 1e-6);
  assert.ok(f.r2 > 0.9999);
});

test("HR-speed fit drops an outlier", () => {
  const segs = [2.8, 3.0, 3.2, 3.4, 3.6, 3.8, 4.0, 4.2].map((v, i) => ({ t: 600 + i, v, hr: 60 + 30 * v, g: 0 }));
  segs.push({ t: 999, v: 3.0, hr: 200, g: 0 });
  const f = hrSpeedFit(segs)!;
  assert.ok(Math.abs(f.slope - 30) < 0.5);
});

test("LT1 fraction follows the CS bands", () => {
  assert.equal(lt1Fraction(11 / 3.6), 0.806);
  assert.equal(lt1Fraction(13 / 3.6), 0.832);
  assert.equal(lt1Fraction(15 / 3.6), 0.842);
});

test("Daniels-Gilbert speed at VO2", () => {
  // VO2 of 45.76 ml/kg/min is about 242.7 m/min.
  assert.ok(Math.abs(speedAtVo2(45.76) * 60 - 242.7) < 0.5);
  assert.equal(paceText(1000 / 290), "4:50/km");
});

test("end-to-end estimate on a synthetic training block", () => {
  // CS 4.0 m/s (4:10/km), D' 150 m; HR = 40 + 35 v.
  const cs = 4.0;
  const best = (scale: number) =>
    Object.fromEntries([180, 240, 300, 360, 480, 600, 720, 900].map((t) => [String(t), { d: (150 + cs * t) * scale, hr: 175, g: 0 }]));
  const segs = [2.6, 2.8, 3.0, 3.1, 3.2].map((v, i) => ({ t: 600 + i * 300, v, hr: 40 + 35 * v, g: 0 }));
  const runs: { date: string; profile: EffortProfile }[] = [
    { date: "2026-11-01", profile: { best: best(1), segments: segs } },
    { date: "2026-11-20", profile: { best: best(0.97), segments: segs } },
    { date: "2026-12-01", profile: { best: best(0.95), segments: segs } },
    { date: "2026-03-01", profile: { best: best(1.2), segments: [] } }, // outside the window: ignored
  ];
  const e = estimateThreshold({ date: "2026-12-11", runs, vo2max: 52 });
  assert.equal(e.quality, "good");
  assert.ok(Math.abs((e.csMps as number) - 4) < 0.01);
  assert.ok(Math.abs((e.lt2Mps as number) - 4 / 1.07) < 0.01);
  assert.equal(e.lthr, Math.round(40 + 35 * (e.lt2Mps as number)));
  assert.ok(e.notes.some((n) => n.includes("extrapolated")));
  assert.ok(e.vo2maxLt2Mps !== null && e.vo2maxLt2Mps > 3.9);
});

test("no hard running gives a low-quality flag, not a confident number", () => {
  const flat = Object.fromEntries([180, 300, 600, 900].map((t) => [String(t), { d: 3 * t + 10, hr: 150, g: 0 }]));
  const e = estimateThreshold({ date: "2026-12-11", runs: [{ date: "2026-12-01", profile: { best: flat, segments: [] } }] });
  assert.equal(e.quality, "low");
});
