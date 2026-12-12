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
import { emitEvent } from "@/lib/data/events.ts";
import { checkChange } from "@/engine/guard/guard.ts";
import { guardState } from "@/lib/coach/state.ts";
import { applyPlanChange, undoPlanChange, type PlanOp } from "@/lib/data/plan-changes.ts";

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
  revalidatePath("/plan/history");
  redirect(`${path}${hash}`);
}
const back = (f: FormData) => (str(f, "back", 40) === "calendar" ? "/calendar" : "/");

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
  await emitEvent(db, { type: "race.added", source: "you", entity: "race", payload: { name, date, km: km > 0 ? km : null } });
  done("/plan", "#events");
}

export async function deleteEvent(f: FormData) {
  const db = await createClient();
  const id = int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0);
  const { error } = await db.from("events").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await emitEvent(db, { type: "race.removed", source: "you", entity: "race", entityId: id });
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
  await emitEvent(db, { type: "goal.added", source: "you", entity: "goal", payload: { ...row } });
  const back = str(f, "back", 40);
  done(back === "insights" ? "/insights" : "/plan", back === "insights" ? `#${key.replace(".", "-")}` : "#goals");
}

export async function setGoalStatus(f: FormData) {
  const status = str(f, "status", 10);
  if (!["active", "done", "dropped"].includes(status)) throw new Error("Bad status");
  const db = await createClient();
  const id = int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0);
  const { error } = await db.from("goals").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
  await emitEvent(db, { type: `goal.${status}`, source: "you", entity: "goal", entityId: id });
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

  const name = str(f, "name", 120) || (event ? `${t.label}: ${event.name}` : `${t.label}, ${plan.weeks.length} weeks`);
  const { data: inserted, error } = await db
    .from("plans")
    // Saved archived, then made active inside the plan change, so an undo archives it again.
    .insert({ name, template, event_id: event?.id ?? null, start_date: startDate, end_date: addDays(plan.weeks[plan.weeks.length - 1].week_start, 6), settings, weeks: plan.weeks, status: "archived" })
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
  // One active plan: archive the old one and clear its planned sessions from the new start on.
  const ops: PlanOp[] = [];
  const { data: old } = await db.from("plans").select("id").eq("status", "active");
  for (const p of (old ?? []) as { id: number }[]) {
    ops.push({ op: "update", table: "plans", id: p.id, patch: { status: "archived" } });
    const { data: gone } = await db.from("plan_sessions").select("id").eq("plan_id", p.id).gte("date", startDate).eq("status", "planned");
    const ids = ((gone ?? []) as { id: number }[]).map((r) => r.id);
    if (ids.length) ops.push({ op: "delete", table: "plan_sessions", ids });
  }
  ops.push({ op: "insert", table: "plan_sessions", rows });
  ops.push({ op: "update", table: "plans", id: inserted.id, patch: { status: "active" } });
  try {
    await applyPlanChange(db, ops, { source: "you", summary: `New plan: ${name} (${rows.length} sessions)`, planId: inserted.id });
  } catch (e) {
    throw new Error(`Could not save the sessions: ${e instanceof Error ? e.message : String(e)}`);
  }
  done("/plan", "#atp");
}

export async function archivePlan(f: FormData) {
  const id = int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0);
  const db = await createClient();
  const { data: gone } = await db.from("plan_sessions").select("id").eq("plan_id", id).gte("date", todayIso(TIME_ZONE)).eq("status", "planned");
  const ids = ((gone ?? []) as { id: number }[]).map((r) => r.id);
  await applyPlanChange(db, [{ op: "update", table: "plans", id, patch: { status: "archived" } }, ...(ids.length ? [{ op: "delete" as const, table: "plan_sessions" as const, ids }] : [])], { source: "you", planId: id });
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
  // The same safety checks as the coach's proposals, for anything from today on.
  const today = todayIso(TIME_ZONE);
  if (date >= today) {
    const check = checkChange({ kind: "add", date, workout_key: w.key, slot: slot as "am" | "pm" | "single", reason: "Added by you" }, await guardState(db, today));
    if (!check.ok) redirect(`/calendar?m=${date.slice(0, 7)}&blocked=${encodeURIComponent(check.problems.join(" ").slice(0, 400))}`);
  }
  await applyPlanChange(db, [{ op: "insert", table: "plan_sessions", rows: [{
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
  }] }], { source: "you" });
  done("/calendar", `?m=${date.slice(0, 7)}`);
}

export async function setSessionStatus(f: FormData) {
  const status = str(f, "status", 10);
  if (!["planned", "skipped"].includes(status)) throw new Error("Bad status");
  const db = await createClient();
  await applyPlanChange(db, [{ op: "update", table: "plan_sessions", id: int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0), patch: { status } }], { source: "you" });
  done(back(f));
}

export async function deleteSession(f: FormData) {
  const db = await createClient();
  await applyPlanChange(db, [{ op: "delete", table: "plan_sessions", ids: [int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0)] }], { source: "you" });
  done(back(f));
}

/** Put back what the morning rules changed. The rules don't look at it again today. */
export async function keepOriginal(f: FormData) {
  const id = int(f, "id", 1, Number.MAX_SAFE_INTEGER, 0);
  const db = await createClient();
  const { data } = await db.from("plan_sessions").select(SESSION_COLS).eq("id", id).maybeSingle();
  const s = data as SessionRow | null;
  if (!s?.original) done("/");
  const o = (s as SessionRow).original as NonNullable<SessionRow["original"]>;
  await applyPlanChange(db, [{ op: "update", table: "plan_sessions", id, patch: {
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
  } }], { source: "you", summary: `Kept the original ${o.title ?? "session"}`, reason: (s as SessionRow).reason });
  done("/");
}

/** Undo one plan change. It goes through applyPlanChange too, so the undo can be undone. */
export async function undoChange(f: FormData) {
  const db = await createClient();
  await undoPlanChange(db, int(f, "version", 1, Number.MAX_SAFE_INTEGER, 0), "you");
  const to = str(f, "back", 80);
  done(to.startsWith("/") && !to.startsWith("//") ? to : "/");
}
