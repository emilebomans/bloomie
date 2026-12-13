"use server";
// Sprint 12 actions: move a session (drag or form), pick a variant, add or
// remove an availability block, re-plan next week now, and accept or dismiss
// suggested zones. Every plan change goes through the guard and applyPlanChange.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { checkChange } from "@/engine/guard/guard.ts";
import { guardState } from "@/lib/coach/state.ts";
import { applyPlanChange, undoPlanChange } from "@/lib/data/plan-changes.ts";
import { planZones, sessionWorkout, SESSION_COLS, type SessionRow } from "@/lib/data/plan.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { compileRange, loadLevels, weeklyReplan, workoutPatch } from "@/lib/data/compiler.ts";
import { variantsFor, VARIANT_LABEL, type VariantKind } from "@/engine/plan/variants.ts";
import type { Equipment } from "@/engine/compiler/compile.ts";
import { emitEvent } from "@/lib/data/events.ts";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const short = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
};
const refresh = () => {
  for (const p of ["/", "/calendar", "/plan", "/performance"]) revalidatePath(p);
};

/** Move one planned session to another day, if the rules allow. Used by Calendar drag and drop. */
export async function moveSession(id: number, date: string): Promise<{ ok: boolean; message: string }> {
  if (!Number.isInteger(id) || !ISO.test(date)) return { ok: false, message: "Pick a day." };
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const { data } = await db.from("plan_sessions").select(SESSION_COLS).eq("id", id).maybeSingle();
  const s = data as SessionRow | null;
  if (!s) return { ok: false, message: "That session isn't in the plan." };
  if (s.date === date) return { ok: true, message: "" };
  const check = checkChange({ kind: "move", session_id: id, new_date: date, reason: "Moved by you" }, await guardState(db, today));
  if (!check.ok) return { ok: false, message: `Not moved: ${check.problems.join(" ")}` };
  await applyPlanChange(db, [{ op: "update", table: "plan_sessions", id, patch: { date, rule: "kept", reason: `Moved by you from ${short(s.date)}.` } }], { source: "you", summary: `Moved ${s.title ?? s.session_type} from ${short(s.date)} to ${short(date)}` });
  refresh();
  return { ok: true, message: `Moved ${s.title ?? "the session"} to ${short(date)}. The rules checked it: no quality on back-to-back days, at most 2 hard days in a row, no VO2max next to the long run, weekly cap kept.` };
}

/** The same, from a form (the session page, for phones). */
export async function moveSessionForm(f: FormData) {
  const id = Number(f.get("id"));
  const date = String(f.get("date") ?? "");
  const r = await moveSession(id, date);
  redirect(`/plan/session/${id}?${r.ok ? "moved=1" : `blocked=${encodeURIComponent(r.message.slice(0, 400))}`}`);
}

/** Swap today's key session for one of its three versions. */
export async function chooseVariant(f: FormData) {
  const id = Number(f.get("id"));
  const kind = String(f.get("variant") ?? "") as VariantKind;
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const { data } = await db.from("plan_sessions").select(SESSION_COLS).eq("id", id).maybeSingle();
  const s = data as SessionRow | null;
  const w = s ? sessionWorkout(s) : null;
  if (!s || !w) redirect("/");
  const base = (s.original?.structure?.workout as typeof w | undefined) ?? w;
  const [levels, zones, ready] = await Promise.all([loadLevels(db, today), latestZones(db), db.from("readiness_daily").select("color").eq("date", today).maybeSingle()]);
  const z = planZones(zones);
  const v = variantsFor(base, levels, z, ((ready.data as { color: "green" | "amber" | "red" } | null)?.color ?? null)).find((x) => x.kind === kind);
  if (!v) redirect("/?variant=gone");
  const check = checkChange({ kind: "swap", session_id: id, workout_key: v.workout.key, reason: `${VARIANT_LABEL[kind]} version` }, await guardState(db, today));
  if (!check.ok && v.workout.key !== w!.key) redirect(`/?blocked=${encodeURIComponent(check.problems.join(" ").slice(0, 400))}`);
  await applyPlanChange(
    db,
    [{ op: "update", table: "plan_sessions", id, patch: { ...workoutPatch(v.workout, z, s!), variant: kind, rule: "kept", reason: `You chose the ${VARIANT_LABEL[kind].toLowerCase()} version: ${v.reason}`.slice(0, 500), original: s!.original ?? { session_type: s!.session_type, title: s!.title, structure: s!.structure, planned_duration_s: s!.planned_duration_s, planned_tss: s!.planned_tss } } }],
    { source: "you", summary: `${VARIANT_LABEL[kind]} version: ${v.workout.name}` },
  );
  refresh();
  redirect("/");
}

