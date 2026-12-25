import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAthleteState, ENGINE_VERSION, isStale, type StateInput } from "./state.ts";

const input: StateInput = {
  date: "2026-12-12",
  load: { ctl: 20.04, atl: 31.26, tsb: -11.22, ramp7: 3.04 },
  health: [],
  sessions: [
    { id: 1, date: "2026-12-12", title: "Easy 40 min", type: "easy", status: "planned", seconds: 2400, tss: 35 },
    { id: 2, date: "2026-12-13", title: "5 × 6 min", type: "threshold", status: "planned", seconds: 3600, tss: 70 },
  ],
  evaluation: null,
  daily: null,
  nextRace: { name: "Brussels 10K", date: "2027-03-14", priority: "A" },
  zones: null,
  threshold: null,
};

test("the snapshot splits today and tomorrow, rounds load and counts days to the race", () => {
  const s = buildAthleteState(input);
  assert.equal(s.engineVersion, ENGINE_VERSION);
  assert.deepEqual(s.load, { ctl: 20, atl: 31.3, tsb: -11.2, ramp7: 3 });
  assert.deepEqual(s.plan.today.map((x) => x.id), [1]);
  assert.deepEqual(s.plan.tomorrow.map((x) => x.id), [2]);
  assert.equal(s.nextRace?.daysTo, 92);
  assert.equal(s.readiness.hrv.status, "unknown");
});

test("a snapshot is stale when missing, from another engine, or older than the last change", () => {
  assert.ok(isStale(null, null));
  assert.ok(isStale({ engine_version: ENGINE_VERSION - 1, built_at: "2026-12-12T06:00:00Z" }, null));
  assert.ok(isStale({ engine_version: ENGINE_VERSION, built_at: "2026-12-12T06:00:00Z" }, "2026-12-12T07:00:00Z"));
  assert.ok(!isStale({ engine_version: ENGINE_VERSION, built_at: "2026-12-12T08:00:00Z" }, "2026-12-12T07:00:00Z"));
});
