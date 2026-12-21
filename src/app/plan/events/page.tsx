// Plan → Events: races with priority, countdown, today's predicted finish and
// the race-day sheet.
import Link from "next/link";
import { createClient } from "@/lib/supabase/server.ts";
import { daysBetween, todayIso } from "@/engine/metrics/dates.ts";
import { TIME_ZONE } from "@/lib/env.ts";
import { fmtDayLong, fmtDayShort, fmtDuration, fmtKm } from "@/engine/shared/format.ts";
import { fmtRaceTime } from "@/engine/predict/race.ts";
import { RACE_EST } from "@/engine/plan/triathlon.ts";
import { loadEvents, predictEvents } from "@/lib/data/plan-view.ts";
import { createEvent, deleteEvent } from "../actions.ts";

export const dynamic = "force-dynamic";

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const today = todayIso(TIME_ZONE);
  const db = await createClient();
  const events = await loadEvents(db, today);
  const upcoming = events.filter((e) => e.date >= today);
  const past = events.filter((e) => e.date < today).reverse();
  const preds = await predictEvents(db, upcoming, today);

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>Events</h1>
          <p className="muted sub">Your races. Priority A is the race the plan builds to; B and C are tune-ups. Predictions update each day from your recent running.</p>
        </div>
      </div>
      {error === "event" ? <p className="notice warn" role="alert">An event needs a name and a date.</p> : null}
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
                  const x = preds.get(e.id);
                  const p = x?.kind === "tri" ? x.p : null;
                  return p ? (
                    <div className="small" style={{ margin: "4px 0 0" }}>
                      Predicted today: <strong>{fmtRaceTime(p.seconds)}</strong> <span className="muted">({fmtRaceTime(p.low)} to {fmtRaceTime(p.high)})</span>
                      <ul className="plain small muted" style={{ margin: "4px 0 0" }}>
                        {p.legs.map((l) => <li key={l.leg}>{l.leg === "t1t2" ? "Transitions" : l.leg[0].toUpperCase() + l.leg.slice(1)}: {fmtRaceTime(l.seconds)} · {l.detail}</li>)}
                      </ul>
                    </div>
                  ) : <p className="small muted" style={{ margin: "4px 0 0" }}>No prediction yet: it needs a run threshold estimate.</p>;
                })() : (() => {
                  const x = preds.get(e.id);
                  const p = x?.kind === "run" ? x.p : null;
                  return p ? (
                    <p className="small" style={{ margin: "4px 0 0" }}>
                      Predicted today: <strong>{fmtRaceTime(p.seconds)}</strong> <span className="muted">({fmtRaceTime(p.low)} to {fmtRaceTime(p.high)}) · <Link href="/plan/insights?view=forecast">Forecast</Link></span>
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


      {past.length ? (
        <>
          <h2>Recent</h2>
          <ul className="plain small">
            {past.map((e) => (
              <li key={e.id}>{fmtDayShort(e.date)} · <span className={`prio p${e.priority}`}>{e.priority}</span> {e.name} · <Link href={`/plan/race/${e.id}`}>Race-day sheet</Link></li>
            ))}
          </ul>
        </>
      ) : null}
    </main>
  );
}
