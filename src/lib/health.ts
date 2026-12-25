// Is Bloomie healthy? Which keys are set (never their values) and how the
// last sync went. Read by /api/health, the card on Today and Settings → System.
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkHealth, type Health, type SyncRun } from "../engine/state/health.ts";

export const REQUIRED_KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "GARMIN_PERSONAL_API_KEY", "CRON_SECRET", "BLOOMIE_USER_ID"] as const;
export const OPTIONAL_KEYS = ["ANTHROPIC_API_KEY", "INTERVALS_API_KEY", "GOOGLE_MAPS_API_KEY", "RESEND_API_KEY", "CALENDAR_FROM", "RESEND_WEBHOOK_SECRET", "GEMINI_API_KEY", "GROQ_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_AI_TOKEN", "GRAPHHOPPER_API_KEY"] as const;

export function keyStatus(): Record<string, boolean> {
  return Object.fromEntries([...REQUIRED_KEYS, ...OPTIONAL_KEYS].map((k) => [k, Boolean(process.env[k])]));
}

export async function systemHealth(db: SupabaseClient, now = new Date()): Promise<Health> {
  const { data } = await db.from("sync_runs").select("started_at, finished_at, ok, summary").order("started_at", { ascending: false }).limit(14);
  return checkHealth({ keys: keyStatus(), required: [...REQUIRED_KEYS], runs: (data ?? []) as SyncRun[], now, environment: process.env.VERCEL_ENV ?? "development" });
}
