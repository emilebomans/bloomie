import { test } from "node:test";
import assert from "node:assert/strict";
import { bestEfforts, effortProfile, steadySegments, toBlocks } from "./efforts.ts";
import type { FitRecord } from "../../lib/garmin/fit.ts";

/** Builds 1 Hz records from a list of [seconds, speed m/s, hr] phases. */
function run(phases: [number, number, number][], opts: { gapAfter?: number; climb?: number } = {}): FitRecord[] {
  const out: FitRecord[] = [];
  let t = 1_700_000_000;
  let d = 0;
  let i = 0;
  for (const [secs, v, hr] of phases) {
    for (let s = 0; s < secs; s++) {
      out.push({ t, distanceM: d, speedMps: v, hr, altitudeM: opts.climb ? d * opts.climb : 50 });
      t += opts.gapAfter !== undefined && i === opts.gapAfter ? 60 : 1;
      d += v;
      i++;
    }
  }
  return out;
}

test("best efforts pick the fastest window", () => {
  const rec = run([[600, 3, 140], [300, 4.5, 180], [600, 3, 145]]);
  const best = bestEfforts(toBlocks(rec), [300, 600]);
  assert.ok(Math.abs(best["300"].d - 1350) < 2);
  assert.ok(best["300"].hr !== null && best["300"].hr >= 178);
  // 600 s best window covers the 300 s hard block plus 300 s easy.
  assert.ok(Math.abs(best["600"].d - (1350 + 900)) < 3);
});

test("a pause splits the run so no window spans it", () => {
  const rec = run([[200, 4, 170], [200, 4, 170]], { gapAfter: 199 });
  const blocks = toBlocks(rec);
  assert.equal(blocks.length, 2);
  assert.equal(bestEfforts(blocks, [300])["300"], undefined);
});

test("uphill windows are excluded from best efforts", () => {
  const rec = run([[400, 4, 170]], { climb: 0.05 });
  assert.equal(bestEfforts(toBlocks(rec), [300])["300"], undefined);
});

test("GPS jumps are ignored", () => {
  const rec = run([[400, 3, 150]]);
  rec[200].distanceM = (rec[200].distanceM as number) + 500; // one-second 500 m jump
  for (let k = 201; k < rec.length; k++) rec[k].distanceM = (rec[k].distanceM as number) + 500;
  const best = bestEfforts(toBlocks(rec), [300]);
  assert.ok(best["300"].d < 905);
});

test("steady segments skip the warm-up and need even pacing", () => {
  const rec = run([[600, 3, 130], [900, 3.5, 150]]);
  const segs = steadySegments(toBlocks(rec));
  assert.equal(segs.length, 2);
  assert.ok(segs.every((s) => s.t >= 600 && Math.abs(s.v - 3.5) < 0.01 && s.hr === 150));
  assert.deepEqual(Object.keys(effortProfile(rec).best).slice(0, 3), ["60", "120", "180"]);
});
