// The coach speaks first: one note a day on Today when something is new, and a
// weekly note on Sundays. The daily one is a short brief written by a model from the
// day's facts (Sprint 23), or the rules' own sentence when no model answers.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "../../engine/metrics/dates.ts";
import { mondayOf } from "../../engine/shared/format.ts";
import { sportFamily } from "../../engine/shared/sports.ts";
import { easyDriftNote, pickNote, weeklyNote, type NoteCandidate } from "../../engine/coach/notes.ts";
import { ZONE_LABEL, type ProgZone } from "../../engine/plan/levels.ts";
import { hrBands, latestZones } from "./zones.ts";
import { getAthleteState } from "./state.ts";
import { writeBrief } from "./brief.ts";

const own = (userId?: string) => (userId ? { user_id: userId } : {});
export type Note = { id: number; date: string; kind: "daily" | "weekly"; key: string; text: string; link: string | null; dismissed: boolean };

export async function dailyCandidates(db: SupabaseClient, today: string): Promise<NoteCandidate[]> {
  const out: NoteCandidate[] = [];
  const [acts, planned, zones, levels, facts, state] = await Promise.all([
    db.from("activities").select("local_date, sport, duration_s, avg_hr").gte("local_date", addDays(today, -13)).lte("local_date", today),
    db.from("plan_sessions").select("date, session_type").gte("date", addDays(today, -13)).lte("date", today),
    latestZones(db),
    db.from("level_history").select("date, zone, from_level, to_level, reason").gte("date", addDays(today, -1)).not("from_level", "is", null),
    db.from("memory_facts").select("key, text, created_at").eq("confirmed", false).eq("dismissed", false).gte("created_at", `${addDays(today, -2)}T00:00:00Z`),
    getAthleteState(db, today).catch(() => null),
  ]);
  const quality = new Set(((planned.data ?? []) as { date: string; session_type: string }[]).filter((p) => ["threshold", "hard", "race"].includes(p.session_type)).map((p) => p.date));
  const runs = ((acts.data ?? []) as { local_date: string; sport: string; duration_s: number | null; avg_hr: number | null }[])
    .filter((a) => sportFamily(a.sport) === "run")
    .map((a) => ({ date: a.local_date, avgHr: a.avg_hr === null ? null : Number(a.avg_hr), easy: !quality.has(a.local_date) && Number(a.duration_s ?? 0) <= 75 * 60 }));
  const drift = easyDriftNote(runs, hrBands(zones).lt1, today);
  if (drift) out.push(drift);
  for (const l of (levels.data ?? []) as { date: string; zone: ProgZone; from_level: number; to_level: number; reason: string }[]) {
    if (Number(l.from_level) === Number(l.to_level)) continue;
    const up = Number(l.to_level) > Number(l.from_level);
    out.push({ key: `level:${l.zone}:${l.date}`, priority: 7, text: `Your ${ZONE_LABEL[l.zone].toLowerCase()} level went ${Number(l.from_level).toFixed(1)} → ${Number(l.to_level).toFixed(1)}: ${l.reason}. ${up ? "The next session in that zone steps up a little." : "The next one is a little easier, to rebuild."}`, link: "/metrics/performance" });
  }
  for (const f of (facts.data ?? []) as { key: string; text: string }[]) out.push({ key: `fact:${f.key}`, priority: 5, text: `I noticed something: ${f.text}. Should I remember it? Confirm or delete it under Settings → What Bloomie knows.`, link: "/settings/memory" });
  const d = state?.insights.daily;
  if (d) out.push({ key: `insight:${d.key}`, priority: 3 + d.severity, text: `${d.title}. ${d.action}`, link: "/plan/insights" });
  return out;
}

