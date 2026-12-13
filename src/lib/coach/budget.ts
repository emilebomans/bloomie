// Daily request counts per free model, so the chain can skip a provider that
// is used up and the chat can say so plainly.
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_DAILY, type ProviderKey } from "../../engine/coach/budget.ts";

export function limits(env: Record<string, string | undefined> = process.env): Record<ProviderKey, number> {
  const n = (v: string | undefined, d: number) => (v && Number(v) > 0 ? Number(v) : d);
  return { gemini: n(env.GEMINI_DAILY_REQUESTS, DEFAULT_DAILY.gemini), cloudflare: n(env.CLOUDFLARE_DAILY_REQUESTS, DEFAULT_DAILY.cloudflare), groq: n(env.GROQ_DAILY_REQUESTS, DEFAULT_DAILY.groq) };
}

export async function usageToday(db: SupabaseClient, day: string): Promise<Record<string, number>> {
  const { data } = await db.from("provider_usage").select("provider, requests").eq("day", day);
  return Object.fromEntries(((data ?? []) as { provider: string; requests: number }[]).map((r) => [r.provider, Number(r.requests)]));
}

export async function recordUsage(db: SupabaseClient, day: string, provider: string, tokens: number, userId?: string): Promise<void> {
  const { data } = await db.from("provider_usage").select("requests, tokens").eq("day", day).eq("provider", provider).maybeSingle();
  const cur = (data as { requests: number; tokens: number } | null) ?? { requests: 0, tokens: 0 };
  await db.from("provider_usage").upsert({ ...(userId ? { user_id: userId } : {}), day, provider, requests: Number(cur.requests) + 1, tokens: Number(cur.tokens) + tokens }, { onConflict: "user_id,day,provider" });
}
