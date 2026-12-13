// The coach's track record: forecasts saved nightly and scored when their day
// comes, and how accepted coach proposals turned out.
//
// Saved each night, 14 days ahead:
//   hrv_7d  the 7-day mean HRV, from the trend line with its 80% band
//   ctl     fitness (CTL) if the planned sessions are done as planned; band ±
//           half the expected change, at least ±2, since missed sessions are
//           the usual reason it's off
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { loadForecast, trend } from "../../engine/predict/forecast.ts";
import { hitRate, outcomeLabel, score, type Scored } from "../../engine/coach/record.ts";

const own = (userId?: string) => (userId ? { user_id: userId } : {});
const AHEAD = 14;

export async function saveForecasts(db: SupabaseClient, today: string, userId?: string): Promise<number> {
  const target = addDays(today, AHEAD);
  const [health, load, plan] = await Promise.all([
    db.from("daily_health").select("date, hrv_ms").gte("date", addDays(today, -35)).lte("date", today),
    db.from("daily_load").select("date, ctl, atl, tsb").lte("date", today).order("date", { ascending: false }).limit(1),
    db.from("plan_sessions").select("date, planned_tss").gt("date", today).lte("date", target).eq("status", "planned"),
  ]);
  const rows: Record<string, unknown>[] = [];
  const t = trend(((health.data ?? []) as { date: string; hrv_ms: number | null }[]).map((h) => ({ date: h.date, value: h.hrv_ms === null ? null : Number(h.hrv_ms) })), today, AHEAD);
  const last = t?.projected.at(-1);
  if (last) rows.push({ ...own(userId), kind: "hrv_7d", made_on: today, target_date: target, predicted: round1(last.value), low: round1(last.low), high: round1(last.high), unit: "ms" });
  const l = load.data?.[0] as { date: string; ctl: number; atl: number; tsb: number } | undefined;
  if (l) {
    const tss: Record<string, number> = {};
    for (const p of (plan.data ?? []) as { date: string; planned_tss: number | null }[]) tss[p.date] = (tss[p.date] ?? 0) + Number(p.planned_tss ?? 0);
    const f = loadForecast({ date: l.date, ctl: Number(l.ctl), atl: Number(l.atl), tsb: Number(l.tsb) }, tss, target).at(-1);
    if (f) {
      const band = Math.max(2, Math.abs(f.ctl - Number(l.ctl)) / 2);
      rows.push({ ...own(userId), kind: "ctl", made_on: today, target_date: target, predicted: round1(f.ctl), low: round1(f.ctl - band), high: round1(f.ctl + band), unit: "CTL" });
    }
  }
  if (!rows.length) return 0;
  const { error } = await db.from("forecasts").upsert(rows, { onConflict: "user_id,kind,made_on,target_date", ignoreDuplicates: true });
  if (error) throw new Error(`Forecasts: ${error.message}`);
  return rows.length;
}

export async function scoreForecasts(db: SupabaseClient, today: string): Promise<number> {
  const { data } = await db.from("forecasts").select("id, kind, made_on, target_date, predicted, low, high").is("actual", null).lte("target_date", today);
  let n = 0;
  for (const f of (data ?? []) as { id: number; kind: string; made_on: string; target_date: string; predicted: number; low: number; high: number }[]) {
    let actual: number | null = null;
    if (f.kind === "hrv_7d") {
      const { data: h } = await db.from("daily_health").select("hrv_ms").gt("date", addDays(f.target_date, -7)).lte("date", f.target_date).not("hrv_ms", "is", null);
      const v = ((h ?? []) as { hrv_ms: number }[]).map((x) => Number(x.hrv_ms));
      if (v.length >= 4) actual = v.reduce((a, b) => a + b, 0) / v.length;
    } else if (f.kind === "ctl") {
      const { data: d } = await db.from("daily_load").select("ctl").eq("date", f.target_date).maybeSingle();
      if (d) actual = Number((d as { ctl: number }).ctl);
    }
    if (actual === null) continue;
    const s = score({ kind: f.kind, madeOn: f.made_on, targetDate: f.target_date, predicted: Number(f.predicted), low: Number(f.low), high: Number(f.high), actual: null }, actual);
    await db.from("forecasts").update({ actual: round1(actual), hit: s.hit, scored_on: today }).eq("id", f.id);
    n++;
  }
  return n;
}

export async function trackRecord(db: SupabaseClient, today: string) {
  const [fc, versions] = await Promise.all([
    db.from("forecasts").select("kind, made_on, target_date, predicted, low, high, actual, hit, unit").order("target_date", { ascending: false }).limit(400),
    db.from("plan_versions").select("id, at, summary, reason, diff, undone_by").eq("source", "coach").gte("at", `${addDays(today, -90)}T00:00:00Z`).order("at", { ascending: false }),
  ]);
  const all = (fc.data ?? []) as { kind: string; made_on: string; target_date: string; predicted: number; low: number; high: number; actual: number | null; hit: boolean | null; unit: string | null }[];
  const scored: (Scored & { unit: string | null })[] = all.filter((f) => f.actual !== null).map((f) => ({ ...score({ kind: f.kind, madeOn: f.made_on, targetDate: f.target_date, predicted: Number(f.predicted), low: Number(f.low), high: Number(f.high), actual: null }, Number(f.actual)), unit: f.unit }));
  const byKind = ["hrv_7d", "ctl"].map((k) => ({ kind: k, ...hitRate(scored.filter((s) => s.kind === k)), recent: scored.filter((s) => s.kind === k).slice(0, 10) }));
  const pending = all.filter((f) => f.actual === null).length;

  // Accepted coach proposals: were the sessions they touched done?
  const vs = (versions.data ?? []) as { id: number; at: string; summary: string; reason: string | null; diff: { added?: { id: number; date: string | null }[]; changed?: { id: number; date: string | null }[] }; undone_by: number | null }[];
  const refs = vs.flatMap((v) => [...(v.diff?.added ?? []), ...(v.diff?.changed ?? [])]).filter((r) => r.date);
  const dates = [...new Set(refs.map((r) => r.date as string))];
  const acts = dates.length ? ((await db.from("activities").select("local_date").in("local_date", dates)).data ?? []) : [];
  const doneDays = new Set((acts as { local_date: string }[]).map((a) => a.local_date));
  const proposals = vs.map((v) => {
    const o = { at: v.at, summary: v.summary, sessions: [...(v.diff?.added ?? []), ...(v.diff?.changed ?? [])].filter((r) => r.date).map((r) => ({ date: r.date as string, done: doneDays.has(r.date as string) })) };
    return { ...o, undone: !!v.undone_by, outcome: v.undone_by ? ("undone" as const) : outcomeLabel(o, today) };
  });
  return { byKind, pending, proposals };
}

const round1 = (x: number) => Math.round(x * 10) / 10;
