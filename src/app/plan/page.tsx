// Plan: events, goals and the annual training plan.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, daysBetween, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayLong, fmtDayShort, fmtDuration, fmtKm, num } from "@/engine/shared/format.ts";
import { sportFamily } from "@/engine/shared/sports.ts";
import { latestZones } from "@/lib/data/zones.ts";
import { activePlan, loadSessions, planZones, sessionWorkout } from "@/lib/data/plan.ts";
import { loadInsightContext } from "@/lib/data/insights.ts";
import { asOf, runChecks } from "@/engine/insights/checks.ts";
import { fmtMeasure } from "@/engine/insights/format.ts";
import { GOAL_DEFAULTS, goalProgress, type GoalRow } from "@/engine/plan/goals.ts";
import { TEMPLATES, phaseLabel, type PlanWeek } from "@/engine/plan/generator.ts";
import { AtpChart, type AtpWeek } from "@/components/plan/AtpChart.tsx";
import { FitLink } from "@/components/plan/WorkoutDetail.tsx";
import { loadEfforts } from "@/lib/data/peaks.ts";
import { fmtRaceTime, predictRace } from "@/engine/predict/race.ts";
import { archivePlan, createEvent, createGoal, createPlan, createSeason, deleteEvent, setGoalStatus } from "./actions.ts";
import { triContext, triPredictionFor } from "@/lib/data/tri.ts";
import { RACE_EST } from "@/engine/plan/triathlon.ts";
import type { TriPrediction } from "@/engine/predict/tri.ts";
import type { SeasonBlock } from "@/engine/plan/season.ts";

export const dynamic = "force-dynamic";

