"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { planZones, SESSION_COLS, type SessionRow } from "@/lib/data/plan.ts";
import { generatePlan, TEMPLATES, type PlanSettings, type TemplateKey } from "@/engine/plan/generator.ts";
import { totals, workoutByKey } from "@/engine/plan/library.ts";
import { GOAL_DEFAULTS } from "@/engine/plan/goals.ts";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const str = (f: FormData, k: string, max = 200) => String(f.get(k) ?? "").trim().slice(0, max);
const int = (f: FormData, k: string, lo: number, hi: number, d: number) => {
  const n = Number(f.get(k));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};
const dec = (f: FormData, k: string, lo: number, hi: number, d: number) => {
  const n = Number(String(f.get(k) ?? "").replace(",", "."));
  return Number.isFinite(n) && String(f.get(k) ?? "") !== "" ? Math.min(hi, Math.max(lo, n)) : d;
};
function hms(v: string): number | null {
  const p = v.split(":").map(Number);
  if (!v || p.some((x) => !Number.isFinite(x))) return null;
  const s = p.reduce((a, x) => a * 60 + x, 0);
  return s > 0 ? s : null;
}
function done(path = "/plan", hash = "") {
  revalidatePath("/plan");
  revalidatePath("/calendar");
  revalidatePath("/");
  redirect(`${path}${hash}`);
}

// ---------- Events ----------

export async function createEvent(f: FormData) {
  const name = str(f, "name", 120);
  const date = str(f, "date", 10);
  if (!name || !ISO.test(date)) redirect("/plan?error=event#events");
  const preset = str(f, "distance", 20);
  const km = preset === "custom" ? dec(f, "km", 0.1, 400, 0) : Number(preset);
  const db = await createClient();
  const { error } = await db.from("events").insert({
    name,
    date,
    priority: ["A", "B", "C"].includes(str(f, "priority", 1)) ? str(f, "priority", 1) : "A",
    distance_m: km > 0 ? Math.round(km * 1000 * 10) / 10 : null,
    goal_time_s: hms(str(f, "goal", 10)),
    notes: str(f, "notes", 1000) || null,
  });
  if (error) throw new Error(`Could not save the event: ${error.message}`);
  done("/plan", "#events");
}

export async function deleteEvent(f: FormData) {
  const db = await createClient();
  const { error } = await db.from("events").delete().eq("id", int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0));
  if (error) throw new Error(error.message);
  done("/plan", "#events");
}

// ---------- Goals ----------

export async function createGoal(f: FormData) {
  const key = str(f, "measure_key", 40);
  const def = GOAL_DEFAULTS[key];
  const db = await createClient();
  type GoalInsert = { title: string; measure_key: string | null; target: number | null; direction: string | null; due_date: string | null };
  const row: GoalInsert = def
    ? { title: str(f, "title", 120) || def.title, measure_key: key, target: dec(f, "target", -1000, 1000, def.target), direction: def.direction, due_date: ISO.test(str(f, "due", 10)) ? str(f, "due", 10) : null }
    : { title: str(f, "title", 120), measure_key: null, target: null, direction: null, due_date: ISO.test(str(f, "due", 10)) ? str(f, "due", 10) : null };
  if (!row.title) redirect("/plan?error=goal#goals");
  const { error } = await db.from("goals").insert(row);
  if (error) throw new Error(`Could not save the goal: ${error.message}`);
  const back = str(f, "back", 40);
  done(back === "insights" ? "/insights" : "/plan", back === "insights" ? `#${key.replace(".", "-")}` : "#goals");
}

export async function setGoalStatus(f: FormData) {
  const status = str(f, "status", 10);
  if (!["active", "done", "dropped"].includes(status)) throw new Error("Bad status");
  const db = await createClient();
  const { error } = await db.from("goals").update({ status }).eq("id", int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0));
  if (error) throw new Error(error.message);
  done("/plan", "#goals");
}

// ---------- Plans ----------

