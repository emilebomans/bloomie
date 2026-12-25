import { test } from "node:test";
import assert from "node:assert/strict";
import { syncWatch } from "./push.ts";
import { workoutByKey } from "../../engine/plan/library.ts";

type Row = Record<string, unknown>;
/** Just enough of the Supabase client: filters are ignored except on status and the pushes' own rows. */
function fakeDb(t: { settings: Row | null; sessions: Row[]; pushes: Row[]; sessionsError?: string }) {
  const writes: { table: string; op: string; value: unknown }[] = [];
  const db = {
    from(table: string) {
      let result: { data: unknown; error: unknown } = { data: [], error: null };
      if (table === "settings") result = { data: t.settings ? { value: t.settings } : null, error: null };
      if (table === "plan_sessions") result = t.sessionsError ? { data: null, error: { message: t.sessionsError } } : { data: t.sessions, error: null };
      if (table === "workout_pushes") result = { data: t.pushes, error: null };
      if (table === "zones") result = { data: [{ valid_from: "2026-01-01", lthr: 182, resting_hr: 52, max_hr: null, lt1_hr: 160, threshold_pace_s_per_km: 290 }], error: null };
      const q: Record<string, unknown> = new Proxy({}, {
        get(_o, k: string) {
          if (k === "then") return (res: (v: unknown) => void) => res(result);
          if (k === "maybeSingle" || k === "single") return async () => ({ ...result, data: Array.isArray(result.data) ? (result.data[0] ?? null) : result.data });
          if (["update", "upsert", "insert"].includes(k)) return (value: unknown) => (writes.push({ table, op: k, value }), (result = { data: null, error: null }), q);
          return () => q;
        },
      });
      return q;
    },
  };
  return { db: db as never, writes };
}

async function run(t: Parameters<typeof fakeDb>[0], key: string | undefined = "k") {
  const calls: { url: string; method: string; body: Row[] | null; auth: string }[] = [];
  const real = globalThis.fetch;
  const old = process.env.INTERVALS_API_KEY;
  if (key) process.env.INTERVALS_API_KEY = key;
  else delete process.env.INTERVALS_API_KEY;
  globalThis.fetch = (async (url: string, init: { method: string; body?: string; headers: Record<string, string> }) => {
    if (!String(url).startsWith("https://intervals.icu")) return new Response("{}", { status: 503 });
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null, auth: init.headers.authorization });
    return new Response(JSON.stringify(url.endsWith("sport-settings") ? [{ types: ["Run"], lthr: 180 }] : []));
  }) as never;
  const { db, writes } = fakeDb(t);
  try {
    return { r: await syncWatch(db, "u", "2026-12-25"), calls, writes };
  } finally {
    globalThis.fetch = real;
    if (old === undefined) delete process.env.INTERVALS_API_KEY;
    else process.env.INTERVALS_API_KEY = old;
  }
}

const session = (id: number, extra: Row = {}): Row => ({ id, date: "2026-12-26", slot: "am", session_type: "threshold", title: "Threshold 5 × 6 min", workout_key: "thr_5x6", structure: { workout: workoutByKey("thr_5x6") }, status: "planned", start_time: null, planned_duration_s: 3600, ...extra });

test("sends new sessions, removes ones that left the plan, keeps finished ones", async () => {
  const { r, calls, writes } = await run({
    settings: { enabled: true, days: 7 },
    sessions: [session(1), session(2, { status: "done" }), session(3, { session_type: "rest" })],
    pushes: [{ id: 10, external_id: "bloomie-s2", hash: "x", date: "2026-12-25" }, { id: 11, external_id: "bloomie-s9", hash: "x", date: "2026-12-27" }],
  });
  assert.equal(r.sent, 1);
  assert.equal(r.removed, 1);
  const del = calls.find((c) => c.url.endsWith("/events/bulk-delete"));
  assert.deepEqual([del?.method, del?.body], ["PUT", [{ external_id: "bloomie-s9" }]]);
  const post = calls.find((c) => c.method === "POST");
  assert.ok(post?.url.endsWith("/events/bulk?upsert=true"));
  assert.equal(post?.body?.length, 1);
  assert.equal(post?.body?.[0].external_id, "bloomie-s1");
  assert.equal(Buffer.from(post!.auth.replace("Basic ", ""), "base64").toString(), "API_KEY:k");

  // The same plan again: nothing to send.
  const hash = (writes.find((w) => w.op === "upsert" && w.table === "workout_pushes")?.value as Row[])[0].hash;
  const again = await run({ settings: { enabled: true, days: 7 }, sessions: [session(1)], pushes: [{ id: 12, external_id: "bloomie-s1", hash, date: "2026-12-26" }] });
  assert.equal(again.r.sent + again.r.removed, 0);
});

test("an unreadable plan never deletes workouts", async () => {
  await assert.rejects(run({ settings: { enabled: true, days: 7 }, sessions: [], sessionsError: "down", pushes: [{ id: 1, external_id: "bloomie-s1", hash: "x", date: "2026-12-26" }] }), /Plan sessions: down/);
});

test("off by default; turned off, it takes the upcoming workouts away; no key, no calls", async () => {
  const off = await run({ settings: null, sessions: [session(1)], pushes: [] });
  assert.match(off.r.skipped ?? "", /off/);
  assert.equal(off.calls.length, 0);
  const turned = await run({ settings: { enabled: false, days: 7 }, sessions: [session(1)], pushes: [{ id: 1, external_id: "bloomie-s1", hash: "x", date: "2026-12-26" }] });
  assert.equal(turned.r.removed, 1);
  const noKey = await run({ settings: { enabled: true, days: 7 }, sessions: [session(1)], pushes: [] }, "");
  assert.match(noKey.r.skipped ?? "", /INTERVALS_API_KEY/);
});
