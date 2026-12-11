import { test } from "node:test";
import assert from "node:assert/strict";
import { toStream } from "./stream.ts";

test("stream downsamples and computes rolling speed", () => {
  const recs = Array.from({ length: 1200 }, (_, i) => ({ t: 1000 + i, distanceM: i * 3.5, speedMps: 3.5, hr: 150 + (i % 10), altitudeM: 40 }));
  const s = toStream(recs, 100)!;
  assert.ok(s.minutes.length <= 100);
  assert.ok(Math.abs((s.speed[50] as number) - 3.5) < 0.01);
  assert.equal(s.hrMin, 150);
  assert.equal(s.hrMax, 159);
});
