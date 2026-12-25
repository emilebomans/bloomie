import { test } from "node:test";
import assert from "node:assert/strict";
import { checkChange, type GuardSession, type GuardState } from "../../engine/guard/guard.ts";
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
  assert.match(noPlan.problems.join(), /108% of your recent 1\.0 h a week/);
});

test("double threshold days only as a morning and afternoon pair", () => {
  const same = checkChange({ kind: "add", date: "2026-12-15", workout_key: "thr_25x400", slot: "single", reason: "Double" }, state({ weekTargets: { "2026-12-14": 9 } }));
  assert.match(same.problems.join(), /morning and afternoon double/);
});

const P = (key: "gemini" | "groq") => ({ key, label: key === "gemini" ? "Gemini" : "Groq", url: `https://${key}.test/chat`, model: `${key}-model`, apiKey: "k" });
const reply = (message: Record<string, unknown>, finish = "stop") => new Response(JSON.stringify({ choices: [{ message, finish_reason: finish }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 });

async function withFetch(fake: (url: string, body: Record<string, unknown>) => Response, fn: () => Promise<void>) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: { body: string }) => fake(url, JSON.parse(init.body))) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = real;
  }
}

test("providers come from the keys that are set, Gemini first", async () => {
  const { providers } = await import("./run.ts");
  assert.deepEqual(providers({ GEMINI_API_KEY: "a", GROQ_API_KEY: "b" }).map((p) => p.key), ["gemini", "groq"]);
  assert.deepEqual(providers({ GROQ_API_KEY: "b" }).map((p) => p.key), ["groq"]);
  assert.deepEqual(providers({ GEMINI_API_KEY: "a", GROQ_API_KEY: "b", COACH_PROVIDERS: "groq,gemini" }).map((p) => p.key), ["groq", "gemini"]);
  assert.equal(providers({ GEMINI_API_KEY: "a" })[0].model, "gemini-3.8-flash");
});

test("Claude comes first when its key is set, with a cheaper model for routine texts", async () => {
  const { providers } = await import("./run.ts");
  const env = { GEMINI_API_KEY: "a", ANTHROPIC_API_KEY: "c" };
  assert.deepEqual(providers(env).map((p) => p.model), ["claude-sonnet-5-6", "gemini-3.8-flash"]);
  assert.equal(providers(env, "fast")[0].model, "claude-haiku-5-5");
  assert.deepEqual(providers({ ...env, COACH_PROVIDERS: "claude" }).map((p) => p.key), ["claude"]);
});

test("the coach loop runs tools and returns the final text (API stubbed)", async () => {
  const bodies: Record<string, unknown>[] = [];
  await withFetch(
    (_url, body) => {
      bodies.push(body);
      return bodies.length === 1
        ? reply({ content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "get_library", arguments: "{}" } }], extra_content: { google: { thought_signature: "sig" } } }, "tool_calls")
        : reply({ content: "Use thr_5x6 this week." });
    },
    async () => {
      const r = await coachTurn({} as never, TODAY, [], "Which threshold session?", [P("gemini")]);
      assert.equal(r.text, "Use thr_5x6 this week.");
      assert.deepEqual(r.toolLog.map((t) => t.tool), ["get_library"]);
      assert.equal(r.usage.input, 20);
      assert.equal(r.usage.provider, "Gemini");
      const msgs = bodies[1].messages as Record<string, unknown>[];
      assert.equal(msgs[0].role, "system");
      assert.deepEqual(msgs[2].extra_content, { google: { thought_signature: "sig" } }, "Gemini gets its thought signature back");
      assert.equal(msgs[3].role, "tool");
      assert.match(msgs[3].content as string, /thr_5x6/);
      assert.equal((bodies[0].tools as unknown[]).length, 13); // 13 with get_easy_run_audit (Sprint 23)
    },
  );
});

test("a Gemini rate limit mid-turn falls over to Groq, with plain messages", async () => {
  const seen: { url: string; body: Record<string, unknown> }[] = [];
  await withFetch(
    (url, body) => {
      seen.push({ url, body });
      if (seen.length === 1) return reply({ content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "get_library", arguments: "{}" } }], extra_content: { google: { thought_signature: "sig" } } }, "tool_calls");
      if (url.includes("gemini")) return new Response("quota", { status: 429 });
      return reply({ content: "Done on Groq." });
    },
    async () => {
      const r = await coachTurn({} as never, TODAY, [], "hi", [P("gemini"), P("groq")]);
      assert.equal(r.text, "Done on Groq.");
      assert.equal(r.usage.provider, "Groq");
      assert.equal(r.usage.fallbacks.length, 1);
      assert.match(r.usage.fallbacks[0], /Gemini 429/);
      const groq = seen.find((x) => x.url.includes("groq")) as unknown as { body: { messages: Record<string, unknown>[] } };
      assert.equal(groq.body.messages[2].extra_content, undefined, "no Gemini-only fields sent to Groq");
    },
  );
});

test("when every provider fails, the error names each one", async () => {
  await withFetch(
    () => new Response("down", { status: 503 }),
    async () => {
      await assert.rejects(coachTurn({} as never, TODAY, [], "hi", [P("gemini"), P("groq")]), /No coach provider answered\. Gemini 503: down \| Groq 503: down/);
    },
  );
});

