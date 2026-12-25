import { test } from "node:test";
import assert from "node:assert/strict";
import { extractFacts, factsForPrompt, type PastSession } from "./memory.ts";
import { canUse, capResult, page, TOOL_RESULT_CHARS } from "./budget.ts";
import { easyDriftNote, pickNote, weeklyNote } from "./notes.ts";
import { hitRate, outcomeLabel, score } from "./record.ts";
import { compile, scheduleProblems, type CSession } from "../compiler/compile.ts";
import { easyRun, longRun, workoutByKey, type Workout } from "../plan/library.ts";
import { addDays } from "../metrics/dates.ts";

const Z = { lt1: 160, lthr: 182, thresholdPace: 290 };

// ---------- memory ----------

/** Eight weeks of Tuesday-evening strength plus Thursday runs, starting Tue 13 Oct 2026. */
function history(declinedTuesdays: number): PastSession[] {
  const out: PastSession[] = [];
  for (let w = 0; w < 8; w++) {
    const tue = addDays("2026-10-13", w * 7);
    out.push({ date: tue, slot: "pm", type: "strength", outcome: w < declinedTuesdays ? "skipped" : "done" });
    out.push({ date: tue, slot: "am", type: "easy", outcome: "done" });
    out.push({ date: addDays(tue, 2), slot: "single", type: "threshold", outcome: "done" });
  }
  return out;
}

test("declining Tuesday-evening sessions 3 times out of 4 suggests keeping Tuesday evenings free", () => {
  const h = history(3).filter((s) => s.date < "2026-11-10"); // 4 Tuesdays, 3 declined
  const f = extractFacts({ sessions: h });
  const avoid = f.find((x) => x.kind === "avoid");
  assert.ok(avoid, JSON.stringify(f));
  assert.equal(avoid!.key, "avoid:2:pm");
  assert.equal(avoid!.text, "Avoid Tuesday evening sessions");
  assert.deepEqual(avoid!.data, { avoid: { weekday: 2, slot: "pm" } });
  assert.match(avoid!.evidence, /3 of 4/);
});

test("two declines, or declines spread over the week, aren't a pattern", () => {
  assert.equal(extractFacts({ sessions: history(2) }).filter((x) => x.kind === "avoid").length, 0);
  const spread: PastSession[] = [0, 1, 3, 4].map((d) => ({ date: addDays("2026-11-02", d), slot: "single", type: "easy", outcome: "skipped" }));
  assert.equal(extractFacts({ sessions: spread }).filter((x) => x.kind === "avoid").length, 0);
});

test("RPE calibration and HRV after long runs", () => {
  const rated = [5, 6, 5, 6].map((rpe, i) => ({ date: addDays("2026-11-01", i), type: "easy", rpe }));
  const hrv = [40, 41, 39, 40].map((v, i) => ({ date: addDays("2026-11-01", i * 7), hrv: v, baseline: 46 }));
  const f = extractFacts({ sessions: [], rated, hrvAfterLong: hrv });
  assert.ok(f.some((x) => x.key === "rpe:easy" && /5\.5/.test(x.text)));
  assert.ok(f.some((x) => x.key === "hrv:long" && /13%/.test(x.text)));
});

test("only confirmed facts reach the coach, within the budget", () => {
  const p = factsForPrompt([{ text: "a", kind: "goal", confirmed: false }, ...Array.from({ length: 200 }, (_, i) => ({ text: `Fact number ${i} about training`, kind: "other", confirmed: true }))], 1500);
  assert.ok(p.length <= 1500);
  assert.ok(!p.includes("- a (goal)"));
});

// ---------- the plan respects a confirmed avoid ----------

