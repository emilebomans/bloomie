// Database side of the compiler and the adaptive engine: levels (seeded from
// history the first time), running the compiler over a date range and saving
// its edits as one plan change, levels after each graded session, and the
// Sunday re-plan.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, daysBetween } from "../../engine/metrics/dates.ts";
import { mondayOf } from "../../engine/shared/format.ts";
import { sportFamily } from "../../engine/shared/sports.ts";
import { compile, type AvailabilityBlock, type CompileResult, type CSession, type Equipment } from "../../engine/compiler/compile.ts";
import { totals, type PlanZones, type Workout } from "../../engine/plan/library.ts";
import { achievedLevel, PROG_ZONES, sessionLevel, workoutLevel, type ProgZone } from "../../engine/plan/levels.ts";
import { applyOutcome, decay, seedLevels, type LevelChange, type Levels } from "../../engine/plan/progression.ts";
import { analyzeIntervals, type LapIn } from "../../engine/analysis/intervals.ts";
import type { ActivityAnalysis } from "../../engine/analysis/analyze.ts";
import type { PlanWeek } from "../../engine/plan/generator.ts";
import { latestZones } from "./zones.ts";
import { activePlan, loadSessions, planZones, sessionWorkout, SESSION_COLS, type SessionRow } from "./plan.ts";
import { applyPlanChange, type ChangeSource, type PlanOp } from "./plan-changes.ts";
import { emitEvent } from "./events.ts";
import { avoidList } from "./memory.ts";

const n = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const own = (userId?: string) => (userId ? { user_id: userId } : {});

// ---------- levels ----------

type LevelRow = { zone: ProgZone; level: number; updated_on: string; last_session_on: string | null; reason: string | null };

export async function loadLevels(db: SupabaseClient, today: string, userId?: string): Promise<Levels> {
  const { data } = await db.from("progression_levels").select("zone, level, updated_on, last_session_on, reason");
  const rows = (data ?? []) as LevelRow[];
  if (rows.length === PROG_ZONES.length) {
    return Object.fromEntries(rows.map((r) => [r.zone, { level: Number(r.level), updatedOn: r.updated_on, lastSessionOn: r.last_session_on, reason: r.reason ?? "" }])) as Levels;
  }
  const seeded = seedLevels(await levelHistoryFromActivities(db, today), today);
  await saveLevels(db, seeded, PROG_ZONES.map((z) => ({ zone: z, from: 0, to: seeded[z].level, reason: seeded[z].reason, date: today })), userId);
  return seeded;
}

/** Levels reached in structured and long runs over the last 12 weeks, from laps (no file downloads). */
async function levelHistoryFromActivities(db: SupabaseClient, today: string): Promise<{ date: string; zone: ProgZone; level: number }[]> {
  const from = addDays(today, -84);
  const [acts, zones] = await Promise.all([db.from("activities").select("id, local_date, sport, duration_s").gte("local_date", from).lte("local_date", today), latestZones(db)]);
  const z = planZones(zones);
  const runs = ((acts.data ?? []) as { id: number; local_date: string; sport: string; duration_s: number | null }[]).filter((a) => sportFamily(a.sport) === "run");
  const out: { date: string; zone: ProgZone; level: number }[] = [];
  for (const a of runs) if (n(a.duration_s)! >= 60 * 60) out.push({ date: a.local_date, zone: "long", level: sessionLevel("long", n(a.duration_s)! / 60, 0, 0) });
  if (!runs.length) return out;
  const { data: laps } = await db.from("laps").select("activity_id, lap_index, start_time, duration_s, distance_m, avg_hr, max_hr, avg_speed_mps, intensity").in("activity_id", runs.map((r) => r.id));
  const by = new Map<number, LapIn[]>();
  for (const l of (laps ?? []) as (LapIn & { activity_id: number })[]) by.set(l.activity_id, [...(by.get(l.activity_id) ?? []), { ...l, duration_s: n(l.duration_s), distance_m: n(l.distance_m), avg_hr: n(l.avg_hr), max_hr: n(l.max_hr), avg_speed_mps: n(l.avg_speed_mps) }]);
  for (const a of runs) {
    const ls = by.get(a.id);
    if (!ls) continue;
    const iv = analyzeIntervals({ samples: [], laps: ls, planned: null });
    if (!iv) continue;
    const rest = ls.filter((l) => l.intensity === "recovery" || l.intensity === "rest").reduce((s, l) => s + Number(l.duration_s ?? 0), 0);
    const lv = achievedLevel(iv.reps.map((r) => ({ seconds: r.seconds, speedMps: r.speedMps })), rest, z);
    if (lv) out.push({ date: a.local_date, zone: lv.zone, level: lv.level });
  }
  return out;
}

