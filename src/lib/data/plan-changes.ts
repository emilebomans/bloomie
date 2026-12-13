// The one road for plan changes. Every write to plan_sessions (and to a
// plan's status) goes through applyPlanChange: it runs the operations, saves
// a plan_versions row with the rows before and after and a diff, and logs a
// 'plan.changed' event. Undo is a change like any other.
import { queueCalendarSync } from "../calendar/queue.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  computeDiff,
  emptySnapshot,
  isEmpty,
  PLAN_TABLES,
  summarize,
  touchedIds,
  touchesSession,
  undoOps,
  type ChangeSource,
  type Diff,
  type PlanOp,
  type PlanTable,
  type Row,
  type Snapshot,
} from "../../engine/changes/changes.ts";
import { emitEvent } from "./events.ts";

export type { PlanOp, ChangeSource } from "../../engine/changes/changes.ts";

export type ChangeMeta = {
  source: ChangeSource;
  /** Why, in a sentence: the rule, the coach's note, or empty for a plain click. */
  reason?: string | null;
  /** Overrides the generated summary, e.g. "New plan: 10K, 12 weeks". */
  summary?: string;
  planId?: number | null;
  /** Only with the admin client (cron). */
  userId?: string;
  /** Don't re-sync the work-calendar invites (the caller does it itself). */
  skipCalendar?: boolean;
};

export type ChangeResult = { versionId: number | null; inserted: Record<PlanTable, number[]>; summary: string };

const CHUNK = 200;
const chunks = <T,>(xs: T[]) => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));

async function fetchRows(db: SupabaseClient, ids: Record<PlanTable, number[]>): Promise<Snapshot> {
  const s = emptySnapshot();
  for (const t of PLAN_TABLES) {
    for (const part of chunks(ids[t])) {
      const { data, error } = await db.from(t).select("*").in("id", part);
      if (error) throw new Error(`Reading ${t}: ${error.message}`);
      s[t].push(...((data ?? []) as Row[]));
    }
    s[t].sort((a, b) => Number(a.id) - Number(b.id));
  }
  return s;
}

export async function applyPlanChange(db: SupabaseClient, ops: PlanOp[], meta: ChangeMeta): Promise<ChangeResult> {
  const touched = touchedIds(ops);
  const before = await fetchRows(db, touched);
  const inserted: Record<PlanTable, number[]> = { plan_sessions: [], plans: [] };
  const now = new Date().toISOString();

  for (const o of ops) {
    if (o.op === "delete") {
      for (const part of chunks(o.ids)) {
        const { error } = await db.from(o.table).delete().in("id", part);
        if (error) throw new Error(`Deleting from ${o.table}: ${error.message}`);
      }
    } else if (o.op === "update") {
      const patch = o.table === "plan_sessions" ? { ...o.patch, updated_at: now } : o.patch;
      const { error } = await db.from(o.table).update(patch).eq("id", o.id);
      if (error) throw new Error(`Updating ${o.table}: ${error.message}`);
    } else {
      const rows = o.rows.map((r) => (meta.userId ? { ...r, user_id: meta.userId } : r));
      for (const part of chunks(rows)) {
        const { data, error } = await db.from(o.table).insert(part).select("id");
        if (error) throw new Error(`Adding to ${o.table}: ${error.message}`);
        inserted[o.table].push(...((data ?? []) as { id: number }[]).map((r) => Number(r.id)));
      }
    }
  }

  const after = await fetchRows(db, { plan_sessions: [...touched.plan_sessions, ...inserted.plan_sessions], plans: [...touched.plans, ...inserted.plans] });
  const diff = computeDiff(before, after);
  if (isEmpty(diff)) return { versionId: null, inserted, summary: "No change" };
  const summary = (meta.summary ?? summarize(diff)).slice(0, 300);
  const planId = meta.planId ?? planIdOf(before, after);
  const { data: v, error } = await db
    .from("plan_versions")
    .insert({
      ...(meta.userId ? { user_id: meta.userId } : {}),
      plan_id: planId,
      source: meta.source,
      summary,
      reason: meta.reason ? meta.reason.slice(0, 500) : null,
      diff,
      before,
      after,
    })
    .select("id")
    .single();
  // The change itself is done; losing its history must not undo it, so this only logs.
  if (error || !v) {
    console.error(`plan_versions: ${error?.message}`);
    return { versionId: null, inserted, summary };
  }
  await emitEvent(
    db,
    { type: "plan.changed", source: meta.source, entity: "plan_version", entityId: v.id, payload: { summary, reason: meta.reason ?? null, added: diff.added.length, removed: diff.removed.length, changed: diff.changed.length } },
    meta.userId,
  );
  // Keep the work-calendar invites in step (Sprint 15+: invites by email).
  if (!meta.skipCalendar) queueCalendarSync(db, meta.userId);
  return { versionId: Number(v.id), inserted, summary };
}

function planIdOf(before: Snapshot, after: Snapshot): number | null {
  for (const s of [after, before]) {
    if (s.plans[0]) return Number(s.plans[0].id);
    const p = s.plan_sessions.find((r) => r.plan_id !== null && r.plan_id !== undefined);
    if (p) return Number(p.plan_id);
  }
  return null;
}

export type VersionRow = { id: number; at: string; source: ChangeSource; summary: string; reason: string | null; diff: Diff; undone_by: number | null; undoes: number | null };
const VERSION_COLS = "id, at, source, summary, reason, diff, undone_by, undoes";

export async function undoPlanChange(db: SupabaseClient, versionId: number, source: ChangeSource = "you"): Promise<ChangeResult> {
  const { data, error } = await db.from("plan_versions").select("id, summary, before, after, undone_by").eq("id", versionId).maybeSingle();
  if (error) throw new Error(error.message);
  const v = data as { id: number; summary: string; before: Snapshot; after: Snapshot; undone_by: number | null } | null;
  if (!v) throw new Error("That change no longer exists.");
  if (v.undone_by) throw new Error("That change was already undone.");
  const ids: Record<PlanTable, number[]> = { plan_sessions: v.after.plan_sessions.map((r) => Number(r.id)), plans: v.after.plans.map((r) => Number(r.id)) };
  const now = await fetchRows(db, ids);
  const current = { plan_sessions: new Set(now.plan_sessions.map((r) => Number(r.id))), plans: new Set(now.plans.map((r) => Number(r.id))) };
  const ops = undoOps(v.before, v.after, current);
  const res = await applyPlanChange(db, ops, { source, summary: `Undid: ${v.summary}`, reason: null });
  if (res.versionId) {
    await db.from("plan_versions").update({ undoes: v.id }).eq("id", res.versionId);
    await db.from("plan_versions").update({ undone_by: res.versionId }).eq("id", v.id);
  }
  return res;
}

/** Recent changes, newest first. With sessionId, only those that touched that session. */
export async function recentPlanChanges(db: SupabaseClient, opts: { limit?: number; sinceDays?: number; sessionId?: number } = {}): Promise<VersionRow[]> {
  let q = db.from("plan_versions").select(VERSION_COLS).order("at", { ascending: false }).limit(opts.sessionId ? 200 : (opts.limit ?? 50));
  if (opts.sinceDays) q = q.gte("at", new Date(Date.now() - opts.sinceDays * 86_400_000).toISOString());
  const { data } = await q;
  let rows = (data ?? []) as VersionRow[];
  if (opts.sessionId) rows = rows.filter((r) => touchesSession(r.diff, opts.sessionId as number)).slice(0, opts.limit ?? 10);
  return rows;
}
