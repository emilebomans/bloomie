// Sprint 17: storing and reading activity dynamics.
import type { SupabaseClient } from "@supabase/supabase-js";
import { dynamicsFromFit, dynamicsFromSummary, type DynamicsRow, type FormPoint } from "../../engine/analysis/dynamics.ts";
import { num } from "../../engine/shared/format.ts";
import type { FitDynamics } from "../garmin/fit.ts";

export const DYN_COLS =
  "activity_id, source, cadence_spm, gct_ms, gct_balance_pct, vo_cm, vratio_pct, stride_m, power_w, np_w, bike_cadence_rpm, lr_balance_pct, te_aerobic, te_anaerobic, te_label, resp_avg, temp_avg_c, swolf, strokes_per_len, pool_m, lengths, drift, laps";

/** Summary-only rows never overwrite a row that already has the file's detail. */
export async function saveDynamics(
  db: SupabaseClient,
  items: { id: number; raw: unknown; fit: FitDynamics | null }[],
  userId?: string,
): Promise<number> {
  if (!items.length) return 0;
  const { data: existing } = await db.from("activity_dynamics").select("activity_id, source").in("activity_id", items.map((i) => i.id));
  const hasFit = new Set(((existing ?? []) as { activity_id: number; source: string }[]).filter((r) => r.source === "fit").map((r) => r.activity_id));
  const rows = items
    .filter((i) => i.fit || !hasFit.has(i.id))
    .map((i) => {
      const base = dynamicsFromSummary(i.raw);
      const row: DynamicsRow = i.fit ? dynamicsFromFit(base, i.fit.records, i.fit.laps, i.fit.swim) : base;
      return { activity_id: i.id, ...(userId ? { user_id: userId } : {}), ...row, computed_at: new Date().toISOString() };
    });
  if (!rows.length) return 0;
  const { error } = await db.from("activity_dynamics").upsert(rows, { onConflict: "activity_id" });
  if (error) throw new Error(`Dynamics: ${error.message}`);
  return rows.length;
}

export async function dynamicsFor(db: SupabaseClient, activityId: number): Promise<(DynamicsRow & { activity_id: number }) | null> {
  const { data } = await db.from("activity_dynamics").select(DYN_COLS).eq("activity_id", activityId).maybeSingle();
  if (!data) return null;
  const r = data as Record<string, unknown>;
  const out: Record<string, unknown> = { ...r };
  for (const [k, v] of Object.entries(r)) if (typeof v === "string" && k !== "source" && k !== "te_label") out[k] = num(v);
  return out as DynamicsRow & { activity_id: number };
}

/** Every run's form averages with its speed, oldest first, for the trends on Metrics → Performance. */
export async function formPoints(db: SupabaseClient, from: string): Promise<FormPoint[]> {
  const out: FormPoint[] = [];
  for (let start = 0; ; start += 1000) {
    const { data, error } = await db
      .from("activities")
      .select("local_date, sport, avg_speed_mps, activity_dynamics!inner(cadence_spm, gct_ms, vo_cm, vratio_pct, stride_m, power_w, gct_balance_pct)")
      .gte("local_date", from)
      .in("sport", ["running", "track_running", "street_running", "trail_running", "treadmill_running"])
      .order("local_date")
      .range(start, start + 999);
    if (error) throw new Error(`Form: ${error.message}`);
    for (const a of (data ?? []) as unknown as { local_date: string; avg_speed_mps: unknown; activity_dynamics: Record<string, unknown> | Record<string, unknown>[] }[]) {
      const d = Array.isArray(a.activity_dynamics) ? a.activity_dynamics[0] : a.activity_dynamics;
      if (!d) continue;
      out.push({
        date: a.local_date,
        speedMps: num(a.avg_speed_mps as number),
        cadence: num(d.cadence_spm as number),
        gct: num(d.gct_ms as number),
        vo: num(d.vo_cm as number),
        vratio: num(d.vratio_pct as number),
        stride: num(d.stride_m as number),
        power: num(d.power_w as number),
        gctBalance: num(d.gct_balance_pct as number),
      });
    }
    if ((data ?? []).length < 1000) return out;
  }
}

/** The activity page's form: the stored row, completed from the file (and saved) the first time the page opens with one. */
export async function dynamicsForPage(db: SupabaseClient, activityId: number, fit: { dyn?: FitDynamics } | null): Promise<DynamicsRow | null> {
  let row: DynamicsRow | null = null;
  try {
    row = await dynamicsFor(db, activityId);
  } catch {
    return null;
  }
  if (fit?.dyn && row?.source !== "fit") {
    const full = dynamicsFromFit(row ?? dynamicsFromSummary(null), fit.dyn.records, fit.dyn.laps, fit.dyn.swim);
    await db.from("activity_dynamics").upsert({ activity_id: activityId, ...full, computed_at: new Date().toISOString() }, { onConflict: "activity_id" });
    return full;
  }
  return row;
}