export async function saveLevels(db: SupabaseClient, levels: Levels, changes: (LevelChange & { date: string; activityId?: number | null })[], userId?: string): Promise<void> {
  const rows = PROG_ZONES.map((z) => ({ ...own(userId), zone: z, level: levels[z].level, updated_on: levels[z].updatedOn, last_session_on: levels[z].lastSessionOn, reason: levels[z].reason }));
  const up = await db.from("progression_levels").upsert(rows, { onConflict: "user_id,zone" });
  if (up.error) throw new Error(`Levels: ${up.error.message}`);
  if (changes.length) await db.from("level_history").insert(changes.map((c) => ({ ...own(userId), date: c.date, zone: c.zone, from_level: c.from || null, to_level: c.to, reason: c.reason, activity_id: c.activityId ?? null })));
}

export async function levelHistory(db: SupabaseClient, limit = 60) {
  const { data } = await db.from("level_history").select("date, zone, from_level, to_level, reason, activity_id").order("date", { ascending: false }).order("id", { ascending: false }).limit(limit);
  return ((data ?? []) as { date: string; zone: ProgZone; from_level: number | null; to_level: number; reason: string; activity_id: number | null }[]).map((r) => ({ ...r, from_level: n(r.from_level), to_level: Number(r.to_level) }));
}

// ---------- blocks ----------

type BlockRow = { id: number; start_date: string; end_date: string; kind: AvailabilityBlock["kind"]; missing: string[]; note: string | null; version_id: number | null };

export async function loadBlocks(db: SupabaseClient, from: string, to: string): Promise<(AvailabilityBlock & { versionId: number | null })[]> {
  const { data } = await db.from("availability_blocks").select("id, start_date, end_date, kind, missing, note, version_id").gte("end_date", from).lte("start_date", to).order("start_date");
  return ((data ?? []) as BlockRow[]).map((b) => ({ id: b.id, start: b.start_date, end: b.end_date, kind: b.kind, missing: (b.missing ?? []) as Equipment[], note: b.note, versionId: b.version_id }));
}

// ---------- compiling ----------

export function toCSession(r: SessionRow): CSession | null {
  const w = sessionWorkout(r);
  if (!w) return null;
  return { id: r.id, date: r.date, slot: r.slot, type: r.session_type, workout: w, status: r.status, locked: r.rule === "kept" || r.created_by === "user" || r.created_by === "chat" };
}

async function weekCaps(db: SupabaseClient, today: string, from: string, to: string): Promise<Record<string, number>> {
  const [plan, acts] = await Promise.all([activePlan(db), db.from("activities").select("sport, duration_s").gte("local_date", addDays(today, -27)).lte("local_date", today)]);
  const caps: Record<string, number> = {};
  for (const w of (plan?.weeks ?? []) as PlanWeek[]) caps[w.week_start] = w.hours * 1.1;
  const recent = ((acts.data ?? []) as { sport: string; duration_s: number | null }[]).filter((a) => sportFamily(a.sport) === "run").reduce((s, a) => s + Number(a.duration_s ?? 0), 0) / 3600 / 4;
  for (let d = mondayOf(from); d <= to; d = addDays(d, 7)) if (!caps[d]) caps[d] = recent * 1.08 + 0.5;
  return caps;
}

export type CompileRun = CompileResult & { versionId: number | null };