export async function writeDailyNote(db: SupabaseClient, today: string, userId?: string): Promise<Note | null> {
  // One a day: jobs run many times, and a note you dismissed must stay away.
  const { data: have, error: readErr } = await db.from("coach_notes").select("id").eq("date", today).eq("kind", "daily").maybeSingle();
  if (have || readErr) return null;
  const [cands, recent] = await Promise.all([dailyCandidates(db, today), db.from("coach_notes").select("key").gte("date", addDays(today, -7))]);
  const pick = pickNote(cands, new Set(((recent.data ?? []) as { key: string }[]).map((r) => r.key)));
  // Claude's brief says it all in one note; without a model, the rules' own note stays.
  const brief = await writeBrief(db, today, pick?.text ?? null, userId).catch((e) => (console.error(`brief: ${e instanceof Error ? e.message : String(e)}`), null));
  if (!pick && !brief) return null;
  const { data, error } = await db.from("coach_notes").upsert({ ...own(userId), date: today, kind: "daily", key: pick?.key ?? `brief:${today}`, text: brief ?? pick!.text, link: pick?.link ?? null, dismissed: false }, { onConflict: "user_id,date,kind" }).select("id, date, kind, key, text, link, dismissed").single();
  if (error) throw new Error(`Coach note: ${error.message}`);
  return data as Note;
}

/** Sundays: the week in a few sentences. */
export async function writeWeeklyNote(db: SupabaseClient, today: string, userId?: string): Promise<Note | null> {
  if (new Date(`${today}T00:00:00Z`).getUTCDay() !== 0) return null;
  const mon = mondayOf(today);
  const { data: have, error: readErr } = await db.from("coach_notes").select("id").eq("date", today).eq("kind", "weekly").maybeSingle();
  if (have || readErr) return null;
  const next = addDays(mon, 7);
  const [planned, acts, replan, levels, facts, nextKey] = await Promise.all([
    db.from("plan_sessions").select("date, status").gte("date", mon).lte("date", today).neq("session_type", "rest"),
    db.from("activities").select("local_date, sport, duration_s").gte("local_date", mon).lte("local_date", today),
    db.from("weekly_replans").select("lines").eq("week_start", next).maybeSingle(),
    db.from("level_history").select("zone, from_level, to_level").gte("date", mon).not("from_level", "is", null),
    db.from("memory_facts").select("text").gte("created_at", `${mon}T00:00:00Z`).eq("dismissed", false),
    db.from("plan_sessions").select("date, title, session_type").gte("date", next).lte("date", addDays(next, 6)).in("session_type", ["threshold", "hard", "long", "race"]).eq("status", "planned").order("date"),
  ]);
  const a = (acts.data ?? []) as { local_date: string; sport: string; duration_s: number | null }[];
  const ps = (planned.data ?? []) as { date: string; status: string }[];
  const doneDays = new Set(a.map((x) => x.local_date));
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const text = weeklyNote({
    weekStart: mon,
    planned: ps.length,
    done: ps.filter((p) => p.status === "done" || doneDays.has(p.date)).length,
    runHours: a.filter((x) => sportFamily(x.sport) === "run").reduce((s, x) => s + Number(x.duration_s ?? 0), 0) / 3600,
    replanLines: ((replan.data as { lines: string[] } | null)?.lines ?? []),
    levelChanges: ((levels.data ?? []) as { zone: ProgZone; from_level: number; to_level: number }[]).filter((l) => Number(l.from_level) !== Number(l.to_level)).map((l) => `${ZONE_LABEL[l.zone].toLowerCase()} ${Number(l.from_level).toFixed(1)} → ${Number(l.to_level).toFixed(1)}`),
    newFacts: ((facts.data ?? []) as { text: string }[]).map((f) => f.text).slice(0, 3),
    nextKey: ((nextKey.data ?? []) as { date: string; title: string | null; session_type: string }[]).map((s) => `${DAYS[new Date(`${s.date}T00:00:00Z`).getUTCDay()]} ${s.title ?? s.session_type}`),
  });
  const { data, error } = await db.from("coach_notes").upsert({ ...own(userId), date: today, kind: "weekly", key: `weekly:${mon}`, text, link: "/plan", dismissed: false }, { onConflict: "user_id,date,kind" }).select("id, date, kind, key, text, link, dismissed").single();
  if (error) throw new Error(`Weekly note: ${error.message}`);
  return data as Note;
}

/** Today's note, and the weekly note for a day after Sunday. */
export async function notesForToday(db: SupabaseClient, today: string): Promise<Note[]> {
  const { data } = await db.from("coach_notes").select("id, date, kind, key, text, link, dismissed").gte("date", addDays(today, -1)).eq("dismissed", false).order("date", { ascending: false });
  const rows = (data ?? []) as Note[];
  return [rows.find((n) => n.kind === "daily" && n.date === today), rows.find((n) => n.kind === "weekly")].filter((n): n is Note => !!n);
}
