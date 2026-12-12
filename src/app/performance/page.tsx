import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { PerformanceView, type Estimate, type Lactate } from "@/components/PerformanceView.tsx";
import type { LoadRow } from "@/engine/shared/analytics.ts";

export const dynamic = "force-dynamic";

export default async function PerformancePage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { range } = await searchParams;
  const db = await createClient();
  const load: LoadRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from("daily_load").select("date, tss, ctl, atl, tsb").order("date").range(from, from + 999);
    load.push(...((data ?? []) as LoadRow[]));
    if (!data || data.length < 1000) break;
  }
  const [est, lac] = await Promise.all([
    db.from("threshold_estimates").select("date, quality, lt2_mps, lt1_mps, lthr, lt1_hr, hr_at_12kmh").order("date"),
    db.from("lactate_readings").select("measured_at, mmol, pace_s_per_km, hr, activity_id").order("measured_at", { ascending: false }).limit(200),
  ]);
  return (
    <PerformanceView
      range={range ?? "365"}
      today={todayIso(TIME_ZONE)}
      load={load}
      estimates={(est.data ?? []) as Estimate[]}
      lactate={(lac.data ?? []) as Lactate[]}
    />
  );
}
