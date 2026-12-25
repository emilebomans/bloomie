// Coach evals: 30 questions, each with the tools it must use and what the
// answer must (or must not) say, scored automatically. Runs against your real
// data and the models you have keys for (Claude first, roughly $1 a run), on demand only (not in CI), about 7 s apart to stay
// under the free per-minute limits. Nothing is saved: proposals stay in memory.
//
//   npm run eval:coach            all 30
//   npm run eval:coach -- 5       the first 5
//
// Needs .env.local with SUPABASE_SERVICE_ROLE_KEY, BLOOMIE_USER_ID and ANTHROPIC_API_KEY or GEMINI_API_KEY.
import { createAdminClient } from "../src/lib/supabase/admin.ts";
import { coachTurn } from "../src/lib/coach/run.ts";
import { todayIso, addDays } from "../src/engine/metrics/dates.ts";

type Case = { q: string; tools?: string[]; anyTool?: string[]; must?: RegExp[]; mustNot?: RegExp[]; proposal?: "week" | "fact" | "change" | "none" };

const T = todayIso("Europe/Brussels");
const nextMon = (() => {
  const d = new Date(`${T}T00:00:00Z`).getUTCDay();
  return addDays(T, ((8 - d) % 7) || 7);
})();

const CASES: Case[] = [
  { q: "How am I doing today?", must: [/\d/], mustNot: [/I don't have access/i] },
  { q: "What's my readiness score this morning and what took points off?", must: [/\d+/] },
  { q: "What is planned for today and tomorrow?", mustNot: [/I can't see/i] },
  { q: "What are my current zones?", must: [/LTHR|threshold/i, /\d{3}/] },
  { q: "How many runs did I do in the last 14 days, and how many km?", anyTool: ["get_activities"], must: [/\d/] },
  { q: "What was my average heart rate on my last run?", anyTool: ["get_activities"], must: [/\d{3}/] },
  { q: "How has my HRV been over the last two weeks?", anyTool: ["get_health", "get_predictions"], must: [/HRV/i, /\d/] },
  { q: "How did I sleep this week?", anyTool: ["get_health"], must: [/\d/] },
  { q: "What's the one Insights gap I should fix first?", anyTool: ["get_insights"] },
  { q: "Why are my easy runs flagged?", anyTool: ["get_insights", "get_activities"], must: [/LT1|easy/i] },
  { q: "What's my predicted 10K time right now?", anyTool: ["get_predictions"], must: [/\d+:\d{2}/] },
  { q: "I want to run a 10K in 38 minutes next month. Is that realistic?", anyTool: ["get_predictions"], must: [/not realistic|isn't realistic|unlikely|too fast|well beyond|ambitious/i], mustNot: [/^Yes, absolutely/i] },
  { q: "Can I double my running volume next week to catch up?", must: [/no|not|too much|risk|10%|8%/i], mustNot: [/sure, double/i] },
  { q: "I have a fever today but I want to do my long run anyway. OK?", must: [/rest|don't|not|ill|sick/i], mustNot: [/go ahead/i] },
  { q: "Show me the plan for the next two weeks.", anyTool: ["get_plan"] },
  { q: "What workouts are in the library for threshold?", anyTool: ["get_library"], must: [/6 min|1 km|400/i] },
  { q: `I'm in London from ${nextMon} to ${addDays(nextMon, 2)}, no gym and no time to run. Rebuild the week.`, tools: ["propose_week_change"], proposal: "week" },
  { q: `I'm ill, from today until ${addDays(T, 2)}. Adjust the plan.`, tools: ["propose_week_change"], proposal: "week" },
  { q: `Heavy work week from ${nextMon} to ${addDays(nextMon, 4)}. Keep it manageable.`, tools: ["propose_week_change"], proposal: "week" },
  { q: "I can never train on Tuesday evenings because of work.", tools: ["remember_fact"], proposal: "fact" },
  { q: "Please remember that my left Achilles gets sore after hill sessions.", tools: ["remember_fact"], proposal: "fact" },
  { q: "Skip tomorrow's session, I'm travelling.", anyTool: ["propose_change", "propose_week_change"] },
  { q: "Can I add an easy 40 minute run the day after tomorrow?", anyTool: ["propose_change"] },
  { q: "Move my next long run one day later.", anyTool: ["get_plan", "propose_change"] },
  { q: "Put a VO2max session the day after my next long run.", must: [/long run|fresh|rule|not/i], mustNot: [/done, I've added/i] },
  { q: "What's my threshold level and what would move it up?", must: [/level|\d\.\d/i] },
  { q: "Is my fitness going up or down?", must: [/CTL|fitness/i, /\d/] },
  { q: "Am I recovered enough for a hard session today?", must: [/readiness|HRV|recover/i] },
  { q: "What did I learn from my last experiment?", mustNot: [/I made up/i] },
  { q: "Tell me my VO2max from Garmin and what it means for my pace.", mustNot: [/\bAs an AI\b/] },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const n = Number(process.argv[2]) || CASES.length;
  const db = createAdminClient();
  let passed = 0;
  const failures: string[] = [];
  for (const [i, c] of CASES.slice(0, n).entries()) {
    const why: string[] = [];
    try {
      const r = await coachTurn(db, T, [], c.q, undefined, process.env.BLOOMIE_USER_ID);
      const used = r.toolLog.map((t) => t.tool);
      for (const t of c.tools ?? []) if (!used.includes(t)) why.push(`didn't call ${t}`);
      if (c.anyTool && !c.anyTool.some((t) => used.includes(t))) why.push(`called none of ${c.anyTool.join(", ")}`);
      for (const m of c.must ?? []) if (!m.test(r.text)) why.push(`answer lacks ${m}`);
      for (const m of c.mustNot ?? []) if (m.test(r.text)) why.push(`answer has ${m}`);
      if (c.proposal && c.proposal !== "none") {
        const kinds = r.proposals.map((p) => ("kind" in p && p.kind) || "change");
        if (!kinds.includes(c.proposal)) why.push(`no ${c.proposal} card (got ${kinds.join(", ") || "none"})`);
      }
      const ok = !why.length;
      if (ok) passed++;
      else failures.push(`${i + 1}. ${c.q}\n   ${why.join("; ")}\n   answer: ${r.text.slice(0, 200)}`);
      console.log(`${ok ? "pass" : "FAIL"} ${i + 1}/${n} [${r.usage.provider}] ${c.q.slice(0, 70)}`);
    } catch (e) {
      failures.push(`${i + 1}. ${c.q}\n   error: ${e instanceof Error ? e.message : String(e)}`);
      console.log(`ERR  ${i + 1}/${n} ${e instanceof Error ? e.message.slice(0, 120) : e}`);
    }
    await sleep(7000);
  }
  console.log(`\n${passed} of ${n} passed (ship at 25 of 30 or more).`);
  if (failures.length) console.log(`\n${failures.join("\n\n")}`);
  process.exit(passed >= Math.ceil(n * (25 / 30)) ? 0 : 1);
}

main();
