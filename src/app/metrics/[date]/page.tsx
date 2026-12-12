// One day's metrics: what Garmin measured, what you logged, and HRV in context.
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { MetricsView, type Health, type Log } from "@/components/MetricsView.tsx";
import { saveDailyLog } from "./actions.ts";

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
  return (
    <MetricsView
      date={date}
      today={todayIso(TIME_ZONE)}
      rows={(hist.data ?? []) as Health[]}
      log={(logRes.data ?? null) as Log | null}
      saved={Boolean(saved)}
      action={saveDailyLog}
    />
  );
}