test("once confirmed, the plan keeps Tuesday evenings free (and Tuesdays, when asked)", () => {
  const MON = "2027-01-04";
  const mk = (id: number, d: number, w: Workout, slot: CSession["slot"] = "single"): CSession => ({ id, date: addDays(MON, d), slot, type: w.type, workout: w, status: "planned", locked: false });
  const s = [mk(1, 1, workoutByKey("strength_gym")!, "pm"), mk(2, 1, easyRun(40), "am"), mk(3, 2, workoutByKey("thr_5x6")!), mk(4, 3, easyRun(40)), mk(5, 5, longRun(80)), mk(6, 8, workoutByKey("strength_gym")!, "pm")];
  const r = compile({ today: MON, from: MON, to: addDays(MON, 13), sessions: s, blocks: [], levels: null, zones: Z, weekCaps: {}, avoid: [{ weekday: 2, slot: "pm", text: "Avoid Tuesday evening sessions" }] });
  const after = s.map((x) => r.edits.find((e) => e.id === x.id)?.after ?? x);
  assert.ok(after.every((x) => !(new Date(`${x.date}T00:00:00Z`).getUTCDay() === 2 && x.slot === "pm")), r.lines.join(" | "));
  assert.equal(after.find((x) => x.id === 6)!.slot, "am"); // alone that Tuesday: just moved to the morning
  assert.notEqual(after.find((x) => x.id === 1)!.date, addDays(MON, 1)); // shares Tuesday with a run: another day
  assert.ok(r.lines.some((l) => /Avoid Tuesday evening sessions/i.test(l)));
  assert.equal(scheduleProblems(after, Z).length, 0);

  const whole = compile({ today: MON, from: MON, to: addDays(MON, 6), sessions: s, blocks: [], levels: null, zones: Z, weekCaps: {}, avoid: [{ weekday: 2, slot: "any", text: "Avoid training on Tuesdays" }] });
  const a2 = s.map((x) => whole.edits.find((e) => e.id === x.id)?.after ?? x);
  assert.equal(a2.filter((x) => x.date === addDays(MON, 1) && x.status === "planned").length, 0, whole.lines.join(" | ") + whole.problems.join(" | "));
});

// ---------- budgets and caps ----------

test("tool results are capped at 2,000 characters, and the rest is paged", () => {
  const big = JSON.stringify(Array.from({ length: 400 }, (_, i) => ({ i, text: "session details here" })));
  const c = capResult(big, "r3");
  assert.ok(c.content.length <= TOOL_RESULT_CHARS);
  assert.match(c.content, /get_more with id "r3"/);
  const pages = Array.from({ length: c.pages }, (_, i) => page(big, i + 1));
  assert.ok(pages.every((p) => p.length <= TOOL_RESULT_CHARS));
  assert.equal(pages.map((p) => p.replace(/(…)?\[page \d+ of \d+[^\]]*\]$/, "")).join(""), big);
  assert.equal(capResult("{}", "r1").rest, null);
});

test("a used-up provider is skipped, and Groq only takes short prompts", () => {
  const lim = { claude: 400, gemini: 200, cloudflare: 80, groq: 400 };
  assert.equal(canUse("gemini", { claude: 400, gemini: 200 }, lim, 1000).ok, false);
  assert.equal(canUse("gemini", { claude: 400, gemini: 199 }, lim, 1000).ok, true);
  assert.equal(canUse("groq", {}, lim, 20000).ok, false); // about 5,000 tokens
  assert.equal(canUse("groq", {}, lim, 12000).ok, true);
});

// ---------- notes ----------

test("easy runs above LT1 make a note; a note shown this week isn't repeated", () => {
  const today = "2026-12-13";
  const runs = [
    { date: "2026-12-12", avgHr: 166, easy: true },
    { date: "2026-12-08", avgHr: 170, easy: true },
    { date: "2026-12-05", avgHr: 168, easy: true },
    { date: "2026-12-01", avgHr: 158, easy: true },
  ];
  const n = easyDriftNote(runs, 160, today)!;
  assert.match(n.text, /drifting above LT1 again: 2 of 2 this week averaged 168 bpm/);
  assert.equal(easyDriftNote(runs.map((r) => ({ ...r, avgHr: 150 })), 160, today), null);
  assert.equal(pickNote([n, { key: "x", priority: 2, text: "y" }], new Set([n.key]))!.key, "x");
  assert.match(weeklyNote({ weekStart: "2026-12-07", done: 3, planned: 4, runHours: 2.25, replanLines: ["a"], levelChanges: [], newFacts: [], nextKey: ["Sat Long run 40 min"] }), /3 of 4 planned sessions done, 2\.3 h of running.*1 change.*Sat Long run 40 min/);
});

// ---------- track record ----------

test("forecasts are scored against their band; proposals against what was done", () => {
  const f = { kind: "hrv_7d", madeOn: "2026-12-01", targetDate: "2026-12-15", predicted: 44, low: 40, high: 48, actual: null };
  assert.equal(score(f, 46).hit, true);
  assert.equal(score(f, 38).hit, false);
  assert.deepEqual(hitRate([score(f, 46), score(f, 38)]), { n: 2, rate: 0.5, meanAbsError: 4 });
  assert.equal(outcomeLabel({ at: "", summary: "", sessions: [{ date: "2026-12-10", done: true }] }, "2026-12-13"), "kept to");
  assert.equal(outcomeLabel({ at: "", summary: "", sessions: [{ date: "2026-12-20", done: false }] }, "2026-12-13"), "pending");
});
