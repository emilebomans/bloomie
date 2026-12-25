// One day's metrics: what Garmin measured, what you logged, and HRV in context.
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { MetricsView, type Health, type Log } from "@/components/MetricsView.tsx";
import { saveDailyLog } from "./actions.ts";
import { HealthTrends, type TrendRow } from "@/components/HealthTrends.tsx";
import { sleepRespDelta } from "@/engine/metrics/health-ext.ts";
import { num } from "@/engine/shared/format.ts";

export const dynamic = "force-dynamic";

export default async function MetricsDay({ params, searchParams }: { params: Promise<{ date: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { date } = await params;
  const { saved } = await searchParams;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const db = await createClient();
  const [hist, logRes] = await Promise.all([
    db.from("daily_health").select("date, hrv_ms, hrv_weekly_ms, resting_hr, sleep_h, sleep_score, stress_avg, raw").gte("date", addDays(date, -89)).lte("date", date).order("date"),
    db.from("daily_log").select("sleep_quality, fatigue, soreness, stress, mood, work_load, weight_kg, illness, pain, notes").eq("date", date).maybeSingle(),
  ]);
  // Sprint 17 columns, read apart so the page still works before migration 0016.
  const ext = await db
    .from("daily_health")
    .select("date, steps, floors, active_kcal, im_moderate, im_vigorous, bb_charged, bb_max, bb_min, deep_s, light_s, rem_s, awake_s, nap_s, resp_sleep, resp_avg, resting_hr")
    .gte("date", addDays(date, -89))
    .lte("date", date)
    .order("date");
  const trend = ext.error ? [] : ((ext.data ?? []) as Record<string, unknown>[]).map((r) => {
    const o: Record<string, unknown> = { date: String(r.date) };
    for (const [k, v] of Object.entries(r)) if (k !== "date") o[k] = num(v);
    return o as TrendRow & { floors: number | null; nap_s: number | null; resp_avg: number | null };
  });
  const day = trend.find((r) => r.date === date) ?? null;
  const resp = sleepRespDelta(trend, date);
  return (
    <MetricsView
      date={date}
      today={todayIso(TIME_ZONE)}
      rows={(hist.data ?? []) as Health[]}
      log={(logRes.data ?? null) as Log | null}
      saved={Boolean(saved)}
      action={saveDailyLog}
      ext={day ? { ...day, respBaseline: resp.baseline, respDelta: resp.delta } : null}
      trends={trend.length ? <HealthTrends rows={trend} /> : null}
    />
  );
}