/** Runs the compiler over [from, to] and saves its edits as one plan change (which you can undo). */
export async function compileRange(
  db: SupabaseClient,
  o: { today: string; from: string; to: string; source: ChangeSource; summary: (r: CompileResult) => string; passes?: { layout?: boolean; pick?: boolean }; userId?: string; dryRun?: boolean; extraBlocks?: AvailabilityBlock[] },
): Promise<CompileRun> {
  const [rows, blocks, levels, zones, caps, avoid] = await Promise.all([
    loadSessions(db, addDays(o.from, -7), addDays(o.to, 7)),
    loadBlocks(db, addDays(o.from, -3), o.to),
    loadLevels(db, o.today, o.userId),
    latestZones(db),
    weekCaps(db, o.today, o.from, o.to),
    avoidList(db).catch(() => []),
  ]);
  const z = planZones(zones);
  const sessions = rows.map(toCSession).filter((s): s is CSession => s !== null);
  const r = compile({ today: o.today, from: o.from, to: o.to, sessions, blocks: [...blocks, ...(o.extraBlocks ?? [])], levels, zones: z, weekCaps: caps, passes: o.passes, avoid });
  if (o.dryRun || !r.edits.length) return { ...r, versionId: null };
  const byId = new Map(rows.map((x) => [x.id, x]));
  const ops: PlanOp[] = r.edits.map((e) => {
    const row = byId.get(e.id)!;
    const patch: Record<string, unknown> = { reason: e.reason.slice(0, 500), rule: `compiler.${e.rule}` };
    if (e.after.date !== e.before.date) patch.date = e.after.date;
    if (e.after.slot !== e.before.slot) patch.slot = e.after.slot;
    if (e.after.status !== e.before.status) patch.status = e.after.status;
    if (e.after.workout.key !== e.before.workout.key || e.after.workout.name !== e.before.workout.name) Object.assign(patch, workoutPatch(e.after.workout, z, row), { variant: e.rule === "level" ? "productive" : null });
    patch.original = row.original ?? { session_type: row.session_type, title: row.title, structure: row.structure, planned_duration_s: row.planned_duration_s, planned_tss: row.planned_tss };
    return { op: "update", table: "plan_sessions", id: e.id, patch };
  });
  const res = await applyPlanChange(db, ops, { source: o.source, summary: o.summary(r).slice(0, 200), reason: r.lines.join(" ").slice(0, 1000), userId: o.userId });
  return { ...r, versionId: res.versionId };
}

/** The columns a new workout sets on a planned session. */
export function workoutPatch(w: Workout, z: PlanZones, row: Pick<SessionRow, "structure">) {
  const t = totals(w, z);
  return {
    session_type: w.type,
    title: w.name,
    workout_key: w.key,
    structure: { ...row.structure, workout: w },
    planned_duration_s: t.seconds,
    planned_distance_m: w.sport === "running" ? t.metres : null,
    planned_tss: t.tss,
    level: workoutLevel(w, z)?.level ?? null,
  };
}

export type NewBlock = { start: string; end: string; kind: AvailabilityBlock["kind"]; missing: Equipment[]; note: string | null };

export const blockLabel = (b: NewBlock) => (b.kind === "travel" ? `Travel${b.note ? ` (${b.note})` : ""}` : b.kind === "illness" ? "Ill" : `Heavy work week${b.note ? ` (${b.note})` : ""}`);

/** What a block would change, without saving anything (for the coach's week card). */
export async function previewBlock(db: SupabaseClient, b: NewBlock, today: string): Promise<CompileRun> {
  const from = b.start < today ? today : b.start;
  return compileRange(db, { today, from, to: addDays(b.end, b.kind === "illness" ? 3 : 0), source: "coach", passes: { layout: true, pick: false }, dryRun: true, extraBlocks: [{ id: -1, ...b }], summary: () => "" });
}

/** Saves a block and rebuilds the days around it as one plan change. */
export async function addBlockAndCompile(db: SupabaseClient, b: NewBlock, source: ChangeSource, today: string): Promise<CompileRun> {
  const { data, error } = await db.from("availability_blocks").insert({ start_date: b.start, end_date: b.end, kind: b.kind, missing: b.kind === "travel" ? b.missing : [], note: b.note }).select("id").single();
  if (error) throw new Error(error.message);
  const from = b.start < today ? today : b.start;
  const r = await compileRange(db, { today, from, to: addDays(b.end, b.kind === "illness" ? 3 : 0), source, passes: { layout: true, pick: false }, summary: (x) => `${blockLabel(b)}, ${shortDay(b.start)}–${shortDay(b.end)}: ${x.edits.length} change${x.edits.length === 1 ? "" : "s"}` });
  if (r.versionId) await db.from("availability_blocks").update({ version_id: r.versionId }).eq("id", (data as { id: number }).id);
  await emitEvent(db, { type: "block.added", source, payload: { ...b, changes: r.edits.length, summary: `${blockLabel(b)}: ${r.edits.length} changes` } });
  return r;
}

// ---------- jobs ----------

