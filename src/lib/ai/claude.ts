// The call to Claude's Messages API. The key is ANTHROPIC_API_KEY, server only.
import { costUsd, fromClaude, toClaude, type ChatMsg, type ClaudeResponse, type Completion } from "../../engine/coach/claude.ts";

const BASE = "https://api.anthropic.com/v1";
const VERSION = "2023-06-01";
/** Thinking counts toward this, so it is well above the length of a reply. */
const MAX_TOKENS = 8000;

export const COACH_MODEL = "claude-sonnet-5-6";
export const FAST_MODEL = "claude-haiku-5-5";

export type Tool = { name: string; description: string; input_schema: unknown };
export type Effort = "low" | "medium" | "high";

const headers = (apiKey: string) => ({ "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": VERSION });

async function errorText(res: Response): Promise<string> {
  const raw = await res.text();
  try {
    return (JSON.parse(raw) as { error?: { message?: string } }).error?.message ?? raw.slice(0, 300);
  } catch {
    return raw.slice(0, 300);
  }
}

export async function callClaude(x: { apiKey: string; model: string; messages: ChatMsg[]; tools?: readonly Tool[]; effort?: Effort; timeoutMs?: number }): Promise<{ body: Completion; cost: number }> {
  const { system, messages } = toClaude(x.messages);
  const payload = JSON.stringify({
    model: x.model,
    max_tokens: MAX_TOKENS,
    // The first system part never changes, so it and the tools are cached on
    // their own; the top-level setting caches the growing conversation.
    cache_control: { type: "ephemeral" },
    system: system.map((text, i) => ({ type: "text", text, ...(i === 0 ? { cache_control: { type: "ephemeral" } } : {}) })),
    messages,
    ...(x.tools?.length ? { tools: x.tools } : {}),
    output_config: { effort: x.effort ?? "medium" },
  });
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${BASE}/messages`, { method: "POST", headers: headers(x.apiKey), body: payload, signal: AbortSignal.timeout(x.timeoutMs ?? 90_000) });
    } catch (e) {
      // A call we stopped waiting for may still be billed: count the most it can cost.
      const timedOut = e instanceof Error && e.name === "TimeoutError";
      throw new ClaudeError(timedOut ? "took too long to answer" : e instanceof Error ? e.message : String(e), timedOut ? costUsd(x.model, { cache_creation_input_tokens: Math.ceil(payload.length / 3), output_tokens: MAX_TOKENS }) : 0);
    }
    if (res.ok) {
      const r = (await res.json()) as ClaudeResponse;
      const cost = costUsd(x.model, r.usage);
      try {
        return { body: fromClaude(r), cost };
      } catch (e) {
        throw new ClaudeError(e instanceof Error ? e.message : String(e), cost);
      }
    }
    // Busy: once more after a second, then the next model takes over.
    if (attempt === 1 && (res.status === 529 || res.status >= 500)) {
      await res.body?.cancel();
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }
    throw new ClaudeError(`${res.status}: ${await errorText(res)}`, 0);
  }
}

/** Carries what the failed call still cost, so the cap counts it. */
export class ClaudeError extends Error {
  cost: number;
  constructor(message: string, cost: number) {
    super(message);
    this.cost = cost;
  }
}

/** Checks the key and that it may use a model. Reads a model's details: no tokens, no cost. */
export async function checkClaude(apiKey: string, model: string): Promise<void> {
  const res = await fetch(`${BASE}/models/${encodeURIComponent(model)}`, { headers: headers(apiKey), signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status}: ${await errorText(res)}`);
}
