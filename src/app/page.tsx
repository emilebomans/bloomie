// Today: readiness, fitness/fatigue/form and the latest sessions.
// The plan card arrives in sprint 3, the charts in sprint 2.
import { nutritionDay } from "@/lib/data/nutrition-day.ts";
import { FuelCard } from "@/components/nutrition/FuelCard.tsx";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server.ts";
import { syncRecent } from "@/lib/sync-recent.ts";
import { addDays, daysBetween, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { DISTANCE_PEAKS, DURATION_PEAKS, PEAK_WINDOWS, rampRates, top3, type LoadRow as AnalyticsLoad } from "@/engine/shared/analytics.ts";
import { loadEfforts } from "@/lib/data/peaks.ts";
import { hrBands, latestZones } from "@/lib/data/zones.ts";
import { intensitySplit, addSplit } from "@/engine/shared/intensity.ts";
import { fmtDayShort, fmtDuration, fmtHours, mondayOf } from "@/engine/shared/format.ts";
import { Ribbon } from "@/components/Ribbon.tsx";
import { loadExperiments } from "@/lib/data/insights.ts";
import { getAthleteState } from "@/lib/data/state.ts";
import { getFlags } from "@/lib/data/settings.ts";
import { systemHealth } from "@/lib/health.ts";
import { ReadinessCard } from "@/components/ReadinessCard.tsx";
import { heatFor } from "@/lib/weather.ts";
import { SEVERITY } from "@/components/insights/InsightCard.tsx";
import { applyMorningRules, loadSessions, planZones } from "@/lib/data/plan.ts";
import { matchPlan } from "@/engine/plan/compliance.ts";
import { SessionCard } from "@/components/plan/SessionCard.tsx";
import { recentPlanChanges } from "@/lib/data/plan-changes.ts";
import { PlanChanges } from "@/components/plan/PlanChanges.tsx";
import { latestReplan, loadLevels } from "@/lib/data/compiler.ts";
import { variantsFor, VARIANT_LABEL } from "@/engine/plan/variants.ts";
import { zoneSuggestion } from "@/engine/plan/zone-suggest.ts";
import { sessionWorkout } from "@/lib/data/plan.ts";
import { ReplanCard, VariantPicker, ZoneCard } from "@/components/plan/AdaptiveCards.tsx";
import type { Workout } from "@/engine/plan/library.ts";
import { notesForToday } from "@/lib/data/notes.ts";
import { loadFacts } from "@/lib/data/memory.ts";
import { CoachNotes } from "@/components/CoachNote.tsx";
import { RpeTap, type Unrated } from "@/components/RpeTap.tsx";
import { saveRpe } from "@/app/activity/[id]/actions.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // room for the "Sync now" action

async function syncNow() {
  "use server";
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return;
  await syncRecent();
  revalidatePath("/");
}

type ActivityRow = { id: number; local_date: string; name: string | null; sport: string; duration_s: number | null; distance_m: number | null; tss: number | null };

export default async function Today({ searchParams }: { searchParams: Promise<{ checkin?: string; changed?: string; adapted?: string; kind?: string; blocked?: string; replanned?: string; zones?: string; rated?: string }> }) {
  const q = await searchParams;
  const supabase = await createClient();
  const today = todayIso(TIME_ZONE);

  const [activities, lastSync] = await Promise.all([
    supabase.from("activities").select("id, local_date, name, sport, duration_s, distance_m, tss").order("start_time", { ascending: false }).limit(7),
    supabase.from("sync_runs").select("finished_at, ok").order("started_at", { ascending: false }).limit(1),
  ]);
  const weekStart = mondayOf(today);
  // One-tap RPE: the last 3 days' sessions without one (Sprint 15).
  const recentActs = ((activities.data ?? []) as Unrated[]).filter((a) => a.local_date >= addDays(today, -2));
  const ratedRes = recentActs.length ? await supabase.from("workout_logs").select("activity_id").in("activity_id", recentActs.map((a) => a.id)).not("rpe", "is", null) : { data: [] };
  const rated = new Set(((ratedRes.data ?? []) as { activity_id: number }[]).map((r) => Number(r.activity_id)));
  const unrated = recentActs.filter((a) => !rated.has(a.id)).slice(0, 3);
  // Sessions declined in the work calendar, still on the plan: to reschedule.
  const declinedRes = await supabase.from("calendar_invites").select("session_id, start_at").eq("status", "active").eq("partstat", "DECLINED").gte("start_at", new Date().toISOString()).order("start_at").limit(5);
  const declined = ((declinedRes.data ?? []) as { session_id: number | null; start_at: string }[]).filter((d) => d.session_id !== null);
  const [loadHist, weekActs, zones, efforts] = await Promise.all([
    supabase.from("daily_load").select("date, tss, ctl, atl, tsb").gte("date", addDays(today, -40)).lte("date", today).order("date"),
    supabase.from("activities").select("id, duration_s").gte("local_date", weekStart).lte("local_date", today),
    latestZones(supabase),
    loadEfforts(supabase),
  ]);
  const weekRows = (weekActs.data ?? []) as { id: number; duration_s: number | null }[];
  const weekLaps = weekRows.length
    ? ((await supabase.from("laps").select("activity_id, duration_s, avg_hr").in("activity_id", weekRows.map((a) => a.id))).data ?? [])
    : [];
  const bands = hrBands(zones);
  const weekSplit = weekRows
    .map((a) => intensitySplit((weekLaps as { activity_id: number; duration_s: number | null; avg_hr: number | null }[]).filter((x) => x.activity_id === a.id), bands.lthr, bands.lt1))
    .reduce(addSplit, { easy: 0, threshold: 0, hard: 0 });
  const weekSeconds = weekRows.reduce((acc, a) => acc + Number(a.duration_s ?? 0), 0);
  const ramp28 = rampRates((loadHist.data ?? []) as AnalyticsLoad[], today, [28])[0];
  // Medals earned in the last 14 days, in any category and window.
  const recent: { cat: string; win: string; rank: 1 | 2 | 3; id: number; date: string; text: string }[] = [];
  for (const c of [...DISTANCE_PEAKS, ...DURATION_PEAKS]) {
    for (const w of [...PEAK_WINDOWS].reverse()) {
      for (const t of top3(efforts.get(c.key) ?? [], today, w.days)) {
        if (t.effort.date < addDays(today, -13) || recent.some((x) => x.cat === c.label && x.id === t.effort.activityId)) continue;
        recent.push({ cat: c.label, win: w.label, rank: t.rank, id: t.effort.activityId, date: t.effort.date, text: c.kind === "distance" ? fmtDuration(t.effort.seconds) : `${(t.effort.metres / 1000).toFixed(2)} km` });
      }
    }
  }

  const [experiments, flags] = await Promise.all([loadExperiments(supabase), getFlags(supabase)]);
  const health = flags.health_card ? await systemHealth(supabase) : null;
  const isSunday = new Date(`${today}T00:00:00Z`).getUTCDay() === 0;
  const running = experiments.find((e) => e.status === "running" && e.start_date <= today);
  // Plan: the morning rules run in the 05:30 sync; this catches a late night's data.
  let morning: Awaited<ReturnType<typeof applyMorningRules>> | null = null;
  try {
    morning = await applyMorningRules(supabase, today);
  } catch {
    morning = null;
  }
  // Readiness, load and the insight line come from today's snapshot (rebuilt if anything changed since).
  const state = await getAthleteState(supabase, today);
  // Insights: at most one line, only when something is urgent or new today.
  const line = state.insights.daily;
  const tomorrow = addDays(today, 1);
  const [heatToday, heatTomorrow] = await Promise.all([heatFor(supabase, today, today, TIME_ZONE), heatFor(supabase, tomorrow, today, TIME_ZONE)]);
  // Sprint 18: today's fuel (never blocks the page).
  const fuel = await nutritionDay(supabase, today, today, TIME_ZONE).catch(() => null);
  const nowParts = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TIME_ZONE }).split(":");
  const nowMin = Number(nowParts[0]) * 60 + Number(nowParts[1]);
  const [planned, todayActs, nextEvent, changes] = await Promise.all([
    loadSessions(supabase, today, tomorrow),
    supabase.from("activities").select("id, local_date, sport, duration_s, tss").eq("local_date", today),
    supabase.from("events").select("name, date, priority").gte("date", today).order("priority").order("date").limit(1),
    flags.undo_bar ? recentPlanChanges(supabase, { limit: 2, sinceDays: 2 }) : Promise.resolve([]),
  ]);
  const pz = planZones(zones);
  const todayPlan = planned.filter((x) => x.date === today);
  const tomorrowPlan = planned.filter((x) => x.date === tomorrow);
  const todayMatch = matchPlan(
    todayPlan.map((x) => ({ id: x.id, date: x.date, type: x.session_type, seconds: x.planned_duration_s, tss: x.planned_tss, status: x.status })),
    ((todayActs.data ?? []) as { id: number; local_date: string; sport: string; duration_s: number | null; tss: number | null }[]).map((a) => ({ id: a.id, date: a.local_date, sport: a.sport, seconds: a.duration_s === null ? null : Number(a.duration_s), tss: a.tss === null ? null : Number(a.tss) })),
    today,
  ).byPlan;
  const ev = (nextEvent.data?.[0] ?? null) as { name: string; date: string; priority: string } | null;

  // Sprint 12: versions of today's key session, the weekly re-plan and suggested zones.
  const [levels, readyRow, replan, estRows, dismissed, notes, facts] = await Promise.all([
    loadLevels(supabase, today).catch(() => null),
    supabase.from("readiness_daily").select("color").eq("date", today).maybeSingle(),
    latestReplan(supabase, today).catch(() => null),
    supabase.from("threshold_estimates").select("date, quality, lthr, lt1_hr, lt2_mps").gte("date", addDays(today, -20)).order("date", { ascending: false }),
    supabase.from("settings").select("value").eq("key", "zones.dismissed").maybeSingle(),
    notesForToday(supabase, today).catch(() => []),
    loadFacts(supabase).catch(() => []),
  ]);
  const remember = facts.find((f) => !f.confirmed && f.source === "behaviour") ?? null;
  const readiness = ((readyRow.data as { color: "green" | "amber" | "red" } | null)?.color ?? null);
  const variantsBy = new Map(
    todayPlan
      .filter((x) => x.status === "planned" && levels)
      .map((x) => {
        const base = (x.original?.structure?.workout as Workout | undefined) ?? sessionWorkout(x);
        return [x.id, base ? variantsFor(base, levels!, pz, readiness) : []] as const;
      }),
  );
  const suggestion = zoneSuggestion(
    ((estRows.data ?? []) as { date: string; quality: string; lthr: number | null; lt1_hr: number | null; lt2_mps: number | null }[]).map((e) => ({ date: e.date, quality: e.quality, lthr: e.lthr === null ? null : Number(e.lthr), lt1Hr: e.lt1_hr === null ? null : Number(e.lt1_hr), lt2Mps: e.lt2_mps === null ? null : Number(e.lt2_mps) })),
    zones ? { lthr: zones.lthr, lt1Hr: zones.lt1_hr, thresholdPace: zones.threshold_pace_s_per_km === null ? null : Number(zones.threshold_pace_s_per_km) } : null,
    today,
  );
  const showSuggestion = suggestion && (dismissed.data as { value: string } | null)?.value !== suggestion.key ? suggestion : null;
  const l = state.load;
  const sync = lastSync.data?.[0] as { finished_at: string | null; ok: boolean | null } | undefined;

  return (
    <main className="narrow">
      <div className="page-head">
        <div>
          <h1>Today</h1>
          <p className="muted sub small">
            {sync?.finished_at ? `Last sync ${new Date(sync.finished_at).toLocaleString("en-GB", { timeZone: TIME_ZONE })}${sync.ok ? "" : " (failed)"}` : "Not synced yet"}
          </p>
        </div>
        <form action={syncNow}>
          <button type="submit">Sync now</button>
        </form>
      </div>

      {health && !health.ok ? (
        <section className="panel health-bad" aria-label="Problem" style={{ marginBottom: 16 }}>
          <h3>Bloomie needs attention</h3>
          <ul className="small" style={{ margin: "0 0 6px" }}>
            {health.problems.map((p) => <li key={p.kind}>{p.text}</li>)}
          </ul>
          <Link href="/settings/system" className="small">Details in Settings → System</Link>
        </section>
      ) : null}
      {line ? (
        <section className={`insight sev${line.severity}`} aria-label="Insight" style={{ marginBottom: 16 }}>
          <div className="today-insight">
            <strong>{SEVERITY[line.severity]}: {line.title}</strong>
            <Link href={`/plan/insights#${line.key.replace(".", "-")}`} className="small">See why</Link>
          </div>
          <p className="small" style={{ margin: "4px 0 0" }}>{line.action}</p>
        </section>
      ) : null}
      {isSunday || running ? (
        <p className="small" style={{ marginTop: 0 }}>
          {isSunday ? <Link href="/plan/insights?view=week">Your weekly review is ready</Link> : null}
          {isSunday && running ? " · " : null}
          {running ? <Link href="/plan/insights?view=experiments">Experiment: {running.title}, day {Math.min(daysBetween(running.start_date, today) + 1, daysBetween(running.start_date, running.end_date) + 1)}</Link> : null}
        </p>
      ) : null}

      {q.checkin ? <p className="notice" role="status" style={{ marginBottom: 12 }}>Checked in.{q.changed ? ` ${q.changed} session${q.changed === "1" ? "" : "s"} eased; see the plan below, and Undo if you disagree.` : ""}</p> : null}
      {q.adapted !== undefined ? <p className="notice" role="status" style={{ marginBottom: 12 }}>{q.adapted === "0" ? "Nothing in the plan needed changing." : `${q.adapted} session${q.adapted === "1" ? "" : "s"} eased. Each shows why on its day; Undo is under Recent plan changes.`}</p> : null}

      <ReadinessCard state={state} today={today} />

      {q.rated ? <p className="notice" role="status" style={{ marginBottom: 12 }}>RPE saved; the session&apos;s load is updated.</p> : null}
      <RpeTap items={unrated} action={saveRpe} />
      {declined.length ? (
        <section className="panel" aria-label="Declined in your calendar" style={{ marginBottom: 16 }}>
          <h3>Declined in your calendar</h3>
          <p className="small muted" style={{ marginTop: 0 }}>You declined {declined.length === 1 ? "this session" : "these sessions"} in Outlook. Move or skip {declined.length === 1 ? "it" : "them"}, or ask the coach to fit {declined.length === 1 ? "it" : "them"} in elsewhere.</p>
          <ul className="small" style={{ margin: 0 }}>
            {declined.map((d) => (
              <li key={d.session_id}><Link href={`/plan/session/${d.session_id}`}>{new Date(d.start_at).toLocaleString("en-GB", { timeZone: TIME_ZONE, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Link></li>
            ))}
          </ul>
        </section>
      ) : null}

      {q.blocked ? <p className="notice warn" role="alert" style={{ marginBottom: 12 }}>Not changed: {q.blocked}</p> : null}
      {q.zones ? <p className="notice" role="status" style={{ marginBottom: 12 }}>Zones updated. New sessions and targets use them from today.</p> : null}
      <CoachNotes notes={notes} remember={remember} />
      {showSuggestion && zones ? <ZoneCard s={showSuggestion} current={{ lthr: zones.lthr }} /> : null}
      {replan ? <ReplanCard r={replan} /> : null}

      <section className="panel" aria-label="Today's plan">
        <div className="chart-head">
          <h3>Plan</h3>
          {ev ? <span className="small muted">{ev.name} in {daysBetween(today, ev.date) >= 14 ? `${Math.floor(daysBetween(today, ev.date) / 7)} weeks` : `${daysBetween(today, ev.date)} days`}</span> : null}
        </div>
        {todayPlan.length ? (
          todayPlan.map((x) => (
            <div key={x.id}>
              <SessionCard s={x} z={pz} match={todayMatch.get(x.id)} heat={heatToday} />
              {todayMatch.get(x.id)?.activityId ? null : <VariantPicker sessionId={x.id} current={x.title ?? ""} chosen={x.variant ? VARIANT_LABEL[x.variant].toLowerCase() : null} variants={variantsBy.get(x.id) ?? []} />}
            </div>
          ))
        ) : (
          <p className="muted small" style={{ margin: 0 }}>Nothing planned today. <Link href="/plan">Plan</Link></p>
        )}
        {morning?.waiting && todayPlan.some((x) => x.status === "planned") ? (
          <p className="small muted">The morning rules check today once last night's HRV and sleep are in.</p>
        ) : null}
        {tomorrowPlan.length ? (
          <div style={{ marginTop: 14 }}>
            <p className="small muted" style={{ margin: "0 0 4px" }}>Tomorrow</p>
            {heatTomorrow?.note && tomorrowPlan.some((x) => x.session_type !== "rest") ? <p className="small muted heat-note" style={{ margin: "0 0 6px" }}>Tomorrow at {String(heatTomorrow.hour).padStart(2, "0")}:00: {heatTomorrow.note}</p> : null}
            {tomorrowPlan.map((x) => <SessionCard key={x.id} s={x} z={pz} compact heat={heatTomorrow} />)}
          </div>
        ) : null}
      </section>

      {fuel ? <FuelCard d={fuel} nowMin={nowMin} /> : null}

      <PlanChanges changes={changes} back="/" />

      <section className="panel" aria-label="Training load">
        <h3>Training load</h3>
        <div className="stats">
          <Card title="Fitness (CTL)" unit="" value={l?.ctl ?? null} note={l?.ramp7 != null ? `${signed(Number(l.ramp7))} this week` : ""} />
          <Card title="Fatigue (ATL)" unit="" value={l?.atl ?? null} note="" />
          <Card title="Form (TSB)" unit="" value={l?.tsb ?? null} note="" warn={l !== null && Number(l.tsb) < -30} />
        </div>
      </section>

      <section className="panel" aria-label="This week">
        <h3>This week</h3>
        <div className="stats" style={{ marginBottom: 10 }}>
          <Card title="Training time" unit="" value={null} note="" display={fmtHours(weekSeconds)} />
          <Card title="Fitness change, 28 days" unit="" value={ramp28.change} note="3 to 5 a week is a steady build" display={ramp28.change === null ? undefined : signed(ramp28.change)} />
        </div>
        <Ribbon split={weekSplit} tall label />
      </section>

      {recent.length ? (
        <section className="panel" aria-label="Recent peak performances">
          <h3>Recent peak performances</h3>
          {recent.slice(0, 6).map((m) => (
            <div key={`${m.cat}-${m.id}`} className="row" style={{ gap: 8, marginBottom: 6 }}>
              <span className={`medal m${m.rank}`}>{m.rank}</span>
              <Link href={`/activity/${m.id}`}>{m.cat} in {m.text}</Link>
              <span className="muted small">{m.win.toLowerCase()}, {fmtDayShort(m.date)}</span>
            </div>
          ))}
        </section>
      ) : null}

      <h2>Latest sessions</h2>
      <div className="panel table-wrap">
        <table>
          <thead>
            <tr><th>Session</th><th>Date</th><th>Time</th><th>Distance</th><th>TSS</th></tr>
          </thead>
          <tbody>
            {((activities.data ?? []) as ActivityRow[]).map((a) => (
              <tr key={a.id}>
                <td><Link href={`/activity/${a.id}`}>{a.name ?? a.sport}</Link></td>
                <td>{a.local_date.slice(5)}</td>
                <td>{a.duration_s ? `${Math.round(Number(a.duration_s) / 60)} min` : ""}</td>
                <td>{a.distance_m ? `${(Number(a.distance_m) / 1000).toFixed(1)} km` : ""}</td>
                <td>{a.tss !== null ? Math.round(Number(a.tss)) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}

function Card(p: { title: string; unit: string; value: number | null; note: string; warn?: boolean; display?: string }) {
  return (
    <div className={`stat${p.warn ? " warn" : ""}`}>
      <div className="k">{p.title}</div>
      <div className="v">
        {p.display ?? (p.value === null ? "–" : Math.round(Number(p.value) * 10) / 10)}
        {p.value !== null && p.unit ? <small>{p.unit}</small> : null}
      </div>
      <div className="small muted">{p.note}</div>
    </div>
  );
}

function signed(n: number): string {
  return `${n > 0 ? "+" : ""}${Math.round(n * 10) / 10}`;
}
