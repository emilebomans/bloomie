import { test } from "node:test";
import assert from "node:assert/strict";
import { cssFromTimes, estimateFtp, per100, speedAtVo2max } from "./sport-thresholds.ts";

// A rider with CP 250 W and W′ 20 kJ: P(t) = 250 + 20000 / t.
const curve = (cp: number, wp: number) => Object.fromEntries([120, 300, 600, 1200, 1800].map((t) => [t, cp + wp / t]));

test("a clean power curve gives back its CP and W′", () => {
  const c = curve(250, 20000);
  const e = estimateFtp([{ date: "2026-11-01", best: { 120: c[120], 300: c[300], 600: c[600] } }, { date: "2026-11-20", best: { 1200: c[1200], 1800: c[1800] } }], "2026-12-12");
  assert.equal(e.method, "cp");
  assert.equal(e.ftpW, 250);
  assert.equal(e.wPrimeJ, 20000);
  assert.equal(e.quality, "good");
});

test("one ride only: a floor, flagged low; no short efforts: 95% of 20 min; nothing recent: none", () => {
  assert.equal(estimateFtp([{ date: "2026-11-15", best: curve(150, 9000) }], "2026-12-12").quality, "low");
  const p20 = estimateFtp([{ date: "2026-11-15", best: { 1200: 164 } }], "2026-12-12");
  assert.deepEqual([p20.method, p20.ftpW], ["p20", 156]);
  assert.equal(estimateFtp([{ date: "2023-03-11", best: curve(340, 20000) }], "2026-12-12").method, "none");
});

test("CSS from 200 and 400 m times", () => {
  const css = cssFromTimes(180, 380) as number; // 200 m in 200 s → 1.0 m/s
  assert.equal(css, 1);
  assert.equal(per100(css), 100);
  assert.equal(cssFromTimes(200, 190), null);
});

test("speed at VO2max is the best 6-minute speed in the window", () => {
  const v = speedAtVo2max(
    [
      { date: "2026-10-01", best: { "360": { d: 1500 } } },
      { date: "2026-11-01", best: { "360": { d: 1440 } } },
      { date: "2025-01-01", best: { "360": { d: 1800 } } },
    ],
    "2026-12-12",
  );
  assert.equal(v.date, "2026-10-01");
  assert.ok(Math.abs((v.mps as number) - 1500 / 360) < 1e-9);
});
