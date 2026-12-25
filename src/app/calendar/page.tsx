// Month calendar: workouts, daily metrics and a weekly summary column.
import { bigDays } from "@/lib/data/nutrition-day.ts";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { mondayOf } from "@/engine/shared/format.ts";
import { hrBands, latestZones } from "@/lib/data/zones.ts";
import { CalendarView, type Act, type Health, type Lap, type Load } from "@/components/CalendarView.tsx";
import { loadSessions } from "@/lib/data/plan.ts";
import { matchPlan } from "@/engine/plan/compliance.ts";
import { recentPlanChanges } from "@/lib/data/plan-changes.ts";
import { PlanChanges } from "@/components/plan/PlanChanges.tsx";
import { getFlag } from "@/lib/data/settings.ts";
import { loadBlocks } from "@/lib/data/compiler.ts";
import { BlocksPanel } from "@/components/plan/BlocksPanel.tsx";
import { CalendarDnD } from "@/components/plan/CalendarDnD.tsx";

export const dynamic = "force-dynamic";

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ m?: string; blocked?: string; replanned?: string; added?: string }> }) {
  const { m, blocked, replanned, added } = await searchParams;
  const today = todayIso(TIME_ZONE);
  const monthStart = /^\d{4}-\d{2}$/.test(m ?? "") ? `${m}-01` : `${today.slice(0, 7)}-01`;
  const monthEnd = addDays(`${addDays(monthStart, 32).slice(0, 7)}-01`, -1);
  const gridStart = mondayOf(monthStart);
  const gridEnd = addDays(mondayOf(monthEnd), 6);

  const db = await createClient();
  const [acts, health, load, zones] = await Promise.all([
    db
      .from("activities")
      .select("id, local_date, start_time, name, sport, duration_s, distance_m, tss, elevation_gain_m, power:raw->>avgPower, source")
      .gte("local_date", gridStart)
      .lte("local_date", gridEnd)
      .order("start_time"),
    db.from("daily_health").select("date, hrv_ms, resting_hr, sleep_h").gte("date", gridStart).lte("date", gridEnd),
    db.from("daily_load").select("date, ctl, atl, tsb").gte("date", gridStart).lte("date", gridEnd),
    latestZones(db),
  ]);
  const activities = (acts.data ?? []) as Act[];
  const [sessions, changes, blocks, upcoming] = await Promise.all([
    loadSessions(db, gridStart, gridEnd),
    getFlag(db, "undo_bar").then((on) => (on ? recentPlanChanges(db, { limit: 3, sinceDays: 7 }) : [])),
    loadBlocks(db, gridStart, gridEnd),
    loadBlocks(db, today, addDays(today, 365)),
  ]);
  const match = matchPlan(
    sessions.map((x) => ({ id: x.id, date: x.date, type: x.session_type, seconds: x.planned_duration_s, tss: x.planned_tss, status: x.status })),
    activities.map((a) => ({ id: a.id, date: a.local_date, sport: a.sport, seconds: a.duration_s === null ? null : Number(a.duration_s), tss: a.tss === null ? null : Number(a.tss) })),
    today,
  );
  const brickRows = activities.length ? ((await db.from("brick_groups").select("run_activity_id, bike_activity_id").gte("date", gridStart).lte("date", gridEnd)).data ?? []) : [];
  const bricks = new Map((brickRows as { run_activity_id: number; bike_activity_id: number }[]).map((b) => [Number(b.run_activity_id), Number(b.bike_activity_id)]));
  const lapsRes = activities.length
    ? await db.from("laps").select("activity_id, duration_s, avg_hr").in("activity_id", activities.map((a) => a.id))
    : { data: [] };

  return (
    <CalendarView
      monthStart={monthStart}
      today={today}
      activities={activities}
      laps={(lapsRes.data ?? []) as Lap[]}
      health={(health.data ?? []) as Health[]}
      load={(load.data ?? []) as Load[]}
      bands={hrBands(zones)}
      sessions={sessions}
      byPlan={match.byPlan}
      byAct={match.byAct}
      blocks={blocks}
      bricks={bricks}
      fuelDays={await bigDays(db, today, gridEnd).catch(() => new Set<string>())}
      top={
        <>
          {blocked ? <p className="notice warn" role="alert">Not added: {blocked}</p> : null}
          {replanned ? <p className="notice" role="status">{replanned}</p> : null}
          {added ? <p className="notice" role="status">{added}.</p> : null}
          <BlocksPanel blocks={upcoming} today={today} />
          <CalendarDnD />
          <PlanChanges changes={changes} back={`/calendar?m=${monthStart.slice(0, 7)}`} />
        </>
      }
    />
  );
}
