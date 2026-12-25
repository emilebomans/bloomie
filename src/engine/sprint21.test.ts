import { test } from "node:test";
import assert from "node:assert/strict";
import { costUsd, fromClaude, monthlyCap, toClaude, withoutClaude, type ChatMsg } from "./coach/claude.ts";
import { workoutText, icuEvent } from "./plan/intervals.ts";
import { LIBRARY, workoutByKey, type Workout } from "./plan/library.ts";

const call = (id: string, name: string) => ({ id, type: "function" as const, function: { name, arguments: '{"a":1}' } });
const thinking = { type: "thinking", thinking: "", signature: "sig" };
const TURN: ChatMsg[] = [
  { role: "system", content: "rules" },
  { role: "system", content: "today" },
  { role: "user", content: "hi" },
  { role: "assistant", content: null, tool_calls: [call("t1", "get_plan"), call("t2", "get_health")], claude: [thinking, { type: "tool_use", id: "t1", name: "get_plan", input: { a: 1 } }, { type: "tool_use", id: "t2", name: "get_health", input: { a: 1 } }] },
  { role: "tool", tool_call_id: "t1", content: "plan" },
  { role: "tool", tool_call_id: "t2", content: "health" },
];

test("Claude gets its thinking back untouched and all tool results in one message", () => {
  const c = toClaude(TURN);
  assert.deepEqual(c.system, ["rules", "today"]);
  assert.deepEqual(c.messages.map((m) => m.role), ["user", "assistant", "user"]);
  assert.deepEqual(c.messages[1].content[0], thinking);
  assert.deepEqual(c.messages[2].content.map((b) => [b.type, b.tool_use_id]), [["tool_result", "t1"], ["tool_result", "t2"]]);
});

test("another model gets what Claude looked up as text, with no foreign tool calls", () => {
  const m = withoutClaude(TURN);
  assert.ok(m.every((x) => x.role !== "tool" && !("claude" in x)));
  assert.match(m.at(-1)?.content ?? "", /get_health\(\{"a":1\}\) returned\]\nhealth/);
});

test("Claude's answers: text, tool calls, refusals and cut-off calls", () => {
  const use = { type: "tool_use", id: "t", name: "get_plan", input: { days: 7 } };
  const m = fromClaude({ content: [thinking, { type: "text", text: "Looking." }, use], stop_reason: "tool_use" }).choices[0].message;
  assert.equal(m.content, "Looking.");
  assert.equal(m.tool_calls?.[0].function.arguments, '{"days":7}');
  assert.throws(() => fromClaude({ content: [use], stop_reason: "max_tokens" }), /cut off/);
  assert.match(fromClaude({ content: [], stop_reason: "refusal" }).choices[0].message.content ?? "", /declined/);
});

test("cost counts cache reads and writes, and unknown models count high", () => {
  const u = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 };
  assert.equal(costUsd("claude-sonnet-5-6", u).toFixed(2), "14.60");
  assert.equal(costUsd("claude-haiku-5-5", { input_tokens: 100_000, output_tokens: 0 }).toFixed(3), "0.010");
  assert.equal(costUsd("claude-haiku-5-5", { input_tokens: 200_000, output_tokens: 0 }).toFixed(3), "0.100");
  assert.ok(costUsd("something-new", u) > costUsd("claude-opus-5-6", u));
  assert.deepEqual([undefined, "", "abc", "-1", "0", "5,5"].map(monthlyCap), [10, 10, 10, 10, 0, 5.5]);
});

const Z = { lt1: 160, lthr: 182, thresholdPace: 290, css: 120, ftpW: 250, bikeLthr: 175 };

test("a threshold session as intervals.icu text", () => {
  const { text, warnings } = workoutText(workoutByKey("thr_5x6") as Workout, Z, 180);
  assert.deepEqual(warnings, []);
  // 170–179 bpm against a threshold of 180 there.
  assert.match(text, /\n\n5x\n- Just under threshold 6m 94-99% LTHR intensity=active\n- Easy jog 1m intensity=recovery\n\n- Cool-down, easy 10m/);
});

test("metres, paces and power are written the way intervals.icu reads them", () => {
  assert.match(workoutText(workoutByKey("thr_10x1k") as Workout, Z, 180).text, /- Threshold 1000mtr 4:45\/km-4:55\/km Pace intensity=active/);
  const bike = LIBRARY.find((w) => w.sport === "cycling" && !w.brick && w.blocks.length) as Workout;
  assert.match(workoutText(bike, Z, null).text, /\d+-\d+w intensity/);
});

test("without a threshold there, heart-rate targets are left out and said so", () => {
  const r = workoutText(workoutByKey("easy_45") as Workout, Z, null);
  assert.doesNotMatch(r.text, /LTHR/);
  assert.match(r.warnings.join(), /No threshold heart rate/);
});

test("every library workout: each step line has one length, before its target", () => {
  for (const w of LIBRARY) {
    const { event } = icuEvent({ id: 7, date: "2026-12-26", slot: "am", startTime: null, type: w.type, title: null, seconds: 1800, workout: w }, Z, 180);
    assert.equal(event.start_date_local, "2026-12-26T07:00:00");
    for (const l of event.description.split("\n").filter((x) => x.startsWith("- "))) assert.match(l, /^- [^\d%=]+ (\d+mtr|(\d+h)?(\d+m)?(\d+s)?)( \S+-\S+(% LTHR| Pace)?)? intensity=\w+$/, `${w.key}: ${l}`);
  }
});