type EventRow = { id: number; name: string; date: string; priority: "A" | "B" | "C"; distance_m: number | null; goal_time_s: number | null; notes: string | null; kind: string };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const ERRORS: Record<string, string> = {
  event: "An event needs a name and a date.",
  goal: "A goal needs a title.",
  plan_event: "Race templates need an event more than 3 weeks after the start date. Add the race under Events first.",
  plan: "That plan came out empty. Check the dates.",
  season: "Tick at least one future A race for the season.",
};

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ metric?: string; error?: string }> }) {
  const { metric: m, error } = await searchParams;
  const metric = m === "tss" ? "tss" : "hours";
  const today = todayIso(TIME_ZONE);
  const db = await createClient();
  const [eventsRes, goalsRes, plan, zones, recent, ictx] = await Promise.all([
    db.from("events").select("id, name, date, priority, distance_m, goal_time_s, notes, kind").gte("date", addDays(today, -60)).order("date"),
    db.from("goals").select("id, title, measure_key, target, direction, due_date, status, notes, created_at").neq("status", "dropped").order("created_at"),
    activePlan(db),
    latestZones(db),
    db.from("activities").select("sport, duration_s").gte("local_date", addDays(today, -27)).lte("local_date", today),
    loadInsightContext(db, today),
  ]);
  const events = (eventsRes.data ?? []) as EventRow[];
  const [estRes, efforts] = await Promise.all([
    db.from("threshold_estimates").select("date, cs_mps, d_prime_m, cs_se_pct").eq("quality", "good").lte("date", today).order("date", { ascending: false }).limit(1),
    loadEfforts(db),
  ]);
  const est = estRes.data?.[0] as { date: string; cs_mps: number; d_prime_m: number; cs_se_pct: number | null } | undefined;
  const cs = est && num(est.cs_mps) ? { date: est.date, csMps: num(est.cs_mps) as number, dPrimeM: num(est.d_prime_m) ?? 150, seCsPct: num(est.cs_se_pct) } : null;
  const upcoming = events.filter((e) => e.date >= today);
  // Triathlon predictions, leg by leg.
  const triEvents = upcoming.filter((e) => e.kind in RACE_EST);
  const tctx = triEvents.length ? await triContext(db, today) : null;
  const triPred = new Map<number, TriPrediction | null>();
  for (const e of triEvents) triPred.set(e.id, await triPredictionFor(db, e.kind as keyof typeof RACE_EST, today, cs, efforts, tctx!));
  const goals = ((goalsRes.data ?? []) as GoalRow[]).map((g) => ({ ...g, target: num(g.target) }));
  const z = planZones(zones);

  // Goals: progress now, from the value when the goal was set.
  const now = runChecks(ictx);
  const goalRows = goals.map((g) => {
    const startDate = g.created_at.slice(0, 10);
    const start = g.measure_key && startDate < today ? (runChecks(asOf(ictx, startDate)).measures.find((x) => x.key === g.measure_key)?.value ?? null) : null;
    const meas = now.measures.find((x) => x.key === g.measure_key) ?? null;
    return { g, p: goalProgress(g, now.measures, start), meas, start };
  });

  // Starting volume suggestion: the last 4 weeks.
  const rec = (recent.data ?? []) as { sport: string; duration_s: number | null }[];
  const runH = rec.filter((a) => sportFamily(a.sport) === "run").reduce((s, a) => s + Number(a.duration_s ?? 0), 0) / 3600 / 4;
  const endH = rec.filter((a) => sportFamily(a.sport) !== "strength").reduce((s, a) => s + Number(a.duration_s ?? 0), 0) / 3600 / 4;
  const suggested = Math.max(1, Math.round(Math.max(runH, endH * 0.6) * 2) / 2);

  // Plan: completed per week.
  let atp: AtpWeek[] = [];
  let bySport: { week: string; phase: string; planned: NonNullable<PlanWeek["bySport"]>; done: NonNullable<PlanWeek["bySport"]> }[] = [];
  let thisWeek: Awaited<ReturnType<typeof loadSessions>> = [];
  let event: EventRow | null = null;
  if (plan) {
    const weeks = plan.weeks as PlanWeek[];
    const from = weeks[0]?.week_start ?? plan.start_date;
    const to = addDays(weeks[weeks.length - 1]?.week_start ?? plan.end_date, 6);
    const { data: acts } = await db.from("activities").select("local_date, sport, duration_s, tss").gte("local_date", from).lte("local_date", to < today ? to : today);
    const rows = (acts ?? []) as { local_date: string; sport: string; duration_s: number | null; tss: number | null }[];
    atp = weeks.map((w) => {
      const inWeek = rows.filter((a) => a.local_date >= w.week_start && a.local_date <= addDays(w.week_start, 6));
      return {
        ...w,
        doneHours: Math.round((inWeek.filter((a) => sportFamily(a.sport) === "run").reduce((s, a) => s + Number(a.duration_s ?? 0), 0) / 3600) * 10) / 10,
        doneTss: Math.round(inWeek.reduce((s, a) => s + Number(a.tss ?? 0), 0)),
      };
    });
    if (weeks.some((w) => w.bySport)) {
      const fam = (a: { sport: string }) => sportFamily(a.sport);
      const h = (xs: typeof rows, f: string[]) => Math.round((xs.filter((a) => f.includes(fam(a))).reduce((t, a) => t + Number(a.duration_s ?? 0), 0) / 3600) * 10) / 10;
      bySport = weeks.filter((w) => w.bySport).map((w) => {
        const inWeek = rows.filter((a) => a.local_date >= w.week_start && a.local_date <= addDays(w.week_start, 6));
        return { week: w.week_start, phase: w.phase, planned: w.bySport!, done: { swim: h(inWeek, ["swim"]), bike: h(inWeek, ["bike"]), run: h(inWeek, ["run"]), strength: h(inWeek, ["strength"]) } };
      });
    }
    const mon = weeks.find((w) => today >= w.week_start && today <= addDays(w.week_start, 6))?.week_start ?? null;
    if (mon) thisWeek = (await loadSessions(db, mon, addDays(mon, 6))).filter((s) => s.plan_id === plan.id || s.created_by === "user");
    event = events.find((e) => e.id === plan.event_id) ?? null;
  }

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Plan</h1>
          <p className="muted sub">Races, goals and the training plan that fills your calendar. Each morning the rules adjust today's sessions to how you've recovered.</p>
        </div>
        <Link className="button quiet" href="/plan/library">Workout library</Link>
      </div>
      {error && ERRORS[error] ? <p className="notice warn" role="alert">{ERRORS[error]}</p> : null}

      {/* ---------- Events ---------- */}
      <h2 id="events">Events</h2>
      {upcoming.length ? (
        <div className="events">
          {upcoming.map((e) => {
            const d = daysBetween(today, e.date);
            return (
              <section className="panel event" key={e.id}>
                <div className="chart-head">
                  <h3><span className={`prio p${e.priority}`}>{e.priority}</span> {e.name}</h3>
                  <span className="countdown"><strong>{d >= 14 ? Math.floor(d / 7) : d}</strong> {d >= 14 ? "weeks" : d === 1 ? "day" : "days"} to go</span>
                </div>
                <p className="small muted" style={{ margin: 0 }}>
                  {fmtDayLong(e.date)}
                  {e.distance_m ? `, ${fmtKm(Number(e.distance_m))}` : ""}
                  {e.goal_time_s ? `, goal ${fmtDuration(e.goal_time_s)}` : ""}
                </p>
                {e.kind in RACE_EST ? (() => {
                  const p = triPred.get(e.id);
                  return p ? (
                    <div className="small" style={{ margin: "4px 0 0" }}>
                      Predicted today: <strong>{fmtRaceTime(p.seconds)}</strong> <span className="muted">({fmtRaceTime(p.low)} to {fmtRaceTime(p.high)})</span>
                      <ul className="plain small muted" style={{ margin: "4px 0 0" }}>
                        {p.legs.map((l) => <li key={l.leg}>{l.leg === "t1t2" ? "Transitions" : l.leg[0].toUpperCase() + l.leg.slice(1)}: {fmtRaceTime(l.seconds)} · {l.detail}</li>)}
                      </ul>
                    </div>
                  ) : <p className="small muted" style={{ margin: "4px 0 0" }}>No prediction yet: it needs a run threshold estimate.</p>;
                })() : (() => {
                  const p = e.distance_m ? predictRace(Number(e.distance_m), cs, efforts, today) : null;
                  return p ? (
                    <p className="small" style={{ margin: "4px 0 0" }}>
                      Predicted today: <strong>{fmtRaceTime(p.seconds)}</strong> <span className="muted">({fmtRaceTime(p.low)} to {fmtRaceTime(p.high)}) · <Link href="/insights?view=forecast">Forecast</Link></span>
                    </p>
                  ) : null;
                })()}
                <div className="row" style={{ marginTop: 8, gap: 8 }}>
                  <Link className="button quiet small-btn" href={`/plan/race/${e.id}`}>Race-day sheet</Link>
                  <form action={deleteEvent}>
                    <input type="hidden" name="id" value={e.id} />
                    <button type="submit" className="quiet small-btn">Remove</button>
                  </form>
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <p className="muted">No races yet. Priority A is the race the plan builds to; B and C are tune-ups.</p>
      )}
      <details className="panel" style={{ marginTop: 12 }}>
        <summary>Add an event</summary>
        <form action={createEvent} className="form-grid" style={{ marginTop: 12 }}>
          <div className="field"><label htmlFor="e-name">Name</label><input id="e-name" name="name" required placeholder="For example: Antwerp 10 Miles" /></div>
          <div className="field"><label htmlFor="e-date">Date</label><input id="e-date" type="date" name="date" required min={today} /></div>
          <div className="field">
            <label htmlFor="e-dist">Distance</label>
            <select id="e-dist" name="distance" defaultValue="10">
              <option value="5">5K</option>
              <option value="10">10K</option>
              <option value="16.0934">10 miles</option>
              <option value="21.0975">Half marathon</option>
              <option value="42.195">Marathon</option>
              <option value="custom">Other (km below)</option>
              <option value="tri_sprint">Triathlon: sprint</option>
              <option value="tri_olympic">Triathlon: Olympic</option>
              <option value="tri_70_3">Triathlon: 70.3</option>
              <option value="tri_ironman">Triathlon: Ironman</option>
            </select>
          </div>
          <div className="field"><label htmlFor="e-km">Other distance, km</label><input id="e-km" name="km" inputMode="decimal" /></div>
          <div className="field">
            <label htmlFor="e-prio">Priority</label>
            <select id="e-prio" name="priority" defaultValue="A"><option value="A">A, the main goal</option><option value="B">B, important</option><option value="C">C, a tune-up</option></select>
          </div>
          <div className="field"><label htmlFor="e-goal">Goal time (h:mm:ss)</label><input id="e-goal" name="goal" placeholder="0:45:00" pattern="[0-9:]*" /></div>
          <div><button type="submit">Add event</button></div>
        </form>
      </details>

      {/* ---------- Plan ---------- */}
      <h2 id="atp">Annual training plan</h2>
      {plan ? (
        <section className="panel">
          <div className="chart-head">
            <div>
              <h3>{plan.name}</h3>
              <p className="small muted" style={{ margin: 0 }}>
                {fmtDayShort(plan.start_date)} to {fmtDayShort(plan.end_date)}, {atp.length} weeks{event ? `, building to ${event.name} on ${fmtDayShort(event.date)}` : ""}
              </p>
            </div>
            <nav className="filters" aria-label="Chart measure" style={{ margin: 0 }}>
              <Link href="/plan#atp" aria-current={metric === "hours" ? "true" : undefined}>Hours</Link>
              <Link href="/plan?metric=tss#atp" aria-current={metric === "tss" ? "true" : undefined}>TSS</Link>
            </nav>
          </div>
          <AtpChart weeks={atp} metric={metric} today={today} eventDate={event?.date ?? null} />
          <details style={{ marginTop: 12 }}>
            <summary>Week by week</summary>
            <div className="table-wrap" style={{ marginTop: 8 }}>
              <table>
                <thead><tr><th>Week of</th><th>Phase</th><th style={{ textAlign: "left" }}>Focus</th><th>Planned h</th><th>Done h</th><th>Planned TSS</th><th>Done TSS</th></tr></thead>
                <tbody>
                  {atp.map((w) => (
                    <tr key={w.week_start} className={today >= w.week_start && today <= addDays(w.week_start, 6) ? "current" : ""}>
                      <td>{fmtDayShort(w.week_start)}</td>
                      <td>{phaseLabel(w.phase)}</td>
                      <td style={{ textAlign: "left", whiteSpace: "normal" }}>{w.focus}</td>
                      <td>{w.hours.toFixed(1)}</td>
                      <td>{w.week_start <= today ? w.doneHours.toFixed(1) : "–"}</td>
                      <td>{w.tss}</td>
                      <td>{w.week_start <= today ? w.doneTss : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          {bySport.length ? (
            <details style={{ marginTop: 12 }} open>
              <summary>By sport, planned against done (hours)</summary>
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table>
                  <thead><tr><th>Week of</th><th>Phase</th><th>Swim</th><th>Bike</th><th>Run</th><th>Strength</th></tr></thead>
                  <tbody>
                    {bySport.map((w) => {
                      const past = w.week <= today;
                      const cell = (k: "swim" | "bike" | "run" | "strength") => (past ? `${w.done[k].toFixed(1)} / ${w.planned[k].toFixed(1)}` : w.planned[k].toFixed(1));
                      return (
                        <tr key={w.week} className={today >= w.week && today <= addDays(w.week, 6) ? "current" : ""}>
                          <td>{fmtDayShort(w.week)}</td><td>{phaseLabel(w.phase)}</td>
                          <td><span className="legend"><span><i style={{ background: "var(--swim)" }} />{cell("swim")}</span></span></td>
                          <td><span className="legend"><span><i style={{ background: "var(--bike)" }} />{cell("bike")}</span></span></td>
                          <td><span className="legend"><span><i style={{ background: "var(--run)" }} />{cell("run")}</span></span></td>
                          <td>{cell("strength")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="small muted">Done / planned for past weeks. The chart above shows running hours, which the weekly safety cap applies to.</p>
            </details>
          ) : null}

          {thisWeek.length ? (
            <>
              <h3 style={{ marginTop: 18 }}>This week</h3>
              <ul className="week-list">
                {thisWeek.map((s) => {
                  const w = sessionWorkout(s);
                  return (
                    <li key={s.id} className={s.date < today ? "past" : s.date === today ? "today" : ""}>
                      <span className="d">{fmtDayShort(s.date)}{s.slot !== "single" ? ` ${s.slot}` : ""}</span>
                      <span className={`dot-type t-${s.session_type}`} aria-hidden="true" />
                      <span>
                        {s.title ?? w?.name}
                        {s.status === "skipped" ? <span className="muted"> (skipped)</span> : null}
                        {s.reason && s.adjusted_on === s.date ? <span className="muted small"> · changed by the rules</span> : null}
                      </span>
                      <span className="muted small">{s.planned_duration_s ? fmtDuration(s.planned_duration_s) : ""}</span>
                      {w && w.blocks.length && s.session_type !== "race" ? <FitLink session={s.id} label=".FIT" /> : <span />}
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
          <form action={archivePlan} style={{ marginTop: 14 }}>
            <input type="hidden" name="id" value={plan.id} />
            <button type="submit" className="quiet small-btn">End this plan</button>
            <span className="small muted"> Removes its sessions from today on. Done sessions stay.</span>
          </form>
        </section>
      ) : (
        <p className="muted">No plan yet. Pick a template below: it fills your calendar with sessions, phase by phase.</p>
      )}

      <details className="panel" id="new-plan" style={{ marginTop: 12 }} open={!plan}>
        <summary>{plan ? "Start a new plan (replaces the current one)" : "Start a plan"}</summary>
        <form action={createPlan} style={{ marginTop: 12 }}>
          <fieldset className="templates">
            <legend className="small muted">Template</legend>
            {TEMPLATES.map((t, i) => (
              <label key={t.key} className="template">
                <input type="radio" name="template" value={t.key} defaultChecked={upcoming.length ? t.key === "10k" : i === 0} />
                <span><strong>{t.label}</strong><span className="small muted">{t.summary}</span></span>
              </label>
            ))}
          </fieldset>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="p-event">Race (race templates)</label>
              <select id="p-event" name="event_id" defaultValue={upcoming.find((e) => e.priority === "A")?.id ?? ""}>
                <option value="">None</option>
                {upcoming.map((e) => <option key={e.id} value={e.id}>{e.name}, {fmtDayShort(e.date)}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="p-start">Start</label><input id="p-start" type="date" name="start" defaultValue={today} /></div>
            <div className="field"><label htmlFor="p-weeks">Weeks (base template)</label><input id="p-weeks" type="number" name="weeks" min={4} max={52} defaultValue={12} /></div>
            <div className="field">
              <label htmlFor="p-days">Run days a week</label>
              <input id="p-days" type="number" name="run_days" min={3} max={7} defaultValue={4} />
            </div>
            <div className="field">
              <label htmlFor="p-long">Long run on</label>
              <select id="p-long" name="long_day" defaultValue={6}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
            </div>
            <div className="field"><label htmlFor="p-str">Strength a week</label><input id="p-str" type="number" name="strength" min={0} max={3} defaultValue={2} /></div>
            <div className="field">
              <label htmlFor="p-sh">Hours in week 1 (running; all sports for triathlon)</label>
              <input id="p-sh" name="start_hours" inputMode="decimal" defaultValue={suggested} />
              <p className="small muted" style={{ margin: "4px 0 0" }}>Last 4 weeks: {runH.toFixed(1)} h running, {endH.toFixed(1)} h of all endurance a week.</p>
            </div>
            <div className="field"><label htmlFor="p-mh">Most hours a week</label><input id="p-mh" name="max_hours" inputMode="decimal" defaultValue={Math.max(4, Math.ceil(suggested * 2.5))} /></div>
            <div className="field checkbox">
              <label><input type="checkbox" name="double" /> Double threshold days when volume allows (6 h a week or more)</label>
            </div>
            <div className="field">
              <label htmlFor="p-pool">Triathlon: pool days a week</label>
              <input id="p-pool" type="number" name="pool_days" min={0} max={3} defaultValue={3} />
            </div>
            <div className="field checkbox">
              <label><input type="checkbox" name="bike_outdoor" defaultChecked /> Triathlon: long rides outdoors (otherwise capped at 2 h indoors)</label>
            </div>
            <div className="field"><label htmlFor="p-name">Name (optional)</label><input id="p-name" name="name" /></div>
          </div>
          <p className="small muted">
            Volume rises 8% a week at most, every 4th week is lighter, and threshold work starts only once a week reaches 2 hours. Threshold sessions use your zones: LT1 {z.lt1} bpm, LTHR {z.lthr} bpm, threshold {Math.floor(z.thresholdPace / 60)}:{String(z.thresholdPace % 60).padStart(2, "0")}/km.
          </p>
          <button type="submit">Create the plan</button>
        </form>
      </details>

      {/* ---------- Season ---------- */}
      <h2 id="season">Season</h2>
      {(() => {
        const blocks = ((plan?.settings as { season?: { blocks: SeasonBlock[] } } | undefined)?.season?.blocks ?? []);
        const aRaces = upcoming.filter((e) => e.priority === "A");
        return (
          <section className="panel">
            {blocks.length ? (
              <>
                <p className="small" style={{ marginTop: 0 }}>Your season, in blocks. Each finished block gets a replay.</p>
                <ul className="plain small">
                  {blocks.map((b) => (
                    <li key={b.start}>
                      <strong>{b.kind === "build" ? `Build to ${b.race?.name}` : "Recovery"}</strong> · {fmtDayShort(b.start)} to {fmtDayShort(b.end)}{b.kind === "build" ? `, from ${b.startHours} h to a peak of ${b.peakHours} h a week` : `, about ${b.peakHours} h a week, easy only`}
                    </li>
                  ))}
                </ul>
                <p className="small"><Link href="/plan/season">Block replays</Link></p>
              </>
            ) : (
              <p className="small muted" style={{ marginTop: 0 }}>Plan several A races at once: a build to each, a recovery block after it (1 week after a sprint, Olympic or 10K, 2 after a 70.3 or half, 3 after an Ironman or marathon), and the next build starting from the fitness you carried over.</p>
            )}
            {aRaces.length ? (
              <details>
                <summary className="small">{blocks.length ? "Rebuild the season" : "Build a season"}</summary>
                <form action={createSeason} className="form-grid" style={{ marginTop: 8 }}>
                  <fieldset className="field" style={{ border: 0, padding: 0 }}>
                    <legend className="small muted">A races in the season</legend>
                    {aRaces.map((e) => <label key={e.id} className="small" style={{ display: "block" }}><input type="checkbox" name="season_event" value={e.id} defaultChecked /> {e.name}, {fmtDayShort(e.date)}</label>)}
                  </fieldset>
                  <div className="field"><label htmlFor="s-start">Start</label><input id="s-start" type="date" name="start" defaultValue={today} /></div>
                  <div className="field"><label htmlFor="s-sh">Hours a week to start</label><input id="s-sh" name="start_hours" inputMode="decimal" defaultValue={suggested} /></div>
                  <div className="field"><label htmlFor="s-mh">Most hours a week</label><input id="s-mh" name="max_hours" inputMode="decimal" defaultValue={Math.max(6, Math.ceil(suggested * 2.5))} /></div>
                  <div className="field"><label htmlFor="s-pool">Pool days a week</label><input id="s-pool" type="number" name="pool_days" min={0} max={3} defaultValue={3} /></div>
                  <div className="field"><label htmlFor="s-str">Strength a week</label><input id="s-str" type="number" name="strength" min={0} max={3} defaultValue={2} /></div>
                  <div className="field checkbox"><label><input type="checkbox" name="bike_outdoor" defaultChecked /> Long rides outdoors</label></div>
                  <div><button type="submit">{blocks.length ? "Rebuild (replaces the current plan)" : "Build the season (replaces the current plan)"}</button></div>
                </form>
              </details>
            ) : <p className="small muted">Add your A races under Events first.</p>}
          </section>
        );
      })()}

      {/* ---------- Goals ---------- */}
      <h2 id="goals">Goals</h2>
      {goalRows.length ? (
        <div className="goals">
          {goalRows.map(({ g, p, meas, start }) => (
            <section className={`panel goal ${g.status === "done" || p.met ? "met" : ""}`} key={g.id}>
              <div className="chart-head">
                <h3>{g.title}</h3>
                {g.due_date ? <span className="small muted">by {fmtDayShort(g.due_date)}</span> : null}
              </div>
              {g.measure_key && meas ? (
                <>
                  <p className="small" style={{ margin: "4px 0" }}>
                    Now <strong>{fmtMeasure(p.value, meas.fmt)}</strong>, target {fmtMeasure(g.target, meas.fmt)}
                    {start !== null ? <span className="muted">, from {fmtMeasure(start, meas.fmt)}</span> : null}
                    {p.met ? " · on target" : ""}
                  </p>
                  <div className="progress" role="img" aria-label={`${p.pct ?? 0}% of the way`}><span style={{ width: `${p.pct ?? 0}%` }} /></div>
                  <p className="small muted" style={{ margin: "6px 0 0" }}>Tracked from your data: {meas.label.toLowerCase()}. <Link href={`/insights#${g.measure_key.replace(".", "-")}`}>See the insight</Link></p>
                </>
              ) : (
                <p className="small muted">{g.status === "done" ? "Done." : "Ticked off by hand."}</p>
              )}
              <form action={setGoalStatus} className="row" style={{ marginTop: 8, gap: 6 }}>
                <input type="hidden" name="id" value={g.id} />
                {g.status !== "done" ? <button type="submit" name="status" value="done" className="quiet small-btn">Mark done</button> : <button type="submit" name="status" value="active" className="quiet small-btn">Reopen</button>}
                <button type="submit" name="status" value="dropped" className="quiet small-btn">Drop</button>
              </form>
            </section>
          ))}
        </div>
      ) : (
        <p className="muted">No goals yet. Make one here, or from any card on the Insights page.</p>
      )}
      <details className="panel" style={{ marginTop: 12 }}>
        <summary>Add a goal</summary>
        <form action={createGoal} className="form-grid" style={{ marginTop: 12 }}>
          <div className="field">
            <label htmlFor="g-key">Track</label>
            <select id="g-key" name="measure_key" defaultValue="strength.frequency">
              {Object.entries(GOAL_DEFAULTS).map(([k, d]) => <option key={k} value={k}>{d.title}</option>)}
              <option value="">Something else (ticked off by hand)</option>
            </select>
          </div>
          <div className="field"><label htmlFor="g-target">Target (blank: the default)</label><input id="g-target" name="target" inputMode="decimal" /></div>
          <div className="field"><label htmlFor="g-title">Title (needed for your own)</label><input id="g-title" name="title" placeholder="For example: core twice a week" /></div>
          <div className="field"><label htmlFor="g-due">By</label><input id="g-due" type="date" name="due" /></div>
          <div><button type="submit">Add goal</button></div>
        </form>
      </details>
    </main>
  );
}
