// Claude's Messages API, translated to and from the chat-completions shape the
// coach loop uses, plus what a call costs. Pure: lib/ai/claude.ts does the call.
//
// The loop keeps one message list for every provider. An assistant message that
// came from Claude also carries its original content blocks in `claude`, so
// thinking blocks go back untouched while the tools run.

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string }; [k: string]: unknown };
export type ChatMsg =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; claude?: ClaudeBlock[]; extra_content?: unknown }
  | { role: "tool"; tool_call_id: string; content: string };

export type ClaudeBlock = { type: string; text?: string; id?: string; name?: string; input?: unknown; [k: string]: unknown };
export type ClaudeMsg = { role: "user" | "assistant"; content: ClaudeBlock[] };
export type ClaudeUsage = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null };
export type ClaudeResponse = { content: ClaudeBlock[]; stop_reason: string | null; usage?: ClaudeUsage };

export type Completion = {
  choices: { message: { content: string | null; tool_calls?: ToolCall[]; [k: string]: unknown }; finish_reason: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

function parseArgs(raw: string): unknown {
  try {
    const v: unknown = raw ? JSON.parse(raw) : {};
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** System text and messages for Claude. Tool results that follow each other go in one user message, as the API requires. */
export function toClaude(messages: ChatMsg[]): { system: string[]; messages: ClaudeMsg[] } {
  const system: string[] = [];
  const out: ClaudeMsg[] = [];
  const push = (role: ClaudeMsg["role"], blocks: ClaudeBlock[]) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last?.role === role) last.content.push(...blocks);
    else out.push({ role, content: [...blocks] });
  };
  for (const m of messages) {
    if (m.role === "system") system.push(m.content);
    else if (m.role === "tool") push("user", [{ type: "tool_result", tool_use_id: m.tool_call_id, content: m.content }]);
    else if (m.role === "user") push("user", m.content.trim() ? [{ type: "text", text: m.content }] : []);
    else if (m.claude) push("assistant", m.claude);
    else
      push("assistant", [
        ...(m.content?.trim() ? [{ type: "text", text: m.content }] : []),
        ...(m.tool_calls ?? []).map((c) => ({ type: "tool_use", id: c.id, name: c.function.name, input: parseArgs(c.function.arguments) })),
      ]);
  }
  return { system, messages: out };
}

/** Claude's answer in the shape the loop reads. Throws when it was cut off in the middle of a tool call. */
export function fromClaude(r: ClaudeResponse): Completion {
  const text = r.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
  const calls: ToolCall[] = r.content.filter((b) => b.type === "tool_use").map((b) => ({ id: String(b.id), type: "function", function: { name: String(b.name), arguments: JSON.stringify(b.input ?? {}) } }));
  if (r.stop_reason === "max_tokens" && (calls.length || !text)) throw new Error("the answer was cut off at the token limit");
  const refused = r.stop_reason === "refusal";
  return {
    choices: [
      {
        message: { content: refused ? text || "Claude declined to answer that. Try asking it another way." : text || null, ...(calls.length && !refused ? { tool_calls: calls } : {}), claude: r.content },
        finish_reason: r.stop_reason ?? "stop",
      },
    ],
    usage: { prompt_tokens: promptTokens(r.usage), completion_tokens: r.usage?.output_tokens ?? 0 },
  };
}

/**
 * The same conversation for a model that didn't make Claude's tool calls. Gemini
 * refuses calls without its own signature, so what Claude looked up becomes text.
 */
export function withoutClaude(messages: ChatMsg[]): ChatMsg[] {
  const names = new Map<string, string>();
  const out: ChatMsg[] = [];
  for (const m of messages) {
    if (m.role === "assistant" && m.claude) {
      for (const c of m.tool_calls ?? []) names.set(c.id, `${c.function.name}(${c.function.arguments})`);
      if (m.content?.trim()) out.push({ role: "assistant", content: m.content });
    } else if (m.role === "tool" && names.has(m.tool_call_id)) {
      out.push({ role: "user", content: `[Already done in this turn: ${names.get(m.tool_call_id)} returned]\n${m.content}` });
    } else out.push(m);
  }
  return out;
}

export const promptTokens = (u: ClaudeUsage | undefined) => (u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0);

type Price = { in: number; out: number; write: number; read: number };
/** US dollars per million tokens, platform.claude.com pricing, checked Dec 25, 2026. */
const PRICES: { prefix: string; price: Price; over100k?: Price }[] = [
  { prefix: "claude-haiku-5-5", price: { in: 0.1, out: 0.5, write: 0.125, read: 0.01 }, over100k: { in: 0.5, out: 2.5, write: 0.625, read: 0.05 } },
  { prefix: "claude-sonnet-5-6", price: { in: 2, out: 10, write: 2.5, read: 0.1 } },
  { prefix: "claude-opus-5-6", price: { in: 4, out: 20, write: 5, read: 0.2 } },
];
/** A model not in the list counts at a high price, so the cap errs on the safe side. */
const UNKNOWN: Price = { in: 10, out: 50, write: 12.5, read: 1 };

export function costUsd(model: string, u: ClaudeUsage | undefined): number {
  const row = PRICES.find((p) => model.startsWith(p.prefix));
  const p = row ? (row.over100k && promptTokens(u) > 100_000 ? row.over100k : row.price) : UNKNOWN;
  return ((u?.input_tokens ?? 0) * p.in + (u?.output_tokens ?? 0) * p.out + (u?.cache_creation_input_tokens ?? 0) * p.write + (u?.cache_read_input_tokens ?? 0) * p.read) / 1e6;
}

export const DEFAULT_MONTHLY_USD = 10;
/** The month's cap in dollars. 0 switches Claude off; anything unreadable means the default. */
export function monthlyCap(raw: string | undefined): number {
  const n = raw === undefined || raw.trim() === "" ? NaN : Number(raw.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_MONTHLY_USD;
}
