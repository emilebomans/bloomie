import { formPoints } from "@/lib/data/dynamics.ts";
import { formByMonth, imbalance } from "@/engine/analysis/dynamics.ts";
import { EasyAuditPanel } from "@/components/EasyAuditPanel.tsx";
import { loadEasyAudit } from "@/lib/data/easy-audit.ts";
import { RunningForm } from "@/components/RunningForm.tsx";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { PerformanceView, type Estimate, type Lactate, type Vo2Point } from "@/components/PerformanceView.tsx";
import type { LoadRow } from "@/engine/shared/analytics.ts";
import { selectAll } from "@/lib/data/load.ts";
import { sportFamily, type SportFamily } from "@/engine/shared/sports.ts";
import { FAMILIES } from "@/engine/load/series.ts";
import { speedAtVo2max, type RunBest } from "@/engine/metrics/sport-thresholds.ts";
import { levelHistory, loadLevels } from "@/lib/data/compiler.ts";
import { LevelsPanel } from "@/components/plan/LevelsPanel.tsx";
import { OffBikePanel } from "@/components/plan/OffBikePanel.tsx";
import { triContext } from "@/lib/data/tri.ts";
import { loadResponse } from "@/lib/data/response.ts";
import { ResponsePanel } from "@/components/ResponsePanel.tsx";

export const dynamic = "force-dynamic";

export default async function PerformancePage({ searchParams }: { searchParams: Promise<{ range?: string; sport?: string }> }) {
  const { range, sport } = await searchParams;
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const family = FAMILIES.includes(sport as SportFamily) ? (sport as SportFamily) : null;
  const load = family
    ? ((await selectAll(db, "daily_load_by_sport", "date, tss, ctl, atl, tsb", (q) => q.eq("family", family).order("date")).catch(() => [])) as LoadRow[])
    : ((await selectAll(db, "daily_load", "date, tss, ctl, atl, tsb", (q) => q.order("date"))) as LoadRow[]);
  const [est, lac, sports, vo2, runs] = await Promise.all([
    db.from("threshold_estimates").select("date, quality, lt2_mps, lt1_mps, lthr, lt1_hr, hr_at_12kmh").order("date"),
    db.from("lactate_readings").select("measured_at, mmol, pace_s_per_km, hr, activity_id").order("measured_at", { ascending: false }).limit(200),
    selectAll(db, "activities", "sport", (q) => q),
    db.from("vo2max_readings").select("date, sport, value").order("date"),
    db.from("activity_profiles").select("local_date, best").gte("local_date", addDays(today, -120)),
  ]);
  const [lv, lh, tri, resp, form, drifts, audit] = await Promise.all([
    loadLevels(db, today).catch(() => null),
    levelHistory(db).catch(() => []),
    triContext(db, today).catch(() => null),
    loadResponse(db).catch(() => null),
    formPoints(db, addDays(today, -730)).catch(() => []),
    db.from("activity_dynamics").select("drift").not("drift", "is", null).order("computed_at", { ascending: false }).limit(10),
    !family || family === "run" ? loadEasyAudit(db, today).catch(() => null) : null,
  ]);
  const driftRows = drifts.error ? [] : ((drifts.data ?? []) as { drift: { fatigue: boolean } }[]);
  const present = FAMILIES.filter((f) => (sports as { sport: string }[]).some((a) => sportFamily(a.sport) === f));
  const v = speedAtVo2max(((runs.data ?? []) as { local_date: string; best: RunBest["best"] }[]).map((r) => ({ date: r.local_date, best: r.best })), today);
  return (
    <PerformanceView
      part="performance"
      range={range ?? "365"}
      today={today}
      load={load}
      sport={family}
      sports={present}
      estimates={(est.data ?? []) as Estimate[]}
      lactate={(lac.data ?? []) as Lactate[]}
      vo2={(vo2.data ?? []) as Vo2Point[]}
      vVo2={v}
      levels={
        <>
          {lv ? <LevelsPanel levels={lv} history={lh} /> : null}
          {tri && (tri.bricks.length || family === "bike" || family === "run") ? <OffBikePanel bricks={tri.bricks} cost={tri.offBike} /> : null}
          {resp && (!family || family === "run") ? <ResponsePanel r={resp} /> : null}
          {audit ? <EasyAuditPanel a={audit} /> : null}
          {!family || family === "run" ? <RunningForm months={formByMonth(form)} balance={imbalance(form)} fatigueRuns={{ total: driftRows.length, tiring: driftRows.filter((d) => d.drift?.fatigue).length }} /> : null}
        </>
      }
    />
  );
}
