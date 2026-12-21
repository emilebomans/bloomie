"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { rescoreActivity } from "@/lib/data/load.ts";
import { LOAD_METHODS, type LoadMethod } from "@/engine/load/score.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { saveSets, strengthHistory } from "@/lib/data/analysis.ts";
import { COMMON_EXERCISES, type StrengthSet } from "@/engine/analysis/strength.ts";

const intOrNull = (v: FormDataEntryValue | null, lo: number, hi: number) => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};
const textOrNull = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, 4000) : null;
};

export async function saveWorkoutLog(formData: FormData) {
  const id = Number(formData.get("activity_id"));
  if (!Number.isInteger(id)) throw new Error("Missing activity");
  const db = await createClient();

  const tags = String(formData.get("tags") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 20);
  const shoe = formData.get("shoe_id");
  const { error } = await db.from("workout_logs").upsert(
    {
      activity_id: id,
      feel: intOrNull(formData.get("feel"), 1, 5),
      rpe: intOrNull(formData.get("rpe"), 1, 10),
      comments: textOrNull(formData.get("comments")),
      private_notes: textOrNull(formData.get("private_notes")),
      tags,
      shoe_id: shoe ? Number(shoe) : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "activity_id" },
  );
  if (error) throw new Error(`Could not save the log: ${error.message}`);

  // Lactate: one reading per lap, replaced as a set.
  const { data: act } = await db.from("activities").select("start_time").eq("id", id).maybeSingle();
  const measuredAt = (act as { start_time: string } | null)?.start_time ?? new Date().toISOString();
  const readings: { activity_id: number; lap_index: number; mmol: number; pace_s_per_km: number | null; hr: number | null; measured_at: string }[] = [];
  for (const [k, v] of formData.entries()) {
    const m = /^lactate_(\d+)$/.exec(k);
    const mmol = Number(String(v).replace(",", "."));
    if (!m || !String(v).trim() || !(mmol > 0 && mmol < 30)) continue;
    const lap = Number(m[1]);
    const pace = Number(formData.get(`lap_pace_${lap}`));
    const hr = Number(formData.get(`lap_hr_${lap}`));
    readings.push({ activity_id: id, lap_index: lap, mmol, pace_s_per_km: pace > 0 ? pace : null, hr: hr > 0 ? hr : null, measured_at: measuredAt });
  }
  const del = await db.from("lactate_readings").delete().eq("activity_id", id);
  if (del.error) throw new Error(`Could not save lactate: ${del.error.message}`);
  if (readings.length) {
    const ins = await db.from("lactate_readings").insert(readings);
    if (ins.error) throw new Error(`Could not save lactate: ${ins.error.message}`);
  }

  await emitEvent(db, { type: "workout.logged", source: "you", entity: "activity", entityId: id, payload: { feel: intOrNull(formData.get("feel"), 1, 5), rpe: intOrNull(formData.get("rpe"), 1, 10), tags, lactate_readings: readings.length } });
  // An RPE can change the load (sRPE), so score it again.
  const { data: me } = await db.auth.getUser();
  if (me.user) await rescoreActivity(db, me.user.id, id, todayIso(TIME_ZONE));
  revalidatePath(`/activity/${id}`);
  redirect(`/activity/${id}?saved=1`);
}

/** Choose the load method for one activity, or go back to automatic. */
export async function setLoadOverride(formData: FormData) {
  const id = Number(formData.get("activity_id"));
  const m = String(formData.get("method") ?? "auto");
  if (!Number.isInteger(id)) throw new Error("Missing activity");
  const method: LoadMethod | null = m === "auto" ? null : m === "none" || (LOAD_METHODS as string[]).includes(m) ? (m as LoadMethod) : null;
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) redirect("/login");
  const { error } = await db.from("activities").update({ load_override: method }).eq("id", id);
  if (error) throw new Error(`Could not save: ${error.message}`);
  const r = await rescoreActivity(db, me.user.id, id, todayIso(TIME_ZONE));
  await emitEvent(db, { type: "load.override", source: "you", entity: "activity", entityId: id, payload: { method, tss: r?.tss ?? null, used: r?.method ?? null } });
  revalidatePath(`/activity/${id}`);
  revalidatePath("/metrics/performance");
  revalidatePath("/");
  redirect(`/activity/${id}`);
}