/** A database that only knows the usage table; `spent` null makes it unreadable. */
function usageDb(spent: number | null) {
  const costs: number[] = [];
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "gte", "lte"]) q[k] = () => q;
  q.then = (res: (v: unknown) => void) => res(spent === null ? { data: null, error: { message: "no column" } } : { data: [{ provider: "claude", requests: 1, cost_usd: spent }], error: null });
  const db = { from: (t: string) => { if (t !== "provider_usage") throw new Error(t); return q; }, rpc: async (_n: string, a: { p_cost: number }) => (costs.push(a.p_cost), { error: null }) };
  return { db: db as never, costs };
}
const CLAUDE = { key: "claude" as const, label: "Claude", url: "", model: "claude-sonnet-5-6", apiKey: "k" };
const said = (content: unknown[], stop_reason: string) => new Response(JSON.stringify({ content, stop_reason, usage: { input_tokens: 1000, output_tokens: 100 } }));

test("Claude runs the tools in its own format, and every call's cost is saved", async () => {
  const bodies: Record<string, unknown>[] = [];
  const { db, costs } = usageDb(0);
  await withFetch(
    (url, body) => {
      assert.equal(url, "https://api.anthropic.com/v1/messages");
      bodies.push(body);
      return bodies.length === 1 ? said([{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "t1", name: "get_library", input: {} }], "tool_use") : said([{ type: "text", text: "Use thr_5x6." }], "end_turn");
    },
    async () => {
      const r = await coachTurn(db, TODAY, [], "Which session?", [CLAUDE]);
      assert.equal(r.text, "Use thr_5x6.");
      assert.equal(r.usage.costUsd.toFixed(4), "0.0060");
      assert.deepEqual(costs, [0.003, 0.003]);
      const msgs = bodies[1].messages as { role: string; content: { type: string }[] }[];
      assert.deepEqual(msgs.map((m) => m.content.map((b) => b.type)), [["text"], ["thinking", "tool_use"], ["tool_result"]]);
      assert.equal("temperature" in bodies[0] || "tool_choice" in bodies[0], false);
    },
  );
});

test("past the monthly cap, or when spending can't be read, Claude is never called", async () => {
  for (const spent of [10, null]) {
    await withFetch(
      (url) => {
        assert.ok(url.includes("gemini"), url);
        return reply({ content: "From Gemini." });
      },
      async () => {
        const r = await coachTurn(usageDb(spent).db, TODAY, [], "hi", [CLAUDE, P("gemini")]);
        assert.equal(r.usage.provider, "Gemini");
      },
    );
    await assert.rejects(coachTurn(usageDb(spent).db, TODAY, [], "hi", [CLAUDE]), /No model is available now: Claude/);
  }
});

test("Claude failing mid-turn hands over to Gemini without foreign tool calls", async () => {
  let n = 0;
  let sent: { role: string }[] = [];
  await withFetch(
    (url, body) => {
      if (url.includes("gemini")) {
        sent = body.messages as { role: string }[];
        return reply({ content: "Done." });
      }
      return n++ === 0 ? said([{ type: "tool_use", id: "t1", name: "get_library", input: {} }], "tool_use") : new Response('{"error":{"message":"credit balance is too low"}}', { status: 400 });
    },
    async () => {
      const r = await coachTurn(usageDb(0).db, TODAY, [], "hi", [CLAUDE, P("gemini")]);
      assert.equal(r.text, "Done.");
      assert.match(r.usage.fallbacks[0], /credit balance is too low/);
      assert.deepEqual(sent.map((m) => m.role), ["system", "user", "user"]);
    },
  );
});

test("without any key the coach says it isn't connected", async () => {
  await assert.rejects(coachTurn({} as never, TODAY, [], "hi", []), CoachUnavailable);
});

test("no more than 2 hard days in a row", () => {
  // Thu 17 threshold, Sun 20 long: moving the long run to Fri 18 next to a threshold on Thu and adding one Sat would make 3.
  const st = state({ weekTargets: { "2026-12-14": 9 } });
  st.sessions.push(s(7, "2026-12-19", "long", 3600, 45));
  const c = checkChange({ kind: "swap", session_id: 4, workout_key: "long_75", reason: "More long" }, st);
  assert.match(c.problems.join(), /\d hard days in a row; keep it to 2/);
});

test("a sore spot blocks added running until it settles", () => {
  const c = checkChange({ kind: "add", date: "2026-12-15", workout_key: "easy_30", reason: "Extra" }, state({ weekTargets: { "2026-12-14": 9 }, soreSpot: { label: "left calf", until: "2026-12-16" } }));
  assert.match(c.problems.join(), /Sore left calf: no running until/);
  const later = checkChange({ kind: "add", date: "2026-12-19", workout_key: "easy_30", reason: "Extra" }, state({ weekTargets: { "2026-12-14": 9 }, soreSpot: { label: "left calf", until: "2026-12-16" } }));
  assert.ok(!later.problems.some((p) => p.startsWith("Sore")));
});
