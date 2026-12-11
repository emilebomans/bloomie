import { test } from "node:test";
import assert from "node:assert/strict";
import { checkChange, type GuardSession, type GuardState } from "./guard.ts";
import { coachTurn, CoachUnavailable } from "./run.ts";

const Z = { lt1: 160, lthr: 182, thresholdPace: 290 };
const TODAY = "2026-12-14"; // Monday
const s = (id: number, date: string, type: GuardSession["type"], seconds: number, tss: number, extra: Partial<GuardSession> = {}): GuardSession => ({ id, date, slot: "single", type, title: `${type} ${id}`, seconds, tss, running: !["strength", "core", "cross", "rest"].includes(type), status: "planned", ...extra });

function state(over: Partial<GuardState> = {}): GuardState {
  return {
    today: TODAY,
    sessions: [
      s(1, "2026-12-14", "easy", 2400, 30),
      s(2, "2026-12-15", "threshold", 3600, 65),
      s(3, "2026-12-17", "threshold", 3900, 70),
      s(4, "2026-12-18", "easy", 2400, 30),
      s(5, "2026-12-20", "long", 4800, 60),
      s(6, "2026-12-10", "easy", 2400, 30),
    ],
    signals: { strong: false, flags: [] },
    illnessOrPain: false,
    weekTargets: { "2026-12-14": 4.5 },
    recentRunHours: 3,
    zones: Z,
    ...over,
  };
}

test("an easier swap passes", () => {
  const c = checkChange({ kind: "swap", session_id: 3, workout_key: "easy_40", reason: "Tired legs" }, state());
  assert.ok(c.ok, c.problems.join());
  assert.match(c.summary, /Thu 17 Dec: threshold 3 → Easy 40 min/);
});

test("past, unknown and done sessions can't change; reasons are required", () => {
  assert.match(checkChange({ kind: "skip", session_id: 6, reason: "x" }, state()).problems.join(), /in the past/);
  assert.match(checkChange({ kind: "skip", session_id: 99, reason: "x" }, state()).problems.join(), /isn't in the plan/);
  assert.match(checkChange({ kind: "skip", session_id: 1, reason: " " }, state()).problems.join(), /needs a reason/);
  assert.match(checkChange({ kind: "swap", session_id: 1, workout_key: "nope", reason: "x" }, state()).problems.join(), /library/);
});

test("no quality on back-to-back days", () => {
  const c = checkChange({ kind: "move", session_id: 3, new_date: "2026-12-16", reason: "Busy Thursday" }, state());
  assert.equal(c.ok, false);
  assert.match(c.problems.join(), /easy day between quality days/);
  assert.ok(checkChange({ kind: "move", session_id: 3, new_date: "2026-12-19", reason: "Busy Thursday" }, state()).ok);
});

test("nothing harder while sick or in pain; easier still fine", () => {
  const st = state({ illnessOrPain: true });
  assert.equal(checkChange({ kind: "add", date: "2026-12-19", workout_key: "easy_30", reason: "More volume" }, st).ok, false);
  assert.ok(checkChange({ kind: "swap", session_id: 2, workout_key: "rest", reason: "Ill" }, st).ok);
});

test("a poor-recovery morning blocks a harder today, but not other days", () => {
  const st = state({ signals: { strong: true, flags: ["HRV 38 ms, under your normal band today and as a 7-day mean"] } });
  const c = checkChange({ kind: "swap", session_id: 1, workout_key: "thr_5x6", reason: "Feel fine" }, st);
  assert.equal(c.ok, false);
  assert.match(c.problems.join(), /Not today: HRV 38 ms/);
  assert.ok(checkChange({ kind: "add", date: "2026-12-19", workout_key: "strength_gym", reason: "Strength" }, st).ok);
});

test("weekly running is capped at 110% of the plan's target", () => {
  // Week has 2400+3600+3900+2400+4800 = 17100 s = 4.75 h; cap is 4.95 h.
  assert.ok(checkChange({ kind: "swap", session_id: 1, workout_key: "easy_45", reason: "A bit more" }, state()).ok);
  const c = checkChange({ kind: "add", date: "2026-12-19", workout_key: "easy_30", reason: "More volume" }, state());
  assert.equal(c.ok, false);
  assert.match(c.problems.join(), /over the 5\.0 h limit \(110% of the plan's 4\.5 h\)/);
  const noPlan = checkChange({ kind: "add", date: "2026-12-19", workout_key: "easy_30", reason: "More" }, state({ weekTargets: {}, recentRunHours: 1 }));
  assert.match(noPlan.problems.join(), /120% of your recent 1\.0 h a week/);
});

test("double threshold days only as a morning and afternoon pair", () => {
  const same = checkChange({ kind: "add", date: "2026-12-15", workout_key: "thr_25x400", slot: "single", reason: "Double" }, state({ weekTargets: { "2026-12-14": 9 } }));
  assert.match(same.problems.join(), /morning and afternoon double/);
});

test("the coach loop runs tools and returns the final text (API stubbed)", async () => {
  const realFetch = globalThis.fetch;
  const prev = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "test";
  const calls: unknown[] = [];
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const content =
      calls.length === 1
        ? [{ type: "tool_use", id: "t1", name: "get_library", input: {} }]
        : [{ type: "text", text: "Use thr_5x6 this week." }];
    return new Response(JSON.stringify({ content, stop_reason: calls.length === 1 ? "tool_use" : "end_turn", usage: { input_tokens: 10, output_tokens: 5 } }), { status: 200 });
  }) as typeof fetch;
  try {
    const r = await coachTurn({} as never, TODAY, [], "Which threshold session?");
    assert.equal(r.text, "Use thr_5x6 this week.");
    assert.deepEqual(r.toolLog.map((t) => t.tool), ["get_library"]);
    assert.equal(r.usage.input, 20);
    const second = calls[1] as { messages: { role: string; content: { type: string; content?: string }[] }[] };
    assert.equal(second.messages[2].content[0].type, "tool_result");
    assert.match(second.messages[2].content[0].content as string, /thr_5x6/);
  } finally {
    globalThis.fetch = realFetch;
    if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prev;
  }
});

test("without an API key the coach says it isn't connected", async () => {
  const prev = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  await assert.rejects(coachTurn({} as never, TODAY, [], "hi"), CoachUnavailable);
  if (prev !== undefined) process.env.ANTHROPIC_API_KEY = prev;
});