// ---------- strength (Sprint 11) ----------

/** Replace a strength session's sets with what was entered. */
export async function saveStrengthSets(formData: FormData) {
  const id = Number(formData.get("activity_id"));
  if (!Number.isInteger(id)) throw new Error("Missing activity");
  const db = await createClient();
  const count = Math.min(80, Number(formData.get("count")) || 0);
  const { data: known } = await db.from("exercises").select("name, category");
  const cat = new Map<string, string | null>([
    ...COMMON_EXERCISES.map((e) => [e.name.toLowerCase(), e.category] as [string, string]),
    ...((known ?? []) as { name: string; category: string | null }[]).map((e) => [e.name.toLowerCase(), e.category] as [string, string | null]),
  ]);
  const sets: StrengthSet[] = [];
  for (let k = 0; k < count; k++) {
    const exercise = String(formData.get(`ex_${k}`) ?? "").trim().slice(0, 80);
    if (!exercise) continue;
    const reps = intOrNull(formData.get(`reps_${k}`), 0, 500);
    const kgRaw = Number(String(formData.get(`kg_${k}`) ?? "").replace(",", "."));
    const kg = Number.isFinite(kgRaw) && kgRaw > 0 && kgRaw <= 600 ? Math.round(kgRaw * 10) / 10 : null;
    sets.push({ order: sets.length + 1, exercise, category: cat.get(exercise.toLowerCase()) ?? null, reps, kg, seconds: null, kind: "active" });
  }
  await saveSets(db, id, sets);
  await emitEvent(db, { type: "strength.sets", source: "you", entity: "activity", entityId: id, payload: { sets: sets.length } });
  revalidatePath(`/activity/${id}`);
  revalidatePath("/metrics/strength");
  redirect(`/activity/${id}?saved=sets`);
}

/** Start from the last strength session's sets. */
export async function copyLastSets(formData: FormData) {
  const id = Number(formData.get("activity_id"));
  if (!Number.isInteger(id)) throw new Error("Missing activity");
  const db = await createClient();
  const hist = (await strengthHistory(db)).filter((s) => s.activityId !== id && s.sets.some((x) => x.kind === "active"));
  const { data: me } = await db.from("activities").select("local_date").eq("id", id).maybeSingle();
  const before = hist.filter((s) => s.date <= ((me as { local_date: string } | null)?.local_date ?? "9999"));
  const src = (before.length ? before : hist).at(-1);
  if (src) await saveSets(db, id, src.sets.filter((x) => x.kind === "active"));
  revalidatePath(`/activity/${id}`);
  redirect(`/activity/${id}?saved=sets`);
}

/** One-tap RPE (strength page, activity page, Today), which can set the load (sRPE). */
export async function saveRpe(formData: FormData) {
  const id = Number(formData.get("activity_id"));
  const rpe = intOrNull(formData.get("rpe"), 1, 10);
  if (!Number.isInteger(id) || rpe === null) throw new Error("Missing RPE");
  const db = await createClient();
  const { error } = await db.from("workout_logs").upsert({ activity_id: id, rpe, updated_at: new Date().toISOString() }, { onConflict: "activity_id" });
  if (error) throw new Error(`Could not save: ${error.message}`);
  const { data: me } = await db.auth.getUser();
  if (me.user) await rescoreActivity(db, me.user.id, id, todayIso(TIME_ZONE));
  await emitEvent(db, { type: "workout.logged", source: "you", entity: "activity", entityId: id, payload: { rpe } });
  revalidatePath(`/activity/${id}`);
  revalidatePath("/metrics/strength");
  revalidatePath("/");
  const back = String(formData.get("back") ?? "");
  redirect(back === "strength" ? "/metrics/strength" : back === "today" ? "/?rated=1" : `/activity/${id}?saved=1`);
}
