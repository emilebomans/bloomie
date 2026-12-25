// Budgets and tool-result caps for the coach. Claude is paid: its real limit
// is the monthly cap in claude.ts, and the daily count only stops a runaway loop.
//
// Each free provider has a daily request budget (from env, with defaults under the
// free tiers as of Dec 2026: Gemini Flash about 250 requests a day, Cloudflare
// Workers AI 10,000 neurons a day, Groq 1,000 requests a day). Groq's free tier
// also allows only about 6,000 tokens a minute, so it's used only for prompts
// under 4,000 tokens.

export type ProviderKey = "claude" | "gemini" | "cloudflare" | "groq";
export const DEFAULT_DAILY: Record<ProviderKey, number> = { claude: 400, gemini: 200, cloudflare: 80, groq: 400 };
export const GROQ_MAX_PROMPT_TOKENS = 4000;

/** About 4 characters a token for English and JSON. */
export const estimateTokens = (chars: number) => Math.ceil(chars / 4);

export function canUse(p: ProviderKey, used: Record<string, number>, limits: Record<ProviderKey, number>, promptChars: number): { ok: boolean; why: string | null } {
  if ((used[p] ?? 0) >= limits[p]) return { ok: false, why: `${p} daily budget used (${used[p]}/${limits[p]})` };
  if (p === "groq" && estimateTokens(promptChars) > GROQ_MAX_PROMPT_TOKENS) return { ok: false, why: `groq skipped: about ${estimateTokens(promptChars)} prompt tokens, over ${GROQ_MAX_PROMPT_TOKENS}` };
  return { ok: true, why: null };
}

export const TOOL_RESULT_CHARS = 2000;

/** Cuts a tool result to the cap; the rest is kept under an id the coach can page through with get_more. */
export function capResult(json: string, id: string, cap = TOOL_RESULT_CHARS): { content: string; rest: string | null; pages: number } {
  if (json.length <= cap) return { content: json, rest: null, pages: 1 };
  const pages = Math.ceil(json.length / (cap - 200));
  return { content: `${json.slice(0, cap - 200)}…[cut: page 1 of ${pages}. Call get_more with id "${id}" and page 2 for more.]`, rest: json, pages };
}

export function page(json: string, n: number, cap = TOOL_RESULT_CHARS): string {
  const size = cap - 200;
  const pages = Math.ceil(json.length / size);
  if (n < 1 || n > pages) return JSON.stringify({ error: `No page ${n}; there are ${pages}.` });
  const body = json.slice((n - 1) * size, n * size);
  return n < pages ? `${body}…[page ${n} of ${pages}; ask for page ${n + 1} for more.]` : `${body}[page ${n} of ${pages}, the end.]`;
}