/** Levels from newly analysed activities that completed a planned key session; then re-picks the coming week if anything moved. */
export async function progressFromActivities(db: SupabaseClient, activityIds: number[], today: string, userId?: string): Promise<LevelChange[]> {
  if (!activityIds.length) return [];
  const [analyses, done] = await Promise.all([
    db.from("activity_analysis").select("activity_id, plan_session_id, result").in("activity_id", activityIds).not("plan_session_id", "is", null),
    db.from("level_history").select("activity_id").in("activity_id", activityIds),
  ]);
  const seen = new Set(((done.data ?? []) as { activity_id: number }[]).map((d) => d.activity_id));
  const todo = ((analyses.data ?? []) as { activity_id: number; plan_session_id: number; result: ActivityAnalysis }[]).filter((a) => !seen.has(a.activity_id));
  if (!todo.length) return [];
  const levels = await loadLevels(db, today, userId);
  const z = planZones(await latestZones(db));
  const changes: (LevelChange & { date: string; activityId: number })[] = [];
  for (const a of todo) {
    const [{ data: s }, { data: act }, { data: log }] = await Promise.all([
      db.from("plan_sessions").select(SESSION_COLS).eq("id", a.plan_session_id).maybeSingle(),
      db.from("activities").select("local_date, duration_s").eq("id", a.activity_id).maybeSingle(),
      db.from("workout_logs").select("rpe").eq("activity_id", a.activity_id).maybeSingle(),
    ]);
    const row = s as SessionRow | null;
    const w = row ? sessionWorkout(row) : null;
    const wl = w ? workoutLevel(w, z) : null;
    if (!row || !wl || !act) continue;
    const ac = act as { local_date: string; duration_s: number | null };
    const iv = a.result.intervals;
    const { state, change } = applyOutcome(levels[wl.zone], {
      date: ac.local_date,
      zone: wl.zone,
      plannedLevel: wl.level,
      reps: iv?.planned ? { total: iv.planned, hit: iv.hit, close: iv.close, missed: iv.missed + Math.max(0, iv.planned - iv.reps.length) } : null,
      rpe: n((log as { rpe: number | null } | null)?.rpe),
      completion: row.planned_duration_s && ac.duration_s ? Number(ac.duration_s) / row.planned_duration_s : null,
      decouplingPct: a.result.decoupling?.pct ?? null,
      label: `${shortDay(ac.local_date)} ${w!.name}`,
    });
    levels[wl.zone] = state;
    changes.push({ ...change, date: ac.local_date, activityId: a.activity_id });
  }
  if (!changes.length) return [];
  await saveLevels(db, levels, changes, userId);
  const moved = changes.filter((c) => c.from !== c.to);
  if (moved.length) {
    await compileRange(db, { today, from: today, to: addDays(today, 6), source: "rule", passes: { layout: false, pick: true }, userId, summary: (r) => `Levels updated: ${moved.map((c) => `${c.zone} ${c.from.toFixed(1)} → ${c.to.toFixed(1)}`).join(", ")}${r.edits.length ? `; ${r.edits.length} session${r.edits.length === 1 ? "" : "s"} adjusted` : ""}` });
  }
  await emitEvent(db, { type: "levels.updated", source: "rule", payload: { changes, summary: changes.map((c) => c.reason).join("; ") } }, userId);
  return changes;
}

/** Fades levels not trained for over 14 days. */
export async function decayLevels(db: SupabaseClient, today: string, userId?: string): Promise<LevelChange[]> {
  const levels = await loadLevels(db, today, userId);
  const ch = decay(levels, today);
  if (ch.length) await saveLevels(db, levels, ch.map((c) => ({ ...c, date: today })), userId);
  return ch;
}

/** On Sundays: re-plan the coming week and keep the diff for Today. Runs once per week. */
export async function weeklyReplan(db: SupabaseClient, today: string, opts: { userId?: string; force?: boolean } = {}): Promise<{ ran: boolean; lines: string[] }> {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  if (dow !== 0 && !opts.force) return { ran: false, lines: [] };
  const mon = dow === 0 ? addDays(today, 1) : addDays(mondayOf(today), 7);
  const { data: existing } = await db.from("weekly_replans").select("week_start").eq("week_start", mon).maybeSingle();
  if (existing && !opts.force) return { ran: false, lines: [] };
  const r = await compileRange(db, { today, from: mon, to: addDays(mon, 6), source: "rule", userId: opts.userId, summary: (x) => `Week of ${shortDay(mon)} re-planned: ${x.edits.length} change${x.edits.length === 1 ? "" : "s"}` });
  const up = await db.from("weekly_replans").upsert({ ...own(opts.userId), week_start: mon, version_id: r.versionId, lines: r.lines, problems: r.problems, created_at: new Date().toISOString() }, { onConflict: "user_id,week_start" });
  if (up.error) throw new Error(`Weekly re-plan: ${up.error.message}`);
  return { ran: true, lines: r.lines };
}

export async function latestReplan(db: SupabaseClient, today: string) {
  const { data } = await db.from("weekly_replans").select("week_start, version_id, lines, problems, created_at").gte("week_start", addDays(today, -6)).order("week_start", { ascending: false }).limit(1);
  const r = data?.[0] as { week_start: string; version_id: number | null; lines: string[]; problems: string[]; created_at: string } | undefined;
  return r && daysBetween(r.created_at.slice(0, 10), today) <= 2 ? r : null;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function shortDay(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}
