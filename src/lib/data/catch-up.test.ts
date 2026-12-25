import { test } from "node:test";
import assert from "node:assert/strict";
import { filesToRead } from "./catch-up.ts";

test("only activities whose file isn't fully used yet, newest first; strength needs no analysis", () => {
  const acts = [
    { id: 1, sport: "running", local_date: "2026-01-01" },
    { id: 2, sport: "running", local_date: "2026-03-01" },
    { id: 3, sport: "strength_training", local_date: "2026-02-01" },
    { id: 4, sport: "strength_training", local_date: "2026-04-01" },
  ];
  assert.deepEqual(filesToRead(acts, new Set([1, 2, 3]), new Set([1])).map((a) => a.id), [4, 2]);
});
