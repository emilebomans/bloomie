// Daily request counts per model and Claude's spending this month, so the chain
// can skip a provider that is used up and the chat can say so plainly.
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_DAILY, type ProviderKey } from "../../engine/coach/budget.ts";
import { monthlyCap } from "../../engine/coach/claude.ts";

export function limits(env: Record<string, string | undefined> = process.env): Record<ProviderKey, number> {
  const n = (v: string | undefined, d: number) => (v && Number(v) > 0 ? Number(v) : d);
  return { claude: n(env.CLAUDE_DAILY_REQUESTS, DEFAULT_DAILY.claude), gemini: n(env.GEMINI_DAILY_REQUESTS, DEFAULT_DAILY.gemini), cloudflare: n(env.CLOUDFLARE_DAILY_REQUESTS, DEFAULT_DAILY.cloudflare), groq: n(env.GROQ_DAILY_REQUESTS, DEFAULT_DAILY.groq) };
}

export async function usageToday(db: SupabaseClient, day: string): Promise<Record<string, number>> {
  const { data } = await db.from("provider_usage").select("provider, requests").eq("day", day);
  return Object.fromEntries(((data ?? []) as { provider: string; requests: number }[]).map((r) => [r.provider, Number(r.requests)]));
}

export type Spend = { spent: number; cap: number };

/** Claude's cost since the 1st of the month. Throws if it can't be read: without it the cap can't hold, so Claude is skipped. */
export async function claudeSpend(db: SupabaseClient, day: string): Promise<Spend> {
  const { data, error } = await db.from("provider_usage").select("cost_usd").eq("provider", "claude").gte("day", `${day.slice(0, 7)}-01`).lte("day", day);
  if (error) throw new Error(error.message);
  return { spent: ((data ?? []) as { cost_usd: number }[]).reduce((s, r) => s + Number(r.cost_usd), 0), cap: monthlyCap(process.env.CLAUDE_MONTHLY_BUDGET_USD) };
}

export async function recordUsage(db: SupabaseClient, day: string, provider: string, tokens: number, userId?: string, cost = 0): Promise<void> {
  const { error } = await db.rpc("add_provider_usage", { p_user: userId ?? null, p_day: day, p_provider: provider, p_tokens: Math.round(tokens), p_cost: cost });
  if (error) throw new Error(error.message);
}

/** What a turn or a job may still use. `spend` is null when it couldn't be read. */
export type Gate = { db: SupabaseClient; day: string; used: Record<string, number>; spend: Spend | null; userId?: string };

export async function openGate(db: SupabaseClient, day: string, userId?: string): Promise<Gate> {
  const [used, spend] = await Promise.all([usageToday(db, day).catch(() => ({})), claudeSpend(db, day).catch(() => null)]);
  return { db, day, used, spend, userId };
}

/** Why Claude can't be used now, or null when it can. */
export function claudeBlocked(g: Gate): string | null {
  if (!g.spend) return "Claude skipped: this month's spending couldn't be read";
  return g.spend.spent >= g.spend.cap ? `Claude's monthly budget is used ($${g.spend.spent.toFixed(2)} of $${g.spend.cap.toFixed(2)})` : null;
}

/** Counts one call. If a Claude call can't be saved, Claude stops for the rest of the turn, since the cap would no longer hold. */
export async function count(g: Gate, provider: ProviderKey, tokens: number, cost = 0): Promise<void> {
  g.used[provider] = (g.used[provider] ?? 0) + 1;
  if (g.spend) g.spend.spent += cost;
  await recordUsage(g.db, g.day, provider, tokens, g.userId, cost).catch((e) => {
    console.error(`provider_usage: ${e instanceof Error ? e.message : String(e)}`);
    if (provider === "claude") g.spend = null;
  });
}
