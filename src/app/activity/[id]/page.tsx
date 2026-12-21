// One workout: summary, stats, intervals rep by rep, Analyze charts, laps,
// strength sets and the post-workout log.
import { dynamicsForPage } from "@/lib/data/dynamics.ts";
import { FormPanel } from "@/components/analysis/FormPanel.tsx";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { toStream } from "@/lib/stream.ts";
import { hrBands, latestZones } from "@/lib/data/zones.ts";
import { ActivityView, type Activity, type Lap, type Log } from "@/components/ActivityView.tsx";
import { copyLastSets, saveRpe, saveStrengthSets, saveWorkoutLog } from "./actions.ts";
import { loadEfforts } from "@/lib/data/peaks.ts";
import { DISTANCE_PEAKS, DURATION_PEAKS, medalsFor } from "@/engine/shared/analytics.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { planZones } from "@/lib/data/plan.ts";
import { explainLoad } from "@/lib/data/load.ts";
import { LoadMethodPanel } from "@/components/LoadMethod.tsx";
import { analysisFor, factsFor, loadFit, plannedFor, strengthHistory, strengthSetsFor, summaryFor, type ActRow } from "@/lib/data/analysis.ts";
import { providers } from "@/lib/coach/run.ts";
import { sportFamily } from "@/engine/shared/sports.ts";
import { AnalysisSections, SummaryCard } from "@/components/analysis/ActivityAnalysis.tsx";
import { StrengthPanel } from "@/components/analysis/StrengthPanel.tsx";
import { COMMON_EXERCISES } from "@/engine/analysis/strength.ts";
import { ManualPanel } from "@/components/ManualPanel.tsx";
import { deleteManualWorkout, updateManualWorkout } from "@/app/calendar/actions.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export default async function ActivityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  const { id } = await params;
  const { saved, error } = await searchParams;
  const db = await createClient();
  const { data } = await db
    .from("activities")
    .select(
      "id, local_date, start_time, name, sport, duration_s, moving_s, distance_m, avg_hr, max_hr, avg_speed_mps, gap_speed_mps, elevation_gain_m, tss, tss_method, fit_path, calories:raw->>calories, power:raw->>avgPower, elev_loss:raw->>elevationLoss, cadence:raw->>averageRunningCadenceInStepsPerMinute, source",
    )
    .eq("id", Number(id))
    .maybeSingle();
  const a = data as Activity | null;
  if (!a) notFound();
  const fam = sportFamily(a.sport);

  const [lapsRes, logRes, lacRes, shoesRes, zones, fit, efforts, planned] = await Promise.all([
    db.from("laps").select("lap_index, duration_s, distance_m, avg_hr, max_hr, avg_speed_mps, intensity").eq("activity_id", a.id).order("lap_index"),
    db.from("workout_logs").select("feel, rpe, comments, private_notes, tags, shoe_id").eq("activity_id", a.id).maybeSingle(),
    db.from("lactate_readings").select("lap_index, mmol").eq("activity_id", a.id),
    db.from("shoes").select("id, name, retired").order("created_at"),
    latestZones(db),
    loadFit(db, a.fit_path),
    loadEfforts(db),
    plannedFor(db, a),
  ]);
  const stream = fit ? toStream(fit.records) : null;
  const medals = medalsFor(a.id, efforts, [...DISTANCE_PEAKS, ...DURATION_PEAKS], todayIso(TIME_ZONE));

  const { data: me } = await db.auth.getUser();
  const row = a as unknown as ActRow;
  const [load, analysis, strength, dyn] = await Promise.all([
    me.user ? explainLoad(db, me.user.id, a.id).catch(() => null) : null,
    analysisFor(db, row, fit, planned, zones).catch(() => null),
    fam === "strength" ? strengthSetsFor(db, a.id, fit) : null,
    fam === "strength" ? null : dynamicsForPage(db, a.id, fit).catch(() => null),
  ]);
  const { input, sheet } = await factsFor(db, row, { analysis, sets: strength?.sets ?? null, planned, medals: medals.map((m) => `${m.category}, ${m.window.toLowerCase()}`) });
  const summary = await summaryFor(db, a.id, input, sheet);
  const log = (logRes.data ?? null) as Log | null;

  let strengthPanel: React.ReactNode = null;
  if (strength) {
    const [hist, ex] = await Promise.all([strengthHistory(db), db.from("exercises").select("name")]);
    const names = [...new Set([...((ex.data ?? []) as { name: string }[]).map((e) => e.name), ...COMMON_EXERCISES.map((e) => e.name)])];
    strengthPanel = (
      <StrengthPanel
        activityId={a.id}
        sets={strength.sets}
        source={strength.source}
        history={hist}
        date={a.local_date}
        rpe={log?.rpe ?? null}
        suggestions={names}
        saved={saved === "sets"}
        actions={{ save: saveStrengthSets, copy: copyLastSets, rpe: saveRpe }}
      />
    );
  }

  return (
    <ActivityView
      a={a}
      laps={(lapsRes.data ?? []) as Lap[]}
      log={log}
      lactate={new Map(((lacRes.data ?? []) as { lap_index: number; mmol: number }[]).map((r) => [r.lap_index, Number(r.mmol)]))}
      shoes={(shoesRes.data ?? []) as { id: number; name: string; retired: boolean }[]}
      bands={hrBands(zones)}
      stream={stream}
      saved={saved === "1"}
      action={saveWorkoutLog}
      planned={planned ? { s: planned.s, z: planZones(zones), match: planned.match } : undefined}
      loadPanel={load ? <LoadMethodPanel id={a.id} sport={a.sport} e={load} /> : null}
      medals={medals}
      summaryCard={<SummaryCard id={a.id} s={summary} canWrite={providers().length > 0} />}
      analysis={
        <>
          {analysis ? <AnalysisSections x={analysis} isRun={fam === "run"} /> : null}
          {dyn ? <FormPanel d={dyn} fam={fam} /> : null}
        </>
      }
      strength={strengthPanel}
      manual={(a as Activity & { source?: string }).source === "manual" ? <ManualPanel a={a} error={error ?? null} actions={{ update: updateManualWorkout, remove: deleteManualWorkout }} /> : null}
    />
  );
}
