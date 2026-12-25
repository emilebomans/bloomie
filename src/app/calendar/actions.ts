"use server";
// Calendar → Add: a workout by hand, either planned (goes through the guard
// and the plan-change log, with Undo) or already done (a manual activity,
// scored and counted toward fitness like any other).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { planZonesFull } from "@/lib/data/tri.ts";
import { totals, type SessionType } from "@/engine/plan/library.ts";
import { checkChange } from "@/engine/guard/guard.ts";
import { guardState } from "@/lib/coach/state.ts";
import { applyPlanChange } from "@/lib/data/plan-changes.ts";
import { emitEvent } from "@/lib/data/events.ts";
import { rescoreActivity } from "@/lib/data/load.ts";
import { customWorkout, manualActivityRow, validateDoneInput, validatePlanInput, type CustomSport } from "@/engine/plan/custom.ts";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
const numOrNull = (f: FormData, k: string) => {
  const v = str(f, k, 20).replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};
/** "45", "1:15" or "1:15:00" → minutes. */
function minutesOf(v: string): number {
  if (!v) return NaN;
  const p = v.split(":").map(Number);
  if (p.some((x) => !Number.isFinite(x))) return NaN;
  if (p.length === 1) return p[0];
  if (p.length === 2) return p[0] * 60 + p[1];
  return p[0] * 60 + p[1] + p[2] / 60;
}
function back(date: string, msg: Record<string, string>) {
  const q = new URLSearchParams({ m: date.slice(0, 7), ...msg });
  redirect(`/calendar?${q.toString()}`);
}
function retry(date: string, mode: string, problems: string[]) {
  redirect(`/calendar/add?${new URLSearchParams({ date, mode, error: problems.join(" ").slice(0, 400) }).toString()}`);
}

export async function addPlannedWorkout(f: FormData) {
  const date = str(f, "date", 10);
  if (!ISO.test(date)) retry(todayIso(TIME_ZONE), "plan", ["Pick a date."]);
  const input = {
    sport: str(f, "sport", 20) as CustomSport,
    type: str(f, "type", 20) as SessionType,
    minutes: str(f, "type", 20) === "rest" ? 0 : minutesOf(str(f, "duration", 10)),
    title: str(f, "title", 80) || null,
    notes: str(f, "notes", 300) || null,
    distanceKm: numOrNull(f, "distance"),
  };
  const problems = validatePlanInput(input);
  if (problems.length) retry(date, "plan", problems);
  const slot = (["am", "pm", "single"].includes(str(f, "slot", 6)) ? str(f, "slot", 6) : "single") as "am" | "pm" | "single";
  const w = customWorkout(input);
  const db = await createClient();
  const z = await planZonesFull(db);
  const t = totals(w, z);
  const tssIn = numOrNull(f, "tss");
  const tss = tssIn !== null && Number.isFinite(tssIn) && tssIn >= 0 && tssIn <= 600 ? Math.round(tssIn) : t.tss;
  const today = todayIso(TIME_ZONE);
  // The same safety checks as library adds and the coach's proposals, from today on.
  if (date >= today) {
    const check = checkChange({ kind: "add", date, workout_key: "custom", workout: w, slot, reason: "Added by you" }, await guardState(db, today));
    if (!check.ok) retry(date, "plan", check.problems.map((p) => `Not added: ${p}`));
  }
  await applyPlanChange(
    db,
    [{ op: "insert", table: "plan_sessions", rows: [{
      date,
      slot,
      session_type: w.type,
      title: w.name,
      workout_key: null,
      structure: { workout: w, custom: { sport: input.sport, notes: input.notes } },
      planned_duration_s: t.seconds || null,
      planned_distance_m: input.distanceKm ? Math.round(input.distanceKm * 1000) : w.sport === "running" && t.metres ? t.metres : null,
      planned_tss: tss,
      reason: input.notes,
      created_by: "user",
    }] }],
    { source: "you" },
  );
  revalidatePath("/calendar");
  revalidatePath("/");
  revalidatePath("/plan");
  back(date, { added: `${w.name} planned` });
}

