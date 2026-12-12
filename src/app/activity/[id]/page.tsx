// One workout: stats, intensity, Analyze charts, laps and the post-workout log.
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { loadStream } from "@/lib/data/stream.ts";
import { hrBands, latestZones } from "@/lib/data/zones.ts";
import { ActivityView, type Activity, type Lap, type Log } from "@/components/ActivityView.tsx";
import { saveWorkoutLog } from "./actions.ts";
import { loadEfforts } from "@/lib/data/peaks.ts";
import { DISTANCE_PEAKS, DURATION_PEAKS, medalsFor } from "@/engine/shared/analytics.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { loadSessions, planZones } from "@/lib/data/plan.ts";
import { matchPlan } from "@/engine/plan/compliance.ts";
import { explainLoad } from "@/lib/data/load.ts";
import { LoadMethodPanel } from "@/components/LoadMethod.tsx";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export default async function ActivityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const db = await createClient();
  const { data } = await db
    .from("activities")
    .select(
      "id, local_date, start_time, name, sport, duration_s, moving_s, distance_m, avg_hr, max_hr, avg_speed_mps, gap_speed_mps, elevation_gain_m, tss, tss_method, fit_path, calories:raw->>calories, power:raw->>avgPower, elev_loss:raw->>elevationLoss, cadence:raw->>averageRunningCadenceInStepsPerMinute",
    )
    .eq("id", Number(id))
    .maybeSingle();
  const a = data as Activity | null;
  if (!a) notFound();

  const [lapsRes, logRes, lacRes, shoesRes, zones, stream, efforts] = await Promise.all([
    db.from("laps").select("lap_index, duration_s, distance_m, avg_hr, max_hr, avg_speed_mps, intensity").eq("activity_id", a.id).order("lap_index"),
    db.from("workout_logs").select("feel, rpe, comments, private_notes, tags, shoe_id").eq("activity_id", a.id).maybeSingle(),
    db.from("lactate_readings").select("lap_index, mmol").eq("activity_id", a.id),
    db.from("shoes").select("id, name, retired").order("created_at"),
    latestZones(db),
    loadStream(db, a.fit_path),
    loadEfforts(db),
  ]);

  // The planned session this workout completed, if any.
  const [daySessions, dayActs] = await Promise.all([
    loadSessions(db, a.local_date, a.local_date),
    db.from("activities").select("id, local_date, sport, duration_s, tss").eq("local_date", a.local_date),
  ]);
  const m = matchPlan(
    daySessions.map((x) => ({ id: x.id, date: x.date, type: x.session_type, seconds: x.planned_duration_s, tss: x.planned_tss, status: x.status })),
    ((dayActs.data ?? []) as { id: number; local_date: string; sport: string; duration_s: number | null; tss: number | null }[]).map((x) => ({ id: x.id, date: x.local_date, sport: x.sport, seconds: x.duration_s === null ? null : Number(x.duration_s), tss: x.tss === null ? null : Number(x.tss) })),
    todayIso(TIME_ZONE),
  ).byAct.get(a.id);
  const plannedSession = m ? daySessions.find((x) => x.id === m.planId) : undefined;
  const { data: me } = await db.auth.getUser();
  const load = me.user ? await explainLoad(db, me.user.id, a.id).catch(() => null) : null;

  return (
    <ActivityView
      a={a}
      laps={(lapsRes.data ?? []) as Lap[]}
      log={(logRes.data ?? null) as Log | null}
      lactate={new Map(((lacRes.data ?? []) as { lap_index: number; mmol: number }[]).map((r) => [r.lap_index, Number(r.mmol)]))}
      shoes={(shoesRes.data ?? []) as { id: number; name: string; retired: boolean }[]}
      bands={hrBands(zones)}
      stream={stream}
      saved={Boolean(saved)}
      action={saveWorkoutLog}
      planned={plannedSession && m ? { s: plannedSession, z: planZones(zones), match: m } : undefined}
      loadPanel={load ? <LoadMethodPanel id={a.id} sport={a.sport} e={load} /> : null}
      medals={medalsFor(a.id, efforts, [...DISTANCE_PEAKS, ...DURATION_PEAKS], todayIso(TIME_ZONE))}
    />
  );
}
