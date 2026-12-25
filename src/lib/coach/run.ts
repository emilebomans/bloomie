// One coach turn: the model reads what it needs through the tools, may propose
// changes, and answers. Claude comes first, inside its monthly budget; the free
// models (Gemini, Cloudflare, Groq) take over on a limit or an error, even in
// the middle of a turn. The loop speaks the chat-completions format; Claude's
// own format is translated in engine/coach/claude.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { CoachTools, TOOLS, type Proposal } from "./tools.ts";
import { canUse, capResult, estimateTokens, type ProviderKey } from "../../engine/coach/budget.ts";
import { withoutClaude, type ChatMsg, type Completion } from "../../engine/coach/claude.ts";
import { callClaude, ClaudeError, COACH_MODEL, FAST_MODEL } from "../ai/claude.ts";
import { claudeBlocked, count, limits, openGate, type Gate } from "./budget.ts";
import { coachContext } from "./context.ts";

export type Provider = { key: ProviderKey; label: string; url: string; model: string; apiKey: string; extra?: Record<string, unknown> };

/**
 * Providers with a key set, in order: Claude, Gemini, Cloudflare Workers AI,
 * Groq. COACH_PROVIDERS can reorder them or leave some out, e.g. "claude" alone.
 * "fast" is for short routine texts and uses Claude's cheapest model.
 */
export function providers(env: Record<string, string | undefined> = process.env, task: "coach" | "fast" = "coach"): Provider[] {
  const all: Record<string, Provider | null> = {
    claude: env.ANTHROPIC_API_KEY
      ? { key: "claude", label: "Claude", url: "https://api.anthropic.com/v1/messages", model: task === "coach" ? env.CLAUDE_COACH_MODEL || COACH_MODEL : env.CLAUDE_FAST_MODEL || FAST_MODEL, apiKey: env.ANTHROPIC_API_KEY }
      : null,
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
    cloudflare:
      env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_AI_TOKEN
        ? { key: "cloudflare", label: "Cloudflare Workers AI", url: `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`, model: env.CLOUDFLARE_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast", apiKey: env.CLOUDFLARE_AI_TOKEN }
        : null,
    groq: env.GROQ_API_KEY
      ? { key: "groq", label: "Groq", url: "https://api.groq.com/openai/v1/chat/completions", model: env.GROQ_MODEL || "qwen/qwen3.8-27b", apiKey: env.GROQ_API_KEY }
      : null,
  };
  const order = (env.COACH_PROVIDERS || "claude,gemini,cloudflare,groq").split(",").map((s) => s.trim());
  return order.map((k) => all[k] ?? null).filter((p): p is Provider => p !== null);
}

const MAX_ROUNDS = 8;
/** The part that never changes, so Claude can cache it. */
export const RULES = `You are Bloomie's coach for one runner, Emile, who trains with a Norwegian-style approach: lots of easy running under LT1, controlled threshold intervals just under LT2 (around 2 to 3 mmol), long easy runs and strength.

How you work:
- The snapshot below is current; use it first. Use the tools for every other number you state; never guess or invent data. Tool results are cut at 2,000 characters; call get_more with the id it gives for the rest.
- You can read everything, but you cannot change anything yourself. To change the plan, call propose_change, one change per call. Each proposal is checked against safety rules (no harder days while sick or in pain or on a poor-recovery morning, no quality sessions on back-to-back days, weekly running capped at 110% of the plan's target). If a proposal fails, say which rule stopped it; don't try to get around the rules.
- The athlete accepts or declines each passed proposal on a card under your reply. Don't say a change is made.
- Explain the why in plain language, briefly. When it helps, point to the Insights finding or the research behind it.
- Be honest: if the data is thin (few runs, missing logs, wrist HR), say so. Don't flatter.
- Reality check: disagree plainly when the data says so. A goal time well beyond the race prediction, a weekly volume jump over 10%, racing hard while form is under −25, or training through logged illness: say it isn't realistic or safe, give the number that shows it, and offer what is. Never agree just to please.
- Travel, illness or a heavy work week: call propose_week_change with the dates and what's missing; the whole week is rebuilt by the plan compiler and shown as one card.
- When the athlete states something lasting about themselves (a day they can't train, a preference, an injury history, a goal), call remember_fact. It only creates a "Remember this?" card; nothing is stored until they confirm.
- You're not a doctor. For pain that lasts, chest symptoms, fainting or illness, say to see one and keep training easy or off.
- Keep replies short: a few sentences or a short list. Use the athlete's units (km, min/km, bpm). No tables, no markdown headings.`;
/** The part that changes: the date and today's snapshot. */
export const situation = (today: string, context = "") => `Today is ${today} (Europe/Brussels).\n\n${context}`;

export type Msg = { role: "user" | "assistant"; content: string };

export type CoachReply = {
  text: string;
  proposals: Proposal[];
  toolLog: { tool: string; input: unknown }[];
  usage: { input: number; output: number; provider: string; model: string; fallbacks: string[]; costUsd: number };
};

export class CoachUnavailable extends Error {}
/** Every provider is used up or failed: the message says which and why, in plain words. */
export class CoachOutOfBudget extends Error {}

const OPENAI_TOOLS = TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));