export async function createPlan(f: FormData) {
  const template = str(f, "template", 20) as TemplateKey;
  const t = TEMPLATES.find((x) => x.key === template);
  if (!t) throw new Error("Unknown template");
  const today = todayIso(TIME_ZONE);
  const startDate = ISO.test(str(f, "start", 10)) ? str(f, "start", 10) : today;
  const db = await createClient();

  type Ev = { id: number; name: string; date: string; distance_m: number | null };
  let event: Ev | null = null;
  const eventId = int(f, "event_id", 0, Number.MAX_SAFE_INTEGER, 0);
  if (eventId) {
    const { data } = await db.from("events").select("id, name, date, distance_m").eq("id", eventId).maybeSingle();
    event = (data as Ev | null) ?? null;
  }
  if (t.needsEvent && (!event || event.date <= addDays(startDate, 21))) redirect("/plan?error=plan_event#new-plan");

  const settings: PlanSettings = {
    template,
    startDate,
    eventDate: t.needsEvent ? (event?.date ?? null) : null,
    eventDistanceM: event?.distance_m ? Number(event.distance_m) : (t.distanceM ?? null),
    weeks: int(f, "weeks", 4, 52, t.defaultWeeks),
    runDays: int(f, "run_days", 3, 7, 4),
    longDay: int(f, "long_day", 0, 6, 6),
    strengthPerWeek: int(f, "strength", 0, 3, 2),
    startHours: dec(f, "start_hours", 0.5, 20, 2),
    maxHours: dec(f, "max_hours", 1, 25, 6),
    doubleThreshold: f.get("double") === "on",
  };
  if (settings.maxHours < settings.startHours) settings.maxHours = settings.startHours;
  const z = planZones(await latestZones(db));
  const plan = generatePlan(settings, z);
  if (!plan.weeks.length) redirect("/plan?error=plan#new-plan");

  // One active plan: archive the old one and clear its sessions from the new start on.
  const { data: old } = await db.from("plans").select("id").eq("status", "active");
  for (const p of old ?? []) {
    await db.from("plans").update({ status: "archived" }).eq("id", p.id);
    await db.from("plan_sessions").delete().eq("plan_id", p.id).gte("date", startDate).eq("status", "planned");
  }
  const name = str(f, "name", 120) || (event ? `${t.label}: ${event.name}` : `${t.label}, ${plan.weeks.length} weeks`);
  const { data: inserted, error } = await db
    .from("plans")
    .insert({ name, template, event_id: event?.id ?? null, start_date: startDate, end_date: addDays(plan.weeks[plan.weeks.length - 1].week_start, 6), settings, weeks: plan.weeks })
    .select("id")
    .single();
  if (error || !inserted) throw new Error(`Could not save the plan: ${error?.message}`);
  const rows = plan.sessions.map((s) => ({
    plan_id: inserted.id,
    date: s.date,
    slot: s.slot,
    session_type: s.type,
    title: s.workout.name,
    workout_key: s.workout.key,
    phase: s.phase,
    structure: { workout: s.workout },
    planned_duration_s: s.seconds,
    planned_distance_m: s.workout.sport === "running" ? s.metres : null,
    planned_tss: s.tss,
    created_by: "rules",
  }));
  for (let i = 0; i < rows.length; i += 200) {
    const { error: e2 } = await db.from("plan_sessions").insert(rows.slice(i, i + 200));
    if (e2) throw new Error(`Could not save the sessions: ${e2.message}`);
  }
  done("/plan", "#atp");
}

export async function archivePlan(f: FormData) {
  const id = int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0);
  const db = await createClient();
  await db.from("plans").update({ status: "archived" }).eq("id", id);
  await db.from("plan_sessions").delete().eq("plan_id", id).gte("date", todayIso(TIME_ZONE)).eq("status", "planned");
  done("/plan");
}

// ---------- Sessions ----------

export async function addWorkout(f: FormData) {
  const w = workoutByKey(str(f, "key", 40));
  const date = str(f, "date", 10);
  if (!w || !ISO.test(date)) throw new Error("Pick a workout and a date");
  const db = await createClient();
  const z = planZones(await latestZones(db));
  const t = totals(w, z);
  const slot = ["am", "pm", "single"].includes(str(f, "slot", 6)) ? str(f, "slot", 6) : "single";
  const { error } = await db.from("plan_sessions").insert({
    date,
    slot,
    session_type: w.type,
    title: w.name,
    workout_key: w.key,
    structure: { workout: w },
    planned_duration_s: t.seconds,
    planned_distance_m: w.sport === "running" ? t.metres : null,
    planned_tss: t.tss,
    created_by: "user",
  });
  if (error) throw new Error(`Could not add it: ${error.message}`);
  done("/calendar", `?m=${date.slice(0, 7)}`);
}

export async function setSessionStatus(f: FormData) {
  const status = str(f, "status", 10);
  if (!["planned", "skipped"].includes(status)) throw new Error("Bad status");
  const db = await createClient();
  const { error } = await db.from("plan_sessions").update({ status, updated_at: new Date().toISOString() }).eq("id", int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0));
  if (error) throw new Error(error.message);
  done(str(f, "back", 40) === "calendar" ? "/calendar" : "/");
}

export async function deleteSession(f: FormData) {
  const db = await createClient();
  const { error } = await db.from("plan_sessions").delete().eq("id", int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0));
  if (error) throw new Error(error.message);
  done(str(f, "back", 40) === "calendar" ? "/calendar" : "/");
}

/** Put back what the morning rules changed. The rules don't look at it again today. */
export async function keepOriginal(f: FormData) {
  const id = int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0);
  const db = await createClient();
  const { data } = await db.from("plan_sessions").select(SESSION_COLS).eq("id", id).maybeSingle();
  const s = data as SessionRow | null;
  if (!s?.original) done("/");
  const o = (s as SessionRow).original as NonNullable<SessionRow["original"]>;
  const { error } = await db
    .from("plan_sessions")
    .update({
      session_type: o.session_type,
      title: o.title,
      structure: o.structure,
      workout_key: o.structure?.workout?.key ?? null,
      planned_duration_s: o.planned_duration_s,
      planned_tss: o.planned_tss,
      original: null,
      rule: "kept",
      reason: `You kept the original session. The rules had said: ${(s as SessionRow).reason ?? ""}`.slice(0, 500),
      adjusted_on: todayIso(TIME_ZONE),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
  done("/");
}