/** Add a travel, illness or heavy-work block, then rebuild the affected days around it. */
export async function addBlock(f: FormData) {
  const start = String(f.get("start") ?? "");
  const end = String(f.get("end") ?? "") || start;
  const kind = String(f.get("kind") ?? "");
  const back = `/calendar?m=${start.slice(0, 7)}`;
  if (!ISO.test(start) || !ISO.test(end) || end < start || !["travel", "illness", "work"].includes(kind)) redirect(`${back}&blocked=${encodeURIComponent("Check the dates and the kind of block.")}`);
  const missing = (["pool", "bike", "gym", "run"] as Equipment[]).filter((e) => f.get(`missing_${e}`) === "on");
  const note = String(f.get("note") ?? "").trim().slice(0, 80) || null;
  const db = await createClient();
  const today = todayIso(TIME_ZONE);
  const { data: b, error } = await db.from("availability_blocks").insert({ start_date: start, end_date: end, kind, missing: kind === "travel" ? missing : [], note }).select("id").single();
  if (error) throw new Error(error.message);
  const label = kind === "travel" ? `Travel${note ? ` (${note})` : ""}` : kind === "illness" ? "Ill" : `Heavy work week${note ? ` (${note})` : ""}`;
  const from = start < today ? today : start;
  const r = await compileRange(db, { today, from, to: addDays(end, kind === "illness" ? 3 : 0), source: "you", passes: { layout: true, pick: false }, summary: (x) => `${label}, ${short(start)}–${short(end)}: ${x.edits.length} change${x.edits.length === 1 ? "" : "s"}` });
  if (r.versionId) await db.from("availability_blocks").update({ version_id: r.versionId }).eq("id", (b as { id: number }).id);
  await emitEvent(db, { type: "block.added", source: "you", payload: { kind, start, end, missing, changes: r.edits.length, summary: `${label}: ${r.edits.length} changes` } });
  refresh();
  const msg = r.edits.length ? `${label} added. ${r.lines.join(" ")}${r.problems.length ? ` ${r.problems.join(" ")}` : ""}` : `${label} added. Nothing in the plan needed to change.`;
  redirect(`${back}&replanned=${encodeURIComponent(msg.slice(0, 1500))}`);
}

/** Remove a block and undo the plan change it made. */
export async function deleteBlock(f: FormData) {
  const id = Number(f.get("id"));
  const db = await createClient();
  const { data } = await db.from("availability_blocks").select("start_date, version_id").eq("id", id).maybeSingle();
  const b = data as { start_date: string; version_id: number | null } | null;
  if (b?.version_id) {
    const { data: v } = await db.from("plan_versions").select("undone_by").eq("id", b.version_id).maybeSingle();
    if (!(v as { undone_by: number | null } | null)?.undone_by) await undoPlanChange(db, b.version_id, "you");
  }
  await db.from("availability_blocks").delete().eq("id", id);
  refresh();
  redirect(`/calendar?m=${(b?.start_date ?? todayIso(TIME_ZONE)).slice(0, 7)}`);
}

/** Re-plan next week now, without waiting for Sunday. */
export async function replanNow() {
  const db = await createClient();
  const { data: me } = await db.auth.getUser();
  if (!me.user) redirect("/login");
  await weeklyReplan(db, todayIso(TIME_ZONE), { force: true });
  refresh();
  redirect("/?replanned=1");
}

/** Take the suggested zones: heart rate only, or heart rate and pace. */
export async function acceptZones(f: FormData) {
  const lthr = Number(f.get("lthr"));
  const lt1 = Number(f.get("lt1_hr"));
  const pace = Number(f.get("pace"));
  const withPace = f.get("what") === "all";
  if (!(lthr > 120 && lthr < 220)) redirect("/");
  const db = await createClient();
  const cur = await latestZones(db);
  const today = todayIso(TIME_ZONE);
  const { error } = await db.from("zones").upsert({
    valid_from: today,
    lthr: Math.round(lthr),
    resting_hr: cur?.resting_hr ?? 52,
    max_hr: cur?.max_hr ?? null,
    lt1_hr: lt1 > 100 ? Math.round(lt1) : cur?.lt1_hr ?? null,
    threshold_pace_s_per_km: withPace && pace > 150 && pace < 600 ? Math.round(pace) : cur?.threshold_pace_s_per_km ?? null,
    notes: `From the rolling threshold estimate, held 14 days (${withPace ? "heart rate and pace" : "heart rate only"}).`,
  }, { onConflict: "user_id,valid_from" });
  if (error) throw new Error(error.message);
  await emitEvent(db, { type: "zones.accepted", source: "you", payload: { lthr, pace: withPace ? pace : null, summary: `Zones updated: LTHR ${lthr}` } });
  refresh();
  redirect("/?zones=1");
}

export async function dismissZones(f: FormData) {
  const key = String(f.get("key") ?? "").slice(0, 40);
  const db = await createClient();
  await db.from("settings").upsert({ key: "zones.dismissed", value: key, updated_at: new Date().toISOString() }, { onConflict: "user_id,key" });
  revalidatePath("/");
  redirect("/");
}
