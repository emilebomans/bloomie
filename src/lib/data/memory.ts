// What Bloomie knows about you: facts you told the coach, and patterns found in
// your behaviour, which wait as "Remember this?" until you confirm them.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { sportFamily } from "../../engine/shared/sports.ts";
import { extractFacts, type Avoid, type FactDraft, type FactKind, type PastSession } from "../../engine/coach/memory.ts";

export type Fact = { id: number; key: string; kind: FactKind; text: string; source: "you" | "coach" | "behaviour"; evidence: string | null; data: { avoid?: Avoid } | null; confirmed: boolean; dismissed: boolean; created_at: string; updated_at: string };
const own = (userId?: string) => (userId ? { user_id: userId } : {});

export async function loadFacts(db: SupabaseClient, opts: { includeDismissed?: boolean } = {}): Promise<Fact[]> {
  let q = db.from("memory_facts").select("id, key, kind, text, source, evidence, data, confirmed, dismissed, created_at, updated_at").order("created_at", { ascending: false });
  if (!opts.includeDismissed) q = q.eq("dismissed", false);
  const { data } = await q;
  return (data ?? []) as Fact[];
}

/** Confirmed "avoid" facts, for the compiler. */
export async function avoidList(db: SupabaseClient): Promise<{ weekday: number; slot: "pm" | "any"; text: string }[]> {
  const { data } = await db.from("memory_facts").select("text, data").eq("kind", "avoid").eq("confirmed", true).eq("dismissed", false);
  return ((data ?? []) as { text: string; data: { avoid?: Avoid } | null }[]).filter((f) => f.data?.avoid).map((f) => ({ ...f.data!.avoid!, text: f.text }));
}

/** Saves new drafts as suggestions; a key already known (confirmed, pending or deleted) is left alone. */
export async function saveDrafts(db: SupabaseClient, drafts: FactDraft[], source: Fact["source"], userId?: string, confirmed = false): Promise<number> {
  if (!drafts.length) return 0;
  const { data } = await db.from("memory_facts").select("key").in("key", drafts.map((d) => d.key));
  const known = new Set(((data ?? []) as { key: string }[]).map((r) => r.key));
  const fresh = drafts.filter((d) => !known.has(d.key));
  if (!fresh.length) return 0;
  const { error } = await db.from("memory_facts").insert(fresh.map((d) => ({ ...own(userId), key: d.key, kind: d.kind, text: d.text, source, evidence: d.evidence, data: d.data, confirmed })));
  if (error) throw new Error(`Memory: ${error.message}`);
  return fresh.length;
}

/** The nightly look at your behaviour over the last 8 weeks. */
export async function learnFacts(db: SupabaseClient, today: string, userId?: string): Promise<number> {
  const from = addDays(today, -56);
  const [sessions, acts, logs, health] = await Promise.all([
    db.from("plan_sessions").select("date, slot, session_type, status").gte("date", from).lt("date", today),
    db.from("activities").select("id, local_date, sport, duration_s").gte("local_date", from).lt("local_date", today),
    db.from("workout_logs").select("activity_id, rpe").not("rpe", "is", null),
    db.from("daily_health").select("date, hrv_ms").gte("date", addDays(from, -7)).lte("date", today),
  ]);
  const actRows = (acts.data ?? []) as { id: number; local_date: string; sport: string; duration_s: number | null }[];
  const doneOn = new Map<string, string[]>();
  for (const a of actRows) doneOn.set(a.local_date, [...(doneOn.get(a.local_date) ?? []), sportFamily(a.sport)]);
  const past: PastSession[] = ((sessions.data ?? []) as { date: string; slot: PastSession["slot"]; session_type: string; status: string }[]).map((s) => ({
    date: s.date,
    slot: s.slot,
    type: s.session_type,
    outcome: s.status === "skipped" ? "skipped" : s.status === "done" || (doneOn.get(s.date) ?? []).length ? "done" : "missed",
  }));
  // RPE by the planned type of that day.
  const typeOn = new Map(past.map((p) => [p.date, p.type]));
  const rpe = new Map(((logs.data ?? []) as { activity_id: number; rpe: number }[]).map((l) => [l.activity_id, Number(l.rpe)]));
  const rated = actRows.filter((a) => rpe.has(a.id) && typeOn.has(a.local_date)).map((a) => ({ date: a.local_date, type: typeOn.get(a.local_date)!, rpe: rpe.get(a.id)! }));
  // HRV the morning after runs of 75 min or more.
  const hrv = new Map(((health.data ?? []) as { date: string; hrv_ms: number | null }[]).filter((h) => h.hrv_ms).map((h) => [h.date, Number(h.hrv_ms)]));
  const hrvAfterLong = actRows
    .filter((a) => sportFamily(a.sport) === "run" && Number(a.duration_s ?? 0) >= 75 * 60 && hrv.has(addDays(a.local_date, 1)))
    .map((a) => {
      const base = Array.from({ length: 7 }, (_, i) => hrv.get(addDays(a.local_date, -i))).filter((v): v is number => v !== undefined);
      return base.length >= 4 ? { date: a.local_date, hrv: hrv.get(addDays(a.local_date, 1))!, baseline: base.reduce((x, y) => x + y, 0) / base.length } : null;
    })
    .filter((x): x is { date: string; hrv: number; baseline: number } => x !== null);
  // Experiment results are passed in by the caller that already computes them (Insights → What worked); none here.
  return saveDrafts(db, extractFacts({ sessions: past, rated, hrvAfterLong }), "behaviour", userId);
}

/** Stores a fact as confirmed (from a coach card or Settings). An avoid fact rebuilds the next 4 weeks around it. */
export async function confirmFact(db: SupabaseClient, f: { kind: FactKind; text: string; data: { avoid?: Avoid } | null; key: string }, source: Fact["source"], today: string): Promise<{ moved: number }> {
  const { data } = await db.from("memory_facts").select("id").eq("key", f.key).maybeSingle();
  if (data) await db.from("memory_facts").update({ text: f.text, data: f.data, confirmed: true, dismissed: false, updated_at: new Date().toISOString() }).eq("id", (data as { id: number }).id);
  else {
    const { error } = await db.from("memory_facts").insert({ key: f.key, kind: f.kind, text: f.text, source, evidence: null, data: f.data, confirmed: true });
    if (error) throw new Error(`Memory: ${error.message}`);
  }
  if (!f.data?.avoid) return { moved: 0 };
  const { compileRange } = await import("./compiler.ts");
  const r = await compileRange(db, { today, from: today, to: addDays(today, 27), source: "you", passes: { layout: true, pick: false }, summary: (x) => `${f.text}: ${x.edits.length} session${x.edits.length === 1 ? "" : "s"} moved` });
  return { moved: r.edits.length };
}

export async function setFact(db: SupabaseClient, id: number, patch: { text?: string; confirmed?: boolean; dismissed?: boolean }): Promise<Fact | null> {
  const { data, error } = await db.from("memory_facts").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select("id, key, kind, text, source, evidence, data, confirmed, dismissed, created_at, updated_at").maybeSingle();
  if (error) throw new Error(error.message);
  return data as Fact | null;
}
