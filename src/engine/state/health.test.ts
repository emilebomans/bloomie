import { test } from "node:test";
import assert from "node:assert/strict";
import { checkHealth, type SyncRun } from "./health.ts";

const now = new Date("2026-12-12T10:00:00Z");
const run = (finished: string, ok: boolean, error?: string): SyncRun => ({ started_at: finished, finished_at: finished, ok, summary: error ? { error } : {} });
const keys = { A: true, B: true };

test("healthy: keys set and a good sync this morning", () => {
  const h = checkHealth({ keys, required: ["A", "B"], runs: [run("2026-12-12T05:31:00Z", true)], now, environment: "production" });
  assert.ok(h.ok);
});

test("a missing key is named, never its value", () => {
  const h = checkHealth({ keys: { A: true, B: false }, required: ["A", "B"], runs: [run("2026-12-12T05:31:00Z", true)], now, environment: "preview" });
  assert.deepEqual(h.problems.map((p) => p.kind), ["key"]);
  assert.match(h.problems[0].text, /preview environment: B\./);
});

test("a failed last sync, and no good sync for over 26 h", () => {
  const h = checkHealth({ keys, required: ["A", "B"], runs: [run("2026-12-12T05:31:00Z", false, "Garmin 401"), run("2026-12-10T05:31:00Z", true)], now, environment: "production" });
  assert.deepEqual(h.problems.map((p) => p.kind), ["sync_failed", "sync_stale"]);
  assert.match(h.problems[0].text, /Garmin 401/);
});

test("never synced", () => {
  const h = checkHealth({ keys, required: ["A"], runs: [], now, environment: "production" });
  assert.deepEqual(h.problems.map((p) => p.kind), ["never_synced"]);
});
