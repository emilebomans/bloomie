import { setSessionTime } from "@/app/settings/calendar/actions.ts";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server.ts";
import { todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayLong } from "@/engine/shared/format.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { planZones, SESSION_COLS, type SessionRow } from "@/lib/data/plan.ts";
import { matchPlan } from "@/engine/plan/compliance.ts";
import { SessionCard } from "@/components/plan/SessionCard.tsx";
import { recentPlanChanges } from "@/lib/data/plan-changes.ts";
import { PlanChanges } from "@/components/plan/PlanChanges.tsx";
import { getFlag } from "@/lib/data/settings.ts";
import { moveSessionForm } from "@/app/plan/compiler-actions.ts";

export const dynamic = "force-dynamic";

export default async function SessionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ moved?: string; blocked?: string; timed?: string; error?: string }> }) {
  const { id } = await params;
  const { moved, blocked, timed, error } = await searchParams;
  const db = await createClient();
  const { data } = await db.from("plan_sessions").select(SESSION_COLS).eq("id", Number(id)).maybeSingle();
  const s = data as SessionRow | null;
  if (!s) notFound();
  const [zones, acts, changes] = await Promise.all([latestZones(db), db.from("activities").select("id, local_date, sport, duration_s, tss").eq("local_date", s.date), getFlag(db, "undo_bar").then((on) => (on ? recentPlanChanges(db, { sessionId: s.id, limit: 5 }) : []))]);
  const m = matchPlan(
    [{ id: s.id, date: s.date, type: s.session_type, seconds: s.planned_duration_s, tss: s.planned_tss, status: s.status }],
    ((acts.data ?? []) as { id: number; local_date: string; sport: string; duration_s: number | null; tss: number | null }[]).map((a) => ({ id: a.id, date: a.local_date, sport: a.sport, seconds: a.duration_s === null ? null : Number(a.duration_s), tss: a.tss === null ? null : Number(a.tss) })),
    todayIso(TIME_ZONE),
  ).byPlan.get(s.id);
  return (
    <main>
      <div className="page-head">
        <div>
          <p className="small muted" style={{ marginBottom: 4 }}>
            <Link href={`/calendar?m=${s.date.slice(0, 7)}`}>Calendar</Link> · <Link href="/plan">Plan</Link>
          </p>
          <h1>{fmtDayLong(s.date)}</h1>
        </div>
      </div>
      {moved ? <p className="notice" role="status" style={{ maxWidth: 720 }}>Moved. The rules checked it first.</p> : null}
      {blocked ? <p className="notice warn" role="alert" style={{ maxWidth: 720 }}>{blocked}</p> : null}
      {timed ? <p className="notice" role="status" style={{ maxWidth: 720 }}>Time saved; the calendar invite follows.</p> : null}
      {error ? <p className="notice warn" role="alert" style={{ maxWidth: 720 }}>{error}</p> : null}
      <section className="panel" style={{ maxWidth: 720 }}>
        <SessionCard s={s} z={planZones(zones)} match={m} back="calendar" />
        {s.status === "planned" && s.date >= todayIso(TIME_ZONE) && !m?.activityId ? (
          <form action={moveSessionForm} className="row" style={{ gap: 8, marginTop: 12, alignItems: "end" }}>
            <input type="hidden" name="id" value={s.id} />
            <label className="small">Move to <input name="date" type="date" min={todayIso(TIME_ZONE)} defaultValue={s.date} required /></label>
            <button type="submit" className="quiet small-btn">Move</button>
          </form>
        ) : null}
        {s.status === "planned" && s.date >= todayIso(TIME_ZONE) && s.session_type !== "rest" ? (
          <form action={setSessionTime} className="row" style={{ gap: 8, marginTop: 8, alignItems: "end" }}>
            <input type="hidden" name="id" value={s.id} />
            <label className="small">Start time <input name="start_time" type="time" defaultValue={s.start_time ? s.start_time.slice(0, 5) : ""} /></label>
            <button type="submit" className="quiet small-btn">Set time</button>
            <span className="small muted">Empty = the default for {s.slot === "am" ? "mornings" : s.slot === "pm" ? "afternoons" : "the day"} (Settings → Calendar).</span>
          </form>
        ) : null}
      </section>
      <div style={{ maxWidth: 720, marginTop: 16 }}>
        <PlanChanges changes={changes} back={`/plan/session/${s.id}`} title="Changes to this session" />
      </div>
    </main>
  );
}
