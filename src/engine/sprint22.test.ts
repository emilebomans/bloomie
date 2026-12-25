import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { noteReady, windowStart } from "./shared/schedule.ts";

test("the sync window closes a gap by itself, up to 60 days", () => {
  assert.equal(windowStart("2026-12-25", 2, "2026-12-25"), "2026-12-23");
  assert.equal(windowStart("2026-12-25", 2, "2026-12-15"), "2026-12-14");
  assert.equal(windowStart("2026-12-25", 14, "2026-12-24"), "2026-12-11");
  assert.equal(windowStart("2026-12-25", 2, "2025-01-01"), "2026-10-26");
  assert.equal(windowStart("2026-12-25", 2, null), "2026-10-26");
});

test("the coach note waits for the night's data, until 11:00", () => {
  assert.deepEqual([noteReady(7, false), noteReady(7, true), noteReady(11, false)], [false, true, true]);
});

test("the schedule fits Vercel's Hobby plan and points at routes that exist", () => {
  const cfg = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons?: unknown; schedules: Record<string, { schedule: string; timezone: string; path: string; requestMethod: string }> };
  assert.equal(cfg.crons, undefined, "crons and schedules together would run everything twice");
  const count = (f: string, all: number) => (f === "*" ? all : f.split(",").reduce((s, p) => s + (p.includes("-") ? Number(p.split("-")[1]) - Number(p.split("-")[0]) + 1 : 1), 0));
  let month = 0;
  for (const s of Object.values(cfg.schedules)) {
    assert.equal(s.timezone, "Europe/Brussels");
    assert.equal(s.requestMethod, "GET");
    readFileSync(`src/app${s.path}/route.ts`);
    const [min, hour, , , dow] = s.schedule.split(" ");
    month += (count(min, 60) * count(hour, 24) * count(dow, 7) * 31) / 7;
  }
  assert.ok(month < 5000, `${month} runs a month`);
});