export async function addDoneWorkout(f: FormData) {
  const today = todayIso(TIME_ZONE);
  const date = str(f, "date", 10);
  const intOrNull = (k: string) => {
    const v = str(f, k, 4);
    return v ? Number(v) : null;
  };
  const input = {
    sport: str(f, "sport", 20) as CustomSport,
    date,
    time: str(f, "time", 5) || "12:00",
    minutes: minutesOf(str(f, "duration", 10)),
    title: str(f, "title", 80) || null,
    distanceKm: numOrNull(f, "distance"),
    avgHr: numOrNull(f, "avg_hr"),
    elevationM: numOrNull(f, "elevation"),
    rpe: intOrNull("rpe"),
    feel: intOrNull("feel"),
    notes: str(f, "notes", 2000) || null,
  };
  const problems = validateDoneInput(input, today);
  if (problems.length) retry(ISO.test(date) ? date : today, "done", problems);
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) redirect("/login");
  const row = manualActivityRow(input, TIME_ZONE, Date.now());
  const { data, error } = await db.from("activities").insert(row).select("id").single();
  if (error) retry(date, "done", [`Could not save: ${error.message}`]);
  const id = Number((data as { id: number }).id);
  if (input.rpe !== null || input.feel !== null || input.notes) {
    const { error: e2 } = await db.from("workout_logs").upsert({ activity_id: id, rpe: input.rpe, feel: input.feel, comments: input.notes, updated_at: new Date().toISOString() }, { onConflict: "activity_id" });
    if (e2) console.error(`workout_logs: ${e2.message}`);
  }
  // Load for this session, then fitness, fatigue and form from its day on.
  await rescoreActivity(db, me.user!.id, id, today);
  await emitEvent(db, { type: "activity.manual_added", source: "you", entity: "activity", entityId: id, payload: { sport: row.sport, date, minutes: input.minutes } });
  revalidatePath("/calendar");
  revalidatePath("/");
  back(date, { added: `${row.name} added` });
}

/** Edit a manual activity's numbers (Garmin activities can't be edited). */
export async function updateManualWorkout(f: FormData) {
  const id = Number(f.get("id"));
  const today = todayIso(TIME_ZONE);
  const db = await createClient();
  const { data: cur } = await db.from("activities").select("id, source, sport, local_date").eq("id", id).maybeSingle();
  const c = cur as { id: number; source: string; sport: string; local_date: string } | null;
  if (!c || c.source !== "manual") throw new Error("Only workouts added by hand can be edited.");
  const minutes = minutesOf(str(f, "duration", 10));
  const distanceKm = numOrNull(f, "distance");
  const avgHr = numOrNull(f, "avg_hr");
  const problems: string[] = [];
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) problems.push("Duration must be between 1 and 1,440 minutes.");
  if (distanceKm !== null && !(distanceKm > 0 && distanceKm <= 500)) problems.push("Distance must be between 0 and 500 km.");
  if (avgHr !== null && !(avgHr >= 40 && avgHr <= 230)) problems.push("Average heart rate must be between 40 and 230.");
  if (problems.length) redirect(`/activity/${id}?error=${encodeURIComponent(problems.join(" "))}`);
  const seconds = Math.round(minutes * 60);
  const distance = distanceKm ? Math.round(distanceKm * 1000) : null;
  const { error } = await db.from("activities").update({
    name: str(f, "title", 80) || "Session (added by hand)",
    duration_s: seconds,
    moving_s: seconds,
    distance_m: distance,
    avg_hr: avgHr,
    avg_speed_mps: distance ? Math.round((distance / seconds) * 1000) / 1000 : null,
  }).eq("id", id);
  if (error) throw new Error(`Could not save: ${error.message}`);
  const { data: me } = await db.auth.getUser();
  if (me.user) await rescoreActivity(db, me.user.id, id, today);
  await emitEvent(db, { type: "activity.manual_edited", source: "you", entity: "activity", entityId: id, payload: { minutes, distanceKm, avgHr } });
  revalidatePath(`/activity/${id}`);
  revalidatePath("/calendar");
  redirect(`/activity/${id}?saved=1`);
}

export async function deleteManualWorkout(f: FormData) {
  const id = Number(f.get("id"));
  const db = await createClient();
  const { data: cur } = await db.from("activities").select("id, source, local_date, name").eq("id", id).maybeSingle();
  const c = cur as { id: number; source: string; local_date: string; name: string | null } | null;
  if (!c || c.source !== "manual") throw new Error("Only workouts added by hand can be deleted here.");
  const { error } = await db.from("activities").delete().eq("id", id);
  if (error) throw new Error(`Could not delete: ${error.message}`);
  const { data: me } = await db.auth.getUser();
  if (me.user) {
    // Fitness without it.
    const { computeDailyLoad, writeDailyLoad } = await import("@/lib/data/load.ts");
    await writeDailyLoad(db, me.user.id, await computeDailyLoad(db, me.user.id, todayIso(TIME_ZONE)));
  }
  await emitEvent(db, { type: "activity.manual_deleted", source: "you", entity: "activity", entityId: id, payload: { date: c.local_date, name: c.name } });
  revalidatePath("/calendar");
  revalidatePath("/");
  back(String(c.local_date), { added: `${c.name ?? "Workout"} deleted` });
}

/** Sets a session's clock time (or clears it back to the slot's default). */
export async function setSessionTime(f: FormData) {
  const id = Number(f.get("id"));
  const t = str(f, "start_time", 5);
  if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) redirect(`/plan/session/${id}?error=${encodeURIComponent("Time must look like 07:30.")}`);
  const db = await createClient();
  await applyPlanChange(db, [{ op: "update", table: "plan_sessions", id, patch: { start_time: t || null } }], { source: "you", reason: t ? `Time set to ${t}` : "Time back to the default" });
  revalidatePath(`/plan/session/${id}`);
  revalidatePath("/calendar");
  redirect(`/plan/session/${id}?timed=1`);
}
