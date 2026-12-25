// Loads the steady runs of the last 90 days for the easy-run audit.
import type { SupabaseClient } from "@supabase/supabase-js";
import { easyAudit, type AuditRun, type EasyAudit } from "../../engine/analysis/easy-audit.ts";
import type { ActivityAnalysis } from "../../engine/analysis/analyze.ts";
import { addDays } from "../../engine/metrics/dates.ts";
import { sportFamily } from "../../engine/shared/sports.ts";
import { num } from "../../engine/shared/format.ts";
import { hrBands, latestZones } from "./zones.ts";

const DAYS = 90;
/** LT1 speed over LT2 speed in Bloomie's own estimates (0.83 CS against CS ÷ 1.07). */
const LT1_OF_LT2 = 0.83 * 1.07;

export async function loadEasyAudit(db: SupabaseClient, today: string): Promise<EasyAudit> {
  const from = addDays(today, -DAYS);
  const [zones, acts, est] = await Promise.all([
    latestZones(db),
    db.from("activities").select("id, local_date, name, sport, duration_s, avg_hr, avg_speed_mps, gap_speed_mps").gte("local_date", from).lte("local_date", today).gte("duration_s", 15 * 60).not("avg_hr", "is", null),
    db.from("threshold_estimates").select("lt1_mps").eq("quality", "good").not("lt1_mps", "is", null).gte("date", addDays(today, -21)).order("date", { ascending: false }).limit(1),
  ]);
  if (acts.error) throw new Error(acts.error.message);
  const runs = ((acts.data ?? []) as { id: number; local_date: string; name: string | null; sport: string; duration_s: unknown; avg_hr: unknown; avg_speed_mps: unknown; gap_speed_mps: unknown }[]).filter((a) => sportFamily(a.sport) === "run");
  const ids = runs.map((r) => r.id);
  const [an, logs] = ids.length
    ? await Promise.all([
        db.from("activity_analysis").select("activity_id, plan_session_id, hr:result->hrCheck, iv:result->intervals").in("activity_id", ids),
        db.from("workout_logs").select("activity_id, tags").in("activity_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  const rows = (an.data ?? []) as unknown as { activity_id: number; plan_session_id: number | null; hr: ActivityAnalysis["hrCheck"]; iv: ActivityAnalysis["intervals"] }[];
  const by = new Map(rows.map((r) => [r.activity_id, r]));
  const planIds = rows.flatMap((r) => (r.plan_session_id ? [r.plan_session_id] : []));
  const { data: plan } = planIds.length ? await db.from("plan_sessions").select("id, session_type").in("id", planIds) : { data: [] };
  const kind = new Map(((plan ?? []) as { id: number; session_type: string }[]).map((p) => [p.id, p.session_type]));
  const tags = new Map(((logs.data ?? []) as { activity_id: number; tags: string[] | null }[]).map((l) => [l.activity_id, l.tags ?? []]));

  const steady: AuditRun[] = runs.flatMap((r) => {
    const a = by.get(r.id);
    const planned = a?.plan_session_id ? kind.get(a.plan_session_id) : undefined;
    if (planned && ["threshold", "hard", "race"].includes(planned)) return [];
    // 8 minutes or more of detected work is a workout, not an easy run with a few hills or strides.
    const work = (a?.iv?.reps ?? []).reduce((s, x) => s + x.seconds, 0);
    if (!planned && work >= 480) return [];
    const t = tags.get(r.id) ?? [];
    const sensor = t.includes("hr:strap") ? "strap" : t.includes("hr:wrist") ? "wrist" : (a?.hr?.sensor ?? "unknown");
    const treadmill = r.sport.includes("treadmill");
    return [{ id: r.id, date: r.local_date, name: r.name, minutes: num(r.duration_s as number)! / 60, hr: Math.round(num(r.avg_hr as number)!), speedMps: treadmill ? null : (num(r.gap_speed_mps as number) ?? num(r.avg_speed_mps as number)), sensor, lockShare: a?.hr?.lockShare ?? null, overShare: a?.hr?.overShare ?? null }];
  });
  const lt1Mps = num((est.data?.[0] as { lt1_mps: number } | undefined)?.lt1_mps);
  const easyPace = lt1Mps ? 1000 / lt1Mps : (num(zones?.threshold_pace_s_per_km) ?? 290) / LT1_OF_LT2;
  return easyAudit(steady, hrBands(zones).lt1, easyPace, lt1Mps ? "estimate" : "zones");
}
