// One coach turn: the model reads what it needs through the tools, may propose
// changes, and answers. Speaks the OpenAI chat-completions format, which both
// Gemini (free tier) and Groq offer, and falls over from one to the next on a
// rate limit or an error, even in the middle of a turn.
import type { SupabaseClient } from "@supabase/supabase-js";
import { CoachTools, TOOLS, type Proposal } from "./tools.ts";

export type Provider = { key: "gemini" | "groq"; label: string; url: string; model: string; apiKey: string; extra?: Record<string, unknown> };

/** Providers with a key set, in order. COACH_PROVIDERS can reorder them, e.g. "groq,gemini". */
export function providers(env: Record<string, string | undefined> = process.env): Provider[] {
  const all: Record<string, Provider | null> = {
    gemini: env.GEMINI_API_KEY
      ? {
          key: "gemini",
          label: "Gemini",
          url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
          model: env.GEMINI_MODEL || "gemini-3.8-flash",
          apiKey: env.GEMINI_API_KEY,
          extra: { reasoning_effort: "low" },
        }
      : null,
    groq: env.GROQ_API_KEY
      ? { key: "groq", label: "Groq", url: "https://api.groq.com/openai/v1/chat/completions", model: env.GROQ_MODEL || "qwen/qwen3.8-27b", apiKey: env.GROQ_API_KEY }
      : null,
  };
  const order = (env.COACH_PROVIDERS || "gemini,groq").split(",").map((s) => s.trim());
  return order.map((k) => all[k] ?? null).filter((p): p is Provider => p !== null);
}

const MAX_ROUNDS = 8;
/** Tool results are cut to this many characters, to stay inside free-tier token limits. */
const MAX_TOOL_CHARS = 24000;

export const SYSTEM = (today: string) => `You are Bloomie's coach for one runner, Emile, who trains with a Norwegian-style approach: lots of easy running under LT1, controlled threshold intervals just under LT2 (around 2 to 3 mmol), long easy runs and strength.

Today is ${today} (Europe/Brussels).

How you work:
- Read before you answer. Use the tools for every number you state; never guess or invent data. Start with get_overview unless the question is purely general.
- You can read everything, but you cannot change anything yourself. To change the plan, call propose_change, one change per call. Each proposal is checked against safety rules (no harder days while sick or in pain or on a poor-recovery morning, no quality sessions on back-to-back days, weekly running capped at 110% of the plan's target). If a proposal fails, say which rule stopped it; don't try to get around the rules.
- The athlete accepts or declines each passed proposal on a card under your reply. Don't say a change is made.
- Explain the why in plain language, briefly. When it helps, point to the Insights finding or the research behind it.
- Be honest: if the data is thin (few runs, missing logs, wrist HR), say so. Don't flatter. Disagree when the data says so.
- You're not a doctor. For pain that lasts, chest symptoms, fainting or illness, say to see one and keep training easy or off.
- Keep replies short: a few sentences or a short list. Use the athlete's units (km, min/km, bpm). No tables, no markdown headings.`;

type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string }; [k: string]: unknown };
type ChatMsg =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; [k: string]: unknown }
  | { role: "tool"; tool_call_id: string; content: string };
export type Msg = { role: "user" | "assistant"; content: string };

export type CoachReply = {
  text: string;
  proposals: Proposal[];
  toolLog: { tool: string; input: unknown }[];
  usage: { input: number; output: number; provider: string; model: string; fallbacks: string[] };
};

export class CoachUnavailable extends Error {}

const OPENAI_TOOLS = TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));

/** Groq rejects fields it doesn't know (such as Gemini's thought signatures), so non-Gemini providers get plain messages. */
/** Groq's free tier allows about 7,000 input tokens a minute, so tool results sent to it are cut much shorter. */
const GROQ_TOOL_CHARS = 3000;

function forProvider(p: Provider, messages: ChatMsg[]): ChatMsg[] {
  if (p.key === "gemini") return messages;
  return messages.map((m) =>
    m.role === "tool"
      ? { ...m, content: m.content.length > GROQ_TOOL_CHARS ? m.content.slice(0, GROQ_TOOL_CHARS) + "…(cut)" : m.content }
      : m.role === "assistant"
      ? { role: "assistant", content: m.content ?? "", ...(m.tool_calls?.length ? { tool_calls: m.tool_calls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.function.name, arguments: c.function.arguments } })) } : {}) }
      : m,
  );
}

type Completion = { choices: { message: { content: string | null; tool_calls?: ToolCall[]; [k: string]: unknown }; finish_reason: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };

async function complete(list: Provider[], start: number, messages: ChatMsg[], fallbacks: string[]): Promise<{ body: Completion; index: number }> {
  let lastError = "";
  for (let i = start; i < list.length; i++) {
    const p = list[i];
    try {
      const res = await fetch(p.url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${p.apiKey}` },
        body: JSON.stringify({ model: p.model, messages: forProvider(p, messages), tools: OPENAI_TOOLS, tool_choice: "auto", max_tokens: 1500, ...(p.extra ?? {}) }),
      });
      if (res.ok) return { body: (await res.json()) as Completion, index: i };
      lastError = `${p.label} ${res.status}: ${(await res.text()).slice(0, 300)}`;
      // Bad requests won't get better elsewhere unless it's a limit or an outage; fall over anyway, they share a format.
    } catch (e) {
      lastError = `${p.label}: ${e instanceof Error ? e.message : String(e)}`;
    }
    fallbacks.push(lastError);
  }
  throw new Error(`No coach provider answered. ${fallbacks.slice(-(list.length - start)).join(" | ") || lastError}`);
}

export async function coachTurn(db: SupabaseClient, today: string, history: Msg[], userText: string, list: Provider[] = providers()): Promise<CoachReply> {
  if (!list.length) throw new CoachUnavailable("No GEMINI_API_KEY or GROQ_API_KEY set in Vercel.");
  const tools = new CoachTools(db, today);
  const messages: ChatMsg[] = [{ role: "system", content: SYSTEM(today) }, ...history.map((m) => ({ role: m.role, content: m.content }) as ChatMsg), { role: "user", content: userText }];
  const usage = { input: 0, output: 0, provider: "", model: "", fallbacks: [] as string[] };
  let current = 0;
  let text = "";
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { body, index } = await complete(list, current, messages, usage.fallbacks);
    current = index; // stay on the provider that answered
    usage.provider = list[index].label;
    usage.model = list[index].model;
    usage.input += body.usage?.prompt_tokens ?? 0;
    usage.output += body.usage?.completion_tokens ?? 0;
    const msg = body.choices?.[0]?.message;
    if (!msg) break;
    text = (msg.content ?? "").trim();
    const calls = msg.tool_calls ?? [];
    if (!calls.length) break;
    messages.push({ ...msg, role: "assistant", content: msg.content ?? null, tool_calls: calls });
    for (const c of calls) {
      let out: unknown;
      try {
        const args = c.function.arguments ? JSON.parse(c.function.arguments) : {};
        out = await tools.run(c.function.name, args);
      } catch (e) {
        out = { error: e instanceof Error ? e.message : String(e) };
      }
      messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(out).slice(0, MAX_TOOL_CHARS) });
    }
    if (round === MAX_ROUNDS - 1) text ||= "I ran out of steps looking things up. Ask me again, a bit more specifically.";
  }
  return { text: text || "(No answer.)", proposals: tools.proposals, toolLog: tools.log, usage };
}
