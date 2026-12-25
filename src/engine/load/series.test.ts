import { test } from "node:test";
import assert from "node:assert/strict";
import { loadByFamily, weightedSeries } from "./series.ts";
import { loadSeries } from "../metrics/load.ts";
import { WEIGHTS } from "./score.ts";

const acts = [
  { date: "2026-11-02", family: "run" as const, tss: 60 },
  { date: "2026-11-03", family: "bike" as const, tss: 80 },
  { date: "2026-11-03", family: "strength" as const, tss: 30 },
  { date: "2026-11-05", family: "run" as const, tss: 45 },
  { date: "2026-11-20", family: "strength" as const, tss: 25 },
];

test("with weights of 1 the series is exactly the old loadSeries", () => {
  const daily = { "2026-11-02": 60, "2026-11-05": 45 };
  const a = loadSeries(daily, "2026-11-01", "2026-12-01");
  const b = weightedSeries(Object.entries(daily).map(([date, tss]) => ({ date, tss, fit: tss, fat: tss })), "2026-11-01", "2026-12-01");
  assert.deepEqual(b, a);
});

test("per-family fitness lines add up to the combined line, after weights", () => {
  const { combined, byFamily } = loadByFamily(acts, "2026-11-01", "2026-12-15");
  for (const day of ["2026-11-03", "2026-11-20", "2026-12-15"]) {
    const parts = byFamily.filter((r) => r.date === day).reduce((s, r) => s + r.ctl * WEIGHTS[r.family].fitness, 0);
    const c = combined.find((r) => r.date === day)!.ctl;
    assert.ok(Math.abs(parts - c) < 0.2, `${day}: ${parts} vs ${c}`);
  }
});

test("strength adds full fatigue but only 30% fitness", () => {
  const { combined } = loadByFamily([{ date: "2026-11-01", family: "strength", tss: 100 }], "2026-11-01", "2026-11-01");
  assert.deepEqual([combined[0].tss, combined[0].ctl, combined[0].atl], [100, Math.round((30 / 42) * 10) / 10, Math.round((100 / 7) * 10) / 10]);
});