/** Groq rejects fields it doesn't know (such as Gemini's thought signatures), so non-Gemini providers get plain messages. */
/** Groq's free tier allows about 7,000 input tokens a minute, so tool results sent to it are cut much shorter. */
const GROQ_TOOL_CHARS = 3000;

function forProvider(p: Provider, all: ChatMsg[]): ChatMsg[] {
  // One system message, and nothing in Claude's own format.
  const system = all.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const messages: ChatMsg[] = [{ role: "system", content: system }, ...withoutClaude(all.filter((m) => m.role !== "system"))];
  if (p.key === "gemini") return messages;
  return messages.map((m) =>
    m.role === "tool"
      ? { ...m, content: m.content.length > GROQ_TOOL_CHARS ? m.content.slice(0, GROQ_TOOL_CHARS) + "…(cut)" : m.content }
      : m.role === "assistant"
      ? { role: "assistant", content: m.content ?? "", ...(m.tool_calls?.length ? { tool_calls: m.tool_calls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.function.name, arguments: c.function.arguments } })) } : {}) }
      : m,
  );
}

async function complete(list: Provider[], start: number, messages: ChatMsg[], fallbacks: string[], gate: Gate): Promise<{ body: Completion; index: number; cost: number }> {
  let lastError = "";
  const skipped: string[] = [];
  const chars = JSON.stringify(messages).length;
  for (let i = start; i < list.length; i++) {
    const p = list[i];
    const ok = canUse(p.key, gate.used, limits(), chars);
    const why = ok.ok ? (p.key === "claude" ? claudeBlocked(gate) : null) : ok.why;
    if (why) {
      skipped.push(why);
      continue;
    }
    if (p.key === "claude") {
      try {
        const { body, cost } = await callClaude({ apiKey: p.apiKey, model: p.model, messages, tools: TOOLS });
        await count(gate, "claude", (body.usage?.prompt_tokens ?? 0) + (body.usage?.completion_tokens ?? 0), cost);
        return { body, index: i, cost };
      } catch (e) {
        if (e instanceof ClaudeError && e.cost) await count(gate, "claude", 0, e.cost);
        lastError = `Claude ${e instanceof Error ? e.message : String(e)}`;
        fallbacks.push(lastError);
        continue;
      }
    }
    try {
      const res = await fetch(p.url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${p.apiKey}` },
        body: JSON.stringify({ model: p.model, messages: forProvider(p, messages), tools: OPENAI_TOOLS, tool_choice: "auto", max_tokens: 1500, ...(p.extra ?? {}) }),
      });
      if (res.ok) {
        const body = (await res.json()) as Completion;
        await count(gate, p.key, (body.usage?.prompt_tokens ?? estimateTokens(chars)) + (body.usage?.completion_tokens ?? 0));
        return { body, index: i, cost: 0 };
      }
      lastError = `${p.label} ${res.status}: ${(await res.text()).slice(0, 300)}`;
      // Bad requests won't get better elsewhere unless it's a limit or an outage; fall over anyway, they share a format.
    } catch (e) {
      lastError = `${p.label}: ${e instanceof Error ? e.message : String(e)}`;
    }
    fallbacks.push(lastError);
  }
  if (skipped.length && !lastError) throw new CoachOutOfBudget(`No model is available now: ${skipped.join("; ")}. Daily budgets reset tomorrow, Claude's on the 1st.`);
  throw new Error(`No coach provider answered. ${[...skipped, ...fallbacks.slice(-(list.length - start))].join(" | ") || lastError}`);
}

export async function coachTurn(db: SupabaseClient, today: string, history: Msg[], userText: string, list: Provider[] = providers(), userId?: string): Promise<CoachReply> {
  if (!list.length) throw new CoachUnavailable("No ANTHROPIC_API_KEY, GEMINI_API_KEY or GROQ_API_KEY set.");
  const tools = new CoachTools(db, today);
  const [context, gate] = await Promise.all([coachContext(db, today).catch(() => ""), openGate(db, today, userId)]);
  const messages: ChatMsg[] = [{ role: "system", content: RULES }, { role: "system", content: situation(today, context) }, ...history.map((m) => ({ role: m.role, content: m.content }) as ChatMsg), { role: "user", content: userText }];
  const usage = { input: 0, output: 0, provider: "", model: "", fallbacks: [] as string[], costUsd: 0 };
  let current = 0;
  let text = "";
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { body, index, cost } = await complete(list, current, messages, usage.fallbacks, gate);
    current = index; // stay on the provider that answered
    usage.costUsd += cost;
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
      const capped = capResult(typeof out === "string" ? out : JSON.stringify(out), `r${tools.log.length}`);
      if (capped.rest) tools.keep(`r${tools.log.length}`, capped.rest);
      messages.push({ role: "tool", tool_call_id: c.id, content: capped.content });
    }
    if (round === MAX_ROUNDS - 1) text ||= "I ran out of steps looking things up. Ask me again, a bit more specifically.";
  }
  return { text: text || "(No answer.)", proposals: tools.proposals, toolLog: tools.log, usage };
}
