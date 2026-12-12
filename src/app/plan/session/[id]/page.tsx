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

export const dynamic = "force-dynamic";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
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
      <section className="panel" style={{ maxWidth: 720 }}>
        <SessionCard s={s} z={planZones(zones)} match={m} back="calendar" />
      </section>
      <div style={{ maxWidth: 720, marginTop: 16 }}>
        <PlanChanges changes={changes} back={`/plan/session/${s.id}`} title="Changes to this session" />
      </div>
    </main>
  );
}
