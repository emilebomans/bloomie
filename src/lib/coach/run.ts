// One coach turn: Claude reads what it needs through the tools, may propose
// changes, and answers. Calls the Anthropic Messages API directly.
import type { SupabaseClient } from "@supabase/supabase-js";
import { CoachTools, TOOLS, type Proposal } from "./tools.ts";

export const COACH_MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const MAX_ROUNDS = 8;

export const SYSTEM = (today: string) => `You are Bloomie's coach for one runner, Emile, who trains with a Norwegian-style approach: lots of easy running under LT1, controlled threshold intervals just under LT2 (around 2 to 3 mmol), long easy runs and strength.

Today is ${today} (Europe/Brussels).

How you work:
- Read before you answer. Use the tools for every number you state; never guess or invent data. Start with get_overview unless the question is purely general.
- You can read everything, but you cannot change anything yourself. To change the plan, call propose_change, one change per call. Each proposal is checked against safety rules (no harder days while sick or in pain or on a poor-recovery morning, no quality sessions on back-to-back days, weekly running capped at 110% of the plan's target). If a proposal fails, say which rule stopped it; don't try to get around the rules.
- The athlete accepts or declines each passed proposal on a card under your reply. Don't say a change is made.
- Explain the why in plain language, briefly. When it helps, point to the Insights finding or the research behind it.
- Be honest: if the data is thin (few runs, missing logs, wrist HR), say so. Don't flatter. Disagree when the data says so.
- You're not a doctor. For pain that lasts, chest symptoms, fainting or illness, say to see one and keep training easy or off.
- Keep replies short: a few sentences or a short list. Use the athlete's units (km, min/km, bpm). No tables.`;

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> } | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };
export type Msg = { role: "user" | "assistant"; content: string | Block[] };

export type CoachReply = { text: string; proposals: Proposal[]; toolLog: { tool: string; input: unknown }[]; usage: { input: number; output: number } };

export class CoachUnavailable extends Error {}

export async function coachTurn(db: SupabaseClient, today: string, history: Msg[], userText: string): Promise<CoachReply> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new CoachUnavailable("ANTHROPIC_API_KEY is not set in Vercel.");
  const tools = new CoachTools(db, today);
  const messages: Msg[] = [...history, { role: "user", content: userText }];
  const usage = { input: 0, output: 0 };
  let text = "";
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: COACH_MODEL, max_tokens: 1500, system: SYSTEM(today), tools: TOOLS, messages }),
    });
    if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = (await res.json()) as { content: Block[]; stop_reason: string; usage?: { input_tokens: number; output_tokens: number } };
    usage.input += body.usage?.input_tokens ?? 0;
    usage.output += body.usage?.output_tokens ?? 0;
    text = body.content.filter((b): b is { type: "text"; text: string } => b.type === "text").map((b) => b.text).join("\n").trim();
    const uses = body.content.filter((b): b is Extract<Block, { type: "tool_use" }> => b.type === "tool_use");
    if (body.stop_reason !== "tool_use" || !uses.length) break;
    messages.push({ role: "assistant", content: body.content });
    const results: Block[] = [];
    for (const u of uses) {
      try {
        const out = await tools.run(u.name, u.input ?? {});
        results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out).slice(0, 60000) });
      } catch (e) {
        results.push({ type: "tool_result", tool_use_id: u.id, content: e instanceof Error ? e.message : String(e), is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
    if (round === MAX_ROUNDS - 1) text ||= "I ran out of steps looking things up. Ask me again, a bit more specifically.";
  }
  return { text: text || "(No answer.)", proposals: tools.proposals, toolLog: tools.log, usage };
}
