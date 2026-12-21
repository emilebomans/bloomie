// Plan → Progress: "am I ahead or behind?" On-track status against the plan,
// the top things to improve to stay ahead (this is where Insights lives now),
// and goals.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { addDays, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayShort, num } from "@/engine/shared/format.ts";
import { activePlan, loadSessions } from "@/lib/data/plan.ts";
import { matchPlan } from "@/engine/plan/compliance.ts";
import { planProgress, PROGRESS_WINDOW_DAYS, VERDICT_LABEL } from "@/engine/plan/progress.ts";
import { loadInsightContext, loadResponses } from "@/lib/data/insights.ts";
import { evaluate } from "@/engine/insights/engine.ts";
import { asOf, runChecks } from "@/engine/insights/checks.ts";
import { fmtMeasure } from "@/engine/insights/format.ts";
import { GOAL_DEFAULTS, goalProgress, type GoalRow } from "@/engine/plan/goals.ts";
import { fmtRaceTime } from "@/engine/predict/race.ts";
import { InsightCard } from "@/components/insights/InsightCard.tsx";
import { loadEvents, predictEvents } from "@/lib/data/plan-view.ts";
import { createGoal, setGoalStatus } from "../actions.ts";

export const dynamic = "force-dynamic";

export default async function ProgressPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const today = todayIso(TIME_ZONE);
  const db = await createClient();
  const [plan, events, ictx, responses, goalsRes] = await Promise.all([
    activePlan(db),
    loadEvents(db, today),
    loadInsightContext(db, today),
    loadResponses(db),
    db.from("goals").select("id, title, measure_key, target, direction, due_date, status, notes, created_at").neq("status", "dropped").order("created_at"),
  ]);

  // ---------- On track ----------
  const aRace = (plan?.event_id ? events.find((e) => e.id === plan.event_id) : null) ?? events.find((e) => e.date >= today && e.priority === "A") ?? null;
  let progress = null;
  let predictedS: number | null = null;
  if (aRace) {
    const pr = (await predictEvents(db, [aRace], today)).get(aRace.id);
    predictedS = pr?.p?.seconds ?? null;
  }
  if (plan) {
    const winStart = addDays(today, -PROGRESS_WINDOW_DAYS);
    const from = plan.start_date > winStart ? plan.start_date : winStart;
    const [sessions, acts, seedRes, nowRes] = await Promise.all([
      loadSessions(db, from, addDays(today, -1)),
      db.from("activities").select("id, local_date, sport, duration_s, tss").gte("local_date", from).lt("local_date", today),
      db.from("daily_load").select("date, ctl, atl").lt("date", from).order("date", { ascending: false }).limit(1),
      db.from("daily_load").select("date, ctl").lte("date", today).order("date", { ascending: false }).limit(1),
    ]);
    const mine = sessions.filter((s) => s.plan_id === plan.id || s.created_by !== "rules");
    const { byPlan } = matchPlan(
      mine.map((s) => ({ id: s.id, date: s.date, type: s.session_type, seconds: s.planned_duration_s, tss: s.planned_tss, status: s.status })),
      ((acts.data ?? []) as { id: number; local_date: string; sport: string; duration_s: number | null; tss: number | null }[]).map((a) => ({ id: a.id, date: a.local_date, sport: a.sport, seconds: a.duration_s, tss: a.tss })),
      today,
    );
    const seed = seedRes.data?.[0] as { ctl: number; atl: number } | undefined;
    const nowRow = nowRes.data?.[0] as { ctl: number } | undefined;
    progress = planProgress({
      today,
      planStart: plan.start_date,
      sessions: mine.map((s) => ({ id: s.id, date: s.date, type: s.session_type, tss: s.planned_tss, status: s.status })),
      byPlan,
      seed: seed ? { ctl: num(seed.ctl) ?? 0, atl: num(seed.atl) ?? 0 } : null,
      actualCtl: nowRow ? num(nowRow.ctl) : null,
      race: aRace?.goal_time_s && predictedS ? { predictedS, goalS: Number(aRace.goal_time_s) } : null,
    });
  }

  // ---------- To stay ahead: the top 3 open gaps ----------
  const goals = ((goalsRes.data ?? []) as GoalRow[]).map((g) => ({ ...g, target: num(g.target) }));
  const goalKeys = new Set(goals.filter((g) => g.status === "active" && g.measure_key).map((g) => g.measure_key as string));
  const ev = evaluate(ictx, responses);
  const top = ev.cards.filter((c) => c.state === "open" || c.state === "working").slice(0, 3);

  // ---------- Goals ----------
  const now = runChecks(ictx);
  const goalRows = goals.map((g) => {
    const startDate = g.created_at.slice(0, 10);
    const start = g.measure_key && startDate < today ? (runChecks(asOf(ictx, startDate)).measures.find((x) => x.key === g.measure_key)?.value ?? null) : null;
    const meas = now.measures.find((x) => x.key === g.measure_key) ?? null;
    return { g, p: goalProgress(g, now.measures, start), meas, start };
  });

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Progress</h1>
          <p className="muted sub">Are you ahead of the plan or behind it, and the few things that would move your goal most.</p>
        </div>
        <Link className="button quiet" href="/plan/insights">All insights</Link>
      </div>
      {error === "goal" ? <p className="notice warn" role="alert">A goal needs a title.</p> : null}

      <section className="panel" aria-label="On track">
        {progress ? (
          <>
            <div className="chart-head">
              <h3><span className={`verdict v-${progress.verdict}`}>{VERDICT_LABEL[progress.verdict]}</span></h3>
              <span className="small muted">Since {fmtDayShort(progress.from)}{aRace ? `, building to ${aRace.name}` : ""}</span>
            </div>
            <div className="tiles">
              {progress.signals.map((s) => (
                <div className={`stat sig v-${s.verdict}`} key={s.key}>
                  <div className="k">{s.label}</div>
                  <div className="v">{s.value}</div>
                  <div className="small muted">{s.detail}</div>
                </div>
              ))}
            </div>
            {aRace && !aRace.goal_time_s ? <p className="small muted" style={{ marginBottom: 0 }}>Add a goal time to {aRace.name} under <Link href="/plan/events">Events</Link> to compare it with today's prediction{predictedS ? ` (${fmtRaceTime(predictedS)})` : ""}.</p> : null}
            <p className="small muted" style={{ marginBottom: 0 }}>Fitness vs plan compares your fitness now with what the plan's own sessions would have built from the same start. Missed sessions count against you; skipped ones too.</p>
          </>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>No plan to compare against yet. Start one under <Link href="/plan/season#new-plan">Season</Link>.</p>
        )}
      </section>

      <h2 id="ahead">To stay ahead</h2>
      {top.length ? (
        <div className="cards">
          {top.map((c) => <InsightCard key={c.key} card={c} today={today} goalKeys={goalKeys} />)}
        </div>
      ) : (
        <p className="muted">No open gaps right now. <Link href="/plan/insights">All insights</Link> has the weekly review and your experiments.</p>
      )}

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
                  <p className="small muted" style={{ margin: "6px 0 0" }}>Tracked from your data: {meas.label.toLowerCase()}. <Link href={`/plan/insights#${g.measure_key.replace(".", "-")}`}>See the insight</Link></p>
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
        <p className="muted">No goals yet. Make one here, or with "Make it a goal" on any card above.</p>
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
